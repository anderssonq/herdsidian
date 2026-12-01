// The test kit of the tabs-onboarding tests: store keys, a mounted palette on its Settings tab, the release
// window, the toolbar with its start gate, and a sample CHANGELOG. Import it before any mod: sidebar-kit sets the
// stubs. Product modules of this feature load lazily inside the helpers, so the kit imports with none of them.
import "./onboarding-pre.js";
import { state, fakeCx, findById, walk, settle, cxWithSleep, mountNotes, STORE, LAYOUT_STORE, TABS, handler, press, release } from "./sidebar-kit.js";

export { state, fakeCx, findById, walk, settle, cxWithSleep, mountNotes, STORE, LAYOUT_STORE, TABS, handler, press, release };

export const HIDDEN = "herdsidian.sidebar-hidden";
export const RELEASE = "herdsidian.release";
export const SETTINGS = "herdsidian.settings";
export const FIVE = ["notes", "files", "changes", "git", "browser"];

const HOME = "/herdr-home";
const CHANGELOG_PATH = `${HOME}/mods/herdsidian/CHANGELOG.md`;
const stubs = globalThis.__herdsidianStubs;

// What the palette reads from herdr: no themes and the settings. theme, keys and appHome are forwarders that
// onboarding-pre.js installs before the mods load (appHome() is /herdr-home), so they are not set here.
function stubHerdr() {
  stubs.herdr.themes = () => [];
  stubs.herdr.settings = () => ({ zoom: 1, theme: "hs_carbon", dark: true });
}

// Empties what a mount records; the stores stay as the caller set them unless `shared` is given.
function resetRecords() {
  state.runs = []; state.toasts = []; state.closed = []; state.overlays = []; state.commands = [];
}

// A Palette on its Settings tab, with appHome() = /herdr-home and a readable Herdr settings.json.
export async function mountPalette() {
  stubHerdr();
  state.shared = {}; state.files = { [`${HOME}/settings.json`]: "{}" };
  resetRecords();
  state.props = { overlay: "o1" };
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };
  const { Palette } = await import("../../mods/herdsidian/palette-main.js");
  const cx = fakeCx();
  const view = new Palette(cx);
  await settle();
  view.on.tab("settings", cx);
  return { view, cx, tree: () => view.render(cx) };
}

export const text = (node) => (typeof node === "string" ? node : node && typeof node === "object" && "kids" in node ? node.kids.map(text).join("") : "");
export const row = (tree, id) => findById(tree, `row-setting:${id}`);
export const click = (tree, id, cx) => row(tree, id).onClick(null, cx);
export const rowIds = (tree) => walk(tree).map((n) => n.nodeId).filter((id) => id?.startsWith("row-setting:")).map((id) => id.slice("row-setting:".length));
export const titles = (tree) => walk(tree).filter((n) => n.nodeId === "section-settings").map((n) => text(n.kids[0]));

// The release window: props.release is the page spec; `changelog` (text) is the file the notes page reads.
export async function mountRelease(release, { changelog } = {}) {
  stubHerdr();
  state.files = changelog === undefined ? {} : { [CHANGELOG_PATH]: changelog };
  resetRecords();
  state.props = { overlay: "o1", release };
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };
  const { default: Notes } = await import("../../mods/herdsidian/main.js");
  const view = new Notes(), cx = cxWithSleep();
  view.init({}, cx);
  await settle();
  return { view, cx, tree: view.render(cx) };
}

// herdsidian-tabs with its stores and layout set (default layout: a root with the herdsidian block), one render, settled.
export async function startToolbar({ shared = {}, layout } = {}) {
  state.shared = { ...shared };
  resetRecords();
  state.props = {};
  state.layout = layout ?? { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };
  const { default: Tabs } = await import("../../mods/herdsidian-tabs/main.js");
  const view = new Tabs(), cx = cxWithSleep();
  view.init({}, cx);
  const tree = view.render(cx);
  await settle();
  return { view, cx, tree };
}

// Five versions in Herdr's format: one New, one Fixed, an unsectioned bullet, a media line, one malformed section.
export const CHANGELOG_SAMPLE = `# Changelog

## 1.4.0

### New
- **Hide the tabs you do not use.** Turn tabs off in the palette.
- A tour of the sidebar on first start.

### Fixed
- The rail keeps its width after a restart.
- Long diff lines wrap
  inside the pane.

## 1.3.0 - 2026-11-20

### New
- **A Git tab.** History, branches and a confirm card.

![A screenshot of the Git tab](media/git.png)

## Known issues
- This section is malformed and skipped.

## v1.2.0

- A bullet that has no section.

### Fixed
- Notes keep their cursor.

## 1.1.0

### New
- **Split the sidebar.** Right-click a tab.

## 1.0.0

### New
- **The first release.** Notes, Files and Changes.
`;
