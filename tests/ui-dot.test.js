// lib/ui.js statusMark(): the status mark of S1 to S3. One `size` px flex_none element drawn from the six
// shape files of the mod (`mods/${mod}/status/<shape>.svg`), tinted with statusColor; no round dot, no ring.
import { test } from "node:test";
import assert from "node:assert/strict";
import "./support/mod-stubs.js";
import { svgPaths, walk } from "./support/mod-stubs.js";
import { themeOf } from "./support/themes.js";

const { statusMark } = await import("../lib/ui.js");
const { statusColor } = await import("../lib/tokens.js");

const t = themeOf("carbon");
const calls = (node, name) => node.calls.filter(([n]) => n === name).map(([, args]) => args);
const hasCall = (node, name, arg) => node.calls.some(([n, args]) => n === name && (arg === undefined || args[0] === arg));
const any = (root, name, arg) => walk(root).some((n) => hasCall(n, name, arg));
const svgs = (root) => walk(root).filter((n) => n.kind === "svg");
const svgOf = (root, shape, mod = "herdsidian-tabs") => svgs(root).find((n) => n.arg === `mods/${mod}/status/${shape}.svg`);
const mark = (status, opts, size = 12, surface = "raised", mod = "herdsidian-tabs") => statusMark(t, status, size, surface, mod, opts);

test("the mark is one element of `size` px that does not shrink", () => {
  for (const size of [11, 12, 15]) {
    const m = mark("done", undefined, size);
    const sized = calls(m, "size").some(([n]) => n === size) || (calls(m, "w").some(([n]) => n === size) && calls(m, "h").some(([n]) => n === size));
    assert.ok(sized, `size ${size}`);
    assert.ok(hasCall(m, "flex_none"), `flex_none at ${size}`);
  }
});

test("each status draws its shape file of the mod: working, blocked, done, idle, unknown", () => {
  for (const [status, shape] of [["working", "working"], ["blocked", "blocked"], ["done", "done"], ["idle", "idle"], ["unknown", "unknown"]]) {
    assert.ok(svgOf(mark(status), shape), `${status} uses status/${shape}.svg: ${svgPaths(mark(status))}`);
  }
});

test("the shape files come from the mod that draws the mark", () => {
  for (const mod of ["guide-agents", "herdsidian-pane", "herdsidian-toast"]) {
    assert.ok(svgOf(mark("done", undefined, 12, "sidebar", mod), "done", mod), mod);
  }
});

test("a status with no shape of its own (anything not working, blocked, done or idle) is the dash", () => {
  for (const status of ["unknown", "nonsense", undefined]) {
    assert.ok(svgOf(mark(status), "unknown"), String(status));
  }
});

test("the shape is tinted with statusColor of the surface it sits on", () => {
  for (const surface of ["tabs", "raised", "sidebar", "popover"]) {
    for (const status of ["working", "done", "idle", "unknown"]) {
      const shape = svgOf(mark(status, undefined, 12, surface), status);
      assert.ok(shape, `${status} shape`);
      assert.ok(hasCall(shape, "text_color", statusColor(t, status, surface).color), `${status} on ${surface}`);
    }
  }
});

test("blocked is the triangle in the status color plus a second layer, the \"!\", tinted with the ink", () => {
  for (const surface of ["raised", "sidebar", "popover"]) {
    const m = mark("blocked", undefined, 12, surface);
    const { color, ink } = statusColor(t, "blocked", surface);
    const triangle = svgOf(m, "blocked"), bang = svgOf(m, "blocked-mark");
    assert.ok(triangle, "triangle layer");
    assert.ok(bang, "second layer, blocked-mark.svg");
    assert.ok(hasCall(triangle, "text_color", color), `triangle in ${color}`);
    assert.ok(hasCall(bang, "text_color", ink), `"!" in ${ink}`);
    assert.notEqual(color, ink);
  }
});

test("only blocked has a second layer", () => {
  for (const status of ["working", "done", "idle", "unknown"]) {
    assert.deepEqual(svgs(mark(status)).map((n) => n.arg), [`mods/herdsidian-tabs/status/${status}.svg`], status);
  }
});

test("a working mark spins by default: spin(900)", () => {
  assert.ok(any(mark("working"), "spin", 900));
});

test("with spin: false a working mark is still, and it is still drawn", () => {
  const m = mark("working", { spin: false });
  assert.ok(!any(m, "spin"));
  assert.ok(!any(m, "loop"));
  assert.ok(svgOf(m, "working"));
});

test("only working spins: no other status turns or pulses, spin or not", () => {
  for (const status of ["blocked", "done", "idle", "unknown"]) {
    for (const opts of [undefined, { spin: true }, { spin: false }]) {
      const m = mark(status, opts);
      assert.ok(!any(m, "spin"), `${status} spin`);
      assert.ok(!any(m, "loop"), `${status} loop`);
    }
  }
});

test("no status draws a round dot or a ring", () => {
  for (const status of ["working", "blocked", "done", "idle", "unknown"]) {
    for (const opts of [undefined, { spin: false }]) {
      const m = mark(status, opts);
      assert.ok(!any(m, "rounded_full"), `${status} rounded_full`);
      assert.ok(!any(m, "border_color"), `${status} ring`);
    }
  }
});

test("a Proxy theme (the toolbar tests use one) does not break the mark", () => {
  const proxy = new Proxy({}, { get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : "#808080") });
  for (const status of ["working", "blocked", "done", "idle", "unknown"]) {
    assert.doesNotThrow(() => statusMark(proxy, status, 12, "tabs", "herdsidian-tabs", { spin: false }), status);
  }
});
