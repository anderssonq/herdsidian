// The click-time check (Godfather rulings "final review" (1) and "click-time check", 2026-12-02): every way to open a
// vault file from the reader (a file embed's link, an image's Open pill, a table image's hsimg link) resolves the
// path again on disk at click time through image-io openChecked(vault, path, deps), refuses a non-regular file or
// one outside the vault, and opens (or reveals) the fresh real path, never the path seen at load.
// Real disk: a temp world from images-fs-kit; open, xdg-open and osascript are only recorded, never run, and a call
// that would run one of them through a shell or another program is refused before it runs.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { state, settle, findById, handler, textViews, rows, cxWithSleep, NOTE } from "./support/images-kit.js";
import { world, png } from "./support/images-fs-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const imageIo = await import("../mods/herdsidian/image-io.js");

beforeEach(() => {
  state.exec = async () => ({ stdout: "", stderr: "", code: 0 });
  state.props = {}; state.viewport = null;
});

const worlds = [];
afterEach(() => { while (worlds.length) worlds.pop().cleanup(); });

const OPENERS = ["open", "xdg-open", "osascript"];
// An opener as a command word inside a script or an argument ("open x", "; /usr/bin/open x"); a path or -R is not one.
const OPENER_WORD = /(^|[\s;&|(])(\S*\/)?(open|xdg-open|osascript)\b/i;
const isOpener = (cmd) => OPENERS.includes(basename(String(cmd)).toLowerCase());

// A world whose deps record every exec. An opener stops there (it answers 0 and runs nothing); any other call
// whose script or argument names an opener as a command is refused before it runs, and the refusal is kept.
function disk() {
  const w = world();
  worlds.push(w);
  const calls = [], refused = [];
  const inner = w.deps.exec;
  let running = 0;
  const deps = {
    ...w.deps,
    exec: async (cmd, args = [], opts = {}) => {
      calls.push([cmd, ...args]);
      if (isOpener(cmd)) return { code: 0, stdout: "", stderr: "" };
      if (args.some((a) => OPENER_WORD.test(String(a)))) {
        refused.push([cmd, ...args]);
        throw new Error(`exec: may not run an opener behind the recorder: ${cmd} ${JSON.stringify(args)}`);
      }
      running++;
      try { return await inner(cmd, args, opts); } finally { running--; }
    },
  };
  const opens = () => calls.filter(([cmd]) => isOpener(cmd));
  // Real processes outlive settle(): wait until no exec runs and none started, three checks in a row.
  const quiet = async (tree) => {
    let calm = 0, seen = -1;
    const deadline = Date.now() + 20000;
    while (calm < 3 && Date.now() < deadline) {
      tree?.();
      await settle();
      await new Promise((r) => setTimeout(r, 10));
      calm = running === 0 && calls.length === seen ? calm + 1 : 0;
      seen = calls.length;
    }
    assert.ok(calm >= 3, "the disk work did not end");
    assert.deepEqual(refused, [], "no call tried to run an opener");
  };
  return { w, deps, calls, refused, opens, quiet };
}

// image-io's own functions on the world's deps, as the controller's io.
function diskIo(deps) {
  const io = {};
  for (const name of ["vaultIndex", "locate", "ensure", "cleanCache", "cachedText", "openFile", "revealFile", "openChecked"]) {
    io[name] = (...args) => imageIo[name](...args, deps);
  }
  return io;
}

const LAYOUT = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };

// Notes on the world's vault with n.md holding `text`, the first load run on the real disk.
async function mount(d, text) {
  state.shared = {};
  state.runs = []; state.toasts = []; state.closed = []; state.overlays = []; state.commands = [];
  state.files = { [`${d.w.vault}/${NOTE}`]: text };
  state.layout = LAYOUT;
  localStorage.setItem("vault", d.w.vault);
  const { default: Notes } = await import("../mods/herdsidian/main.js");
  const view = new Notes(), cx = cxWithSleep();
  view.init({}, cx);
  await settle();
  view.images.io = diskIo(d.deps);
  view.open(NOTE, cx);
  await settle();
  const tree = () => view.render(cx);
  await d.quiet(tree);
  return { view, cx, tree, d };
}

// Replaces the vault entry `rel` by a link to `target` (relative to the entry's folder, as written).
function swapToLink(w, rel, target) {
  const abs = join(w.vault, rel);
  unlinkSync(abs);
  symlinkSync(target, abs);
}

// The link URL of the file embed shown as `name`, and its text view.
function linkOf(tree, name) {
  const pattern = new RegExp(`\\[\`${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\`\\]\\(<?([^)>\\s]+)>?\\)`);
  const view = textViews(tree).find((v) => pattern.test(v.arg.markdown));
  assert.ok(view, `no link for ${name} in ${textViews(tree).map((v) => v.arg.markdown).join("\n")}`);
  return { view, url: view.arg.markdown.match(pattern)[1] };
}

async function clickLink(m, name) {
  const { view, url } = linkOf(m.tree(), name);
  handler(view, "on_link_click")(url, m.cx);
  await m.d.quiet();
}

const rowText = (tree) => rows(tree).map((r) => r.join(" "));

// Each entry point, after the file was swapped for a link to an executable
test("a file embed swapped after load for a link to bin/payload.command: its link reveals the fresh real path", async () => {
  const d = disk();
  d.w.file("vault/report.pdf", "%PDF-1.4\n");
  const payload = d.w.file("vault/bin/payload.command", "exit 0\n");
  const m = await mount(d, "See ![[report.pdf]] here\n");
  linkOf(m.tree(), "report.pdf");
  swapToLink(d.w, "report.pdf", "bin/payload.command");
  await clickLink(m, "report.pdf");
  assert.deepEqual(d.opens(), [["open", "-R", payload]]);
});

test("an image that cannot be shown, swapped after load for a link to bin/payload.command: its Open pill reveals the fresh real path", async () => {
  const d = disk();
  d.w.file("vault/pic.png", "not an image at all");
  const payload = d.w.file("vault/bin/payload.command", "exit 0\n");
  const m = await mount(d, "![[pic.png]]\n");
  assert.ok(rowText(m.tree()).some((r) => r.includes("Cannot show pic.png")), `rows ${rowText(m.tree())}`);
  swapToLink(d.w, "pic.png", "bin/payload.command");
  findById(m.tree(), "note-image-open-0").onClick({}, m.cx);
  await d.quiet();
  assert.deepEqual(d.opens(), [["open", "-R", payload]]);
});

test("a table image swapped after load for a link to bin/payload.command: its hsimg link reveals the fresh real path", async () => {
  const d = disk();
  d.w.file("vault/t.png", png(2, 2));
  const payload = d.w.file("vault/bin/payload.command", "exit 0\n");
  const m = await mount(d, "| a | b |\n|---|---|\n| ![[t.png]] | x |\n");
  const view = textViews(m.tree()).find((v) => v.arg.markdown.includes("hsimg:0"));
  assert.ok(view, textViews(m.tree()).map((v) => v.arg.markdown).join("\n"));
  swapToLink(d.w, "t.png", "bin/payload.command");
  handler(view, "on_link_click")("hsimg:0", m.cx);
  await d.quiet();
  assert.deepEqual(d.opens(), [["open", "-R", payload]]);
});

// Refused at click time
test("a file embed whose path became a folder after load opens nothing", async () => {
  const d = disk();
  d.w.file("vault/report.pdf", "%PDF-1.4\n");
  const m = await mount(d, "See ![[report.pdf]] here\n");
  linkOf(m.tree(), "report.pdf");
  unlinkSync(join(d.w.vault, "report.pdf"));
  mkdirSync(join(d.w.vault, "report.pdf"));
  await clickLink(m, "report.pdf");
  assert.deepEqual(d.opens(), []);
});

test("a file embed swapped after load for a link out of the vault opens nothing", async () => {
  const d = disk();
  d.w.file("vault/report.pdf", "%PDF-1.4\n");
  const secret = d.w.file("outside/secret.pdf", "%PDF-1.4\n");
  const m = await mount(d, "See ![[report.pdf]] here\n");
  linkOf(m.tree(), "report.pdf");
  swapToLink(d.w, "report.pdf", secret);
  await clickLink(m, "report.pdf");
  assert.deepEqual(d.opens(), []);
});

test("an image that cannot be shown, swapped after load for a link out of the vault: its Open pill opens nothing", async () => {
  const d = disk();
  d.w.file("vault/pic.png", "not an image at all");
  const secret = d.w.file("outside/secret.pdf", "%PDF-1.4\n");
  const m = await mount(d, "![[pic.png]]\n");
  swapToLink(d.w, "pic.png", secret);
  findById(m.tree(), "note-image-open-0").onClick({}, m.cx);
  await d.quiet();
  assert.deepEqual(d.opens(), []);
});

test("control: an unchanged regular pdf opens with open <real path>", async () => {
  const d = disk();
  const real = d.w.file("vault/report.pdf", "%PDF-1.4\n");
  const m = await mount(d, "See ![[report.pdf]] here\n");
  await clickLink(m, "report.pdf");
  assert.deepEqual(d.opens(), [["open", real]]);
});

test("a file embed swapped after load for a link to docs/b.pdf: its link opens b.pdf, the fresh real path", async () => {
  const d = disk();
  d.w.file("vault/report.pdf", "%PDF-1.4\n");
  const b = d.w.file("vault/docs/b.pdf", "%PDF-1.4\n");
  const m = await mount(d, "See ![[report.pdf]] here\n");
  linkOf(m.tree(), "report.pdf");
  swapToLink(d.w, "report.pdf", "docs/b.pdf");
  await clickLink(m, "report.pdf");
  assert.deepEqual(d.opens(), [["open", b]]);
});

// openChecked itself
const shells = (d) => d.calls.filter(([cmd]) => cmd === "sh");

test("openChecked runs exactly one sh -c step, with the path and the vault as arguments and never in the script, then opens", async () => {
  const d = disk();
  const real = d.w.file("vault/sub/report.pdf", "%PDF-1.4\n");
  await imageIo.openChecked(d.w.vault, real, d.deps);
  assert.deepEqual(d.calls.map(([cmd]) => cmd), ["sh", "open"]);
  const [, flag, script, ...args] = d.calls[0];
  assert.equal(flag, "-c");
  assert.ok(args.includes(real) && args.includes(d.w.vault), JSON.stringify(args));
  assert.ok(!script.includes(real) && !script.includes(d.w.vault), "values are never script text");
  assert.deepEqual(d.calls[1], ["open", real]);
  assert.deepEqual(d.refused, []);
});

test("openChecked uses the same script for two different paths", async () => {
  const d = disk();
  const a = d.w.file("vault/a.pdf", "%PDF-1.4\n");
  const b = d.w.file("vault/deep/er/b c.txt", "text");
  await imageIo.openChecked(d.w.vault, a, d.deps);
  await imageIo.openChecked(d.w.vault, b, d.deps);
  const [one, two] = shells(d).map(([, , script]) => script);
  assert.equal(one, two);
  assert.deepEqual(d.opens(), [["open", a], ["open", b]]);
});

test("openChecked opens the fresh real path: a link to an executable is revealed, never opened", async () => {
  const d = disk();
  const payload = d.w.file("vault/bin/payload.command", "exit 0\n");
  const entry = d.w.link("vault/report.pdf", "bin/payload.command");
  await imageIo.openChecked(d.w.vault, entry, d.deps);
  assert.deepEqual(d.opens(), [["open", "-R", payload]]);
  assert.deepEqual(d.refused, []);
});

test("openChecked opens the fresh real path: a link to docs/b.pdf opens b.pdf", async () => {
  const d = disk();
  const b = d.w.file("vault/docs/b.pdf", "%PDF-1.4\n");
  const entry = d.w.link("vault/report.pdf", "docs/b.pdf");
  await imageIo.openChecked(d.w.vault, entry, d.deps);
  assert.deepEqual(d.opens(), [["open", b]]);
  assert.deepEqual(d.refused, []);
});

test("openChecked refuses a folder, a link out of the vault, a missing path and a path outside the vault", async () => {
  const d = disk();
  mkdirSync(join(d.w.vault, "folder.pdf"));
  const secret = d.w.file("outside/secret.pdf", "%PDF-1.4\n");
  const out = d.w.link("vault/out.pdf", secret);
  for (const path of [join(d.w.vault, "folder.pdf"), out, join(d.w.vault, "gone.pdf"), secret]) {
    await imageIo.openChecked(d.w.vault, path, d.deps);
    assert.deepEqual(d.opens(), [], path);
  }
  assert.ok(shells(d).length <= 4, "at most one sh step per call");
  assert.deepEqual(d.refused, []);
});
