// Changes is read also with a working folder watch, only while someone looks at it: every 30 s and when the window comes back.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, fakeCx, settle } from "./support/mod-stubs.js";
import { during } from "./support/live-cx.js";

const herdr = globalThis.__herdsidianStubs.herdr, world = { active: true };
herdr.window = () => ({ platform: "macos", active: world.active });
herdr.spaces = () => [{ id: "s", active: true, folder: "/srv/repo", machine: null }];
herdr.focused = () => ({ pane: "p", cwd: "/srv/repo" });
herdr.panes = () => [{ pane: "p", cwd: "/srv/repo" }];
const { ChangesWatch } = await import("../mods/herdsidian/changes-view.js");

let reads;
beforeEach(() => {
  reads = 0; world.active = true;
  state.shared = { "herdsidian.sidebar": { tab: "changes" } };
  state.exec = async (_cmd, args) => {
    if (args.includes("--show-toplevel")) return { code: 0, stdout: "/srv/repo\n", stderr: "" };
    if (args.includes("status")) { reads++; return { code: 0, stdout: "## main\0", stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
});

async function mount() {
  const cx = fakeCx(), timers = new Map(), host = {};
  cx.timer.every = (ms, fn) => { timers.set(ms, fn); };
  let watch;
  during(cx, (scoped) => { host.cx = scoped; watch = new ChangesWatch(host); });
  await settle();
  assert.deepEqual([reads, watch.watched], [1, "/srv/repo"]);
  reads = 0;
  return { tick: async (ms) => { during(cx, (c) => timers.get(ms)(c)); await settle(); } };
}

test("the 30 s read runs with a working watch while the tab is shown in the window in front", async () => {
  const m = await mount();
  await m.tick(30000);
  assert.equal(reads, 1);
});

test("it does not run with another tab shown, nor behind another app", async () => {
  const m = await mount();
  state.shared["herdsidian.sidebar"] = { tab: "notes" };
  await m.tick(30000);
  state.shared["herdsidian.sidebar"] = { tab: "changes" };
  world.active = false;
  await m.tick(30000);
  assert.equal(reads, 0);
});

test("coming back to the window reads once", async () => {
  const m = await mount();
  await m.tick(2000);
  world.active = false;
  await m.tick(2000);
  assert.equal(reads, 0, "control: nothing while it stays or goes behind");
  world.active = true;
  await m.tick(2000); await m.tick(2000);
  assert.equal(reads, 1);
});

test("coming back with another tab shown reads nothing", async () => {
  const m = await mount();
  state.shared["herdsidian.sidebar"] = { tab: "notes" };
  world.active = false; await m.tick(2000);
  world.active = true; await m.tick(2000);
  assert.equal(reads, 0);
});
