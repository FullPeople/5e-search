import OBR from "@owlbear-rodeo/sdk";

// Always-visible top-right search bar. Lazy-loads the 5etools index on first
// focus, filters on input (debounce 200ms), shows top 50 results in a
// dropdown. Click a row → open the equivalent page on 5e.kiwee.top in a new
// browser tab.
//
// Heights:
//   - Idle / empty query: BAR_H_IDLE  = 40   (only the input visible)
//   - Has query:           BAR_H_OPEN  = 440  (input + scrollable results)
//
// The popover itself is hosted by background.ts; we resize it on demand via
// OBR.popover.setHeight.

const POPOVER_ID = "com.5e-search/bar";
const INDEX_URL = "https://5e.kiwee.top/search/index.json";
const KIWEE_BASE = "https://5e.kiwee.top";

const BAR_H_IDLE = 40;
const BAR_H_OPEN = 440;

const CACHE_KEY = "5e-search/index-v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const MAX_RESULTS = 50;

// Each entry from index.json. Optional fields are not all defined for every
// category — see https://5e.kiwee.top/search/index.json for samples.
interface Entry {
  id: number;
  c: number;          // category id
  u: string;          // url slug (already %-encoded)
  p?: number;         // page in source book
  s?: number | string; // source id (looked up via meta.s reverse map)
  h?: number;
  hx?: number;
  r?: number;
  r2?: number;
  d?: number;
  dR?: number;
  n: string;          // English name
  cn?: string;        // Chinese name
  uh?: string;        // alternate hash
  b?: string;         // base name (subclass parent)
}

interface IndexFile {
  x: Entry[];
  m: { s: Record<string, number> };
}

// Category id → page name + display label. 5etools' page convention; some
// categories share a page (e.g. several optional feature kinds all live on
// optionalfeatures.html).
const CATEGORY: Record<number, { page: string; label: string }> = {
  1:  { page: "bestiary.html",         label: "怪物" },
  2:  { page: "spells.html",           label: "法术" },
  3:  { page: "backgrounds.html",      label: "背景" },
  4:  { page: "items.html",            label: "物品" },
  5:  { page: "classes.html",          label: "职业" },
  6:  { page: "conditionsdiseases.html", label: "状态" },
  7:  { page: "trapshazards.html",     label: "陷阱" },
  8:  { page: "feats.html",            label: "专长" },
  9:  { page: "psionics.html",         label: "灵能" },
  10: { page: "races.html",            label: "种族" },
  11: { page: "rewards.html",          label: "奖励" },
  12: { page: "variantrules.html",     label: "副规则" },
  13: { page: "adventures.html",       label: "冒险" },
  14: { page: "deities.html",          label: "神祇" },
  15: { page: "vehicles.html",         label: "载具" },
  16: { page: "tables.html",           label: "表格" },
  17: { page: "trapshazards.html",     label: "灾害" },
  18: { page: "book.html",             label: "书籍" },
  19: { page: "cultsboons.html",       label: "教派" },
  20: { page: "cultsboons.html",       label: "恩惠" },
  21: { page: "conditionsdiseases.html", label: "疾病" },
  22: { page: "optionalfeatures.html", label: "超魔" },
  23: { page: "optionalfeatures.html", label: "招式" },
  24: { page: "variantrules.html",     label: "变体" },
  25: { page: "decks.html",            label: "牌组" },
  27: { page: "optionalfeatures.html", label: "奥术箭" },
  29: { page: "optionalfeatures.html", label: "战斗风格" },
  30: { page: "classes.html",          label: "职业能力" },
  31: { page: "items.html",            label: "物品分类" },
  32: { page: "optionalfeatures.html", label: "盟约" },
  33: { page: "optionalfeatures.html", label: "武僧能力" },
  34: { page: "optionalfeatures.html", label: "灌注" },
  35: { page: "vehicles.html",         label: "船升级" },
  36: { page: "vehicles.html",         label: "船定制" },
  37: { page: "optionalfeatures.html", label: "符文" },
  40: { page: "classes.html",          label: "子职业" },
  41: { page: "classes.html",          label: "子职能力" },
  42: { page: "actions.html",          label: "动作" },
  43: { page: "languages.html",        label: "语言" },
  44: { page: "book.html",             label: "整本书" },
  45: { page: "",                      label: "页面" },     // u is the page itself
  46: { page: "bestiary.html",         label: "怪物" },
  47: { page: "races.html",            label: "角色选项" },
  48: { page: "recipes.html",          label: "食谱" },
  49: { page: "conditionsdiseases.html", label: "规则" },
  50: { page: "bestiary.html",         label: "技能" },
  51: { page: "bestiary.html",         label: "感官" },
  52: { page: "decks.html",            label: "牌组" },
  53: { page: "decks.html",            label: "牌内容" },
  54: { page: "items.html",            label: "武器精通" },
  55: { page: "trapshazards.html",     label: "地点" },
  56: { page: "items.html",            label: "圣物" },
  57: { page: "items.html",            label: "物品" },
};

function categoryInfo(c: number) {
  return CATEGORY[c] ?? { page: "", label: `?${c}` };
}

function buildUrl(entry: Entry): string {
  const cat = categoryInfo(entry.c);
  if (entry.c === 45) {
    // Landing-page entries (u IS the html file).
    return `${KIWEE_BASE}/${entry.u}`;
  }
  if (!cat.page) {
    return `${KIWEE_BASE}/`;
  }
  // The hash already is %-encoded in `u`. Don't re-encode.
  return `${KIWEE_BASE}/${cat.page}#${entry.u}`;
}

// --- Source code lookup: m.s is { "ABH": 0, "BGG": 1, ... }; we need the
// reverse — given an entry's s id, find the code. Build once at load time.
let sourceById = new Map<number, string>();

function srcCode(s: Entry["s"]): string {
  if (typeof s === "string") return s;
  if (typeof s === "number") return sourceById.get(s) ?? "";
  return "";
}

// --- Fetch + cache the index. localStorage holds the raw JSON; in-memory
// holds the parsed object. Cache TTL keeps us reasonably fresh without
// hammering kiwee.top on every panel open.
let indexCache: IndexFile | null = null;
let indexLoading: Promise<IndexFile> | null = null;

async function loadIndex(): Promise<IndexFile> {
  if (indexCache) return indexCache;
  if (indexLoading) return indexLoading;

  indexLoading = (async () => {
    // Try localStorage first.
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { ts: number; data: IndexFile };
        if (Date.now() - parsed.ts < CACHE_TTL_MS && parsed.data?.x?.length) {
          indexCache = parsed.data;
          buildSourceMap(indexCache);
          return indexCache;
        }
      }
    } catch {}

    // Fetch fresh.
    const res = await fetch(INDEX_URL, { cache: "default" });
    if (!res.ok) throw new Error(`index fetch failed: ${res.status}`);
    const data = (await res.json()) as IndexFile;
    indexCache = data;
    buildSourceMap(indexCache);

    // Best-effort cache write; localStorage may throw on quota.
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ ts: Date.now(), data })
      );
    } catch {}

    return data;
  })();

  try {
    return await indexLoading;
  } finally {
    indexLoading = null;
  }
}

function buildSourceMap(idx: IndexFile) {
  sourceById = new Map();
  if (idx.m?.s) {
    for (const [code, id] of Object.entries(idx.m.s)) {
      sourceById.set(id, code);
    }
  }
}

// --- Filter: case-insensitive substring match across English + Chinese name.
// Scoring: starts-with match wins over contains; shorter matches preferred.
interface Hit { entry: Entry; score: number; }

function search(query: string, idx: IndexFile): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const hits: Hit[] = [];
  for (const e of idx.x) {
    const en = e.n?.toLowerCase() ?? "";
    const cn = e.cn?.toLowerCase() ?? "";

    // Order matters — startsWith > contains, en > cn (slight preference for
    // the canonical name). Score is "lower is better" then sorted ascending.
    let s = -1;
    if (en.startsWith(q)) s = 0 + en.length / 1000;
    else if (cn && cn.startsWith(q)) s = 0.5 + cn.length / 1000;
    else if (en.includes(q)) s = 1 + en.length / 1000;
    else if (cn && cn.includes(q)) s = 1.5 + cn.length / 1000;
    else continue;

    hits.push({ entry: e, score: s });
    // Cheap early exit: we already have many strong hits — most will lose
    // to existing top results anyway.
    if (hits.length > MAX_RESULTS * 6) break;
  }

  hits.sort((a, b) => a.score - b.score);
  return hits.slice(0, MAX_RESULTS).map((h) => h.entry);
}

// --- Highlight matches in display name.
function highlight(text: string, q: string): string {
  if (!q) return escapeHtml(text);
  const lower = text.toLowerCase();
  const ql = q.toLowerCase();
  const i = lower.indexOf(ql);
  if (i < 0) return escapeHtml(text);
  return (
    escapeHtml(text.slice(0, i)) +
    "<mark>" +
    escapeHtml(text.slice(i, i + q.length)) +
    "</mark>" +
    escapeHtml(text.slice(i + q.length))
  );
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- DOM wiring ---
const rowEl = document.getElementById("row") as HTMLDivElement;
const inputEl = document.getElementById("q") as HTMLInputElement;
const clearEl = document.getElementById("clear") as HTMLButtonElement;
const dropEl = document.getElementById("drop") as HTMLDivElement;

let kbdActiveIdx = -1;
let currentHits: Entry[] = [];

function renderHint(text: string, isErr = false) {
  dropEl.innerHTML = `<div class="hint${isErr ? " err" : ""}">${escapeHtml(text)}</div>`;
}

function renderResults(hits: Entry[], q: string) {
  currentHits = hits;
  kbdActiveIdx = -1;

  if (hits.length === 0) {
    renderHint("无匹配条目");
    return;
  }

  const parts: string[] = [];
  hits.forEach((e, idx) => {
    const cat = categoryInfo(e.c);
    const url = buildUrl(e);
    const display = e.cn || e.n;
    const sub = e.cn && e.n !== e.cn ? e.n : "";
    const src = srcCode(e.s).toUpperCase();

    parts.push(
      `<a class="row-item" data-idx="${idx}" href="${escapeHtml(url)}" target="_blank" rel="noopener">
        <span class="cat cat-${e.c}">${escapeHtml(cat.label)}</span>
        <span class="body">
          <span class="name">${highlight(display, q)}</span>
          ${sub ? `<span class="sub">${highlight(sub, q)}</span>` : ""}
        </span>
        <span class="src">${escapeHtml(src)}</span>
      </a>`
    );
  });

  parts.push(
    `<div class="footer">
      <a href="${KIWEE_BASE}" target="_blank" rel="noopener">数据来自 5e.kiwee.top</a>
       · 共 ${hits.length} 条，按 ESC 关闭
    </div>`
  );

  dropEl.innerHTML = parts.join("");
}

let resizeBusy = false;
async function setExpanded(expanded: boolean) {
  // Avoid re-issuing the same setHeight if we're already in the right state.
  const wantH = expanded ? BAR_H_OPEN : BAR_H_IDLE;
  if (resizeBusy) return;
  resizeBusy = true;
  try {
    await OBR.popover.setHeight(POPOVER_ID, wantH);
  } catch {}
  resizeBusy = false;
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

async function onQueryChange(qRaw: string) {
  const q = qRaw.trim();
  rowEl.classList.toggle("has-q", q.length > 0);

  if (!q) {
    dropEl.innerHTML = "";
    currentHits = [];
    await setExpanded(false);
    return;
  }

  // Expand IMMEDIATELY so the dropdown area is visible while we fetch the
  // (possibly cached) index.
  await setExpanded(true);

  if (!indexCache) {
    renderHint("加载索引中…（首次约 1 秒）");
  }

  let idx: IndexFile;
  try {
    idx = await loadIndex();
  } catch (e) {
    renderHint("索引加载失败：" + ((e as Error).message ?? "网络错误"), true);
    return;
  }

  // The query may have changed during the fetch; re-read input.
  const currentQ = inputEl.value.trim();
  if (currentQ !== q) return; // a newer keystroke is in flight

  const hits = search(q, idx);
  renderResults(hits, q);
}

inputEl.addEventListener("input", () => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => onQueryChange(inputEl.value), 200);
});

clearEl.addEventListener("click", async () => {
  inputEl.value = "";
  await onQueryChange("");
  inputEl.focus();
});

inputEl.addEventListener("keydown", (e) => {
  const links = Array.from(
    dropEl.querySelectorAll<HTMLAnchorElement>(".row-item")
  );

  if (e.key === "Escape") {
    e.preventDefault();
    if (inputEl.value) {
      inputEl.value = "";
      onQueryChange("");
    } else {
      inputEl.blur();
    }
    return;
  }

  if (e.key === "Enter") {
    e.preventDefault();
    const target = links[Math.max(0, kbdActiveIdx)];
    if (target) target.click();
    return;
  }

  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (links.length === 0) return;
    e.preventDefault();
    kbdActiveIdx =
      e.key === "ArrowDown"
        ? Math.min(kbdActiveIdx + 1, links.length - 1)
        : Math.max(kbdActiveIdx - 1, 0);
    links.forEach((el, i) => el.classList.toggle("kbd-active", i === kbdActiveIdx));
    links[kbdActiveIdx]?.scrollIntoView({ block: "nearest" });
  }
});

// Pre-load the index in the background a moment after mount so the very
// first keystroke is instant. Fire-and-forget.
OBR.onReady(() => {
  setTimeout(() => { loadIndex().catch(() => {}); }, 250);
});
