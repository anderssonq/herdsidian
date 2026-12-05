// How the Notes tree loads: Obsidian's order, only the folders that changed, and one load at a time.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, settle } from "./support/mod-stubs.js";

// The watch a test drives: each call waits for batch().
let waiting = [], rejecting = [];
globalThis.__herdsidianStubs.herdr.watchFolder = () => new Promise((resolve, reject) => { waiting.push(resolve); rejecting.push(reject); });
const { default: Notes } = await import("../mods/herdsidian/main.js");

const VAULT = "/vault/load", SPACE = `${VAULT}/.obsidian/workspace.json`;
const workspace = (sortOrder) => JSON.stringify({ left: { type: "leaf", state: { type: "file-explorer", state: { sortOrder } } } });
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });

// folders: path -> [names], a name ending in "/" is a folder. listed: the folders read, in order. hold: what a root read waits for.
let folders, listed, finds, stats, hold, slow;
beforeEach(() => {
  waiting = []; rejecting = []; listed = []; finds = 0; stats = 0; hold = null; slow = {};
  folders = { "": ["b.md", "a.md", "Docs/", "Log/"], Docs: ["d2.md", "d10.md"], Log: ["l.md"] };
  state.shared = {}; state.files = {}; state.layout = { id: "root", children: [] };
  state.exec = async (cmd, args) => {
    if (cmd === "sh" && args[1].includes("for p in")) {
      const rel = args[3].slice(VAULT.length + 1);
      listed.push(rel);
      if (rel === "" && hold) await hold;
      const names = folders[rel];
      if (slow[rel]) { const wait = slow[rel]; delete slow[rel]; await wait; } // the answer was computed before the wait
      if (!names) return { code: 1, stdout: "", stderr: "no folder" };
      return ok(names.map((n) => (n.endsWith("/") ? `d\0${n.slice(0, -1)}\0` : `f\0${n}\0`)).join(""));
    }
    if (cmd === "find") { finds++; return ok(Object.entries(folders).flatMap(([d, list]) => list.filter((n) => n.endsWith(".md")).map((n) => `${VAULT}/${d ? `${d}/` : ""}${n}\n`)).join("")); }
    if (cmd === "stat") { stats++; return ok(args.slice(2).map((p, i) => `${100 + i} ${200 - i} ${p}\n`).join("")); }
    return ok();
  };
  localStorage.setItem("vault", VAULT);
});

const mount = async (open = []) => {
  const view = new Notes(), cx = fakeCx();
  view.init({}, cx);
  await settle();
  for (const path of open) view.toggle(path, cx);
  await settle();
  listed = []; finds = 0; stats = 0;
  return { view, cx };
};
const batch = async (...paths) => { waiting.pop()(paths); await settle(); };
const shown = (view, path = "") => view.entries.get(path).map((e) => e.name);

test("with no Obsidian the tree goes by name, with no time read", async () => {
  const { view } = await mount(["Docs"]);
  assert.deepEqual(shown(view), ["Docs", "Log", "a.md", "b.md"]);
  assert.deepEqual(shown(view, "Docs"), ["d2.md", "d10.md"]);
  assert.equal(stats, 0);
});

test("the order chosen in Obsidian is used, and followed when it changes", async () => {
  state.files[SPACE] = workspace("byCreatedTime");
  const { view } = await mount();
  assert.deepEqual(shown(view), ["Docs", "Log", "a.md", "b.md"]);
  state.files[SPACE] = workspace("byModifiedTime");
  await batch(SPACE);
  assert.deepEqual(shown(view), ["Docs", "Log", "b.md", "a.md"]);
});

test("Obsidian rewriting its workspace with the same order loads nothing", async () => {
  state.files[SPACE] = workspace("alphabetical");
  await mount(["Docs"]);
  await batch(SPACE);
  assert.deepEqual([listed, finds], [[], 0]);
});

test("a changed note reads only its folder; a batch that names the vault reads all the open ones", async () => {
  const { view } = await mount(["Docs", "Log"]);
  folders.Log.push("new.md");
  await batch(`${VAULT}/Log/new.md`);
  assert.deepEqual(listed, ["Log"]);
  assert.deepEqual(shown(view, "Log"), ["l.md", "new.md"]);
  assert.ok(view.all.includes("Log/new.md"));
  listed = [];
  await batch(VAULT);
  assert.deepEqual(listed.sort(), ["", "Docs", "Log"]);
});

test("a folder that is gone closes", async () => {
  const { view } = await mount(["Docs"]);
  delete folders.Docs;
  folders[""] = folders[""].filter((n) => n !== "Docs/");
  await batch(`${VAULT}/Docs`);
  assert.deepEqual([...view.folders], []);
  assert.deepEqual(shown(view), ["Log", "a.md", "b.md"]);
});

test("batches that come during a load make one more load, with all of them", async () => {
  const { view, cx } = await mount(["Docs", "Log"]);
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  view.load(cx);
  await settle();
  listed = [];
  folders.Docs.push("x.md"); folders.Log.push("y.md");
  for (const path of ["Docs/x.md", "Log/y.md", "Log/y.md"]) view.load(cx, [`${VAULT}/${path}`]);
  await settle();
  assert.deepEqual(listed, [], "nothing runs beside the load in progress");
  release(); hold = null;
  await settle();
  assert.deepEqual(listed.sort(), ["Docs", "Log"]);
  assert.equal(finds, 2);
  assert.ok(shown(view, "Docs").includes("x.md") && shown(view, "Log").includes("y.md"));
});

test("a failed load is followed by one of everything, and another vault does not wait for a load that hangs", async () => {
  const { view, cx } = await mount(["Docs"]);
  const root = folders[""];
  delete folders[""];
  view.load(cx);
  await settle();
  assert.match(view.error, /no folder/);
  folders[""] = root; listed = [];
  await batch(`${VAULT}/Docs/d2.md`);
  assert.deepEqual([listed.sort(), view.error], [["", "Docs"], null]);
  hold = new Promise(() => {});
  view.load(cx);
  await settle();
  hold = null;
  view.setVault("/vault/load-2", cx);
  await settle();
  assert.equal(view.loading, null);
});

const gate = () => { let open; const wait = new Promise((resolve) => { open = resolve; }); return { wait, open }; };

test("after a failed load everything is read again, also when something else cleared the error", async () => {
  const { view } = await mount(["Docs", "Log"]);
  const root = folders[""];
  delete folders[""];
  folders.Log.push("new.md");
  await batch(`${VAULT}/Log/new.md`, `${VAULT}/b.md`);
  folders[""] = root;
  view.error = null; // opening or saving a note does this
  await batch(`${VAULT}/Docs/d2.md`);
  assert.ok(shown(view, "Log").includes("new.md"));
});

test("the older answer of an opened folder does not replace what a load read meanwhile", async () => {
  const { view, cx } = await mount();
  const g = gate();
  slow.Docs = g.wait;
  view.toggle("Docs", cx);
  await settle();
  folders.Docs = [...folders.Docs, "new.md"];
  await batch(`${VAULT}/Docs/new.md`);
  g.open();
  await settle();
  assert.ok(shown(view, "Docs").includes("new.md"));
});

test("control: with nothing else read, the slow answer of an opened folder is shown", async () => {
  const { view, cx } = await mount();
  const g = gate();
  slow.Docs = g.wait;
  view.toggle("Docs", cx);
  await settle();
  g.open();
  await settle();
  assert.deepEqual(shown(view, "Docs"), ["d2.md", "d10.md"]);
});

test("the order is followed from a batch that names the vault or the real path of a symlinked one", async () => {
  for (const path of [VAULT, `/private${SPACE}`]) {
    state.files[SPACE] = workspace("byCreatedTime");
    const { view } = await mount();
    state.files[SPACE] = workspace("byModifiedTime");
    await batch(path);
    assert.deepEqual(shown(view), ["Docs", "Log", "b.md", "a.md"], path);
  }
});

test("a half written or unreadable workspace keeps the order", async () => {
  state.files[SPACE] = workspace("byModifiedTime");
  const { view } = await mount();
  state.files[SPACE] = workspace("byModifiedTime").slice(0, -4);
  await batch(SPACE);
  delete state.files[SPACE]; // the stub rejects
  await batch(SPACE);
  assert.equal(view.order, "byModifiedTime");
  assert.deepEqual(listed, []);
});

test("another vault reads its own order, and the old vault's load ends with no effect on it", async () => {
  state.files[SPACE] = workspace("byModifiedTime");
  const { view, cx } = await mount();
  const g = gate(), other = gate();
  slow[""] = g.wait;
  view.load(cx);
  await settle();
  slow[""] = other.wait; // the next root read waits too
  view.setVault(VAULT, cx); // the same folder chosen again: a load of its own
  await settle();
  const own = view.loading;
  assert.ok(own);
  g.open();
  await settle();
  assert.equal(view.loading, own, "the new load is still the one in progress");
  other.open();
  await settle();
  assert.equal(view.loading, null);
  state.files["/vault/load-3/.obsidian/workspace.json"] = workspace("alphabeticalReverse");
  view.setVault("/vault/load-3", cx);
  await settle();
  assert.equal(view.order, "alphabeticalReverse");
});

test("a rename during a load: the list read before it is not shown", async () => {
  const { view, cx } = await mount();
  const g = gate();
  slow[""] = g.wait;
  view.load(cx);
  await settle();
  folders[""] = ["renamed.md"];
  view.pathEpoch++;
  const seen = [], set = view.entries.set.bind(view.entries);
  view.entries.set = (path, list) => { seen.push(list.map((e) => e.name)); return set(path, list); };
  g.open();
  await settle();
  assert.deepEqual(seen, [["renamed.md"]]);
});

test("after a watch outage the order is read again", async () => {
  state.files[SPACE] = workspace("byCreatedTime");
  const { view, cx } = await mount();
  cx.sleep = async () => {};
  rejecting.pop()(new Error("no watch"));
  await settle();
  state.files[SPACE] = workspace("byModifiedTime");
  await batch(`${VAULT}/a.md`);
  assert.equal(view.order, "byModifiedTime");
});

test("a folder that could not be read when opened is read by the next load, whatever changed", async () => {
  const { view, cx } = await mount(["Log"]);
  const docs = folders.Docs;
  delete folders.Docs;
  view.toggle("Docs", cx);
  await settle();
  assert.match(view.error, /no folder/);
  folders.Docs = docs;
  await batch(`${VAULT}/Log/l.md`);
  assert.deepEqual(shown(view, "Docs"), ["d2.md", "d10.md"]);
});

test("opened, closed and opened again: the newest answer is shown, in any order of arrival", async () => {
  const { view, cx } = await mount();
  const first = gate(), second = gate();
  slow.Docs = first.wait;
  view.toggle("Docs", cx);
  await settle();
  view.toggle("Docs", cx);
  folders.Docs = [...folders.Docs, "new.md"];
  slow.Docs = second.wait;
  view.toggle("Docs", cx);
  await settle();
  first.open();
  await settle();
  second.open();
  await settle();
  assert.ok(shown(view, "Docs").includes("new.md"));
});
