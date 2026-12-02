// Safety of note images (Andersson's rulings "OK los 4 puntos", 2026-12-02): an executable file embed is shown in
// Finder and never opened; a link written in the note cannot open an embed (the file-link scheme carries a per-model
// nonce); an image whose header declares more than 50 megapixels is not drawn. The open and reveal steps run the
// real image-io functions on recording host deps, so each test pins the exact exec call.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, findById, fakeIo, mountNote, pngHex, gifHex, jpegHex, images, rows, textViews, handler, VAULT, NOTE } from "./support/images-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const { indexFiles } = await import("../mods/herdsidian/refs.js");
const imageIo = await import("../mods/herdsidian/image-io.js");

const MTIME = 1700000000;
// Ruling (3): w*h > 50,000,000 is "bad". The contract names no exported constant for it.
const MAX_PIXELS = 50_000_000;
let execs = [];

beforeEach(() => {
  execs = [];
  state.exec = async (...args) => { execs.push(args); return { stdout: "", stderr: "", code: 0 }; };
  state.props = {}; state.viewport = null;
});

// The host deps of image-io.js on one platform: every exec is recorded and succeeds.
function hostDeps(platform) {
  const calls = [];
  return {
    calls, platform,
    appHome: () => "/app",
    readTextFile: async () => null,
    exec: async (cmd, args) => { calls.push([cmd, ...args]); return { code: 0, stdout: "", stderr: "" }; },
  };
}

// A fake io over `files` (vault-relative path -> { real, size, hex }); openFile and revealFile are image-io's own,
// run on `host`.
function vaultIo(files, host) {
  const realOf = (rel) => files[rel].real ?? `${VAULT}/${rel}`;
  const relOf = (real) => Object.keys(files).find((rel) => realOf(rel) === real);
  return fakeIo({
    vaultIndex: () => ({ index: indexFiles([NOTE, ...Object.keys(files)]), folder: null }),
    locate: (_vault, rels) => {
      const rel = rels.find((r) => files[r]);
      if (!rel) return null;
      return { rootReal: VAULT, real: realOf(rel), size: files[rel].size ?? 1000, mtime: MTIME, regular: true };
    },
    ensure: ({ real }) => ({ ok: true, copied: true, hex: files[relOf(real)].hex }),
    cleanCache: () => ({ removed: 0, bytes: 0 }),
    cachedText: () => null,
    openFile: (path) => imageIo.openFile(path, host),
    revealFile: (path) => imageIo.revealFile(path, host),
  });
}

// Notes on n.md holding `text`, the first load run and the file links drawn.
async function show(text, files, platform = "macos") {
  const host = hostDeps(platform);
  const m = await mountNote({ text, io: vaultIo(files, host) });
  m.tree();
  await settle();
  return { ...m, host };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The text view that holds the link of the file embed shown as `name`, and that link's URL.
function linkOf(tree, name) {
  const pattern = new RegExp(`\\[\`${escape(name)}\`\\]\\(<?([^)>\\s]+)>?\\)`);
  for (const view of textViews(tree)) {
    const hit = view.arg.markdown.match(pattern);
    if (hit) return { view, url: hit[1] };
  }
  assert.fail(`no link for ${name} in ${textViews(tree).map((v) => v.arg.markdown).join("\n")}`);
}

const rowText = (tree) => rows(tree).map((r) => r.join(" "));
const opened = () => execs.filter(([program]) => program === "open" || program === "xdg-open");

// Ruling (2): executable file embeds
// The fake reports every file as regular, .app too: on disk a .app is a folder, so classify makes it "bad" (no link).
const EXECUTABLES = ["run.command", "go.sh", "shell.terminal", "build.tool", "Tool.app", "RUN.COMMAND", "Go.Sh", "Shell.TERMINAL", "BUILD.Tool", "Tool.APP"];

test("an executable file embed's link, clicked or passed to follow(), reveals it in Finder and never opens it (macOS: open -R)", async () => {
  for (const name of EXECUTABLES) {
    const real = `${VAULT}/bin/${name}`;
    const m = await show(`Run ![[${name}]] now\n`, { [name]: { real } });
    const { view, url } = linkOf(m.tree(), name);
    handler(view, "on_link_click")(url, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [["open", "-R", real]], `click ${name}`);
    m.view.follow(url, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [["open", "-R", real], ["open", "-R", real]], `Open ${name}`);
    assert.deepEqual(opened(), [], `no other open for ${name}`);
  }
});

test("an executable file embed's link, clicked or passed to follow(), opens its folder on Linux, never the file", async () => {
  for (const name of ["run.command", "go.SH", "Tool.app"]) {
    const real = `${VAULT}/bin/${name}`;
    const m = await show(`Run ![[${name}]] now\n`, { [name]: { real } }, "linux");
    const { view, url } = linkOf(m.tree(), name);
    handler(view, "on_link_click")(url, m.cx);
    await settle();
    m.view.follow(url, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [["xdg-open", `${VAULT}/bin`], ["xdg-open", `${VAULT}/bin`]], name);
  }
});

test("control: a .pdf file embed opens with open <path> on macOS and xdg-open <path> on Linux", async () => {
  const real = `${VAULT}/bin/x.pdf`;
  const mac = await show("See ![[x.pdf]] here\n", { "x.pdf": { real } });
  const link = linkOf(mac.tree(), "x.pdf");
  handler(link.view, "on_link_click")(link.url, mac.cx);
  await settle();
  assert.deepEqual(mac.host.calls, [["open", real]]);
  const linux = await show("See ![[x.pdf]] here\n", { "x.pdf": { real } }, "linux");
  const other = linkOf(linux.tree(), "x.pdf");
  handler(other.view, "on_link_click")(other.url, linux.cx);
  await settle();
  assert.deepEqual(linux.host.calls, [["xdg-open", real]]);
});

// Ruling (fix-round test review): the check is on the real path too (after links), inside image-io openFile.
test("a file embed whose real path is executable (report.pdf -> bin/report.command) is revealed, never opened", async () => {
  const real = `${VAULT}/bin/report.command`;
  const mac = await show("See ![[report.pdf]] here\n", { "report.pdf": { real } });
  const link = linkOf(mac.tree(), "report.pdf");
  handler(link.view, "on_link_click")(link.url, mac.cx);
  await settle();
  assert.deepEqual(mac.host.calls, [["open", "-R", real]]);
  const linux = await show("See ![[report.pdf]] here\n", { "report.pdf": { real } }, "linux");
  const other = linkOf(linux.tree(), "report.pdf");
  handler(other.view, "on_link_click")(other.url, linux.cx);
  await settle();
  assert.deepEqual(linux.host.calls, [["xdg-open", `${VAULT}/bin`]]);
});

test("an image whose real path is executable (pic.png -> bin/pic.command) cannot be shown and its Open pill reveals it", async () => {
  const real = `${VAULT}/bin/pic.command`;
  for (const [platform, expected] of [["macos", ["open", "-R", real]], ["linux", ["xdg-open", `${VAULT}/bin`]]]) {
    const m = await show("![[pic.png]]\n", { "pic.png": { real, hex: "00112233445566778899aabbccddeeff" } }, platform);
    const tree = m.tree();
    assert.ok(rowText(tree).some((r) => r.includes("Cannot show pic.png")), `${platform}: ${rowText(tree)}`);
    findById(tree, "note-image-open-0").onClick({}, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [expected], platform);
  }
});

test("a table image whose real path is executable is revealed by its hsimg link, never opened", async () => {
  const real = `${VAULT}/bin/t.command`;
  const m = await show("| a | b |\n|---|---|\n| ![[t.png]] | x |\n", { "t.png": { real, hex: pngHex(10, 10) } });
  const view = textViews(m.tree()).find((v) => v.arg.markdown.includes("hsimg:0"));
  assert.ok(view, textViews(m.tree()).map((v) => v.arg.markdown).join("\n"));
  handler(view, "on_link_click")("hsimg:0", m.cx);
  await settle();
  assert.deepEqual(m.host.calls, [["open", "-R", real]]);
});

test("image-io openFile reveals an executable path (end of name, any case) and opens any other", async () => {
  for (const path of ["/v/my bin/run.command", "/v/my bin/RUN.Command", "/v/my bin/go.sh", "/v/my bin/Tool.APP"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", "-R", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", "/v/my bin"]], path);
  }
  for (const path of ["/v/my bin/a.pdf", "/v/my bin/a.sh.pdf", "/v/my bin/notes.shx", "/v/x.command/a.pdf"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", path]], path);
  }
});

test("control: near misses notes.shx and a.sh.pdf open with plain open", async () => {
  for (const name of ["notes.shx", "a.sh.pdf"]) {
    const real = `${VAULT}/${name}`;
    const m = await show(`See ![[${name}]] here\n`, { [name]: { real } });
    const { view, url } = linkOf(m.tree(), name);
    handler(view, "on_link_click")(url, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [["open", real]], name);
  }
});

test("revealFile shows the file with open -R on macOS and opens its folder on Linux", async () => {
  const mac = hostDeps("macos");
  await imageIo.revealFile("/v/my bin/run.command", mac);
  assert.deepEqual(mac.calls, [["open", "-R", "/v/my bin/run.command"]]);
  const linux = hostDeps("linux");
  await imageIo.revealFile("/v/my bin/run.command", linux);
  assert.deepEqual(linux.calls, [["xdg-open", "/v/my bin"]]);
});

// Ruling (2): the file-link scheme carries a per-model nonce
test("a link written in the note that targets the file-link scheme does not open an embed", async () => {
  const real = `${VAULT}/x.pdf`;
  const m = await show("Do not [run](hsfile:0) or [this](hsfile-0:0). See ![[x.pdf]] here\n", { "x.pdf": { real } });
  const { view, url } = linkOf(m.tree(), "x.pdf");
  assert.match(url, /^hsfile-[0-9a-z]{12,}:0$/i, "the embed's link carries a nonce");
  const digits = Array.from({ length: 9 }, (_v, i) => `hsfile-${i + 1}:0`);
  for (const guess of ["hsfile:0", "hsfile-0:0", ...digits, "hsfile-x:0", "hsfile-:0", "HSFILE:0", `hsfile-${"0".repeat(16)}:0`, `hsfile-${"a".repeat(32)}:0`]) {
    assert.notEqual(guess, url);
    handler(view, "on_link_click")(guess, m.cx);
    await settle();
    m.view.follow(guess, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [], guess);
    assert.deepEqual(opened(), [], guess);
  }
});

test("two mounts of the same note text get different nonces", async () => {
  const text = "See ![[x.pdf]] here\n";
  const one = linkOf((await show(text, { "x.pdf": {} })).tree(), "x.pdf").url;
  const two = linkOf((await show(text, { "x.pdf": {} })).tree(), "x.pdf").url;
  for (const url of [one, two]) assert.match(url, /^hsfile-[0-9a-z]{12,}:0$/i);
  assert.notEqual(one, two);
});

test("control: the embed's own link, with the model's nonce, opens the file", async () => {
  const real = `${VAULT}/x.pdf`;
  const m = await show("Do not [run](hsfile:0). See ![[x.pdf]] here\n", { "x.pdf": { real } });
  const { view, url } = linkOf(m.tree(), "x.pdf");
  handler(view, "on_link_click")(url, m.cx);
  await settle();
  assert.deepEqual(m.host.calls, [["open", real]]);
});

// Ruling (3): more than 50 megapixels is "bad"
test("an image whose header declares more than 50 megapixels draws 'Cannot show <name>' with an Open that opens the file", async () => {
  const over = [["one.png", pngHex(3, 16666667)], ["wide.png", pngHex(10000, 5001)],["big.gif", gifHex(65535, 65535)], ["tall.jpg", jpegHex(5001, 10000)]];
  assert.ok(10000 * 5001 > MAX_PIXELS);
  assert.equal(3 * 16666667, MAX_PIXELS + 1);
  for (const [name, hex] of over) {
    const m = await show(`![[${name}]]\n`, { [name]: { hex } });
    const tree = m.tree();
    assert.deepEqual(images(tree), [], name);
    assert.ok(rowText(tree).some((r) => r.includes(`Cannot show ${name}`)), `${name}: ${rowText(tree)}`);
    findById(tree, "note-image-open-0").onClick({}, m.cx);
    await settle();
    assert.deepEqual(m.host.calls, [["open", `${VAULT}/${name}`]], name);
  }
});

test("control: an image of exactly 50 megapixels is drawn", async () => {
  assert.equal(10000 * 5000, MAX_PIXELS);
  for (const [name, hex] of [["edge.png", pngHex(10000, 5000)], ["edge.jpg", jpegHex(5000, 10000)]]) {
    const m = await show(`![[${name}]]\n`, { [name]: { hex } });
    const tree = m.tree();
    assert.equal(images(tree).length, 1, `${name}: ${rowText(tree)}`);
    assert.deepEqual(rows(tree), [], name);
  }
});
