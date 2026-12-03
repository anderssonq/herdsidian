// The pure rules of the Changes actions (AC3, AC6, AC10, AC25, AC29 to AC34): the row class from the XY pair, the stage mark,
// the offered actions, the disabled reasons and their order, the XY list of a status read, the card texts, the outcomes,
// the write flags and the right-click menu. Written from the spec and the plan's contracts. Modules load lazily, so a
// missing export fails one test, not the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tempRepo, git, put } from "./support/changes-actions-kit.js";
import { QUIET, parseStatus } from "../mods/herdsidian/changes.js";
import { statusArgs2 } from "../mods/herdsidian/git-log.js";
import * as menu from "../mods/herdsidian/text-menu.js";

let mod = null, failure = null;
try { mod = await import("../mods/herdsidian/changes-actions.js"); } catch (e) { failure = e; }
const api = () => { if (failure) throw failure; return mod; };

const ROOT = "/work/repo";
const row = (xy, path = "a.txt", from = null) => ({ path, from, xy });
const ctx = (over = {}) => ({ busy: null, op: null, on: null, ...over });

const CLASSES = {
  modified: [" M", " T", "M ", "T ", "MM", "MT", "TM", "TT"],
  deleted: [" D", "D ", "MD", "TD"],
  added: ["A ", "AM", "AT", "AD", " A"],
  renamed: ["R ", "RM", "RT", "RD"],
  copied: ["C ", "CM", "CT", "CD"],
  conflict: ["DD", "AU", "UD", "UA", "DU", "AA", "UU"],
};
const OUTSIDE = ["", undefined, " R", " C", "!!", "XX"];

// ---- classOf (Decision 4)

for (const [kind, pairs] of Object.entries(CLASSES)) {
  for (const xy of pairs) {
    test(`AC29 classOf("${xy}") is ${kind}`, () => assert.equal(api().classOf(xy, "a.txt"), kind));
  }
}

test("classOf: ?? is untracked for a file and folder for a path that ends with /", () => {
  assert.equal(api().classOf("??", "a.txt"), "untracked");
  assert.equal(api().classOf("??", "dir/sub/a.txt"), "untracked");
  assert.equal(api().classOf("??", "dir/"), "folder");
  assert.equal(api().classOf("??", "dir/sub/"), "folder");
});

for (const xy of OUTSIDE) {
  test(`AC29 classOf(${JSON.stringify(xy)}) outside the table is unsupported`, () => assert.equal(api().classOf(xy, "a.txt"), "unsupported"));
}

// ---- stageMark (AC6)

const MARKS = {
  staged: ["M ", "T ", "D ", "A ", "R ", "C "],
  partly: ["MM", "MT", "TM", "TT", "MD", "TD", "AM", "AT", "AD", "RM", "RT", "RD", "CM", "CT", "CD"],
  none: [" M", " T", " D", " A", "??", "UU", "DD", "AA", " R", "!!"],
};
for (const [name, pairs] of Object.entries(MARKS)) {
  for (const xy of pairs) {
    test(`AC6 stageMark("${xy}") is ${name}`, () => assert.equal(api().stageMark(xy, "a.txt"), name === "none" ? null : name));
  }
}

test("AC6 stageMark of an untracked folder is none", () => assert.equal(api().stageMark("??", "dir/"), null));

// ---- offered (AC32)

const OFFER = {
  stage: ["discard", "stage"],
  unstage: ["discard", "unstage"],
  all: ["discard", "unstage", "stage"],
};
const OFFERED = {
  stage: [" M", " T", " D", " A", "??"],
  unstage: ["M ", "T ", "D ", "A ", "R ", "C "],
  all: ["MM", "MT", "TM", "MD", "AM", "AD", "RM", "RD", "CM", "UU", "DD", "AA", "AU"],
};
for (const [name, pairs] of Object.entries(OFFERED)) {
  for (const xy of pairs) {
    test(`AC32 offered("${xy}") is ${OFFER[name].join(", ")}, in draw order`, () => assert.deepEqual(api().offered(xy, "a.txt"), OFFER[name]));
  }
}

test("AC32 an untracked folder still offers Discard (drawn disabled) and Stage, never Unstage", () => {
  assert.deepEqual(api().offered("??", "dir/"), ["discard", "stage"]);
});

test("AC32 Stage is never offered when Y is a space; Unstage is never offered when X is a space or ?", () => {
  for (const xy of Object.values(CLASSES).flat().concat("??")) {
    const got = api().offered(xy, "a.txt");
    if (xy[1] === " ") assert.equal(got.includes("stage"), false, xy);
    if (xy[0] === " " || xy[0] === "?") assert.equal(got.includes("unstage"), false, xy);
  }
});

// ---- reasonOf (AC29 to AC31 and the order of the plan)

const ACTIONS = ["discard", "unstage", "stage"];
const PULL = { action: "pull", root: ROOT, on: null };

test("reasons control: a row with nothing in the way gives no reason, for all three actions", () => {
  for (const action of ACTIONS) assert.equal(api().reasonOf(action, row("MM"), ctx()), null, action);
});

test("AC26 reason 1: a busy lock gives '<Label> is running' for all three actions", () => {
  assert.equal(api().reasonOf("stage", row("MM"), ctx({ busy: PULL })), "Pull is running");
  assert.equal(api().reasonOf("unstage", row("MM"), ctx({ busy: PULL })), "Pull is running");
  assert.equal(api().reasonOf("discard", row("MM"), ctx({ busy: PULL })), "Pull is running");
  assert.equal(api().reasonOf("stage", row("MM"), ctx({ busy: { action: "discard", root: ROOT, on: null } })), "Discard is running");
  assert.equal(api().reasonOf("discard", row("MM"), ctx({ busy: { action: "stage", root: ROOT, on: null } })), "Stage is running");
  assert.equal(api().reasonOf("stage", row("MM"), ctx({ busy: { action: "unstage", root: ROOT, on: null } })), "Unstage is running");
});

test("AC29 reason 2: a conflicted row gives 'Resolve the conflict first' for all three actions", () => {
  for (const xy of CLASSES.conflict) {
    for (const action of ACTIONS) assert.equal(api().reasonOf(action, row(xy), ctx()), "Resolve the conflict first", `${action} ${xy}`);
  }
});

test("reason 3: an XY outside the table gives 'Unusual git state: use a terminal' for all three actions", () => {
  for (const xy of [" R", " C", "!!", "XX"]) {
    for (const action of ACTIONS) assert.equal(api().reasonOf(action, row(xy), ctx()), "Unusual git state: use a terminal", `${action} ${xy}`);
  }
});

test("AC30 reason 4: Discard waits for the operation; Stage and Unstage stay enabled", () => {
  for (const op of ["merge", "rebase", "cherry-pick", "revert"]) {
    assert.equal(api().reasonOf("discard", row("MM"), ctx({ op })), `Finish the ${op} first`, op);
    assert.equal(api().reasonOf("stage", row("MM"), ctx({ op })), null, `stage ${op}`);
    assert.equal(api().reasonOf("unstage", row("MM"), ctx({ op })), null, `unstage ${op}`);
  }
});

test("reason 5: Discard of an untracked folder gives 'A whole folder: use a terminal'; Stage of it is enabled", () => {
  assert.equal(api().reasonOf("discard", row("??", "dir/"), ctx()), "A whole folder: use a terminal");
  assert.equal(api().reasonOf("stage", row("??", "dir/"), ctx()), null);
});

test("AC31 reason 6: on a remote machine the Discard that needs the Trash is refused", () => {
  const on = "work-box";
  for (const xy of ["??", "A ", "AM", " A", "AD", "C ", "CM", "R ", "RM"]) {
    assert.equal(api().reasonOf("discard", row(xy), ctx({ on })), "No Trash on a remote machine: use a terminal", xy);
  }
});

test("AC31 control: on a remote machine Stage, Unstage and the Discard of a tracked modified or deleted file work", () => {
  const on = "work-box";
  for (const xy of [" M", "M ", "MM", " D", "D ", "MD"]) assert.equal(api().reasonOf("discard", row(xy), ctx({ on })), null, xy);
  for (const xy of ["??", "A ", "R ", "C "]) {
    assert.equal(api().reasonOf("stage", row(xy), ctx({ on })), null, `stage ${xy}`);
    assert.equal(api().reasonOf("unstage", row(xy), ctx({ on })), null, `unstage ${xy}`);
  }
  assert.equal(api().reasonOf("discard", row("??"), ctx()), null, "the same untracked row on a local repo");
});

test("the order of the reasons: busy, conflict, unusual, operation, folder, remote", () => {
  const on = "work-box";
  assert.equal(api().reasonOf("discard", row("UU"), ctx({ busy: PULL, op: "merge", on })), "Pull is running");
  assert.equal(api().reasonOf("discard", row("UU"), ctx({ op: "merge", on })), "Resolve the conflict first");
  assert.equal(api().reasonOf("discard", row(" R"), ctx({ busy: PULL })), "Pull is running");
  assert.equal(api().reasonOf("discard", row(" R"), ctx({ op: "merge", on })), "Unusual git state: use a terminal");
  assert.equal(api().reasonOf("discard", row("??", "dir/"), ctx({ op: "merge", on })), "Finish the merge first");
  assert.equal(api().reasonOf("discard", row("??", "dir/"), ctx({ on })), "A whole folder: use a terminal");
  assert.equal(api().reasonOf("discard", row("??"), ctx({ op: "rebase", on })), "Finish the rebase first");
  assert.equal(api().reasonOf("discard", row("??"), ctx({ on })), "No Trash on a remote machine: use a terminal");
});

// ---- xyList (AC6: no extra git call; the list is read from the same status text)

test("AC6 xyList: one XY per entry of parseStatus, in the same order, a rename's old path skipped", () => {
  const text = "## main...origin/main\0 M a.txt\0R  new name.txt\0old name.txt\0?? dir/\0A  b.txt\0UU c.txt\0?? with space.txt\0";
  const entries = parseStatus(text).entries;
  assert.equal(entries.length, 6);
  assert.deepEqual(api().xyList(text), [" M", "R ", "??", "A ", "UU", "??"]);
  assert.equal(api().xyList(text).length, entries.length);
});

test("AC6 xyList of an empty status, and of a branch line only, is empty", () => {
  assert.deepEqual(api().xyList(""), []);
  assert.deepEqual(api().xyList("## main\0"), []);
});

test("AC6 xyList on a real git status with a rename, an untracked folder and a path with a space", () => {
  const dir = tempRepo({ files: { "m.txt": "one\n", "old name.txt": "same text\n", "keep.txt": "keep\n" }, commit: true });
  git(dir, "mv", "old name.txt", "new name.txt");
  put(dir, "m.txt", "one\ntwo\n");
  put(dir, "with space.txt", "x\n");
  put(dir, "notes/x.md", "x\n");
  const text = git(dir, "status", "--porcelain=v1", "-z", "--branch");
  const entries = parseStatus(text).entries;
  const xy = api().xyList(text);
  assert.equal(xy.length, entries.length);
  assert.deepEqual(Object.fromEntries(entries.map((e, i) => [e.path, xy[i]])),
    { "new name.txt": "R ", "m.txt": " M", "notes/": "??", "with space.txt": "??" });
});

// ---- confirmOf (AC10), word for word

const CARDS = [
  ["modified", { kind: "modified", path: "src/a.txt", from: null, disk: "file:abc" },
    "Discard all changes to src/a.txt? Staged and unstaged edits go back to the last commit. This cannot be undone.", "Discard"],
  ["deleted", { kind: "deleted", path: "src/a.txt", from: null, disk: "absent" },
    "Restore src/a.txt from the last commit?", "Restore"],
  ["untracked", { kind: "untracked", path: "src/a.txt", from: null, disk: "file:abc" },
    "Move src/a.txt to the Trash? Git does not track it, so the Trash will hold the only copy.", "Move to Trash"],
  ["added, file on disk", { kind: "added", path: "src/a.txt", from: null, disk: "file:abc" },
    "Unstage src/a.txt and move it to the Trash? It is not in the last commit.", "Move to Trash"],
  ["copied, file on disk", { kind: "copied", path: "src/a.txt", from: "src/b.txt", disk: "file:abc" },
    "Unstage src/a.txt and move it to the Trash? It is not in the last commit.", "Move to Trash"],
  ["added, file not on disk", { kind: "added", path: "src/a.txt", from: null, disk: "absent" },
    "Unstage src/a.txt? It is not in the last commit and not on disk.", "Unstage"],
  ["renamed", { kind: "renamed", path: "src/new.txt", from: "src/old.txt", disk: "file:abc" },
    "Undo the rename of src/old.txt to src/new.txt? src/old.txt comes back from the last commit and src/new.txt goes to the Trash.", "Undo rename"],
];
for (const [name, card, text, yes] of CARDS) {
  test(`AC10 confirmOf, ${name}: the text and the button, word for word`, () => {
    assert.deepEqual(api().confirmOf(card), { text, yes });
  });
}

// ---- the outcomes (AC33 to AC35)

const base = (action = "stage") => ({ action, root: ROOT, on: null, path: "a.txt" });
const LOCK_TEXT = [
  "fatal: Unable to create '/work/repo/.git/index.lock': File exists.",
  "hint: Another git process seems to be running in this repository.",
  "hint: Remove the file manually to continue.",
  "",
  "Another git process seems to be running.",
  "line three",
  "line four",
  "line five",
  "line six",
].join("\n");

test("AC33 failedOf: title '<Label> failed', the first 4 non-empty non-hint lines, the full text kept", () => {
  for (const [action, label] of [["stage", "Stage"], ["unstage", "Unstage"], ["discard", "Discard"]]) {
    const out = api().failedOf(base(action), { code: 128, stdout: "", stderr: LOCK_TEXT });
    assert.equal(out.kind, "failed");
    assert.equal(out.title, `${label} failed`);
    assert.deepEqual(out.lines, ["fatal: Unable to create '/work/repo/.git/index.lock': File exists.", "Another git process seems to be running.", "line three", "line four"]);
    assert.equal(out.lines.some((l) => l.trimStart().startsWith("hint:")), false);
    for (const line of LOCK_TEXT.split("\n").filter(Boolean)) assert.ok(out.full.includes(line), `full holds: ${line}`);
    assert.deepEqual([out.action, out.root, out.on, out.path], [action, ROOT, null, "a.txt"]);
  }
});

test("AC33 failedOf: at most 4 lines for a long output; fewer lines stay fewer", () => {
  const long = api().failedOf(base(), { code: 1, stdout: "", stderr: Array.from({ length: 12 }, (_, i) => `row ${i}`).join("\n") });
  assert.equal(long.lines.length, 4);
  const short = api().failedOf(base(), { code: 1, stdout: "", stderr: "one line" });
  assert.deepEqual(short.lines, ["one line"]);
});

test("AC33 failedOf reads stdout when stderr is empty", () => {
  const out = api().failedOf(base(), { code: 1, stdout: "out one\nout two\n", stderr: "" });
  assert.deepEqual(out.lines, ["out one", "out two"]);
});

test("AC34 noAnswerOf: kind no-answer, title '<Label> failed', the 30 s text, never a success", () => {
  const out = api().noAnswerOf(base("unstage"), "spawn failed");
  assert.equal(out.kind, "no-answer");
  assert.equal(out.title, "Unstage failed");
  assert.deepEqual(out.lines, ["Git did not answer in 30 s. Check the repo in a terminal before you try again."]);
  assert.deepEqual([out.action, out.root, out.on, out.path], ["unstage", ROOT, null, "a.txt"]);
});

test("AC35 doneOf: kind done, title '<Label> done'", () => {
  const out = api().doneOf(base(), { code: 0, stdout: "", stderr: "" });
  assert.equal(out.kind, "done");
  assert.equal(out.title, "Stage done");
});

test("notRunOf: kind not-run, title '<Label> did not run', the given text as the one line", () => {
  const out = api().notRunOf(base("discard"), "The file changed. Check again.");
  assert.equal(out.kind, "not-run");
  assert.equal(out.title, "Discard did not run");
  assert.deepEqual(out.lines, ["The file changed. Check again."]);
});

test("AC18 trashFailedOf: an untracked file was not moved; an added, copied or renamed file is out of the index but still on disk", () => {
  const card = (kind) => ({ ...base("discard"), kind });
  const untracked = api().trashFailedOf(card("untracked"), "The item is locked");
  assert.equal(untracked.kind, "failed");
  assert.equal(untracked.title, "Discard failed");
  assert.deepEqual(untracked.lines, ["a.txt was not moved to the Trash: The item is locked"]);
  for (const kind of ["added", "copied", "renamed"]) {
    const out = api().trashFailedOf(card(kind), "The item is locked");
    assert.equal(out.title, "Discard failed", kind);
    assert.deepEqual(out.lines, ["a.txt is out of the index but still on disk: The item is locked"], kind);
  }
});

// ---- AC25: a write carries no read-only flags

test("AC25 control: the status read carries every QUIET flag", () => {
  const args = statusArgs2(ROOT);
  for (const flag of QUIET) assert.ok(args.includes(flag), flag);
});

test("AC25 no git step of a write holds a QUIET flag", () => {
  const steps = [
    ...api().stageSteps(ROOT, row("MM")),
    ...api().unstageSteps(ROOT, row("M "), "1".repeat(40)),
    ...api().discardSteps(ROOT, row(" M"), { head: "1".repeat(40), on: null, onDisk: true }),
  ];
  const git_ = steps.filter((s) => s.kind === "git");
  assert.ok(git_.length >= 3, "the three builders gave git steps");
  for (const step of git_) for (const flag of QUIET) assert.equal(step.args.includes(flag), false, `${flag} in ${step.args.join(" ")}`);
});

// ---- changeMenu (AC3)

const MENU = { root: ROOT, on: null, path: "dir/a.txt", rev: 7, canOpen: true };
const ids = (items) => items.map((r) => (r.sep ? "-" : r.id));

test("AC3 changeMenu: the rows in order with one separator", () => {
  const out = menu.changeMenu({ ...MENU, live: ["stage", "unstage", "discard"] });
  assert.deepEqual(ids(out.items), ["stage", "unstage", "discard", "-", "open-files", "copy-rel", "copy-path"]);
  assert.deepEqual(out.items.filter((r) => !r.sep).map((r) => r.label),
    ["Stage", "Unstage", "Discard changes…", "Open in Files", "Copy relative path", "Copy full path"]);
});

test("AC3 changeMenu: a row that does not apply stays, disabled", () => {
  const out = menu.changeMenu({ ...MENU, live: ["stage"] });
  assert.deepEqual(ids(out.items), ["stage", "unstage", "discard", "-", "open-files", "copy-rel", "copy-path"]);
  const disabled = Object.fromEntries(out.items.filter((r) => !r.sep).map((r) => [r.id, r.disabled]));
  assert.deepEqual(disabled, { stage: false, unstage: true, discard: true, "open-files": false, "copy-rel": false, "copy-path": false });
  const none = menu.changeMenu({ ...MENU, live: [] });
  assert.deepEqual(ids(none.items), ids(out.items));
  assert.deepEqual(none.items.filter((r) => ["stage", "unstage", "discard"].includes(r.id)).map((r) => r.disabled), [true, true, true]);
});

test("AC3 changeMenu: with no Files tab to open, Open in Files is left out and the shape keeps one separator", () => {
  const out = menu.changeMenu({ ...MENU, live: ["stage"], canOpen: false });
  assert.deepEqual(ids(out.items), ["stage", "unstage", "discard", "-", "copy-rel", "copy-path"]);
});

test("AC3 changeMenu: the copy texts are the path and the full path", () => {
  const out = menu.changeMenu({ ...MENU, live: [] });
  assert.deepEqual(out.texts, { "copy-rel": "dir/a.txt", "copy-path": "/work/repo/dir/a.txt" });
});

test("AC3 the target has exactly surface, root, on, path and rev (no XY, no content)", () => {
  const out = menu.changeMenu({ ...MENU, on: "work-box", live: ["stage"] });
  assert.deepEqual(Object.keys(out.target).sort(), ["on", "path", "rev", "root", "surface"]);
  assert.deepEqual(out.target, { surface: "change", root: ROOT, on: "work-box", path: "dir/a.txt", rev: 7 });
});

test("AC3 the three new ops are Notes ops, and the four old layouts keep their rows", () => {
  for (const op of ["stage", "unstage", "discard"]) assert.ok(menu.NOTES_OPS.includes(op), op);
  assert.deepEqual(ids(menu.textMenuItems("read", [])), ["copy", "copy-md", "send", "-", "copy-path", "edit"]);
  assert.deepEqual(ids(menu.textMenuItems("edit", [])), ["cut", "copy", "paste", "select-all", "-", "send", "copy-path"]);
  assert.deepEqual(ids(menu.textMenuItems("file", [])), ["copy", "select-all", "-", "copy-ref", "copy-rel", "copy-path", "send"]);
  assert.deepEqual(ids(menu.textMenuItems("diff", [])), ["copy-line", "copy-hunk", "-", "copy-ref", "copy-path", "open-files"]);
});
