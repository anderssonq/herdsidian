// The hidden-tabs settings: the "Sidebar tabs" and "Help" rows, the tab cycle, the command list, the stored list
// read by every copy, and the label/icon/description coverage of SIDEBAR_TABS. Covers AC1, AC10, AC11, AC14, AC15.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  state, fakeCx, settle, findById, mountPalette, row, click, rowIds, titles, text, HIDDEN, RELEASE, FIVE, STORE,
} from "./support/onboarding-kit.js";
import * as palette from "../mods/herdsidian/palette.js";
import * as keys from "../lib/keys.js";

const { SIDEBAR_TABS, readSettings, settingSections } = keys;
const TABS = ["notes", "files", "changes", "git"];
const LABELS = { notes: "Notes", files: "Files", changes: "Changes", git: "Git" };
const FIVE_LABELS = { ...LABELS, browser: "Browser" };
const tabIds = (tree) => rowIds(tree).filter((id) => id.startsWith("tab-"));
const stored = () => state.shared[HIDDEN] ?? [];

// AC1: tabRows

test("AC1: tabRows gives one row per tab, in order, with the tab-<id> id, its label, Shown and a tab action", () => {
  const rows = palette.tabRows({ hiddenTabs: [] });
  assert.deepEqual(rows.map((r) => r.id), TABS.map((id) => `tab-${id}`));
  assert.deepEqual(rows.map((r) => r.label), ["Notes", "Files", "Changes", "Git"]);
  assert.deepEqual(rows.map((r) => r.detail), ["Shown", "Shown", "Shown", "Shown"]);
  assert.deepEqual(rows.map((r) => r.action), TABS.map((id) => ({ type: "tab", id })));
});

test("AC1: tabRows reads Hidden for a hidden tab in the middle and Shown for the others", () => {
  const rows = palette.tabRows({ hiddenTabs: ["files", "changes"] });
  assert.deepEqual(rows.map((r) => r.detail), ["Shown", "Hidden", "Hidden", "Shown"]);
  assert.equal(palette.tabRows({ hiddenTabs: ["files"] })[2].detail, "Shown");
});

test("AC1: tabRows marks the only enabled tab as the one that stays shown", () => {
  for (const only of TABS) {
    const rows = palette.tabRows({ hiddenTabs: TABS.filter((id) => id !== only) });
    const last = rows.find((r) => r.id === `tab-${only}`);
    assert.ok(last.detail.includes("Shown") && last.detail.includes("At least one tab stays shown"), only);
    for (const r of rows.filter((x) => x !== last)) assert.equal(r.detail, "Hidden", r.id);
  }
});

test("AC1: tabRows with five tabs and a five-label map gives five rows with no other change", () => {
  const rows = palette.tabRows({ hiddenTabs: [], tabs: FIVE, labels: FIVE_LABELS });
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.id), FIVE.map((id) => `tab-${id}`));
  assert.deepEqual(rows.map((r) => r.label), ["Notes", "Files", "Changes", "Git", "Browser"]);
  assert.deepEqual(rows[4].action, { type: "tab", id: "browser" });
  assert.equal(palette.tabRows({ hiddenTabs: ["browser"], tabs: FIVE, labels: FIVE_LABELS })[4].detail, "Hidden");
});

// AC1: moreSettings and settingsTab

test("AC1: moreSettings gives the sections Sidebar tabs then Help", () => {
  const sections = palette.moreSettings({ hiddenTabs: [] });
  assert.deepEqual(sections.map((s) => s.title), ["Sidebar tabs", "Help"]);
  assert.deepEqual(sections[0].rows, palette.tabRows({ hiddenTabs: [] }));
  assert.deepEqual(palette.moreSettings({ hiddenTabs: ["files"] })[0].rows, palette.tabRows({ hiddenTabs: ["files"] }));
});

test("AC1: the Help section has the Welcome and What's new rows that close the palette", async () => {
  const { HERDSIDIAN_VERSION } = await import("../lib/release.js");
  const help = palette.moreSettings({ hiddenTabs: [] })[1];
  assert.deepEqual(help.rows, [
    { id: "help-welcome", label: "Welcome", detail: "", closes: true, action: { type: "help", page: "welcome" } },
    { id: "help-notes", label: "What's new", detail: `v${HERDSIDIAN_VERSION}`, closes: true, action: { type: "help", page: "notes" } },
  ]);
});

const sidebarInputs = (over = {}) => ({ settings: readSettings(undefined), sidebarHidden: false, sidebarRail: false, sidebarTab: "settings", ...over });

test("AC1: settingsTab is paletteSettings followed by moreSettings, and paletteSettings is unchanged", () => {
  const inputs = sidebarInputs({ hiddenTabs: ["git"] });
  const base = palette.paletteSettings(inputs);
  const all = palette.settingsTab(inputs);
  assert.deepEqual(all, [...base, ...palette.moreSettings(inputs)]);
  assert.equal(all.length, base.length + 2);
  assert.deepEqual(base.map((s) => s.title).slice(-2), ["General", "Layout"]);
  assert.deepEqual(all.map((s) => s.title).slice(-4), ["General", "Layout", "Sidebar tabs", "Help"]);
});

// AC1: the real palette

test("AC1: the Settings tab draws the Sidebar tabs rows after Layout, one per tab, with its labels and Shown", async () => {
  const { tree } = await mountPalette();
  const t = titles(tree());
  assert.deepEqual(t.slice(t.indexOf("Layout")), ["Layout", "Sidebar tabs", "Help"]);
  assert.deepEqual(tabIds(tree()), TABS.map((id) => `tab-${id}`));
  for (const id of TABS) {
    const r = text(row(tree(), `tab-${id}`));
    assert.ok(r.includes(LABELS[id]), id);
    assert.ok(r.includes("Shown"), id);
  }
});

test("AC1: pressing a middle row flips it to Hidden and the palette stays open", async () => {
  const { tree, cx } = await mountPalette();
  click(tree(), "tab-files", cx);
  await settle();
  assert.deepEqual(stored(), ["files"]);
  assert.ok(text(row(tree(), "tab-files")).includes("Hidden"));
  assert.ok(text(row(tree(), "tab-notes")).includes("Shown"));
  assert.deepEqual(state.closed, []);
});

test("AC1: pressing a Hidden row shows it again and the palette stays open", async () => {
  const { tree, cx } = await mountPalette();
  click(tree(), "tab-changes", cx);
  click(tree(), "tab-git", cx);
  assert.deepEqual(stored(), ["changes", "git"]);
  click(tree(), "tab-changes", cx);
  await settle();
  assert.deepEqual(stored(), ["git"]);
  assert.ok(text(row(tree(), "tab-changes")).includes("Shown"));
  assert.ok(text(row(tree(), "tab-git")).includes("Hidden"));
  assert.deepEqual(state.closed, []);
});

// AC10: the Right sidebar tab cycle

const base = { settings: { keyHints: "modifier", usageInStatus: true }, sidebarHidden: false, sidebarRail: false };
const tabRow = (over) => settingSections({ ...base, ...over })[1].rows.find((r) => r.id === "sidebar-tab");

test("AC10: with Files and Git hidden the cycle goes Notes, Changes, Notes", () => {
  const hiddenTabs = ["files", "git"];
  const a = tabRow({ sidebarTab: "notes", hiddenTabs });
  assert.equal(a.detail, "Notes");
  assert.deepEqual(a.action, { type: "run", name: "herdsidian-tabs.changes", args: {} });
  const b = tabRow({ sidebarTab: "changes", hiddenTabs });
  assert.equal(b.detail, "Changes");
  assert.deepEqual(b.action, { type: "run", name: "herdsidian-tabs.notes", args: {} });
});

test("AC10: with only Changes hidden the cycle skips it and wraps", () => {
  const hiddenTabs = ["changes"];
  assert.equal(tabRow({ sidebarTab: "files", hiddenTabs }).action.name, "herdsidian-tabs.git");
  assert.equal(tabRow({ sidebarTab: "git", hiddenTabs }).action.name, "herdsidian-tabs.notes");
  assert.equal(tabRow({ sidebarTab: "notes", hiddenTabs }).action.name, "herdsidian-tabs.files");
});

test("AC10: with only Files hidden the cycle goes Notes, Changes, Git, Notes", () => {
  const hiddenTabs = ["files"];
  assert.equal(tabRow({ sidebarTab: "notes", hiddenTabs }).action.name, "herdsidian-tabs.changes");
  assert.equal(tabRow({ sidebarTab: "changes", hiddenTabs }).action.name, "herdsidian-tabs.git");
  assert.equal(tabRow({ sidebarTab: "git", hiddenTabs }).action.name, "herdsidian-tabs.notes");
});

test("AC10: a stored tab that is hidden shows the first enabled tab as the current one", () => {
  assert.equal(tabRow({ sidebarTab: "notes", hiddenTabs: ["notes"] }).detail, "Files");
  assert.equal(tabRow({ sidebarTab: "files", hiddenTabs: ["files", "notes"] }).detail, "Changes");
});

test("AC10: with one enabled tab the Right sidebar tab row is not listed and the other Layout rows stay", () => {
  for (const only of TABS) {
    const hiddenTabs = TABS.filter((id) => id !== only);
    const rows = settingSections({ ...base, sidebarTab: only, hiddenTabs })[1].rows;
    assert.equal(rows.some((r) => r.id === "sidebar-tab"), false, only);
    assert.deepEqual(rows.map((r) => r.id), ["right-sidebar", "sidebar-width", "usage-in-status", "context-in-sidebar"], only);
  }
});

test("AC10: with nothing hidden the output is deep-equal to the call without hiddenTabs", () => {
  for (const sidebarTab of [...TABS, undefined]) {
    for (const over of [{}, { sidebarRail: true }, { sidebarHidden: true }]) {
      const plain = settingSections({ ...base, ...over, sidebarTab });
      assert.deepEqual(settingSections({ ...base, ...over, sidebarTab, hiddenTabs: [] }), plain);
      assert.deepEqual(settingSections({ ...base, ...over, sidebarTab, hiddenTabs: undefined }), plain);
    }
  }
});

// AC11: the command list

const SPACE = { id: "s1", name: "work", folder: "/r/work" };
const STARTER = { name: "Claude Code", run: ["claude"] };
const BINDINGS = [{ section: "layout:herdsidian", keys: "cmd-shift-o", action: "herdsidian-tabs.notes" }];
const cmdArgs = (extra = {}) => ({ vault: "/v", sidebarHidden: false, sidebarTab: "notes", space: SPACE, starter: STARTER, bindings: BINDINGS, layoutName: "herdsidian", ...extra });
const ids = (list) => list.map((c) => c.id);

test("AC11: the Show/Hide Notes command is not listed while Notes is hidden, and nothing else is removed", () => {
  const plain = palette.commandList(cmdArgs());
  assert.ok(ids(plain).includes("notes"));
  const hidden = palette.commandList(cmdArgs({ hiddenTabs: ["notes"] }));
  assert.equal(ids(hidden).includes("notes"), false);
  assert.deepEqual(hidden, plain.filter((c) => c.id !== "notes"));
  const more = palette.commandList(cmdArgs({ hiddenTabs: ["files", "notes"] }));
  assert.deepEqual(more, plain.filter((c) => c.id !== "notes"));
});

test("AC11: the command list is deep-equal to today's when Notes is shown", () => {
  const plain = palette.commandList(cmdArgs());
  assert.deepEqual(palette.commandList(cmdArgs({ hiddenTabs: [] })), plain);
  assert.deepEqual(palette.commandList(cmdArgs({ hiddenTabs: undefined })), plain);
  assert.deepEqual(palette.commandList(cmdArgs({ hiddenTabs: ["files"] })), plain);
  assert.deepEqual(palette.commandList(cmdArgs({ hiddenTabs: ["changes", "git"] })), plain);
  assert.deepEqual(palette.commandList(cmdArgs({ vault: null, hiddenTabs: ["git"] })), palette.commandList(cmdArgs({ vault: null })));
});

test("AC11: modelKey changes with the hidden list, so the palette redraws", () => {
  const inputs = {
    query: "", tab: "all", notes: null, notesError: null, doc: {}, linking: null, starter: null,
    agents: [], order: [], layoutName: "herdsidian", bindings: [], sidebarHidden: false, hasList: true,
  };
  const make = (hiddenTabs) => palette.modelKey({ ...inputs, hiddenTabs });
  assert.ok(palette.sameKey(make([]), make([])));
  assert.ok(palette.sameKey(make([]), make(undefined)));
  assert.ok(!palette.sameKey(make([]), make(["files"])));
  assert.ok(!palette.sameKey(make(["files"]), make(["changes"])));
});

// AC14: one list, every copy

const HOME_VAULT = "/vault/my notes";

test("AC14: a stored list is read by a new palette, a new sidebar and a new toolbar", async () => {
  const first = await mountPalette();
  click(first.tree(), "tab-files", first.cx);
  await settle();
  assert.deepEqual(stored(), ["files"]);

  // A new palette (a second window) on the same stores.
  const { Palette } = await import("../mods/herdsidian/palette-main.js");
  const cx2 = fakeCx();
  const second = new Palette(cx2);
  await settle();
  second.on.tab("settings", cx2);
  const tree2 = second.render(cx2);
  assert.ok(text(row(tree2, "tab-files")).includes("Hidden"));
  assert.ok(text(row(tree2, "tab-changes")).includes("Shown"));

  // A new sidebar: no Files segment, the other three stay.
  localStorage.setItem("vault", HOME_VAULT);
  state.props = {}; // mountPalette leaves the palette overlay props; the sidebar must start as the sidebar
  const { default: Notes } = await import("../mods/herdsidian/main.js");
  const side = new Notes(), cxSide = fakeCx();
  side.init({}, cxSide);
  await settle();
  const sideTree = side.render(cxSide);
  assert.equal(findById(sideTree, "sidebar-tab-files"), null);
  for (const id of ["notes", "changes", "git"]) assert.ok(findById(sideTree, `sidebar-tab-${id}`), id);

  // A new toolbar: the Files command writes no tab and runs nothing.
  state.shared[STORE] = { tab: "notes" };
  state.shared[RELEASE] = { welcomed: true, lastSeen: "1.4.0" };
  state.runs = []; state.commands = ["files"];
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
  const bar = new Tabs(), cxBar = fakeCx();
  bar.init({}, cxBar);
  await settle();
  bar.render(cxBar);
  assert.deepEqual(state.shared[STORE], { tab: "notes" });
  assert.deepEqual(state.runs, []);
  assert.deepEqual(stored(), ["files"]);
});

test("AC14: the list survives a restart: a toolbar mounted again on the same stores still ignores the hidden tab", async () => {
  await mountPalette();
  state.shared[HIDDEN] = ["changes"];
  state.shared[STORE] = { tab: "notes" };
  state.shared[RELEASE] = { welcomed: true, lastSeen: "1.4.0" };
  const { default: Tabs } = await import("../mods/herdsidian-tabs/main.js");
  for (const round of [1, 2]) {
    state.runs = []; state.commands = ["changes"];
    const bar = new Tabs(), cx = fakeCx();
    bar.init({}, cx);
    await settle();
    bar.render(cx);
    assert.deepEqual(state.shared[STORE], { tab: "notes" }, `round ${round}`);
    assert.deepEqual(state.runs, [], `round ${round}`);
  }
  state.commands = ["files"];
  const bar = new Tabs(), cx = fakeCx();
  bar.init({}, cx);
  await settle();
  bar.render(cx);
  assert.deepEqual(state.shared[STORE], { tab: "files" });
});

// AC15: coverage of SIDEBAR_TABS

const nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;

test("AC15: every id of SIDEBAR_TABS has a non-empty label", () => {
  assert.equal(typeof keys.TAB_LABELS, "object");
  for (const id of SIDEBAR_TABS) assert.ok(nonEmpty(keys.TAB_LABELS?.[id]), `TAB_LABELS.${id}`);
});

test("AC15: every id of SIDEBAR_TABS has a non-empty icon", () => {
  assert.equal(typeof keys.TAB_ICONS, "object");
  for (const id of SIDEBAR_TABS) assert.ok(nonEmpty(keys.TAB_ICONS?.[id]), `TAB_ICONS.${id}`);
});

test("AC15: every id of SIDEBAR_TABS has a non-empty welcome description", async () => {
  const { TAB_ABOUT } = await import("../mods/herdsidian/welcome.js");
  assert.equal(typeof TAB_ABOUT, "object");
  for (const id of SIDEBAR_TABS) assert.ok(nonEmpty(TAB_ABOUT?.[id]), `TAB_ABOUT.${id}`);
});

test("AC15: the labels and icons are the ones the contract names", () => {
  assert.deepEqual(keys.TAB_LABELS, LABELS);
  assert.deepEqual(keys.TAB_ICONS, { notes: "file-text", files: "files", changes: "git-compare", git: "git-branch" });
});

test("the palette reads the sidebar tab through resolveSidebar: a stored hidden tab reads as the first enabled tab of the stored order", async () => {
  const { tree, cx } = await mountPalette();
  state.shared["herdsidian.sidebar-layout"] = { order: ["git", "notes", "changes", "files"] };
  state.shared[STORE] = { tab: "files" };
  state.shared[HIDDEN] = ["files"];
  const r = row(tree(), "sidebar-tab");
  assert.ok(text(r).includes("Git"), text(r));
  state.runs = [];
  click(tree(), "sidebar-tab", cx);
  await settle();
  // settingSections cycles the canonical enabled tabs [notes, changes, git]: the one after Git is Notes
  assert.deepEqual(state.runs, [["herdsidian-tabs.notes", {}]]);
});
