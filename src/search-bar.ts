import OBR from "@owlbear-rodeo/sdk";

// Always-visible top-right search bar over the OBR map.
//
// States:
//   - Idle / empty query:           280×40   (just the input row)
//   - Query non-empty:              640×440  (input + tools row + dropdown +
//                                              preview pane on the right)
//
// Three filter toggles live in the tools row:
//   - 2014 (default OFF) — show entries from non-XPHB/XMM/XDMG sources
//   - 2024 (default ON)  — show entries from XPHB/XMM/XDMG sources
//   - 玩家查怪物 (DM only, default OFF) — let players see monster (c=1)
//     results. Persisted in scene metadata so all clients honour the same
//     setting; player UI hides the toggle button entirely.

const POPOVER_ID = "com.5e-search/bar";
const INDEX_URL = "https://5e.kiwee.top/search/index.json";
const KIWEE_BASE = "https://5e.kiwee.top";

const BAR_W_IDLE = 280;
const BAR_W_OPEN = 640;
const BAR_H_IDLE = 40;
const BAR_H_OPEN = 440;

const CACHE_KEY = "5e-search/index-v1";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RESULTS = 50;

// localStorage keys for per-client edition toggles.
const LS_2014 = "5e-search/show-2014";
const LS_2024 = "5e-search/show-2024";

// Scene metadata key for the 玩家查怪物 toggle — single bool, GM-controlled,
// broadcast to all clients via OBR.scene.onMetadataChange.
const SCENE_META_ALLOW_PLAYER_MONSTERS =
  "com.5e-search/allow-player-monsters";

// Sources that count as "2024" edition. Everything else is "2014" (or older).
const SOURCE_2024 = new Set(["XPHB", "XMM", "XDMG"]);

// --- Index types ---
interface Entry {
  id: number;
  c: number;
  u: string;
  p?: number;
  s?: number | string;
  h?: number;
  hx?: number;
  r?: number;
  r2?: number;
  d?: number;
  dR?: number;
  n: string;
  cn?: string;
  uh?: string;
  b?: string;
}

interface IndexFile {
  x: Entry[];
  m: { s: Record<string, number> };
}

// --- Category metadata: page (for category labels & data file lookup) and
// label (Chinese). The "data" entry tells the preview fetcher which file to
// load and which top-level array key holds the entries. Categories without
// a data entry fall back to metadata-only preview.
interface CategoryInfo {
  label: string;
  // Path under https://5e.kiwee.top/data/ for the entry's full data, or a
  // function that returns the path given the source code (lowercased).
  // The second field is the JSON top-level key holding the array.
  data?:
    | { file: string; key: string }
    | { fileBySource: (src: string) => string; key: string };
}

const CATEGORY: Record<number, CategoryInfo> = {
  1:  { label: "怪物", data: { fileBySource: (s) => `bestiary/bestiary-${s}.json`, key: "monster" } },
  2:  { label: "法术", data: { fileBySource: (s) => `spells/spells-${s}.json`, key: "spell" } },
  3:  { label: "背景", data: { file: "backgrounds.json", key: "background" } },
  4:  { label: "物品", data: { file: "items.json", key: "item" } },
  5:  { label: "职业" },
  6:  { label: "状态", data: { file: "conditionsdiseases.json", key: "condition" } },
  7:  { label: "陷阱", data: { file: "trapshazards.json", key: "trap" } },
  8:  { label: "专长", data: { file: "feats.json", key: "feat" } },
  9:  { label: "灵能", data: { file: "psionics.json", key: "psionic" } },
  10: { label: "种族", data: { file: "races.json", key: "race" } },
  11: { label: "奖励", data: { file: "rewards.json", key: "reward" } },
  12: { label: "副规则", data: { file: "variantrules.json", key: "variantrule" } },
  13: { label: "冒险" },
  14: { label: "神祇", data: { file: "deities.json", key: "deity" } },
  15: { label: "载具", data: { file: "vehicles.json", key: "vehicle" } },
  16: { label: "表格" },
  17: { label: "灾害", data: { file: "trapshazards.json", key: "hazard" } },
  18: { label: "书籍" },
  19: { label: "教派", data: { file: "cultsboons.json", key: "cult" } },
  20: { label: "恩惠", data: { file: "cultsboons.json", key: "boon" } },
  21: { label: "疾病", data: { file: "conditionsdiseases.json", key: "disease" } },
  22: { label: "超魔", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  23: { label: "招式", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  24: { label: "变体", data: { file: "variantrules.json", key: "variantrule" } },
  25: { label: "牌组" },
  27: { label: "奥术箭", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  29: { label: "战斗风格", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  30: { label: "职业能力" },
  31: { label: "物品分类" },
  32: { label: "盟约", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  33: { label: "武僧能力", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  34: { label: "灌注", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  35: { label: "船升级" },
  36: { label: "船定制" },
  37: { label: "符文", data: { file: "optionalfeatures.json", key: "optionalfeature" } },
  40: { label: "子职业" },
  41: { label: "子职能力" },
  42: { label: "动作", data: { file: "actions.json", key: "action" } },
  43: { label: "语言", data: { file: "languages.json", key: "language" } },
  44: { label: "整本书" },
  45: { label: "页面" },
  46: { label: "怪物", data: { fileBySource: (s) => `bestiary/bestiary-${s}.json`, key: "monster" } },
  47: { label: "角色选项" },
  48: { label: "食谱", data: { file: "recipes.json", key: "recipe" } },
  49: { label: "规则", data: { file: "conditionsdiseases.json", key: "status" } },
  50: { label: "技能" },
  51: { label: "感官" },
  52: { label: "牌组" },
  53: { label: "牌内容" },
  54: { label: "武器精通", data: { file: "items.json", key: "itemMastery" } },
  55: { label: "地点" },
  56: { label: "圣物", data: { file: "items.json", key: "item" } },
  57: { label: "物品", data: { file: "items.json", key: "item" } },
};

function categoryInfo(c: number): CategoryInfo {
  return CATEGORY[c] ?? { label: `?${c}` };
}

// --- Source code lookup: m.s is { CODE: id }; reverse for id -> code.
let sourceById = new Map<number, string>();

function srcCode(s: Entry["s"]): string {
  if (typeof s === "string") return s;
  if (typeof s === "number") return sourceById.get(s) ?? "";
  return "";
}

function entryEdition(entry: Entry): "2014" | "2024" {
  const code = srcCode(entry.s).toUpperCase();
  return SOURCE_2024.has(code) ? "2024" : "2014";
}

// --- Index fetch & cache ---
let indexCache: IndexFile | null = null;
let indexLoading: Promise<IndexFile> | null = null;

async function loadIndex(): Promise<IndexFile> {
  if (indexCache) return indexCache;
  if (indexLoading) return indexLoading;

  indexLoading = (async () => {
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

    const res = await fetch(INDEX_URL, { cache: "default" });
    if (!res.ok) throw new Error(`index fetch failed: ${res.status}`);
    const data = (await res.json()) as IndexFile;
    indexCache = data;
    buildSourceMap(indexCache);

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

// --- Filter & search ---
interface FilterOpts {
  show2014: boolean;
  show2024: boolean;
  isGM: boolean;
  allowPlayerMonsters: boolean;
}

interface Hit { entry: Entry; score: number; }

function search(query: string, idx: IndexFile, opts: FilterOpts): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const hits: Hit[] = [];
  // Full scan — 17.5k entries is sub-millisecond. Removing the prior early
  // exit so common substrings (e.g. 倒地) don't truncate before reaching
  // good matches near the end of the index.
  for (const e of idx.x) {
    // Edition gate — show2014 and show2024 are AND'ed at the per-entry level.
    const ed = entryEdition(e);
    if (ed === "2014" && !opts.show2014) continue;
    if (ed === "2024" && !opts.show2024) continue;

    // Player visibility for monster categories. c=1 and c=46 are both
    // monsters (the latter is alternate-name aliases that point to the same
    // bestiary page).
    if ((e.c === 1 || e.c === 46) && !opts.isGM && !opts.allowPlayerMonsters) {
      continue;
    }

    const en = e.n?.toLowerCase() ?? "";
    const cn = e.cn?.toLowerCase() ?? "";

    let s = -1;
    if (en.startsWith(q)) s = 0 + en.length / 1000;
    else if (cn && cn.startsWith(q)) s = 0.5 + cn.length / 1000;
    else if (en.includes(q)) s = 1 + en.length / 1000;
    else if (cn && cn.includes(q)) s = 1.5 + cn.length / 1000;
    else continue;

    hits.push({ entry: e, score: s });
  }

  hits.sort((a, b) => a.score - b.score);
  return hits.slice(0, MAX_RESULTS).map((h) => h.entry);
}

// --- Per-source data file cache for hover preview ---
interface DataEntry {
  ENG_name?: string;
  name?: string;
  source?: string;
  page?: number;
  entries?: any[];
  [k: string]: any;
}

const dataCache = new Map<string, DataEntry[]>();
const dataPending = new Map<string, Promise<DataEntry[]>>();

function dataCacheKey(c: number, src: string): string {
  return `${c}:${src.toLowerCase()}`;
}

async function loadCategoryData(
  entry: Entry
): Promise<DataEntry[]> {
  const cat = categoryInfo(entry.c);
  if (!cat.data) return [];

  const src = srcCode(entry.s).toLowerCase();
  const ck = dataCacheKey(entry.c, src);

  const cached = dataCache.get(ck);
  if (cached) return cached;

  const pending = dataPending.get(ck);
  if (pending) return pending;

  let url: string;
  if ("fileBySource" in cat.data) {
    url = `${KIWEE_BASE}/data/${cat.data.fileBySource(src)}`;
  } else {
    url = `${KIWEE_BASE}/data/${cat.data.file}`;
  }

  const p = (async () => {
    try {
      const res = await fetch(url, { cache: "default" });
      if (!res.ok) throw new Error(`data fetch failed: ${res.status}`);
      const json = await res.json();
      const arr = (json[cat.data!.key] ?? []) as DataEntry[];
      dataCache.set(ck, arr);
      return arr;
    } catch {
      dataCache.set(ck, []);
      return [];
    } finally {
      dataPending.delete(ck);
    }
  })();
  dataPending.set(ck, p);
  return p;
}

async function findEntryData(entry: Entry): Promise<DataEntry | null> {
  const arr = await loadCategoryData(entry);
  if (arr.length === 0) return null;
  // Match by English name + source. Source is necessary because items.json
  // has many same-named entries from different books.
  const targetSrc = srcCode(entry.s).toUpperCase();
  return (
    arr.find(
      (e) =>
        (e.ENG_name?.toLowerCase() === entry.n.toLowerCase()) &&
        (e.source?.toUpperCase() === targetSrc)
    ) ??
    arr.find((e) => e.ENG_name?.toLowerCase() === entry.n.toLowerCase()) ??
    null
  );
}

// --- Renderer ---
// 5etools `entries` is recursive. Strings can contain {@tag arg} markup;
// strip to plain readable text. Structured objects have a `type` discriminator.

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// Convert {@tag arg} markup → plain readable text. The first |-separated
// segment of arg is usually the displayable form.
function stripTags(s: string): string {
  return s.replace(/\{@(\w+)\s+([^}]+)\}/g, (_m, tag, arg) => {
    const parts = String(arg).split("|");
    // Some tags have explicit display text in segment[2] (e.g. {@spell fireball|phb|大火球}).
    if (parts.length >= 3 && parts[2]) return parts[2];
    return parts[0];
  });
}

function renderEntries(entries: any[]): string {
  return entries.map(renderEntry).join("");
}

function renderEntry(e: any): string {
  if (e == null) return "";
  if (typeof e === "string") return `<p>${escapeHtml(stripTags(e))}</p>`;
  if (typeof e !== "object") return "";

  const type = e.type ?? "entries";

  if (type === "entries" || type === "section") {
    const head = e.name ? `<h4>${escapeHtml(stripTags(e.name))}</h4>` : "";
    return head + (e.entries ? renderEntries(e.entries) : "");
  }

  if (type === "list") {
    const items = (e.items || [])
      .map((it: any) => `<li>${renderEntryInline(it)}</li>`)
      .join("");
    return `<ul>${items}</ul>`;
  }

  if (type === "table") {
    const head = (e.colLabels || [])
      .map((c: string) => `<th>${escapeHtml(stripTags(c))}</th>`)
      .join("");
    const body = (e.rows || [])
      .map(
        (row: any[]) =>
          `<tr>${row
            .map((c) => `<td>${renderEntryInline(c)}</td>`)
            .join("")}</tr>`
      )
      .join("");
    return `<table>${head ? `<thead><tr>${head}</tr></thead>` : ""}<tbody>${body}</tbody></table>`;
  }

  if (type === "inset" || type === "insetReadaloud") {
    return `<div class="inset">${e.entries ? renderEntries(e.entries) : ""}</div>`;
  }

  if (type === "quote") {
    const body = e.entries ? renderEntries(e.entries) : "";
    const by = e.by ? `<div class="quote-by">— ${escapeHtml(stripTags(e.by))}</div>` : "";
    return `<blockquote>${body}${by}</blockquote>`;
  }

  if (type === "item" || type === "itemSub") {
    const name = e.name ? `<b>${escapeHtml(stripTags(e.name))}.</b> ` : "";
    const entries = e.entries ? renderEntries(e.entries) : "";
    const single = !e.entries && e.entry ? renderEntryInline(e.entry) : "";
    return `<p>${name}${entries}${single}</p>`;
  }

  // Fallback: if it has entries, render them.
  if (e.entries) return renderEntries(e.entries);
  return "";
}

// Inline version (no <p> wrapping for strings) — for list items, table cells.
function renderEntryInline(e: any): string {
  if (e == null) return "";
  if (typeof e === "string") return escapeHtml(stripTags(e));
  if (typeof e !== "object") return "";
  if (e.type === "item") {
    const name = e.name ? `<b>${escapeHtml(stripTags(e.name))}.</b> ` : "";
    const inner = e.entries
      ? renderEntries(e.entries)
      : e.entry
      ? renderEntryInline(e.entry)
      : "";
    return name + inner;
  }
  return renderEntry(e);
}

// --- Category-specific headline chips ---
function chipsFor(entry: Entry, data: DataEntry | null): string {
  if (!data) return "";
  const c = entry.c;
  const chips: string[] = [];
  const add = (label: string, value: string) => {
    if (value) chips.push(
      `<span class="chip"><span class="chip-l">${escapeHtml(label)}</span><span class="chip-v">${escapeHtml(value)}</span></span>`
    );
  };

  if (c === 1 || c === 46) {
    // Monster
    add("CR", crStr(data.cr));
    add("AC", acStr(data.ac));
    add("HP", hpStr(data.hp));
    add("速度", speedStr(data.speed));
    add("体型", sizeStr(data.size, data.type));
  } else if (c === 2) {
    // Spell
    add("环阶", spellLevelStr(data.level));
    add("学派", schoolStr(data.school));
    add("施法", timeStr(data.time));
    add("距离", rangeStr(data.range));
    add("成分", componentsStr(data.components));
    add("持续", durationStr(data.duration));
  } else if (c === 4 || c === 56 || c === 57) {
    // Item
    add("类型", String(data.type ?? data.weaponCategory ?? data.armorCategory ?? ""));
    if (data.weight != null) add("重量", `${data.weight} 磅`);
    if (data.value != null) add("价值", `${data.value} cp`);
  } else if (c === 8) {
    // Feat
    if (data.prerequisite) add("先决", prerequisiteStr(data.prerequisite));
  } else if (c === 10) {
    // Race
    add("体型", sizeStr(data.size));
    add("速度", speedStr(data.speed));
  }
  return chips.length ? `<div class="chips">${chips.join("")}</div>` : "";
}

function crStr(cr: any): string {
  if (cr == null) return "";
  if (typeof cr === "string" || typeof cr === "number") return String(cr);
  if (typeof cr === "object" && cr.cr) return String(cr.cr);
  return "";
}
function acStr(ac: any): string {
  if (!Array.isArray(ac) || !ac.length) return "";
  const first = ac[0];
  if (typeof first === "number") return String(first);
  if (typeof first === "object") {
    const v = first.ac ?? first.value ?? "";
    const from = (first.from || []).map((s: string) => stripTags(s)).join(", ");
    return from ? `${v} (${from})` : String(v);
  }
  return "";
}
function hpStr(hp: any): string {
  if (!hp) return "";
  if (typeof hp.average === "number")
    return `${hp.average}${hp.formula ? ` (${hp.formula})` : ""}`;
  if (typeof hp.special === "string") return hp.special;
  return "";
}
function speedStr(sp: any): string {
  if (!sp) return "";
  if (typeof sp === "number") return `${sp} 尺`;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(sp)) {
    if (k === "walk") parts.unshift(`${(v as any).number ?? v} 尺`);
    else if (typeof v === "object" && v != null && "number" in (v as any))
      parts.push(`${k} ${(v as any).number} 尺`);
    else if (typeof v === "number") parts.push(`${k} ${v} 尺`);
  }
  return parts.join("，");
}
function sizeStr(size: any, type?: any): string {
  const SZ: Record<string, string> = { T: "微型", S: "小型", M: "中型", L: "大型", H: "巨型", G: "超巨" };
  let s = "";
  if (Array.isArray(size)) s = size.map((c) => SZ[c] ?? c).join("/");
  else if (typeof size === "string") s = SZ[size] ?? size;
  if (type) {
    const t = typeof type === "string" ? type : type?.type ?? "";
    if (t) s = s ? `${s} ${t}` : t;
  }
  return s;
}
function spellLevelStr(lvl: any): string {
  if (lvl == null) return "";
  if (lvl === 0) return "戏法";
  return `${lvl} 环`;
}
const SCHOOLS: Record<string, string> = {
  A: "防护", C: "塑能", D: "死灵", E: "附魔", I: "幻术",
  N: "塑能",
  T: "变化", V: "预言",
};
function schoolStr(s: any): string {
  return typeof s === "string" ? SCHOOLS[s] ?? s : "";
}
function timeStr(t: any): string {
  if (!Array.isArray(t)) return "";
  return t
    .map((x) =>
      typeof x === "object" && x != null
        ? `${x.number ?? ""} ${x.unit ?? ""}`.trim()
        : String(x)
    )
    .join("，");
}
function rangeStr(r: any): string {
  if (!r) return "";
  if (typeof r === "string") return r;
  if (r.type === "point" && r.distance) {
    const d = r.distance;
    if (d.type === "self") return "自身";
    if (d.type === "touch") return "触及";
    return `${d.amount ?? ""} ${d.type ?? ""}`.trim();
  }
  return r.type ?? "";
}
function componentsStr(c: any): string {
  if (!c) return "";
  const parts: string[] = [];
  if (c.v) parts.push("V");
  if (c.s) parts.push("S");
  if (c.m) parts.push(typeof c.m === "string" ? `M (${stripTags(c.m)})` : "M");
  return parts.join(", ");
}
function durationStr(d: any): string {
  if (!Array.isArray(d) || !d.length) return "";
  const x = d[0];
  if (typeof x === "string") return x;
  if (x.type === "instant") return "瞬发";
  if (x.type === "permanent") return "永久";
  if (x.type === "timed" && x.duration)
    return `${x.duration.amount ?? ""} ${x.duration.type ?? ""}`.trim();
  if (x.concentration) return `专注 ${x.duration?.amount ?? ""} ${x.duration?.type ?? ""}`.trim();
  return x.type ?? "";
}
function prerequisiteStr(prereq: any): string {
  if (!Array.isArray(prereq) || !prereq.length) return "";
  return prereq
    .map((p) =>
      Object.entries(p)
        .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
        .join("; ")
    )
    .join(" / ");
}

// --- DOM wiring ---
const inputEl = document.getElementById("q") as HTMLInputElement;
const clearEl = document.getElementById("clear") as HTMLButtonElement;
const wrapEl = document.getElementById("wrap") as HTMLDivElement;
const tools2014 = document.getElementById("tog2014") as HTMLButtonElement;
const tools2024 = document.getElementById("tog2024") as HTMLButtonElement;
const toolsMonsters = document.getElementById(
  "togMonsters"
) as HTMLButtonElement;
const countEl = document.getElementById("count") as HTMLDivElement;
const dropEl = document.getElementById("drop") as HTMLDivElement;
const previewEl = document.getElementById("preview") as HTMLDivElement;

// --- Filter state (per-client) ---
let show2014 = readBool(LS_2014, false);
let show2024 = readBool(LS_2024, true);
let isGM = false;
let allowPlayerMonsters = false; // synced from scene metadata
let currentHits: Entry[] = [];
let kbdActiveIdx = -1;
let pinnedEntry: Entry | null = null;
let lastHoverEntry: Entry | null = null;

function readBool(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v === "1") return true;
    if (v === "0") return false;
  } catch {}
  return def;
}
function writeBool(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? "1" : "0");
  } catch {}
}

function applyToggleVisual(btn: HTMLButtonElement, on: boolean) {
  btn.classList.toggle("on", on);
  btn.classList.toggle("off", !on);
}

function refreshToggleVisuals() {
  applyToggleVisual(tools2014, show2014);
  applyToggleVisual(tools2024, show2024);
  applyToggleVisual(toolsMonsters, allowPlayerMonsters);
  toolsMonsters.style.display = isGM ? "" : "none";
}

// --- Popover sizing ---
let resizeBusy = false;
async function setExpanded(expanded: boolean) {
  if (resizeBusy) return;
  resizeBusy = true;
  try {
    const w = expanded ? BAR_W_OPEN : BAR_W_IDLE;
    const h = expanded ? BAR_H_OPEN : BAR_H_IDLE;
    await OBR.popover.setWidth(POPOVER_ID, w);
    await OBR.popover.setHeight(POPOVER_ID, h);
  } catch {}
  resizeBusy = false;
}

// --- Render ---
function renderHint(text: string, isErr = false) {
  dropEl.innerHTML = `<div class="hint${isErr ? " err" : ""}">${escapeHtml(
    text
  )}</div>`;
}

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

function renderResults(hits: Entry[], q: string) {
  currentHits = hits;
  kbdActiveIdx = -1;
  pinnedEntry = null;

  if (hits.length === 0) {
    countEl.textContent = "0";
    renderHint("无匹配条目");
    renderPreviewIdle();
    return;
  }
  countEl.textContent = String(hits.length);

  const parts: string[] = [];
  hits.forEach((e, idx) => {
    const cat = categoryInfo(e.c);
    const display = e.cn || e.n;
    const sub = e.cn && e.n !== e.cn ? e.n : "";
    const src = srcCode(e.s).toUpperCase();
    const ed = entryEdition(e);

    parts.push(
      `<div class="row-item" data-idx="${idx}" tabindex="-1">
        <span class="cat cat-${e.c}">${escapeHtml(cat.label)}</span>
        <span class="body">
          <span class="name">${highlight(display, q)}</span>
          ${sub ? `<span class="sub">${highlight(sub, q)}</span>` : ""}
        </span>
        <span class="src ed-${ed}">${escapeHtml(src)}</span>
      </div>`
    );
  });

  dropEl.innerHTML = parts.join("");

  // Wire row events.
  dropEl.querySelectorAll<HTMLDivElement>(".row-item").forEach((row) => {
    const idx = Number(row.dataset.idx);
    row.addEventListener("mouseenter", () => onRowHover(idx));
    row.addEventListener("click", () => onRowClick(idx));
  });

  renderPreviewIdle();
}

function renderPreviewIdle() {
  previewEl.innerHTML = `<div class="prev-empty">悬停或点击词条查看详情<br><span class="prev-empty-sub">Esc 关闭 · ↑↓ 选择</span></div>`;
}

async function onRowHover(idx: number) {
  if (pinnedEntry) return; // pinned takes precedence over hover
  const entry = currentHits[idx];
  if (!entry) return;
  lastHoverEntry = entry;
  await renderPreviewFor(entry);
}

async function onRowClick(idx: number) {
  const entry = currentHits[idx];
  if (!entry) return;
  // Click pins the preview so it stays put even when the cursor moves to
  // another row. Click again on the same row → unpin.
  if (pinnedEntry && pinnedEntry.id === entry.id) {
    pinnedEntry = null;
  } else {
    pinnedEntry = entry;
  }
  // Visual: mark the pinned row.
  dropEl.querySelectorAll<HTMLDivElement>(".row-item").forEach((row) => {
    const i = Number(row.dataset.idx);
    row.classList.toggle("pinned", currentHits[i] === pinnedEntry);
  });
  await renderPreviewFor(pinnedEntry ?? entry);
}

async function renderPreviewFor(entry: Entry) {
  const cat = categoryInfo(entry.c);
  const display = entry.cn || entry.n;
  const src = srcCode(entry.s).toUpperCase();
  const page = entry.p ? ` · p.${entry.p}` : "";

  // Skeleton head — always rendered first so the user gets immediate feedback.
  previewEl.innerHTML = `
    <div class="prev-head">
      <div class="prev-title">${escapeHtml(display)}</div>
      ${entry.n && entry.n !== display ? `<div class="prev-eng">${escapeHtml(entry.n)}</div>` : ""}
      <div class="prev-meta">${escapeHtml(cat.label)} · ${escapeHtml(src)}${escapeHtml(page)}</div>
    </div>
    <div class="prev-body" id="prev-body"><div class="prev-loading">加载中…</div></div>
  `;

  const bodyEl = previewEl.querySelector("#prev-body") as HTMLDivElement;

  // No data file mapping for this category — show metadata only.
  if (!cat.data) {
    bodyEl.innerHTML = `<div class="prev-empty">该分类暂无内置详情<br><span class="prev-empty-sub">${escapeHtml(cat.label)} · 仅显示名称与来源</span></div>`;
    return;
  }

  let data: DataEntry | null = null;
  try {
    data = await findEntryData(entry);
  } catch {}
  // The entry hovered may have changed during the await.
  if (
    !pinnedEntry &&
    lastHoverEntry &&
    lastHoverEntry.id !== entry.id
  ) {
    return;
  }

  if (!data) {
    bodyEl.innerHTML = `<div class="prev-empty">未找到详情数据<br><span class="prev-empty-sub">来源 ${escapeHtml(src)} 的数据可能尚未同步</span></div>`;
    return;
  }

  const chips = chipsFor(entry, data);
  const body = data.entries ? renderEntries(data.entries) : "";
  bodyEl.innerHTML = chips + body;
}

// --- Search dispatch ---
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

async function onQueryChange(qRaw: string) {
  const q = qRaw.trim();
  wrapEl.classList.toggle("has-q", q.length > 0);

  if (!q) {
    currentHits = [];
    pinnedEntry = null;
    lastHoverEntry = null;
    dropEl.innerHTML = "";
    renderPreviewIdle();
    countEl.textContent = "";
    await setExpanded(false);
    return;
  }

  await setExpanded(true);

  if (!indexCache) renderHint("加载索引中…（首次约 1 秒）");

  let idx: IndexFile;
  try {
    idx = await loadIndex();
  } catch (e) {
    renderHint(
      "索引加载失败：" + ((e as Error).message ?? "网络错误"),
      true
    );
    return;
  }

  const currentQ = inputEl.value.trim();
  if (currentQ !== q) return;

  const hits = search(q, idx, {
    show2014,
    show2024,
    isGM,
    allowPlayerMonsters,
  });
  renderResults(hits, q);
}

function refilter() {
  // Re-run the current search with the latest filter state.
  onQueryChange(inputEl.value);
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

// --- Toggle wiring ---
tools2014.addEventListener("click", () => {
  show2014 = !show2014;
  writeBool(LS_2014, show2014);
  refreshToggleVisuals();
  refilter();
});
tools2024.addEventListener("click", () => {
  show2024 = !show2024;
  writeBool(LS_2024, show2024);
  refreshToggleVisuals();
  refilter();
});
toolsMonsters.addEventListener("click", async () => {
  if (!isGM) return;
  const next = !allowPlayerMonsters;
  try {
    await OBR.scene.setMetadata({
      [SCENE_META_ALLOW_PLAYER_MONSTERS]: next,
    });
    // The scene-metadata change listener below will sync state and refilter.
  } catch (e) {
    console.error("[5e-search] set scene meta failed", e);
  }
});

// --- Esc ladder & arrow nav (document-level so it works whether focus is
// in the input, a row, or the preview pane) ---
document.addEventListener("keydown", (e) => {
  // Always intercept Esc.
  if (e.key === "Escape") {
    e.preventDefault();
    if (pinnedEntry) {
      // Unpin & refresh preview to whatever's hovered (or idle).
      pinnedEntry = null;
      dropEl
        .querySelectorAll<HTMLDivElement>(".row-item")
        .forEach((row) => row.classList.remove("pinned"));
      if (lastHoverEntry) renderPreviewFor(lastHoverEntry);
      else renderPreviewIdle();
      inputEl.focus();
      return;
    }
    if (inputEl.value) {
      inputEl.value = "";
      onQueryChange("");
      inputEl.focus();
      return;
    }
    inputEl.blur();
    return;
  }

  // The remaining shortcuts only apply when the dropdown is showing.
  if (!wrapEl.classList.contains("has-q")) return;

  const links = Array.from(dropEl.querySelectorAll<HTMLDivElement>(".row-item"));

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
    links.forEach((el, i) =>
      el.classList.toggle("kbd-active", i === kbdActiveIdx)
    );
    const cur = links[kbdActiveIdx];
    cur?.scrollIntoView({ block: "nearest" });
    // Trigger preview as if hovered.
    onRowHover(kbdActiveIdx);
  }
});

// --- Scene metadata sync for the GM-controlled monster toggle ---
async function loadSceneToggle() {
  try {
    const meta = await OBR.scene.getMetadata();
    allowPlayerMonsters = !!meta[SCENE_META_ALLOW_PLAYER_MONSTERS];
  } catch {
    allowPlayerMonsters = false;
  }
  refreshToggleVisuals();
}

// --- Init ---
OBR.onReady(async () => {
  try {
    const role = await OBR.player.getRole();
    isGM = role === "GM";
  } catch {}
  refreshToggleVisuals();
  await loadSceneToggle();

  OBR.scene.onMetadataChange(() => {
    loadSceneToggle().then(() => {
      // If filtering would have changed for the player, re-run search.
      if (!isGM) refilter();
    });
  });

  // Pre-load the index after a short delay so the first keystroke is instant.
  setTimeout(() => {
    loadIndex().catch(() => {});
  }, 250);
});
