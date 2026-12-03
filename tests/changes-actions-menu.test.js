// The right-click menu of a Changes row (AC3): the popup the tab opens, the one request it posts, the routing in Notes'
// consume step, and the rules that make a stale or forged request run nothing. Written from the spec and the plan's
// contracts, over the kit's fake git, a real TextMenus and the real popup (TextMenu). Every "nothing runs" test has a control.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, findById, walk, fakeCx, deferred, fakeOps, FULL, fakeChanges, mountBoth, reset } from "./support/changes-actions-kit.js";

// The stubs load with the kit, so the mods that import the runtimes load after it.
const { TextMenu } = await import("../mods/herdsidian/text-menu-view.js");
const { TEXT_ACTION_KEY, textMenuItems } = await import("../mods/herdsidian/text-menu.js");

const ROOT = "/work/repo";
const ids = (items) => items.map((r) => (r.sep ? "-" : r.id));

beforeEach(() => {
  reset();
  state.toasts = []; state.overlays = []; state.closed = []; state.props = {}; state.shared = {};
  state.viewport = { width: 1440, height: 900 };
});

async function until(fn, what) {
  for (let i = 0; i < 50; i++) {
    const value = fn();
    if (value) return value;
    await settle();
  }
  return assert.fail(`timed out waiting for ${what}`);
}

const TABLE = {
  "a.txt": { xy: " M", add: 1, del: 0 },
  "b.txt": { xy: "M ", add: 2, del: 1 },
  "c.txt": { xy: "MM", add: 1, del: 1 },
  "d.txt": { xy: "UU", add: 1, del: 1 },
  "n.txt": { xy: "??" },
};

async function scene({ table = TABLE, ops = [], ...spec } = {}) {
  fakeOps(ops);
  const fake = fakeChanges({ root: ROOT, table, ...spec });
  const both = mountBoth({ theme: FULL });
  both.render("changes");
  await settle();
  return { fake, both };
}

const render = (s) => s.both.render("changes");
const rowOf = (s, path) => findById(render(s), `change-${path}`);

// A right-click on the row; the model the host's textMenu gave the real TextMenus is in the overlay it opened.
function menuOf(s, path) {
  const before = state.overlays.length;
  s.both.rightClick(rowOf(s, path));
  assert.equal(state.overlays.length, before + 1, "one popup overlay opened");
  const overlay = state.overlays.at(-1);
  return { overlay, model: overlay.spec.props.textMenu };
}

// The popup as Herdr opens it, drawn from the overlay's props.
function popup(overlay) {
  state.props = { overlay: overlay.id, textMenu: overlay.spec.props.textMenu };
  const cx = fakeCx();
  const menu = new TextMenu(cx);
  return { cx, menu, tree: menu.render() };
}

const choose = (s, path, id) => {
  const { overlay } = menuOf(s, path);
  const p = popup(overlay);
  p.menu.choose(id, p.cx);
  return state.shared[TEXT_ACTION_KEY];
};

const consume = async (s) => { s.both.consume(); await settle(); };
const flags = (model) => Object.fromEntries(model.items.filter((r) => !r.sep).map((r) => [r.id, r.disabled]));
const post = (request) => { state.shared[TEXT_ACTION_KEY] = { id: `r-${Math.random()}`, at: Date.now(), ...request }; };

// ---- the popup's rows

test("AC3 a right-click on a row opens one popup overlay with the rows in order", async () => {
  const s = await scene();
  const { model } = menuOf(s, "c.txt");
  assert.deepEqual(ids(model.items), ["stage", "unstage", "discard", "-", "open-files", "copy-rel", "copy-path"]);
  assert.deepEqual(model.items.filter((r) => !r.sep).map((r) => r.label), ["Stage", "Unstage", "Discard changes…", "Open in Files", "Copy relative path", "Copy full path"]);
  assert.deepEqual(model.texts, { "copy-rel": "c.txt", "copy-path": `${ROOT}/c.txt` });
});

const FLAGS = [
  ["an unstaged file", "a.txt", { stage: false, unstage: true, discard: false }],
  ["a staged file", "b.txt", { stage: true, unstage: false, discard: false }],
  ["a partly staged file", "c.txt", { stage: false, unstage: false, discard: false }],
  ["a conflicted file", "d.txt", { stage: true, unstage: true, discard: true }],
];
for (const [name, path, expected] of FLAGS) {
  test(`AC3 ${name}: Stage, Unstage and Discard changes… are disabled as the row's state says; the copy rows stay enabled`, async () => {
    const s = await scene();
    const got = flags(menuOf(s, path).model);
    assert.deepEqual({ stage: got.stage, unstage: got.unstage, discard: got.discard }, expected);
    assert.deepEqual([got["copy-rel"], got["copy-path"]], [false, false]);
  });
}

test("AC3 during an operation Discard changes… is disabled and Stage is not; on a remote machine an untracked file's Discard is disabled", async () => {
  const merging = await scene({ ops: ["MERGE_HEAD"] });
  await merging.both.apply();
  const got = flags(menuOf(merging, "c.txt").model);
  assert.equal(got.discard, true);
  assert.equal(got.stage, false);
  state.overlays = [];
  const remote = await scene({ on: "work-box" });
  assert.equal(flags(menuOf(remote, "n.txt").model).discard, true);
  assert.equal(flags(menuOf(remote, "a.txt").model).discard, false, "control: a tracked modified file");
});

test("AC26 while a write is held every action row of another row is disabled", async () => {
  const hold = deferred();
  const s = await scene({ write: () => hold.promise });
  s.both.rightClick(rowOf(s, "a.txt"));
  const first = popup(state.overlays.at(-1));
  first.menu.choose("stage", first.cx);
  await consume(s);
  assert.equal(s.fake.writes().length, 1, "the Stage write is held");
  const got = flags(menuOf(s, "c.txt").model);
  assert.deepEqual([got.stage, got.unstage, got.discard], [true, true, true]);
  hold.resolve({ stdout: "", stderr: "", code: 0 });
  await settle();
});

// ---- the popup's request

test("AC3 the popup's Stage click writes one request to herdsidian.text-action with a target of exactly surface, root, on, path and rev", async () => {
  const s = await scene();
  const request = choose(s, "a.txt", "stage");
  assert.equal(request.op, "stage");
  assert.deepEqual(Object.keys(request.target).sort(), ["on", "path", "rev", "root", "surface"]);
  assert.deepEqual(request.target, { surface: "change", root: ROOT, on: null, path: "a.txt", rev: s.both.watch.rev });
  assert.deepEqual(state.closed, [state.overlays.at(-1).id], "the popup closed");
  assert.equal(JSON.stringify(request).includes(" M"), false, "no XY pair in the request");
});

test("AC3 the request carries the machine of a remote row", async () => {
  const s = await scene({ on: "work-box" });
  assert.equal(choose(s, "a.txt", "stage").target.on, "work-box");
});

test("AC3 a copy row writes the clipboard in the popup and posts no request", async () => {
  const s = await scene();
  const { overlay } = menuOf(s, "a.txt");
  const p = popup(overlay);
  p.menu.choose("copy-path", p.cx);
  assert.deepEqual(p.cx.clipboard, [`${ROOT}/a.txt`]);
  assert.equal(state.shared[TEXT_ACTION_KEY], undefined);
});

// ---- the routing in Notes' consume

test("AC3 Notes' consume routes the Stage request once: S1 runs for that row", async () => {
  const s = await scene();
  choose(s, "a.txt", "stage");
  await consume(s);
  assert.deepEqual(s.fake.writes().map(([, args]) => args), [["-C", ROOT, "--literal-pathspecs", "add", "--", "a.txt"]]);
  await consume(s);
  await consume(s);
  assert.equal(s.fake.writes().length, 1, "a request runs once");
});

test("AC3 Unstage runs U1 for the row", async () => {
  const s = await scene();
  choose(s, "b.txt", "unstage");
  await consume(s);
  const writes = s.fake.writes().map(([, args]) => args);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].slice(0, 3), ["-C", ROOT, "--literal-pathspecs"]);
  assert.ok(writes[0].includes("restore") && writes[0].includes("--staged") && writes[0].at(-1) === "b.txt");
});

test("AC3 'Discard changes…' opens the card in the Changes tab and runs nothing", async () => {
  const s = await scene();
  choose(s, "a.txt", "discard");
  await consume(s);
  const tree = await until(() => findById(render(s), "changes-confirm") && render(s), "the card");
  assert.ok(texts(findById(tree, "changes-confirm-text"))[0].startsWith("Discard all changes to a.txt?"));
  assert.deepEqual(s.fake.writes(), []);
  assert.deepEqual(s.fake.trashed, []);
});

const texts = (node) => walk(node).flatMap((n) => n.kids.filter((k) => typeof k === "string"));

// ---- a request that does not match runs nothing (control: the right one runs)

const OPS = ["stage", "discard"];
const FORGED = [
  ["another root", (t) => ({ ...t, root: "/work/other" })],
  ["another machine", (t) => ({ ...t, on: "work-box" })],
  ["another path", (t) => ({ ...t, path: "b.txt" })],
  ["another rev", (t) => ({ ...t, rev: t.rev + 1 })],
];
for (const op of OPS) {
  for (const [name, change] of FORGED) {
    test(`AC3 a ${op} request with ${name} runs nothing after the tab opened a menu`, async () => {
      const s = await scene();
      const { model } = menuOf(s, "a.txt");
      post({ op, target: change(model.target) });
      await consume(s);
      assert.deepEqual(s.fake.writes(), []);
      assert.equal(findById(render(s), "changes-confirm"), null, "no card");
    });
  }

  test(`AC3 a ${op} request older than 5 s runs nothing; a fresh one with the same target does (control)`, async () => {
    const s = await scene();
    const { model } = menuOf(s, "a.txt");
    post({ op, target: model.target, at: Date.now() - 6000 });
    await consume(s);
    assert.deepEqual(s.fake.writes(), []);
    assert.equal(findById(render(s), "changes-confirm"), null);
    post({ op, target: model.target });
    await consume(s);
    if (op === "stage") assert.equal(s.fake.writes().length, 1);
    else assert.ok(await until(() => findById(render(s), "changes-confirm"), "the card"));
  });

  test(`AC3 a ${op} request with no menu opened by the tab runs nothing`, async () => {
    const s = await scene();
    const target = { surface: "change", root: ROOT, on: null, path: "a.txt", rev: s.both.watch.rev };
    post({ op, target });
    await consume(s);
    assert.deepEqual(s.fake.writes(), []);
    assert.equal(findById(render(s), "changes-confirm"), null);
    // Control: once the tab has opened the menu for that row, the same target runs.
    menuOf(s, "a.txt");
    post({ op, target });
    await consume(s);
    if (op === "stage") assert.equal(s.fake.writes().length, 1);
    else assert.ok(await until(() => findById(render(s), "changes-confirm"), "the card"));
  });

  test(`AC3 a ${op} request for a surface other than change runs nothing`, async () => {
    const s = await scene();
    const { model } = menuOf(s, "a.txt");
    post({ op, target: { ...model.target, surface: "diff" } });
    await consume(s);
    assert.deepEqual(s.fake.writes(), []);
    assert.equal(findById(render(s), "changes-confirm"), null);
  });
}

test("AC27 a Stage request for a row whose XY changed after the menu opened runs nothing (the press checks the latest read)", async () => {
  const s = await scene();
  const { model } = menuOf(s, "a.txt");
  s.fake.set({ "a.txt": { xy: "MM" } });
  await s.both.apply();
  post({ op: "stage", target: model.target });
  await consume(s);
  assert.deepEqual(s.fake.writes(), []);
});

// ---- the four old surfaces

test("the four old surfaces give the same rows as before", () => {
  assert.deepEqual(ids(textMenuItems("read", [])), ["copy", "copy-md", "send", "-", "copy-path", "edit"]);
  assert.deepEqual(ids(textMenuItems("edit", [])), ["cut", "copy", "paste", "select-all", "-", "send", "copy-path"]);
  assert.deepEqual(ids(textMenuItems("file", [])), ["copy", "select-all", "-", "copy-ref", "copy-rel", "copy-path", "send"]);
  assert.deepEqual(ids(textMenuItems("diff", [])), ["copy-line", "copy-hunk", "-", "copy-ref", "copy-path", "open-files"]);
});
