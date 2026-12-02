// More reveal-only file types (Andersson "Sí, agrégalos", 2026-12-02): .py .pyw .pyc .pyo .mpkg .afploc .ftploc .smbloc .vncloc
// .prefPane .mobileconfig (end of name, any case) are shown in Finder and never opened, by the embed name or by
// the real path. Python Launcher runs .py .pyw .pyc .pyo, so all four are reveal-only.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, fakeIo, mountNote, textViews, handler, VAULT, NOTE } from "./support/images-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const { indexFiles } = await import("../mods/herdsidian/refs.js");
const imageIo = await import("../mods/herdsidian/image-io.js");

const MTIME = 1700000000;
const TYPES = ["py", "pyw", "pyc", "pyo", "mpkg", "afploc", "ftploc", "smbloc", "vncloc", "prefpane", "mobileconfig"];
const MIXED = ["PY", "Pyw", "PYC", "pyO", "MPkg", "AfpLoc", "FTPLOC", "SmbLoc", "VncLoc", "prefPane", "MobileConfig"];

beforeEach(() => {
  state.exec = async () => ({ stdout: "", stderr: "", code: 0 });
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

// A fake io over `files` (vault-relative path -> { real }); openFile and revealFile are image-io's own, run on `host`.
function vaultIo(files, host) {
  return fakeIo({
    vaultIndex: () => ({ index: indexFiles([NOTE, ...Object.keys(files)]), folder: null }),
    locate: (_vault, rels) => {
      const rel = rels.find((r) => files[r]);
      if (!rel) return null;
      return { rootReal: VAULT, real: files[rel].real ?? `${VAULT}/${rel}`, size: 1000, mtime: MTIME, regular: true };
    },
    ensure: () => ({ ok: false, reason: "copy" }),
    cleanCache: () => ({ removed: 0, bytes: 0 }),
    cachedText: () => null,
    openFile: (path) => imageIo.openFile(path, host),
    revealFile: (path) => imageIo.revealFile(path, host),
  });
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Mounts "See ![[name]] here" with the file at `real`, clicks the embed's link, and gives the host's exec calls.
async function clickEmbed(name, real, platform = "macos") {
  const host = hostDeps(platform);
  const m = await mountNote({ text: `See ![[${name}]] here\n`, io: vaultIo({ [name]: { real } }, host) });
  m.tree();
  await settle();
  const pattern = new RegExp(`\\[\`${escape(name)}\`\\]\\(<?([^)>\\s]+)>?\\)`);
  const view = textViews(m.tree()).find((v) => pattern.test(v.arg.markdown));
  assert.ok(view, `no link for ${name} in ${textViews(m.tree()).map((v) => v.arg.markdown).join("\n")}`);
  handler(view, "on_link_click")(view.arg.markdown.match(pattern)[1], m.cx);
  await settle();
  return host.calls;
}

test("image-io openFile reveals each added type, in lower and mixed case (macOS open -R, Linux the folder)", async () => {
  for (const ext of [...TYPES, ...MIXED]) {
    const path = `/v/my bin/item.${ext}`;
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", "-R", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", "/v/my bin"]], path);
  }
});

test("a file embed whose name has an added type (real path a pdf) is revealed by its link", async () => {
  for (const ext of ["py", "pyw", "PYC", "Pyo", "MobileConfig"]) {
    const real = `${VAULT}/bin/item-${ext}.pdf`;
    assert.deepEqual(await clickEmbed(`item.${ext}`, real), [["open", "-R", real]], ext);
  }
  const real = `${VAULT}/bin/item-prefpane.pdf`;
  assert.deepEqual(await clickEmbed("item.prefPane", real, "linux"), [["xdg-open", `${VAULT}/bin`]]);
});

test("a file embed whose real path has an added type (name a pdf) is revealed by its link", async () => {
  for (const real of [`${VAULT}/bin/doc.py`, `${VAULT}/bin/doc.pyw`, `${VAULT}/bin/doc.pyc`, `${VAULT}/bin/doc.PYO`, `${VAULT}/bin/doc.mpkg`, `${VAULT}/bin/doc.VncLoc`]) {
    assert.deepEqual(await clickEmbed("doc.pdf", real), [["open", "-R", real]], real);
  }
  assert.deepEqual(await clickEmbed("doc.pdf", `${VAULT}/bin/doc.smbloc`, "linux"), [["xdg-open", `${VAULT}/bin`]]);
});

test("control: image-io openFile opens a.pdf, notes.py.txt and a.pdf in a folder x.mpkg", async () => {
  for (const path of ["/v/a.pdf", "/v/notes.py.txt", "/v/x.mpkg/a.pdf"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", path]], path);
  }
});

test("control: file embeds a.pdf, notes.py.txt and a.pdf in a folder x.mpkg open with plain open", async () => {
  for (const [name, real] of [
    ["a.pdf", `${VAULT}/a.pdf`],
    ["notes.py.txt", `${VAULT}/notes.py.txt`],
    ["a.pdf", `${VAULT}/x.mpkg/a.pdf`],
  ]) {
    assert.deepEqual(await clickEmbed(name, real), [["open", real]], real);
  }
});
