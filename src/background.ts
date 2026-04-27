import OBR from "@owlbear-rodeo/sdk";

// Always-visible floating search bar at the top-right of the OBR viewport,
// just to the LEFT of the OBR tool icons. Idle = 280×40 (only blocks a tiny
// strip of mouse events); when the user types, the iframe asks OBR to grow
// the popover to 280×440 (handled inside the search-bar iframe via
// OBR.popover.setHeight).

const POPOVER_ID = "com.5e-search/bar";
const BAR_URL = "https://obr.dnd.center/5e-search/search-bar.html";

const BAR_W = 280;
const BAR_H = 40; // idle height; iframe resizes itself when expanded

// Leave room to the right for OBR's built-in tool icons + extension actions.
// 200 fits a few extension icons; if the user has many extensions the bar
// will visually be a bit further left than they expect, but never overlap
// since OBR's icon row anchors to the corner and we measure from there too.
const RIGHT_OFFSET = 200;
const TOP_OFFSET = 12;

async function openBar() {
  try {
    const vw = await OBR.viewport.getWidth();
    await OBR.popover.open({
      id: POPOVER_ID,
      url: BAR_URL,
      width: BAR_W,
      height: BAR_H,
      anchorReference: "POSITION",
      // Anchor at (vw - RIGHT_OFFSET, TOP_OFFSET) with origin RIGHT/TOP so
      // the bar's top-right corner sits there and it grows DOWNWARD when
      // expanded (input row stays put, dropdown opens below).
      anchorPosition: { left: vw - RIGHT_OFFSET, top: TOP_OFFSET },
      anchorOrigin: { horizontal: "RIGHT", vertical: "TOP" },
      transformOrigin: { horizontal: "RIGHT", vertical: "TOP" },
      hidePaper: true,
      // Stays open even if the user clicks on the map; the bar shrinks
      // back to 40 high via internal logic when the query is cleared.
      disableClickAway: true,
    });
  } catch (e) {
    console.error("[5e-search] openBar failed", e);
  }
}

async function closeBar() {
  try { await OBR.popover.close(POPOVER_ID); } catch {}
}

OBR.onReady(async () => {
  const showIfReady = async () => {
    try {
      if (await OBR.scene.isReady()) await openBar();
      else await closeBar();
    } catch {}
  };
  await showIfReady();
  OBR.scene.onReadyChange(async (ready) => {
    if (ready) await openBar();
    else await closeBar();
  });
});
