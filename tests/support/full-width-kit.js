// The test kit of the full-width tests: a layout fixture (left sidebar, work column, Notes block and the floating
// router copy), a simulator that applies the layout commands a test recorded, mounts of the sidebar, the router
// and the toolbar copies and the palette, and the pointer helpers of the snap and the handle.
// It imports onboarding-kit first (onboarding-pre.js wraps herdr.theme, keys and appHome before the mods load), so
// it stubs nothing itself. Product modules load lazily inside the mounts.
import { state, settle, cxWithSleep, handler, mountPalette } from "./onboarding-kit.js";

export * from "./onboarding-kit.js";

export const FULL = "herdsidian.sidebar-full";

const BLOCK = "herdsidian";
const clone = (value) => structuredClone(value);

// A root row with the three columns and the floating router copy. A node never hidden has no `hidden` key (P3).
// size replaces the block's { px: width } (for example { weight: 1 }); left and work say whether each column is shown.
export function fullLayout({ width = 500, size, left = true, work = true, hidden = false, max = 10000, lights = [16, 19] } = {}) {
  const flag = (shown) => (shown ? {} : { hidden: true });
  const tree = {
    id: "root",
    type: "row",
    children: [
      { id: "sidebar", type: "column", children: [{ id: "brand", type: "block" }], size: { px: 248 }, min: 44, max: 480, ...flag(left) },
      {
        id: "work",
        type: "column",
        children: [
          { id: "tabs", type: "block", content: { mod: "herdsidian-tabs" }, size: { px: 52 } },
          { id: "work-body", type: "row", children: [{ id: "main", type: "block" }] },
          { id: "status", type: "block", content: { mod: "herdsidian-status" }, size: { px: 28 } },
        ],
        ...flag(work),
      },
      { id: BLOCK, type: "block", content: { mod: "herdsidian" }, size: size ?? { px: width }, min: 44, max, ...flag(!hidden) },
    ],
    divider: { width: 1 },
    titlebar: "none",
    floating: [{ id: "herdsidian-router", content: { mod: "herdsidian-tabs", props: { router: true } }, edge: "top", align: "start" }],
  };
  if (lights) tree.traffic_lights = [...lights];
  return tree;
}

function nodeOf(tree, id) {
  const hit = (node) => {
    if (!node || typeof node !== "object") return null;
    if (node.id === id) return node;
    for (const child of node.children ?? []) { const found = hit(child); if (found) return found; }
    return null;
  };
  return hit(tree);
}

// A new tree after the layout commands of `runs` ([name, args], as state.runs records them). hide, show, toggle and
// resize act; other commands are ignored. A shown node loses its `hidden` key, so on then off returns the start.
export function apply(tree, runs = []) {
  const next = clone(tree);
  for (const [name, args] of runs) {
    const node = args && nodeOf(next, args.id);
    if (!node) continue;
    if (name === "layout.hide") node.hidden = true;
    else if (name === "layout.show") delete node.hidden;
    else if (name === "layout.toggle") { if (node.hidden) delete node.hidden; else node.hidden = true; }
    else if (name === "layout.resize") {
      if (typeof args.px === "number") node.size = { px: args.px };
      else if (typeof args.weight === "number") node.size = { weight: args.weight };
    }
  }
  return next;
}

// state.viewport as the sidebar reads it (window.viewport_size()); null clears it.
export function setViewport(width) {
  state.viewport = width === null ? null : { width, height: 900 };
}

// A mount whose `tree()` renders and keeps the last tree in `last`. Stores the caller set are kept unless `shared` is given.
function mounted(view, cx) {
  const out = { view, cx, last: null, tree: () => (out.last = view.render(cx)) };
  return out;
}

function prepare({ layout, shared, commands, props }) {
  if (shared !== undefined) state.shared = { ...shared };
  state.runs = []; state.toasts = []; state.closed = []; state.overlays = []; state.commands = commands ? [...commands] : [];
  state.props = props;
  state.layout = layout ?? fullLayout();
}

// The Notes pane with that layout and those stores, cxWithSleep(); no render yet beyond init.
export async function mountSidebar({ layout, shared, commands } = {}) {
  prepare({ layout, shared, commands, props: {} });
  if (localStorage.getItem("vault") === null) localStorage.setItem("vault", "/vault/my notes");
  const { default: Notes } = await import("../../mods/herdsidian/main.js");
  const view = new Notes(), cx = cxWithSleep();
  view.init({}, cx);
  await settle();
  return mounted(view, cx);
}

async function mountTabsCopy({ layout, shared, commands }, props) {
  prepare({ layout, shared, commands, props });
  const { default: Tabs } = await import("../../mods/herdsidian-tabs/main.js");
  const view = new Tabs(), cx = cxWithSleep();
  view.init({}, cx);
  await settle();
  return mounted(view, cx);
}

// herdsidian-tabs as the floating router copy (props.router) and as the toolbar copy.
export const mountRouter = (options = {}) => mountTabsCopy(options, { router: true });
export const mountToolbar = (options = {}) => mountTabsCopy(options, {});

// The Settings tab of the palette with that layout (and those stores, when given).
export async function mountPaletteOn(layout, shared) {
  const palette = await mountPalette();
  state.layout = layout;
  if (shared !== undefined) state.shared = { ...shared };
  state.runs = [];
  palette.view.on.tab("settings", palette.cx);
  return palette;
}

// One drag step of Herdr's own edge drag: a pointer move with the left button held (Herdr's drag holds it, probe Q1),
// then the block's px in state.layout, then one render. Returns that tree.
export function dragTo(mount, px) {
  moveTo(mount, (state.viewport?.width ?? 1920) - px, "left");
  state.layout = apply(state.layout, [["layout.resize", { id: BLOCK, px }]]);
  return mount.tree();
}

const root = (mount) => mount.last ?? mount.tree();

// The release of the left button anywhere in the window, through the root's on_window_mouse_up handler.
export function releaseAt(mount, x) {
  return handler(root(mount), "on_window_mouse_up", "left")?.({ position: { x, y: 400 } }, mount.cx);
}

// A move of the pointer through the root's on_window_mouse_move handler.
export function moveTo(mount, x, button = "left") {
  return handler(root(mount), "on_window_mouse_move")?.({ position: { x, y: 400 }, pressed_button: button }, mount.cx);
}
