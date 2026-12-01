// The welcome and the notes window of the tabs-onboarding change (AC18-AC22, AC28-AC31): the pure welcome
// content, the release window of the herdsidian mod (welcome and notes pages), the Help rows of the palette,
// the one file the notes read, and the release record shape. Modules of this change load lazily, so each test
// fails on its own while they do not exist.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state, walk, findById, handler, mountRelease, mountPalette, CHANGELOG_SAMPLE, RELEASE, text, row, click } from "./support/onboarding-kit.js";

const HOME = "/herdr-home";
const CHANGELOG_PATH = `${HOME}/mods/herdsidian/CHANGELOG.md`;
const TABS = ["notes", "files", "changes", "git"];
const LABELS = { notes: "Notes", files: "Files", changes: "Changes", git: "Git" };
const ICONS = { notes: "file-text", files: "files", changes: "git-compare", git: "git-branch" };
const ABOUT = {
  notes: "Read and edit the notes of your vault.",
  files: "Browse the folder of the focused terminal.",
  changes: "See what the agent changed, file by file.",
  git: "History, branches, and fetch, pull and push after a confirm.",
};
const KEY_LINES = ["palette", "next", "link", "spaces", "agents"];
const MUTED = "#123456";

const welcome = () => import("../mods/herdsidian/welcome.js");
const release = () => import("../lib/release.js");

// The shipped keys.json as herdr's keys() list: [{ section, action, keys }].
const shipped = Object.entries(JSON.parse(readFileSync(new URL("../keys.json", import.meta.url), "utf8")))
  .flatMap(([section, map]) => Object.entries(map).map(([keys, action]) => ({ section, action, keys })));
const bind = (section, action, keys) => ({ section, action, keys });

const cardsOf = async (bindings, layoutName = "herdsidian", tabs) => (await welcome()).welcomeCards({ bindings, layoutName, tabs });
const card = (cards, id) => cards.find((c) => c.id === id);
const line = (c, id) => c.lines.find((l) => l.id === id);

const realRead = state.readTextFile, realExec = state.exec, realFetch = globalThis.fetch;
beforeEach(() => { state.shared = {}; });
afterEach(() => { state.readTextFile = realRead; state.exec = realExec; globalThis.fetch = realFetch; });

// ---------- the welcome content (AC18, AC19) ----------

test("AC18: welcomeCards gives the four cards in order with their titles", async () => {
  const cards = await cardsOf(shipped);
  assert.deepEqual(cards.map((c) => c.id), ["start", "tabs", "hide", "keys"]);
  assert.deepEqual(cards.map((c) => c.title), ["Start here", "The right sidebar", "Hide what you do not use", "Keys"]);
});

test("AC18: the start and hide cards read their text with the keys of the shipped keys.json", async () => {
  const cards = await cardsOf(shipped);
  assert.equal(card(cards, "start").text, "Press ⇧⌘O to open Notes, then choose your Obsidian vault.");
  assert.equal(card(cards, "hide").text, "Turn tabs off in ⌘K → Settings → Sidebar tabs. One tab always stays.");
});

test("AC18: the tabs card has one line per tab with icon, label, key and description", async () => {
  const lines = card(await cardsOf(shipped), "tabs").lines;
  assert.deepEqual(lines.map((l) => l.id), TABS);
  const keys = { notes: "⇧⌘O", files: "⇧⌘E", changes: "⇧⌘G", git: "⇧⌘H" };
  for (const l of lines) {
    assert.equal(l.icon, ICONS[l.id]);
    assert.equal(l.label, LABELS[l.id]);
    assert.equal(l.key, keys[l.id]);
    assert.equal(l.text, ABOUT[l.id]);
  }
});

test("AC18: the keys card lists palette, next agent, link, spaces and agents with the shipped keys", async () => {
  const lines = card(await cardsOf(shipped), "keys").lines;
  assert.deepEqual(lines.map((l) => l.id), KEY_LINES);
  assert.deepEqual(lines.map((l) => l.label), ["Command palette", "Next agent that needs you", "Link a note to the agent", "Switch space", "Focus an agent"]);
  assert.deepEqual(lines.map((l) => l.key), ["⌘K", "⌘J", "⌘L", "⌃1-9", "⌥⌘1-9"]);
});

test("AC19: with no bindings every line stays, its key is null, and the two texts use their fallbacks", async () => {
  for (const bindings of [[], null, undefined]) {
    const cards = await cardsOf(bindings);
    assert.equal(card(cards, "start").text, "Open Notes, then choose your Obsidian vault.");
    assert.equal(card(cards, "hide").text, "Turn tabs off in the palette, in Settings → Sidebar tabs. One tab always stays.");
    const tabs = card(cards, "tabs").lines;
    assert.deepEqual(tabs.map((l) => l.id), TABS);
    assert.deepEqual(tabs.map((l) => l.key), [null, null, null, null]);
    assert.deepEqual(tabs.map((l) => l.text), TABS.map((id) => ABOUT[id]));
    const keys = card(cards, "keys").lines;
    assert.deepEqual(keys.map((l) => l.id), KEY_LINES);
    assert.deepEqual(keys.map((l) => l.key), [null, null, null, null, null]);
  }
});

test("AC19: only the bound action loses its key when one binding is missing (never a wrong key)", async () => {
  const bindings = shipped.filter((b) => b.action !== "herdsidian-tabs.changes");
  const lines = card(await cardsOf(bindings), "tabs").lines;
  assert.deepEqual(lines.map((l) => l.key), ["⇧⌘O", "⇧⌘E", null, "⇧⌘H"]);
  assert.equal(lines.find((l) => l.id === "changes").label, "Changes");
});

test("AC19: the layout section wins over global, global is the fallback, another layout is ignored", async () => {
  const layoutWins = [bind("global", "herdsidian-tabs.notes", "cmd-o"), bind("layout:herdsidian", "herdsidian-tabs.notes", "cmd-shift-o")];
  assert.equal(card(await cardsOf(layoutWins), "start").text, "Press ⇧⌘O to open Notes, then choose your Obsidian vault.");
  const globalOnly = [bind("global", "herdsidian-tabs.notes", "cmd-o")];
  assert.equal(card(await cardsOf(globalOnly), "start").text, "Press ⌘O to open Notes, then choose your Obsidian vault.");
  const other = [bind("layout:other", "herdsidian-tabs.notes", "cmd-o")];
  assert.equal(card(await cardsOf(other), "start").text, "Open Notes, then choose your Obsidian vault.");
});

test("AC19: rangeHint reads a full range, a missing 9, a 9 with other modifiers and no binding", async () => {
  const { rangeHint } = await welcome();
  assert.equal(rangeHint(shipped, "space.select:", "herdsidian"), "⌃1-9");
  assert.equal(rangeHint(shipped, "guide-agents.focus-", "herdsidian"), "⌥⌘1-9");
  const noNine = shipped.filter((b) => b.action !== "space.select:9");
  assert.equal(rangeHint(noNine, "space.select:", "herdsidian"), "⌃1");
  const otherNine = [bind("layout:herdsidian", "space.select:1", "ctrl-1"), bind("layout:herdsidian", "space.select:9", "cmd-9")];
  assert.equal(rangeHint(otherNine, "space.select:", "herdsidian"), "⌃1");
  assert.equal(rangeHint([], "space.select:", "herdsidian"), null);
  assert.equal(rangeHint(null, "space.select:", "herdsidian"), null);
  assert.equal(rangeHint(shipped, "space.select:", "no-such-layout"), null);
});

// ---------- the window: the welcome page (AC20, AC22) ----------

const ids = (tree, prefix) => walk(tree).map((n) => n.nodeId).filter((id) => id?.startsWith(prefix));
const pressOf = (node) => {
  assert.ok(node, "the control is drawn");
  const fn = node.onClick ?? walk(node).find((n) => n.onClick)?.onClick;
  assert.equal(typeof fn, "function", "the control has a click handler");
  return fn;
};

test("AC20: the welcome window has its title, four cards, and a 'Got it' button", async () => {
  const { tree } = await mountRelease({ page: "welcome" });
  assert.ok(findById(tree, "release-window"));
  assert.equal(text(findById(tree, "release-title")), "Welcome to Herdsidian");
  assert.deepEqual(ids(tree, "welcome-card-"), ["welcome-card-start", "welcome-card-tabs", "welcome-card-hide", "welcome-card-keys"]);
  assert.equal(text(findById(tree, "release-done")), "Got it");
  assert.ok(findById(tree, "release-close"));
});

test("AC20: each tab has a welcome-tab line with its icon path, label and description", async () => {
  const { tree } = await mountRelease({ page: "welcome" });
  assert.deepEqual(ids(tree, "welcome-tab-"), TABS.map((id) => `welcome-tab-${id}`));
  for (const id of TABS) {
    const node = findById(tree, `welcome-tab-${id}`);
    const svgs = walk(node).filter((n) => n.kind === "svg").map((n) => n.arg);
    assert.equal(svgs.length, 1, id);
    assert.ok(String(svgs[0]).endsWith(`mods/workspace-chrome/${ICONS[id]}.svg`), `${id}: ${svgs[0]}`);
    assert.ok(text(node).includes(LABELS[id]), id);
    assert.ok(text(node).includes(ABOUT[id]), id);
  }
});

test("AC20: the keys card of the window has a welcome-key line per action, and the texts read the keys list", async () => {
  const { tree } = await mountRelease({ page: "welcome" });
  assert.deepEqual(ids(tree, "welcome-key-"), KEY_LINES.map((id) => `welcome-key-${id}`));
  assert.ok(text(findById(tree, "welcome-key-next")).includes("Next agent that needs you"));
  assert.ok(text(findById(tree, "welcome-card-start")).includes("Open Notes, then choose your Obsidian vault."), "no bindings in the stub: the fallback text");
});

test("AC20: a page the window does not know draws the welcome", async () => {
  for (const spec of [{ page: "bogus" }, {}]) {
    const { tree } = await mountRelease(spec);
    assert.equal(text(findById(tree, "release-title")), "Welcome to Herdsidian", JSON.stringify(spec));
  }
});

for (const [name, spec, opts] of [["welcome", { page: "welcome" }, {}], ["notes", { page: "notes", versions: ["1.3.0"] }, { changelog: CHANGELOG_SAMPLE }]]) {
  test(`AC20: the X closes overlay o1 on the ${name} page`, async () => {
    const { tree, cx } = await mountRelease(spec, opts);
    pressOf(findById(tree, "release-close"))({}, cx);
    assert.deepEqual(state.closed, ["o1"]);
  });

  test(`AC20: the main button closes overlay o1 on the ${name} page`, async () => {
    const { tree, cx } = await mountRelease(spec, opts);
    pressOf(findById(tree, "release-done"))({}, cx);
    assert.deepEqual(state.closed, ["o1"]);
  });

  test(`AC20: an escape key closes overlay o1 on the ${name} page, another key does not`, async () => {
    const { tree, cx } = await mountRelease(spec, opts);
    const onKey = handler(findById(tree, "release-window"), "on_key_down");
    assert.equal(typeof onKey, "function", "the root handles keys itself");
    for (const key of ["a", "tab", "space"]) onKey({ key }, cx);
    assert.deepEqual(state.closed, [], "other keys close nothing");
    onKey({ key: "escape" }, cx);
    assert.deepEqual(state.closed, ["o1"]);
  });

  test(`AC20: opening and closing the ${name} page change no store`, async () => {
    state.shared = { [RELEASE]: { welcomed: true, lastSeen: "1.3.0" }, "herdsidian.settings": { keyHints: "always" }, "herdsidian.sidebar-hidden": ["git"] };
    const before = structuredClone(state.shared);
    const { tree, view, cx } = await mountRelease(spec, opts);
    assert.deepEqual(state.shared, before, "after open");
    pressOf(findById(tree, "release-done"))({}, cx);
    handler(findById(view.render(cx), "release-window"), "on_key_down")({ key: "escape" }, cx);
    pressOf(findById(view.render(cx), "release-close"))({}, cx);
    assert.deepEqual(state.shared, before, "after close");
    assert.deepEqual(state.runs, []);
  });
}

// ---------- the notes page (AC28, AC29) ----------

const NOTES = { page: "notes", versions: ["1.3.0", "1.2.0"] };
const notesOf = async (versions, changelog = CHANGELOG_SAMPLE) => {
  const m = await mountRelease({ page: "notes", versions }, { changelog });
  return { ...m, tree: m.view.render(m.cx) };
};
const order = (tree) => walk(tree).map((n) => n.nodeId).filter(Boolean);

test("AC28: the notes window has its title, a scrolling body and a 'Close' button", async () => {
  const { tree } = await notesOf(NOTES.versions);
  assert.equal(text(findById(tree, "release-title")), "What's new in Herdsidian");
  assert.ok(findById(tree, "release-body").calls.some(([n]) => n === "overflow_y_scrollbar"));
  assert.equal(text(findById(tree, "release-done")), "Close");
  assert.ok(findById(tree, "release-close"));
});

test("AC28: one heading per asked version, newest first, from a range inside the list", async () => {
  const { tree } = await notesOf(["1.3.0", "1.2.0", "1.1.0"]);
  assert.deepEqual(ids(tree, "notes-version-"), ["notes-version-1.3.0", "notes-version-1.2.0", "notes-version-1.1.0"]);
  assert.equal(text(findById(tree, "notes-version-1.2.0")), "1.2.0", "a leading v in the file is not drawn");
  assert.equal(findById(tree, "notes-version-1.4.0"), null, "newer than asked");
  assert.equal(findById(tree, "notes-version-1.0.0"), null, "older than asked");
  assert.equal(findById(tree, "notes-empty"), null);
});

test("AC28: the headings follow the asked order, sections of a version stay under their heading", async () => {
  const { tree } = await notesOf(["1.4.0", "1.3.0"]);
  const all = order(tree);
  const at = (id) => all.indexOf(id);
  assert.ok(at("notes-version-1.4.0") < at("notes-fixed-1.4.0"));
  assert.ok(at("notes-fixed-1.4.0") < at("notes-version-1.3.0"));
  const news130 = ids(tree, "notes-new-1.3.0-");
  assert.equal(news130.length, 1);
  assert.ok(at("notes-version-1.3.0") < at(news130[0]));
});

test("AC28: a New card has its headline in font_weight(600) and its detail in the muted color", async () => {
  const { view, cx } = await notesOf(["1.3.0"]);
  const stubs = globalThis.__herdsidianStubs;
  const theme = stubs.herdr.theme;
  stubs.herdr.theme = () => new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "muted" ? MUTED : "#808080") });
  let tree;
  try { tree = view.render(cx); } finally { stubs.herdr.theme = theme; }
  const cards = ids(tree, "notes-new-1.3.0-");
  assert.equal(cards.length, 1);
  const parts = walk(findById(tree, cards[0]));
  const headline = parts.filter((n) => text(n) === "A Git tab.");
  const detail = parts.filter((n) => text(n) === "History, branches and a confirm card.");
  assert.ok(headline.length, "headline without ** and with its period");
  assert.ok(detail.length, "detail");
  assert.ok(headline.some((n) => n.calls.some(([c, a]) => c === "font_weight" && a[0] === 600)), "headline weight");
  assert.ok(detail.some((n) => n.calls.some(([c, a]) => /color/.test(c) && a[0] === MUTED)), "detail color is t.muted");
  assert.ok(!headline.some((n) => n.calls.some(([c, a]) => /color/.test(c) && a[0] === MUTED)), "headline is not muted");
});

test("AC28: a version with two New bullets draws two cards; one with no bold part is a headline alone", async () => {
  const { tree } = await notesOf(["1.4.0"]);
  const cards = ids(tree, "notes-new-1.4.0-");
  assert.equal(cards.length, 2);
  assert.ok(text(findById(tree, cards[0])).includes("Hide the tabs you do not use."));
  assert.ok(text(findById(tree, cards[0])).includes("Turn tabs off in the palette."));
  assert.equal(text(findById(tree, cards[1])).trim(), "A tour of the sidebar on first start.");
});

test("AC28: 'Fixed' lists its bullets, a continued bullet is one line, a version with no Fixed has none", async () => {
  const { tree } = await notesOf(["1.4.0", "1.3.0", "1.2.0"]);
  const fixed = text(findById(tree, "notes-fixed-1.4.0"));
  assert.ok(fixed.startsWith("Fixed"), fixed);
  assert.ok(fixed.includes("The rail keeps its width after a restart."));
  assert.ok(fixed.includes("Long diff lines wrap inside the pane."));
  assert.equal(findById(tree, "notes-fixed-1.3.0"), null, "no Fixed section in 1.3.0");
  assert.ok(text(findById(tree, "notes-fixed-1.2.0")).includes("Notes keep their cursor."));
});

test("AC28: an unsectioned bullet is a plain item, and the media and malformed lines are not drawn", async () => {
  const { tree } = await notesOf(["1.3.0", "1.2.0"]);
  const items = ids(tree, "notes-item-1.2.0-");
  assert.equal(items.length, 1);
  assert.equal(text(findById(tree, items[0])).trim(), "A bullet that has no section.");
  const everything = text(tree);
  assert.ok(!everything.includes("A screenshot of the Git tab"));
  assert.ok(!everything.includes("media/git.png"));
  assert.ok(!everything.includes("This section is malformed"));
});

test("AC29: an unknown version draws 'No notes for <version>.' and no heading", async () => {
  const { tree } = await notesOf(["9.9.9"]);
  assert.equal(text(findById(tree, "notes-empty")), "No notes for 9.9.9.");
  assert.deepEqual(ids(tree, "notes-version-"), []);
});

test("AC29: with no CHANGELOG.md file the window says 'No notes for <version>.' and does not throw", async () => {
  const m = await mountRelease({ page: "notes", versions: ["1.3.0"] });
  assert.equal(text(findById(m.view.render(m.cx), "notes-empty")), "No notes for 1.3.0.");
});

test("AC29: an unreadable file (readTextFile throws or answers null) is the same empty window", async () => {
  for (const hook of [() => { throw new Error("denied"); }, () => Promise.reject(new Error("denied")), () => null]) {
    state.readTextFile = hook;
    const m = await mountRelease({ page: "notes", versions: ["1.3.0"] });
    assert.equal(text(findById(m.view.render(m.cx), "notes-empty")), "No notes for 1.3.0.");
  }
});

test("AC29: when only some asked versions have an entry the others are skipped, with no empty message", async () => {
  const { tree } = await notesOf(["9.9.9", "1.3.0"]);
  assert.deepEqual(ids(tree, "notes-version-"), ["notes-version-1.3.0"]);
  assert.equal(findById(tree, "notes-empty"), null);
});

// ---------- the palette Help rows (AC21, AC29) ----------

test("AC21: the Welcome row opens the keyed welcome window, closes the palette and keeps the record", async () => {
  const { releaseOverlay } = await release();
  const { cx, tree } = await mountPalette();
  state.shared[RELEASE] = { welcomed: true, lastSeen: "1.3.0" };
  const before = structuredClone(state.shared);
  click(tree(), "help-welcome", cx);
  assert.deepEqual(state.overlays.map((o) => o.spec), [releaseOverlay({ page: "welcome" })]);
  assert.deepEqual(state.closed, ["o1"]);
  assert.deepEqual(state.shared, before);
});

test("AC29: the What's new row shows v<version>, opens the notes of the installed version and keeps the record", async () => {
  const { releaseOverlay, HERDSIDIAN_VERSION } = await release();
  const { cx, tree } = await mountPalette();
  assert.ok(text(row(tree(), "help-notes")).includes(`v${HERDSIDIAN_VERSION}`));
  state.shared[RELEASE] = { welcomed: false, lastSeen: "1.0.0" };
  const before = structuredClone(state.shared);
  click(tree(), "help-notes", cx);
  assert.deepEqual(state.overlays.map((o) => o.spec), [releaseOverlay({ page: "notes", versions: [HERDSIDIAN_VERSION] })]);
  assert.deepEqual(state.closed, ["o1"]);
  assert.deepEqual(state.shared, before);
});

test("AC21: the Help rows write no store even when no record exists", async () => {
  const { cx, tree } = await mountPalette();
  const before = structuredClone(state.shared);
  click(tree(), "help-welcome", cx);
  click(tree(), "help-notes", cx);
  assert.deepEqual(state.shared, before);
  assert.equal(RELEASE in state.shared, false);
});

test("AC21: releaseOverlay builds the keyed window at 560 by 620 for the herdsidian mod", async () => {
  const { releaseOverlay } = await release();
  for (const open of [{ page: "welcome" }, { page: "notes", versions: ["1.4.0", "1.3.0"] }]) {
    assert.deepEqual(releaseOverlay(open), { mod: "herdsidian", kind: "window", key: "herdsidian-release", width: 560, height: 620, props: { release: open } });
  }
});

// ---------- the one file read, no exec, no network (AC30) ----------

test("AC30: the notes read only the CHANGELOG.md of the mod folder, with no exec and no fetch", async () => {
  const reads = [];
  let execs = 0, fetches = 0;
  state.readTextFile = (path) => { reads.push(path); return realRead(path); };
  state.exec = (...args) => { execs += 1; return realExec(...args); };
  globalThis.fetch = () => { fetches += 1; return Promise.reject(new Error("offline")); };
  const { view, cx } = await mountRelease({ page: "notes", versions: ["1.3.0", "1.2.0"] }, { changelog: CHANGELOG_SAMPLE });
  view.render(cx);
  assert.ok(reads.length >= 1, "it reads the file");
  assert.deepEqual([...new Set(reads)], [CHANGELOG_PATH]);
  assert.equal(execs, 0);
  assert.equal(fetches, 0);
});

test("AC30: the welcome page reads no file outside the mod folder, runs no exec and no fetch", async () => {
  const reads = [];
  let execs = 0, fetches = 0;
  state.readTextFile = (path) => { reads.push(path); return realRead(path); };
  state.exec = (...args) => { execs += 1; return realExec(...args); };
  globalThis.fetch = () => { fetches += 1; return Promise.reject(new Error("offline")); };
  const { view, cx } = await mountRelease({ page: "welcome" }, { changelog: CHANGELOG_SAMPLE });
  view.render(cx);
  assert.ok(reads.every((p) => p === CHANGELOG_PATH), reads.join(","));
  assert.equal(execs, 0);
  assert.equal(fetches, 0);
});

test("AC30: a missing file is still only the one path, never a second attempt elsewhere", async () => {
  const reads = [];
  state.readTextFile = (path) => { reads.push(path); return realRead(path); };
  await mountRelease({ page: "notes", versions: ["1.3.0"] });
  assert.deepEqual([...new Set(reads)], [CHANGELOG_PATH]);
});

// ---------- no hex color (AC22) ----------

for (const file of ["release-view.js", "welcome.js"]) {
  test(`AC22: ${file} has no hex color literal`, () => {
    const source = readFileSync(new URL(`../mods/herdsidian/${file}`, import.meta.url), "utf8");
    assert.deepEqual(source.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], []);
  });
}

// ---------- the record (AC31) ----------

test("AC31: RELEASE_STORE is herdsidian.release", async () => {
  assert.equal((await release()).RELEASE_STORE, "herdsidian.release");
  assert.equal(RELEASE, "herdsidian.release");
});

test("AC31: every record the gate writes has exactly welcomed and lastSeen, written whole", async () => {
  const { releaseGate } = await release();
  const rows = [
    { record: undefined, existing: false },
    { record: null, existing: true },
    { record: { welcomed: true, lastSeen: "1.2.0" }, existing: true },
    { record: { welcomed: false, lastSeen: "1.1.0", extra: 1 }, existing: false },
    { record: { welcomed: true, lastSeen: "abc" }, existing: false },
    { record: "oops", existing: false },
  ];
  for (const input of rows) {
    const { record } = releaseGate({ ...input, installed: "1.4.0", releases: ["1.4.0", "1.3.0", "1.2.0", "1.1.0", "1.0.0"] });
    assert.ok(record, JSON.stringify(input));
    assert.deepEqual(Object.keys(record).sort(), ["lastSeen", "welcomed"], JSON.stringify(input));
    assert.equal(typeof record.welcomed, "boolean");
    assert.equal(record.lastSeen, "1.4.0");
  }
});

test("AC31: a fresh install records welcomed true, an existing one records welcomed false", async () => {
  const { releaseGate } = await release();
  const gate = (existing) => releaseGate({ record: undefined, existing, installed: "1.4.0" }).record;
  assert.deepEqual(gate(false), { welcomed: true, lastSeen: "1.4.0" });
  assert.deepEqual(gate(true), { welcomed: false, lastSeen: "1.4.0" });
});

// ---------- the keyboard (Herdr may take it back right after the window opens) ----------

test("the window focuses its handle at open and once more after a short timer", async () => {
  await mountRelease({ page: "welcome" });
  const { ReleaseWindow } = await import("../mods/herdsidian/release-view.js");
  const { fakeCx } = await import("./support/onboarding-kit.js");
  const cx = fakeCx(), timers = [];
  let focused = 0;
  cx.focus_handle = () => ({ focus: () => { focused += 1; } });
  cx.timer = { after: (ms, fn) => { timers.push({ ms, fn }); }, every() {} };
  new ReleaseWindow(cx);
  assert.equal(focused, 1, "focused at open");
  assert.equal(timers.length, 1, "one refocus timer");
  assert.ok(timers[0].ms > 0 && timers[0].ms <= 1000);
  timers[0].fn();
  assert.equal(focused, 2, "focused again after the timer");
});

test("the window does not refocus after it was closed", async () => {
  await mountRelease({ page: "welcome" });
  const { ReleaseWindow } = await import("../mods/herdsidian/release-view.js");
  const { fakeCx } = await import("./support/onboarding-kit.js");
  const cx = fakeCx(), timers = [];
  let focused = 0;
  cx.focus_handle = () => ({ focus: () => { focused += 1; } });
  cx.timer = { after: (ms, fn) => { timers.push(fn); }, every() {} };
  const view = new ReleaseWindow(cx);
  view.closed();
  timers[0]();
  assert.equal(focused, 1);
});
