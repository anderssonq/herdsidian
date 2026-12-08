// A huge untracked folder must not list every file on each refresh: past UNTRACKED_LIMIT the watch reads again with
// --untracked-files=normal, so a new folder is one "dir/" row, and the tab says so.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mount, fakeGit, reset, world, state, findById, walk, texts, settle } from "./support/changes-kit.js";
import * as changes from "../mods/herdsidian/changes.js";

// A namespace import: a missing export fails its own test, not the whole file.
const { MAX_ROWS, statusArgs, tooManyUntracked } = changes;
const LIMIT = 5000; // the contract value, so a missing export does not skew the mounted cases

beforeEach(reset);

const REPO = "/work/repo";
const LINE = "Too many new files: new folders show as one row";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await sleep(15);
  }
  assert.fail(`timed out waiting for ${what}`);
}

const untracked = (n) => Array.from({ length: n }, () => ({ kind: "untracked" }));

test("UNTRACKED_LIMIT is 5000", () => {
  assert.equal(changes.UNTRACKED_LIMIT, 5000);
});

test("tooManyUntracked: 5000 untracked is not too many, 5001 is", () => {
  assert.equal(typeof tooManyUntracked, "function");
  assert.equal(tooManyUntracked(untracked(5000)), false);
  assert.equal(tooManyUntracked(untracked(5001)), true);
  assert.equal(tooManyUntracked([]), false);
});

test("tooManyUntracked counts only untracked entries", () => {
  assert.equal(typeof tooManyUntracked, "function");
  const mixed = [...untracked(5000), ...Array.from({ length: 100 }, () => ({ kind: "modified" }))];
  assert.equal(tooManyUntracked(mixed), false);
  assert.equal(tooManyUntracked([...mixed, { kind: "untracked" }]), true);
  assert.equal(tooManyUntracked(Array.from({ length: 6000 }, () => ({ kind: "modified" }))), false);
});

test("statusArgs: the default stays all, normal changes only the last item", () => {
  const base = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", "/r", "status", "--porcelain=v1", "-z", "--branch"];
  assert.deepEqual(statusArgs("/r"), [...base, "--untracked-files=all"]);
  assert.deepEqual(statusArgs("/r", "all"), [...base, "--untracked-files=all"]);
  assert.deepEqual(statusArgs("/r", "normal"), [...base, "--untracked-files=normal"]);
});

// A porcelain text of `n` untracked files under big/, or one big/ row.
const porcelainFiles = (n) => "## main\0" + Array.from({ length: n }, (_v, i) => `?? big/f${i}.txt\0`).join("");
const porcelainFolder = "## main\0?? big/\0";

// A scene whose fake git answers `status` by the --untracked-files= value it was asked with.
function scene(n) {
  Object.assign(world, { spaces: [{ id: "s1", active: true, folder: REPO }], panes: [{ pane: "p1", cwd: REPO }], focused: { pane: "p1" } });
  state.shared["herdsidian.sidebar"] = { tab: "changes" };
  const fake = fakeGit({ status: "## main\0" });
  const inner = state.exec;
  const asked = [];
  state.exec = (cmd, args, opts) => {
    if (cmd === "git" && args.includes("status")) {
      const mode = args.find((a) => a.startsWith("--untracked-files="))?.split("=")[1];
      asked.push(mode);
      return Promise.resolve({ stdout: mode === "normal" ? porcelainFolder : porcelainFiles(n), stderr: "", code: 0 });
    }
    return inner(cmd, args, opts);
  };
  return { m: mount(), asked };
}
const rowIds = (tree) => walk(tree).map((n) => n.nodeId).filter((id) => /^change-/.test(id ?? ""));
const ready = async (m) => until(() => { const t = m.render(); return m.watch.data.state === "ready" && t; }, "a ready read");

test("5001 untracked: a second read with normal gives one big/ row, collapsed, and the line shows", async () => {
  const { m, asked } = scene(LIMIT + 1);
  m.render();
  await ready(m);
  await settle();
  const tree = m.render();
  assert.deepEqual(asked.slice(0, 2), ["all", "normal"]);
  const d = m.watch.data;
  assert.equal(d.collapsed, true);
  assert.equal(d.count, 1);
  assert.deepEqual(d.files.map((f) => [f.path, f.status]), [["big/", "untracked"]]);
  assert.deepEqual(d.xy, ["??"]);
  assert.equal(rowIds(tree).length, 1);
  assert.ok(texts(findById(tree, "changes-collapsed")).includes(LINE), "the collapsed line is shown");
});

test("5000 untracked: one read only, not collapsed, no line", async () => {
  const { m, asked } = scene(LIMIT);
  m.render();
  await ready(m);
  await settle();
  const tree = m.render();
  assert.ok(asked.length >= 1);
  assert.ok(asked.every((mode) => mode === "all"), `only "all" reads, got ${asked}`);
  const d = m.watch.data;
  assert.equal(d.collapsed, false);
  assert.equal(d.count, LIMIT);
  assert.equal(findById(tree, "changes-collapsed"), null);
  assert.ok(!texts(tree).includes(LINE));
});

test("past MAX_ROWS rows, files are capped and xy has as many items as files, collapsed or not", async () => {
  assert.ok(MAX_ROWS < LIMIT);
  const { m } = scene(LIMIT);
  m.render();
  await ready(m);
  const d = m.watch.data;
  assert.equal(d.files.length, MAX_ROWS);
  assert.equal(d.xy.length, d.files.length);
  assert.equal(d.count, LIMIT);
});

// A real git: normal folds a new folder to one row, all lists every file.
test("real git: statusArgs(dir, normal) gives newdir/, the default gives every file", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-untracked-")));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    mkdirSync(join(dir, "newdir"));
    writeFileSync(join(dir, "newdir", "a.txt"), "a");
    writeFileSync(join(dir, "newdir", "b.txt"), "b");
    const run = (args) => execFileSync("git", args, { encoding: "utf8" }).split("\0").filter((p) => p && !p.startsWith("## "));
    assert.deepEqual(run(statusArgs(dir, "normal")), ["?? newdir/"]);
    assert.deepEqual(run(statusArgs(dir)), ["?? newdir/a.txt", "?? newdir/b.txt"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
