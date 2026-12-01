// The right sidebar with hidden tabs (AC5, AC7, AC8, AC9, AC12, AC13): the tab control and the rail, the split, the
// reorder, the key router, the in-app paths that select a tab, and the rules that read shownTabs.
// Written from the spec and the plan's contracts and today's public element ids. The real Notes view and the real
// herdsidian-tabs run over the stores; a tab is hidden by `herdsidian.sidebar-hidden`. Middle values first: Files or
// Changes hidden, and a stored order that is not canonical.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
// git-kit first: it sets the Git and Changes stubs; the onboarding kit then adds the sidebar ones.
import { reset, fakeRepo, fakeOps, commitsOf, world } from "./support/git-kit.js";
import { fakeFiles, fakeGit, mount as mountChanges } from "./support/changes-kit.js";
import {
  state, fakeCx, findById, walk, settle, cxWithSleep, handler, press, release, HIDDEN, STORE, LAYOUT_STORE, TABS,
  mountPalette, click as clickRow,
} from "./support/onboarding-kit.js";
import { during } from "./support/live-cx.js";

// Product modules load after the kits, which set the stubs they import.
const { ACTION_KEY } = await import("../mods/herdsidian/actions.js");
const { pillSlot, tabsWidth } = await import("../mods/herdsidian/sidebar-view.js");
const { default: Notes } = await import("../mods/herdsidian/main.js");
const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
const { FilesTab } = await import("../mods/herdsidian/files-view.js");

// onboarding-kit (through sidebar-kit) replaced the spaces stub; the Git and Changes tabs read the focused space.
globalThis.__herdsidianStubs.herdr.spaces = () => world.spaces;

const ORDER = ["notes", "changes", "files", "git"];
const FILES_OVER_CHANGES = { top: "files", below: "changes" };
// A custom order and a stored divider, so a write that drops a field shows.
const STORED = { order: ORDER, split: FILES_OVER_CHANGES, splitTop: 240 };
const ALL_BUT = (id) => TABS.filter((t) => t !== id);

const seg = (tree, id) => findById(tree, `sidebar-tab-${id}`);
const segIds = (tree) => walk(tree).map((n) => n.nodeId).filter((id) => TABS.some((t) => id === `sidebar-tab-${t}`)).map((id) => id.slice("sidebar-tab-".length));
const railIds = (tree) => walk(tree).map((n) => n.nodeId).filter((id) => TABS.some((t) => id === `sidebar-rail-${t}`)).map((id) => id.slice("sidebar-rail-".length));
const styleOf = (node, name) => node?.calls.findLast(([n]) => n === name)?.[1][0];
const px = (v) => (typeof v === "number" ? v : Number.parseFloat(String(v)));
const layoutStore = () => state.shared[LAYOUT_STORE];
const storedOrder = () => state.shared[LAYOUT_STORE]?.order;
const exists = (tree, id) => walk(tree).some((n) => n.nodeId === id);
// A short failure message: a whole tree in the diff of a failed equal is unreadable.
const absent = (tree, id, why = `${id} is not drawn`) => assert.ok(!exists(tree, id), why);
const at = (x, y = 10) => ({ position: { x, y }, local_position: { x, y } });
const SIZING = ["w", "min_w", "max_w", "flex_1", "flex_none", "flex_auto", "flex_grow", "flex_shrink", "flex_basis", "size"];

// What the stubs answer by default; a test replaces what it needs.
beforeEach(() => {
  reset();
  state.runs = []; state.toasts = []; state.commands = []; state.overlays = []; state.closed = []; state.props = {};
  state.viewport = null;
  localStorage.removeItem("vault");
});

// The Notes pane as main.js builds it, with every store set BEFORE init (mountNotes of the kit clears them after).
// load: also read the vault, as the note tests do. sleep: a short real sleep, for the watch and the Git tab.
async function mount({ width = 380, tab, layout, hidden, vault = "/vault/my notes", load = false, sleep = false } = {}) {
  state.shared = {}; state.runs = []; state.toasts = []; state.commands = []; state.overlays = []; state.closed = [];
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: width } }] };
  localStorage.setItem("vault", vault);
  if (tab !== undefined) state.shared[STORE] = { tab };
  if (layout !== undefined) state.shared[LAYOUT_STORE] = layout;
  if (hidden !== undefined) state.shared[HIDDEN] = hidden;
  const view = new Notes(), cx = fakeCx();
  if (sleep) cx.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 50)));
  view.init({}, cx);
  if (load) view.load(cx);
  await settle();
  return { view, cx, tree: view.render(cx) };
}

// Renders with a cx whose sleep resolves, then lets the deferred task run (the sidebar's own store repair).
async function renderAndSettle(view) {
  view.render(cxWithSleep());
  await settle();
}

// A key or a ⌘K row: herdsidian-tabs runs the command `<tab>` and routes it. `bar` is the herdsidian block.
async function runTabsCommand(name, { hiddenBar = false } = {}) {
  state.layout = { id: "root", children: [{ id: "herdsidian", hidden: hiddenBar, size: { px: 380 } }] };
  state.commands = [name];
  state.runs = [];
  const view = new Tabs();
  view.init({}, fakeCx());
  await settle();
}

// The popup copy of the herdsidian mod for the tab menu, as Herdr opens it.
function mountMenu(sidebarMenu) {
  state.props = { overlay: "menu-1", sidebarMenu };
  const view = new Notes(), cx = fakeCx();
  view.init({}, cx);
  const tree = view.render(cx);
  state.props = {};
  return { view, cx, tree };
}

// A wait that lets started tasks end, at most 60 short steps.
async function until(check, what) {
  for (let i = 0; i < 60; i++) {
    const value = await check();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

// ---- AC5: the tab control and the rail ----

test("AC5 the control draws a segment only for the enabled tabs: Changes hidden, canonical order", async () => {
  const { tree } = await mount({ tab: "notes", hidden: ["changes"] });
  assert.deepEqual(segIds(tree), ["notes", "files", "git"]);
  absent(tree, "sidebar-tab-changes");
});

test("AC5 the segments keep the stored order: Files hidden, order git, notes, changes, files", async () => {
  const { tree } = await mount({ tab: "notes", layout: { order: ["git", "notes", "changes", "files"] }, hidden: ["files"] });
  assert.deepEqual(segIds(tree), ["git", "notes", "changes"]);
});

test("AC5 the rail draws an icon only for the enabled tabs, in the stored order: Files hidden", async () => {
  const { tree } = await mount({ width: 44, tab: "notes", layout: { order: ["git", "notes", "changes", "files"] }, hidden: ["files"] });
  assert.deepEqual(railIds(tree), ["git", "notes", "changes"]);
  absent(tree, "sidebar-rail-files");
});

test("AC5 the rail: Changes hidden, canonical order", async () => {
  const { tree } = await mount({ width: 44, tab: "notes", hidden: ["changes"] });
  assert.deepEqual(railIds(tree), ["notes", "files", "git"]);
});

test("AC5 with 3 enabled tabs the pill sits at pillSlot(index 1 of 3, 3, width) and the segments are equal", async () => {
  const { tree } = await mount({ tab: "notes", layout: { order: ["git", "notes", "changes", "files"] }, hidden: ["files"] });
  assert.deepEqual(segIds(tree), ["git", "notes", "changes"]);
  const slot = pillSlot(1, 3, tabsWidth(380));
  const pill = findById(tree, "sidebar-tabs-pill");
  assert.ok(pill, "the pill is drawn");
  assert.equal(px(styleOf(pill, "left")), px(slot.left));
  assert.equal(px(styleOf(pill, "w")), px(slot.width));
  const sizing = (id) => seg(tree, id).calls.filter(([n]) => SIZING.includes(n));
  assert.deepEqual(sizing("notes"), sizing("git"), "notes and git are sized alike");
  assert.deepEqual(sizing("changes"), sizing("git"), "changes and git are sized alike");
});

test("AC5 with one enabled tab, one segment fills the control and the pill is its slot", async () => {
  const { tree } = await mount({ tab: "git", hidden: ["notes", "files", "changes"] });
  assert.deepEqual(segIds(tree), ["git"]);
  const slot = pillSlot(0, 1, tabsWidth(380));
  const pill = findById(tree, "sidebar-tabs-pill");
  assert.ok(pill, "the pill is drawn");
  assert.equal(px(styleOf(pill, "left")), px(slot.left));
  assert.equal(px(styleOf(pill, "w")), px(slot.width));
});

// ---- AC7: the split ----

test("AC7 a split whose bottom tab is hidden is not drawn, and the sidebar writes split null with order and divider kept", async () => {
  const { view, tree } = await mount({ tab: "files", layout: STORED, hidden: ["changes"] });
  absent(tree, "sidebar-split");
  absent(tree, "sidebar-below");
  absent(tree, "tab-changes", "the hidden tab's body is not drawn");
  assert.ok(findById(tree, "tab-files"), "control: the top tab is drawn");
  await renderAndSettle(view);
  assert.deepEqual(layoutStore(), { ...STORED, split: null });
});

test("AC7 a split whose top tab is hidden is not drawn, and the sidebar writes split null", async () => {
  const { view, tree } = await mount({ tab: "files", layout: STORED, hidden: ["files"] });
  absent(tree, "sidebar-split");
  absent(tree, "tab-files", "the hidden tab's body is not drawn");
  absent(tree, "tab-changes", "the pair is no pair: the old bottom is not drawn either");
  await renderAndSettle(view);
  assert.equal(layoutStore().split, null);
  assert.deepEqual(layoutStore().order, ORDER);
  assert.equal(layoutStore().splitTop, 240);
});

test("AC7 a split whose two tabs are enabled stays when another tab is hidden", async () => {
  const { view, tree } = await mount({ tab: "files", layout: STORED, hidden: ["git"] });
  assert.ok(findById(tree, "sidebar-split"), "the split is drawn");
  assert.deepEqual(segIds(tree), ["notes", "changes", "files"]);
  await renderAndSettle(view);
  assert.deepEqual(layoutStore(), STORED, "nothing to repair");
});

test("AC7 with one enabled tab a right-click offers nothing", async () => {
  const { cx, tree } = await mount({ tab: "git", hidden: ["notes", "files", "changes"] });
  assert.deepEqual(segIds(tree), ["git"], "control: only the enabled tab has a segment");
  handler(seg(tree, "git"), "on_mouse_down", "right")?.({ position: { x: 995, y: 695 } }, cx);
  assert.deepEqual(state.overlays, []);
});

test("AC7 a hidden tab has no segment to right-click; the others offer Open below with their own id", async () => {
  state.viewport = { width: 1000, height: 700 };
  const { cx, tree } = await mount({ tab: "files", hidden: ["changes"] });
  absent(tree, "sidebar-tab-changes");
  handler(seg(tree, "git"), "on_mouse_down", "right")?.({ position: { x: 600, y: 100 } }, cx);
  assert.deepEqual(state.overlays.map((o) => o.spec.props), [{ sidebarMenu: { tab: "git", op: "open-below" } }]);
});

test("AC7 a stale Open below for a hidden tab writes no split", async () => {
  await mount({ tab: "files", layout: { order: ORDER }, hidden: ["changes"] });
  const menu = mountMenu({ tab: "changes", op: "open-below" });
  findById(menu.tree, "sidebar-menu-open-below")?.onClick({}, menu.cx);
  assert.deepEqual(layoutStore(), { order: ORDER });
});

// ---- AC8: order ----

test("AC8 a drag among the enabled tabs moves them and the hidden tab keeps its place", async () => {
  const m = await mount({ tab: "notes", layout: { order: TABS }, hidden: ["files"] });
  assert.deepEqual(segIds(m.tree), ["notes", "changes", "git"]);
  // Git (slot 3 of 3) dropped on Changes (slot 2 of 3): the full stored order is moved, Files stays second.
  press(seg(m.tree, "git"), at(270), m.cx);
  handler(seg(m.tree, "changes"), "on_mouse_move")?.(at(162), m.cx);
  release(seg(m.tree, "changes"), at(162), m.cx);
  assert.deepEqual(storedOrder(), ["notes", "files", "git", "changes"]);
  assert.deepEqual(segIds(m.view.render(m.cx)), ["notes", "git", "changes"]);
  assert.deepEqual(state.shared[HIDDEN], ["files"], "the hidden list is not touched by a drag");
});

test("AC8 showing the hidden tab again puts it at its stored place, not at the end", async () => {
  const m = await mount({ tab: "notes", layout: { order: TABS }, hidden: ["files"] });
  assert.deepEqual(segIds(m.tree), ["notes", "changes", "git"], "control: Files is hidden before the drag");
  press(seg(m.tree, "git"), at(270), m.cx);
  handler(seg(m.tree, "changes"), "on_mouse_move")?.(at(162), m.cx);
  release(seg(m.tree, "changes"), at(162), m.cx);
  assert.deepEqual(storedOrder(), ["notes", "files", "git", "changes"], "control: the drag happened");
  state.shared[HIDDEN] = [];
  assert.deepEqual(segIds(m.view.render(m.cx)), ["notes", "files", "git", "changes"]);
});

test("AC8 a drag across the hidden tab keeps every tab once and the enabled ones in the dragged order", async () => {
  const m = await mount({ tab: "notes", layout: { order: TABS }, hidden: ["files"] });
  // Notes (slot 1 of 3) dropped on Changes (slot 2 of 3).
  press(seg(m.tree, "notes"), at(54), m.cx);
  handler(seg(m.tree, "changes"), "on_mouse_move")?.(at(162), m.cx);
  release(seg(m.tree, "changes"), at(162), m.cx);
  assert.deepEqual([...storedOrder()].sort(), [...TABS].sort(), "a permutation: the hidden tab is still in the order");
  assert.deepEqual(segIds(m.view.render(m.cx)), ["changes", "notes", "git"]);
  state.shared[HIDDEN] = [];
  assert.equal(segIds(m.view.render(m.cx)).length, 4, "showing it again draws all four");
});

// ---- AC9: keys and commands (herdsidian-tabs) ----

for (const id of TABS) {
  test(`AC9 the command of the hidden tab ${id} writes no { tab } and runs nothing, with the sidebar shown`, async () => {
    state.shared = { [HIDDEN]: [id], [STORE]: { tab: ALL_BUT(id)[0] } };
    await runTabsCommand(id);
    assert.deepEqual(state.shared[STORE], { tab: ALL_BUT(id)[0] });
    assert.deepEqual(state.runs, []);
  });

  test(`AC9 the command of the hidden tab ${id} does not show a hidden sidebar`, async () => {
    state.shared = { [HIDDEN]: [id], [STORE]: { tab: ALL_BUT(id)[0] } };
    await runTabsCommand(id, { hiddenBar: true });
    assert.deepEqual(state.shared[STORE], { tab: ALL_BUT(id)[0] });
    assert.deepEqual(state.runs, []);
  });
}

test("AC9 the command of an enabled tab works as today: it switches a sidebar shown on another tab", async () => {
  state.shared = { [HIDDEN]: ["files"], [STORE]: { tab: "notes" } };
  await runTabsCommand("git");
  assert.deepEqual(state.shared[STORE], { tab: "git" });
  assert.deepEqual(state.runs, []);
});

test("AC9 the command of an enabled tab works as today: it shows a hidden sidebar", async () => {
  state.shared = { [HIDDEN]: ["files"], [STORE]: { tab: "notes" } };
  await runTabsCommand("changes", { hiddenBar: true });
  assert.deepEqual(state.shared[STORE], { tab: "changes" });
  assert.deepEqual(state.runs, [["layout.show", { id: "herdsidian" }]]);
});

test("AC9 the command of the tab already drawn hides the sidebar", async () => {
  state.shared = { [HIDDEN]: ["files"], [STORE]: { tab: "git" } };
  await runTabsCommand("git");
  assert.deepEqual(state.runs, [["layout.hide", { id: "herdsidian" }]]);
});

test("AC9 the stored tab is hidden: the drawn tab is the first enabled of the stored order and its command hides the sidebar", async () => {
  state.shared = { [HIDDEN]: ["files"], [STORE]: { tab: "files" }, [LAYOUT_STORE]: { order: ["git", "notes", "changes", "files"] } };
  await runTabsCommand("git");
  assert.deepEqual(state.runs, [["layout.hide", { id: "herdsidian" }]]);
  assert.notEqual(state.shared[STORE]?.tab, "files", "a hidden tab is never written");
});

test("AC9 the stored tab is hidden: the command of another enabled tab only switches", async () => {
  state.shared = { [HIDDEN]: ["files"], [STORE]: { tab: "files" }, [LAYOUT_STORE]: { order: ["git", "notes", "changes", "files"] } };
  await runTabsCommand("notes");
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.shared[STORE], { tab: "notes" });
});

// ---- AC12: in-app paths that select a tab (real host) ----

const REPO = "/work/repo";
const patch = (path, ...body) => [`diff --git a/${path} b/${path}`, "index 1111111..2222222 100644", `--- a/${path}`, `+++ b/${path}`, ...body, ""].join("\n");
const B_PATCH = patch("b.txt", "@@ -1,3 +1,2 @@", " one", "-two", "-three", "+TWO");

// The real sidebar on `tab` over a fake repo with one changed file; the hidden list is set before init.
async function changesWorld({ tab, hidden }) {
  fakeOps();
  fakeRepo({ root: REPO, changed: [{ path: "b.txt", add: 1, del: 2 }], patches: { "b.txt": B_PATCH } });
  Object.assign(world, { panes: [{ pane: "p1", cwd: REPO }], focused: { pane: "p1" } });
  const m = await mount({ tab, hidden, sleep: true });
  return m;
}

test("AC12 with Files hidden the diff's Open in Files does nothing: no { tab } write", async () => {
  const m = await changesWorld({ tab: "changes", hidden: ["files"] });
  const list = await until(() => { const t = m.view.render(m.cx); return findById(t, "change-b.txt") && t; }, "the changed file row");
  findById(list, "change-b.txt").onClick(null, m.cx);
  const diff = await until(() => { const t = m.view.render(m.cx); return findById(t, "diff-view") && t; }, "the diff view");
  const open = findById(diff, "diff-open-files");
  if (open) open.onClick(null, m.cx);
  await settle();
  assert.deepEqual(state.shared[STORE], { tab: "changes" });
  absent(m.view.render(m.cx), "tab-files", "Files is not drawn");
});

test("AC12 control: with nothing hidden the diff's Open in Files selects Files", async () => {
  const m = await changesWorld({ tab: "changes", hidden: [] });
  const list = await until(() => { const t = m.view.render(m.cx); return findById(t, "change-b.txt") && t; }, "the changed file row");
  findById(list, "change-b.txt").onClick(null, m.cx);
  const diff = await until(() => { const t = m.view.render(m.cx); return findById(t, "diff-open-files") && t; }, "the Open in Files button");
  diff && findById(diff, "diff-open-files").onClick(null, m.cx);
  assert.deepEqual(state.shared[STORE], { tab: "files" });
});

// The Git rows of the real sidebar: the list and its item-click handler.
const gitList = (tree) => walk(tree).find((n) => n.kind === "vlist" && (n.arg.id === "git-rows" || n.nodeId === "git-rows"));
const rowKeys = (tree) => { const l = gitList(tree); return l ? Array.from({ length: l.arg.count }, (_, i) => l.arg.key(i)) : []; };
const COMMITS = commitsOf(`
  c3 <- c2 | third | Ann Lee <ann@example.com>
  c2 <- c1 | second | Ann Lee <ann@example.com>
  c1 <- | first | Ann Lee <ann@example.com>
`);

async function gitWorld({ hidden, over = {} }) {
  fakeOps();
  Object.assign(world, { panes: [{ pane: "p1", cwd: REPO }], focused: { pane: "p1" } });
  const repo = fakeRepo({ root: REPO, commits: COMMITS, remotes: ["origin"], changed: 3, upstream: { remote: "origin", ref: "refs/heads/main", short: "origin/main" }, ahead: 2, behind: 0, ...over });
  const m = await mount({ tab: "git", hidden, sleep: true });
  return { repo, ...m };
}

test("AC12 with Changes hidden a click on the Git uncommitted row writes no { tab }", async () => {
  const m = await gitWorld({ hidden: ["changes"] });
  const tree = await until(() => { const t = m.view.render(m.cx); return rowKeys(t)[0] === "wip" && t; }, "the uncommitted row");
  handler(gitList(tree), "on_item_click")("wip", m.cx);
  await settle();
  assert.deepEqual(state.shared[STORE], { tab: "git" });
});

test("AC12 control: with nothing hidden the Git uncommitted row selects Changes", async () => {
  const m = await gitWorld({ hidden: [] });
  const tree = await until(() => { const t = m.view.render(m.cx); return rowKeys(t)[0] === "wip" && t; }, "the uncommitted row");
  handler(gitList(tree), "on_item_click")("wip", m.cx);
  assert.deepEqual(state.shared[STORE], { tab: "changes" });
});

// The link command (⌘L) with no note open asks Notes for its picker; the view says so with `picking`.
async function linkCommand(hidden) {
  state.shared = { [STORE]: { tab: "files" }, ...(hidden ? { [HIDDEN]: hidden } : {}) };
  state.layout = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };
  localStorage.setItem("vault", "/vault/my notes");
  state.commands = ["link"];
  const view = new Notes();
  view.init({}, fakeCx());
  await settle();
  return view;
}

test("AC12 with Notes hidden the link command opens no picker and writes no { tab }", async () => {
  const view = await linkCommand(["notes"]);
  assert.equal(view.picking, false, "no picker is open");
  assert.deepEqual(state.shared[STORE], { tab: "files" });
});

test("AC12 control: with nothing hidden the link command opens the picker", async () => {
  const view = await linkCommand(null);
  assert.equal(view.picking, true);
});

// The tree menu posts a New note request; Notes reads it on its next render, as note-name.test does.
async function postNewNote(view, cx, vault) {
  state.shared[ACTION_KEY] = { id: "r1", at: Date.now(), vault, op: "new-note", path: "", kind: "root" };
  view.render(cx);
  await settle();
}

test("AC12 with Notes hidden New note writes no { tab } and opens no name prompt", async () => {
  const m = await mount({ tab: "files", hidden: ["notes"], vault: "/vault", load: true, sleep: true });
  await postNewNote(m.view, m.cx, "/vault");
  assert.deepEqual(state.shared[STORE], { tab: "files" });
  assert.ok(!m.view.actions?.naming, "no prompt is open");
  absent(m.view.render(m.cx), "notes-new-name");
});

test("AC12 control: with nothing hidden New note selects Notes and opens the name prompt", async () => {
  const m = await mount({ tab: "files", hidden: [], vault: "/vault", load: true, sleep: true });
  await postNewNote(m.view, m.cx, "/vault");
  assert.deepEqual(state.shared[STORE], { tab: "notes" });
  assert.ok(m.view.actions?.naming, "the prompt is open");
});

test("AC12 with Notes hidden the rail has no Notes search and no New note button", async () => {
  const wide = await mount({ width: 44, tab: "files", hidden: [] });
  assert.ok(findById(wide.tree, "notes-search-rail") && findById(wide.tree, "notes-new-rail"), "control: both buttons exist");
  const { tree } = await mount({ width: 44, tab: "files", hidden: ["notes"] });
  absent(tree, "notes-search-rail");
  absent(tree, "notes-new-rail");
  assert.deepEqual(railIds(tree), ["files", "changes", "git"]);
});

// ---- AC13: hidden counts as not shown ----

const ready = (m) => until(() => { const t = m.view.render(m.cx); return findById(t, "git-actions") && (findById(t, "git-graph") || findById(t, "git-message")) && t; }, "the Git tab with its actions");

test("AC13 hiding Git while its confirm card is open closes the card and no git command runs (the stored tab still names Git)", async () => {
  const m = await gitWorld({ hidden: [] });
  const tree = await ready(m);
  findById(tree, "git-act-pull").onClick(null, m.cx);
  const card = await until(() => { const t = m.view.render(m.cx); return findById(t, "git-confirm") && t; }, "the Pull card");
  const yes = findById(card, "git-confirm-yes");
  state.shared[HIDDEN] = ["git"]; // as another copy writes it, the stored tab not yet repaired
  const after = m.view.render(m.cx);
  absent(after, "git-confirm", "the card is gone");
  absent(after, "tab-git", "Git is not drawn");
  yes.onClick(null, m.cx);
  await settle();
  assert.deepEqual(m.repo.log.writes(), [], "no git write");
});

test("AC13 hiding Git with the palette's two writes (tab first, then the list) also closes the card with no git command", async () => {
  const m = await gitWorld({ hidden: [] });
  const tree = await ready(m);
  findById(tree, "git-act-push").onClick(null, m.cx);
  const card = await until(() => { const t = m.view.render(m.cx); return findById(t, "git-confirm") && t; }, "the Push card");
  const yes = findById(card, "git-confirm-yes");
  state.shared[STORE] = { tab: "notes" };
  state.shared[HIDDEN] = ["git"];
  const after = m.view.render(m.cx);
  absent(after, "git-confirm");
  yes.onClick(null, m.cx);
  await settle();
  assert.deepEqual(m.repo.log.writes(), [], "no git write");
});

test("AC13 the Files timer does no refresh while Files is hidden, whatever the stored tab says", () => {
  const cx = fakeCx(), timers = [];
  cx.timer.every = (ms, fn) => { timers.push([ms, fn]); };
  const host = { cx: null };
  let tab;
  during(cx, (scoped) => { host.cx = scoped; tab = new FilesTab(host); });
  let refreshed = 0;
  tab.refresh = () => { refreshed++; };
  state.shared = { [STORE]: { tab: "files" } };
  timers[0][1](cx);
  assert.equal(refreshed, 1, "control: shown, so it refreshes");
  state.shared = { [STORE]: { tab: "files" }, [HIDDEN]: ["files"] };
  timers[0][1](cx);
  assert.equal(refreshed, 1, "hidden: no refresh");
});

test("AC13 the Files timer does no refresh while Files is hidden below a split", () => {
  const cx = fakeCx(), timers = [];
  cx.timer.every = (ms, fn) => { timers.push([ms, fn]); };
  const host = { cx: null };
  let tab;
  during(cx, (scoped) => { host.cx = scoped; tab = new FilesTab(host); });
  let refreshed = 0;
  tab.refresh = () => { refreshed++; };
  state.shared = { [STORE]: { tab: "changes" }, [LAYOUT_STORE]: { split: { top: "changes", below: "files" } } };
  timers[0][1](cx);
  assert.equal(refreshed, 1, "control: below counts as shown");
  state.shared = { [STORE]: { tab: "changes" }, [LAYOUT_STORE]: { split: { top: "changes", below: "files" } }, [HIDDEN]: ["files"] };
  timers[0][1](cx);
  assert.equal(refreshed, 1, "hidden: no refresh");
});

// The Changes tab syncs its body when the watch applies a new answer, only while Changes is shown.
async function applyWatch(hidden) {
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: REPO }], panes: [{ pane: "p1", cwd: REPO }], focused: { pane: "p1" } });
  fakeGit({ top: REPO, status: "## main\0 M b.txt\0", numstat: "1\t2\tb.txt\0", patches: { "b.txt": B_PATCH } });
  fakeFiles({});
  state.shared = { [STORE]: { tab: "changes" }, ...(hidden ? { [HIDDEN]: hidden } : {}) };
  const m = mountChanges();
  m.render();
  let synced = 0;
  m.tab.sync = () => { synced++; };
  during(m.cx, (c) => m.watch.refresh(c));
  await settle();
  await settle();
  return synced;
}

test("AC13 the Changes tab syncs when the watch applies, while Changes is shown", async () => {
  assert.ok(await applyWatch(null) > 0);
});

test("AC13 the Changes tab does no sync work while Changes is hidden", async () => {
  assert.equal(await applyWatch(["changes"]), 0);
});

test("AC13 the Changes badge is not drawn while Changes is hidden; the rail never draws it", async () => {
  for (const width of [380, 44]) {
    const control = await mount({ width, tab: "notes", hidden: [] });
    state.shared["herdsidian.changes"] = { count: 3 };
    // The badge lives in the tab-control segment only; the rail has never drawn it.
    assert.equal(exists(control.view.render(control.cx), "sidebar-changes-badge"), width === 380, `control: badge at ${width} with Changes shown`);
    const m = await mount({ width, tab: "notes", hidden: ["changes"] });
    state.shared["herdsidian.changes"] = { count: 3 };
    assert.equal(exists(m.view.render(m.cx), "sidebar-changes-badge"), false, `no badge at ${width}`);
  }
});

// ---- AC7 through the palette: the write of the split (last: mountPalette sets the theme stub) ----

async function palette(stores) {
  const p = await mountPalette();
  Object.assign(state.shared, stores);
  return p;
}

test("AC7 hiding the top tab of the split stores split null and keeps order and splitTop", async () => {
  const p = await palette({ [STORE]: { tab: "files" }, [LAYOUT_STORE]: STORED });
  clickRow(p.tree(), "tab-files", p.cx);
  assert.deepEqual(state.shared[HIDDEN], ["files"]);
  assert.deepEqual(layoutStore(), { ...STORED, split: null });
});

test("AC7 hiding the bottom tab of the split stores split null and keeps order and splitTop", async () => {
  const p = await palette({ [STORE]: { tab: "files" }, [LAYOUT_STORE]: STORED });
  clickRow(p.tree(), "tab-changes", p.cx);
  assert.deepEqual(state.shared[HIDDEN], ["changes"]);
  assert.deepEqual(layoutStore(), { ...STORED, split: null });
  assert.deepEqual(state.shared[STORE], { tab: "files" }, "the top tab stays");
});

test("AC7 hiding a tab that is not in the split keeps the split", async () => {
  const p = await palette({ [STORE]: { tab: "files" }, [LAYOUT_STORE]: STORED });
  clickRow(p.tree(), "tab-git", p.cx);
  assert.deepEqual(state.shared[HIDDEN], ["git"]);
  assert.deepEqual(layoutStore(), STORED);
});
