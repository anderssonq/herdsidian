// The reveal-only file types (Andersson "A", 2026-12-02): besides .command .sh .terminal .tool .app, the types
// .webloc .inetloc .fileloc .scpt .workflow .pkg .jar (end of name, any case) and a file with no extension
// (no "." in its last path part) are shown in Finder and never opened, by the embed name or by the real path.
// A last part that starts with "." and has no other dot (.bashrc, .profile) or ends with "." (run.) also has no
// extension (Godfather ruling inside "A"); .hidden.md still opens.
// A wikilink to a name with no extension is a note embed, not a file embed, so the no-extension rule is tested
// on the real path (and at image-io level), never on the embed name.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, settle, fakeIo, mountNote, textViews, handler, VAULT, NOTE } from "./support/images-kit.js";

// Mod modules load after the kit has set the runtime stubs.
const { indexFiles } = await import("../mods/herdsidian/refs.js");
const imageIo = await import("../mods/herdsidian/image-io.js");

const MTIME = 1700000000;
const TYPES = ["webloc", "inetloc", "fileloc", "scpt", "workflow", "pkg", "jar"];
const MIXED = ["WebLoc", "INETLOC", "FileLoc", "SCPT", "WorkFlow", "Pkg", "JAR"];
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

const folderOf = (path) => path.slice(0, path.lastIndexOf("/"));

// image-io openFile
test("image-io openFile reveals each new reveal-only type, in lower and mixed case (macOS open -R, Linux the folder)", async () => {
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

test("image-io openFile reveals a file with no extension, also inside a folder whose name has a dot", async () => {
  for (const path of ["/v/my bin/script", "/v/bin/run", "/v/my.dir/run", "/v/RUN"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", "-R", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", folderOf(path)]], path);
  }
});

test("image-io openFile reveals a dot name with no other dot (.bashrc, .profile) and a name ending in a dot (run.)", async () => {
  for (const path of ["/v/my bin/.bashrc", "/v/my bin/.profile", "/v/my bin/run.", "/v/my.dir/.Profile"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", "-R", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", folderOf(path)]], path);
  }
});

test("control: image-io openFile opens a.pdf, notes.webloc.txt, .hidden.md, .hidden.txt, a.pdf in a folder x.pkg and README.md", async () => {
  for (const path of ["/v/a.pdf", "/v/notes.webloc.txt", "/v/.hidden.md", "/v/.hidden.txt", "/v/x.pkg/a.pdf", "/v/README.md"]) {
    const mac = hostDeps("macos");
    await imageIo.openFile(path, mac);
    assert.deepEqual(mac.calls, [["open", path]], path);
    const linux = hostDeps("linux");
    await imageIo.openFile(path, linux);
    assert.deepEqual(linux.calls, [["xdg-open", path]], path);
  }
});

// Through a file-embed click
test("a file embed named with a new reveal-only type is revealed by its link (the embed name decides)", async () => {
  for (const ext of [...TYPES, ...MIXED]) {
    const name = `item.${ext}`;
    // The real path is not of the type: only the embed name makes it reveal-only.
    const real = `${VAULT}/bin/item-${ext}.pdf`;
    assert.deepEqual(await clickEmbed(name, real), [["open", "-R", real]], name);
  }
  const real = `${VAULT}/bin/item-jar.pdf`;
  assert.deepEqual(await clickEmbed("item.Jar", real, "linux"), [["xdg-open", `${VAULT}/bin`]]);
});

test("a file embed whose real path has a new reveal-only type or no extension is revealed by its link (the real path decides)", async () => {
  for (const real of [...TYPES, ...MIXED].map((ext) => `${VAULT}/bin/doc.${ext}`).concat(`${VAULT}/bin/run`, `${VAULT}/my.dir/script`)) {
    assert.deepEqual(await clickEmbed("doc.pdf", real), [["open", "-R", real]], real);
  }
  const real = `${VAULT}/bin/run`;
  assert.deepEqual(await clickEmbed("doc.pdf", real, "linux"), [["xdg-open", `${VAULT}/bin`]]);
});

test("a file embed whose real path is a dot name (.profile) or ends in a dot (run.) is revealed by its link", async () => {
  for (const real of [`${VAULT}/bin/.profile`, `${VAULT}/bin/.bashrc`, `${VAULT}/bin/run.`]) {
    assert.deepEqual(await clickEmbed("doc.pdf", real), [["open", "-R", real]], real);
  }
  assert.deepEqual(await clickEmbed("doc.pdf", `${VAULT}/bin/run.`, "linux"), [["xdg-open", `${VAULT}/bin`]]);
});

test("a file embed named .bashrc is revealed by its link (the embed name decides)", async () => {
  // The real path has an extension: only the embed name makes it reveal-only.
  const real = `${VAULT}/bin/bashrc.txt`;
  assert.deepEqual(await clickEmbed(".bashrc", real), [["open", "-R", real]]);
});

test("control: file embeds a.pdf, notes.webloc.txt, .hidden.txt and a.pdf in a folder x.pkg open with plain open", async () => {
  for (const [name, real] of [
    ["a.pdf", `${VAULT}/a.pdf`],
    ["notes.webloc.txt", `${VAULT}/notes.webloc.txt`],
    [".hidden.txt", `${VAULT}/.hidden.txt`],
    ["a.pdf", `${VAULT}/x.pkg/a.pdf`],
  ]) {
    assert.deepEqual(await clickEmbed(name, real), [["open", real]], real);
  }
  assert.deepEqual(execs.filter(([program]) => program === "open" || program === "xdg-open"), []);
});
