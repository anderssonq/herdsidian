// The list column of Changes in two columns is dragged with the mouse.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, findById, texts, fakeOps, FULL, fakeChanges, mountBoth, reset, exit, wide, during } from "./support/changes-ide-kit.js";
import { listWidth, diffWidth } from "../mods/herdsidian/changes-ide.js";

beforeEach(() => {
  reset();
  localStorage.removeItem("changes.list");
  state.toasts = []; state.shared = {}; state.viewport = { width: 1440, height: 900 };
});

async function mount(width = 1200) {
  fakeOps();
  fakeChanges({ root: "/work/repo", table: { "a.txt": { xy: " M", add: 1, del: 0 } } });
  const m = mountBoth({ theme: FULL });
  m.render("changes");
  await settle();
  await wide(m, { width });
  return m;
}
const handlerOf = (node, name, button) => node.calls.find(([n, a]) => n === name && (!button || a[0] === button))[1].at(-1);
const listPx = (m) => findById(m.render("changes"), "changes-ide-list").calls.find(([n]) => n === "w")[1][0];
const handle = (m) => findById(m.render("changes"), "changes-ide-handle");
const fire = (m, name, event, node = handle(m)) => during(m.cx, (cx) => handlerOf(node, name, name === "on_window_mouse_move" ? null : "left")(event, cx));
const press = (m, x, click_count = 1) => fire(m, "on_mouse_down", { position: { x, y: 5 }, click_count });
const move = (m, x, pressed_button = "left") => fire(m, "on_window_mouse_move", { position: { x, y: 5 }, pressed_button });
const release = (m) => fire(m, "on_window_mouse_up", {});
const stored = () => localStorage.getItem("changes.list");

test("listWidth keeps 180 for the list and 320 for the diff; diffWidth takes the rest", () => {
  assert.deepEqual([listWidth(280, 760), listWidth(10, 1200), listWidth(5000, 1200), listWidth(600, 760)], [280, 180, 880, 440]);
  assert.equal(diffWidth(1200, 400), 800);
});

test("the list follows the drag and the width is stored on the release, also for the next start", async () => {
  const m = await mount();
  assert.equal(listPx(m), 280);
  press(m, 280); move(m, 450);
  assert.equal(listPx(m), 450);
  assert.equal(stored(), null);
  release(m);
  assert.equal(stored(), "450");
  move(m, 600);
  assert.equal(listPx(m), 450, "no drag, no change");
  assert.equal(listPx(await mount()), 450);
});

test("the drag stops at both limits", async () => {
  const m = await mount(1000);
  press(m, 280); move(m, 5);
  assert.equal(listPx(m), 180);
  move(m, 999);
  assert.equal(listPx(m), 680);
});

test("a release outside the window ends the drag at the next move", async () => {
  const m = await mount();
  press(m, 280); move(m, 400); move(m, 700, null);
  assert.equal(listPx(m), 400);
  assert.equal(stored(), "400");
  move(m, 500);
  assert.equal(listPx(m), 400);
});

test("leaving full width ends the drag", async () => {
  const m = await mount();
  press(m, 280); move(m, 400);
  exit();
  m.render("changes");
  assert.equal(stored(), "400");
});

test("a double click goes back to 280", async () => {
  localStorage.setItem("changes.list", "500");
  const m = await mount();
  assert.equal(listPx(m), 500);
  press(m, 500); release(m); press(m, 500, 2); release(m);
  assert.equal(listPx(m), 280);
  assert.equal(stored(), "280");
});

test("a smaller window narrows the list, and the chosen width comes back with the room", async () => {
  localStorage.setItem("changes.list", "700");
  const m = await mount(800);
  assert.equal(listPx(m), 480);
  press(m, 480); release(m);
  assert.equal(stored(), "700", "a click on the handle chooses nothing");
  await wide(m, { width: 1200 });
  assert.equal(listPx(m), 700);
});

test("a bad stored width is the first one", async () => {
  for (const bad of ["x", "-5", "0", "Infinity"]) {
    localStorage.setItem("changes.list", bad);
    assert.equal(listPx(await mount()), 280, bad);
  }
});

test("another tab ends the drag", async () => {
  const m = await mount();
  press(m, 280); move(m, 400);
  m.leave("changes");
  assert.equal(stored(), "400");
});

test("the diff takes the width the drag leaves: under 520 px split is drawn unified", async () => {
  const NARROW = "Split needs 520 px for the diff: shown unified.";
  const m = await mount();
  m.click(findById(m.render("changes"), "change-a.txt"));
  await settle();
  assert.equal(texts(m.render("changes")).includes(NARROW), false);
  press(m, 280); move(m, 800); release(m);
  m.render("changes");
  assert.equal(texts(m.render("changes")).includes(NARROW), true);
});
