// The sidebar brand block (Q8): no logo and no name, the Search field and the toggle; the dot texture ships, the logo file does not.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { state, element, walk } from "./support/mod-stubs.js";

// The shared stub has no image(); record it as a node so the tree shows it.
globalThis.__herdsidianStubs["gpui-kit"].image = (path) => element("image", path);

const { default: Chrome } = await import("../mods/herdsidian-chrome/main.js");

const mod = new URL("../mods/herdsidian-chrome/", import.meta.url).pathname;
const ICON = "mods/herdsidian-chrome/herdsidian.svg";

beforeEach(() => {
  state.layout = { id: "root", children: [] };
});

const render = () => new Chrome().render({});
const nameIndex = (all) => all.findIndex((n) => n.kids.includes("Herdsidian"));

test("the expanded header has no logo and no name: the lights inset, the Search field, then the toggle", () => {
  const all = walk(render());
  assert.equal(all.some((n) => n.kind === "image" || (n.kind === "svg" && n.arg === ICON)), false, "no logo");
  assert.equal(nameIndex(all), -1, "no name");
  const order = all.map((n) => n.nodeId).filter((id) => id === "sidebar-search" || id === "sidebar-toggle");
  assert.deepEqual(order, ["sidebar-search", "sidebar-toggle"]);
});

test("the rail shows no icon", () => {
  state.layout = { id: "root", children: [{ id: "sidebar", size: { px: 60 } }] };
  const all = walk(render());
  assert.equal(all.some((n) => n.kind === "image"), false);
  assert.equal(nameIndex(all), -1);
});

test("the mod ships the header dots and no longer the logo file", () => {
  assert.equal(existsSync(`${mod}herdsidian.svg`), false, "the logo is not drawn any more, so it is not shipped");
  assert.ok(existsSync(`${mod}header-dots.svg`));
});
