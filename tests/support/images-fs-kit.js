// The disk kit of the note-images tests: a temp world (vault, outside, app home), real exec and readTextFile
// from real-host.js, and a guarded delete. Only exec("/bin/rm", ["-f", "--", <abs>]) on an entry really under
// the world (its parent, and a link's target, really under root too) reaches the real /bin/rm. Every other exec
// call throws when: its program is rm, rmdir, unlink, srm or shred; any argument has the word rm, rmdir or
// unlink; any argument is -delete, -exec, -execdir, -ok or -okdir; it is find, xargs or env and an argument holds
// one of those words; it is a shell (sh, bash, zsh, dash, ksh, fish) whose script spells rm, also quoted (r"m").
// The guard is a deny list of delete shapes: writes (cp, mv, touch) are NOT guarded and can reach outside root.
// Importing the kit creates nothing; each world is removed by its cleanup and by the after hook.
import { after } from "node:test";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { realHost } from "./real-host.js";

const inside = (path, base) => path !== base && path.startsWith(base + sep);
const SHELLS = ["sh", "bash", "zsh", "dash", "ksh", "fish"];
const DELETERS = ["rm", "rmdir", "unlink", "srm", "shred"];
const RUNNERS = ["find", "xargs", "env"];
const RUN_FLAGS = ["-delete", "-exec", "-execdir", "-ok", "-okdir"];
const DELETE_WORD = /\b(rm|rmdir|unlink)\b/;
const RUNNER_WORD = /\b(rm|rmdir|unlink|srm|shred)\b|-delete|-exec|-ok/;
// rm spelled with quotes or backslashes inside a script (r"m", r\m, "r"m); the r must start a word.
const SHELL_RM = /(^|[^\w])r["'\\]*m\b/;
const worlds = new Set();
let current = null;

after(() => { for (const w of [...worlds]) w.cleanup(); });

// The real path of p, or of its deepest existing folder with the rest joined back (a dangling link's target).
function realish(p) {
  try { return realpathSync(p); } catch { /* not there: walk up */ }
  const up = dirname(p);
  return up === p ? p : join(realish(up), basename(p));
}

function typeOf(path) {
  try {
    const s = lstatSync(path);
    return s.isSymbolicLink() ? "link" : s.isFile() ? "file" : s.isDirectory() ? "dir" : "other";
  } catch { return "missing"; }
}

// The one rm shape the product may send, checked lexically and really: the parent and a link's target stay under root.
function checkRm(cmd, args, root) {
  const shape = `${cmd} ${JSON.stringify(args)}`;
  if (cmd !== "/bin/rm") throw new Error(`rm: the program must be /bin/rm: ${shape}`);
  if (args.length !== 3 || args[0] !== "-f" || args[1] !== "--") throw new Error(`rm: arguments must be exactly ["-f", "--", abs]: ${shape}`);
  const path = args[2];
  if (typeof path !== "string" || path !== resolve(path)) throw new Error(`rm: not a clean absolute path: ${shape}`);
  if (!inside(path, root)) throw new Error(`rm: outside the test root: ${shape}`);
  const parent = realpathSync(dirname(path));
  if (!(parent === root || inside(parent, root))) throw new Error(`rm: leads outside the test root through a link: ${shape}`);
  const type = typeOf(path);
  if (type === "link" && !inside(realish(resolve(parent, readlinkSync(path))), root)) throw new Error(`rm: the link points outside the test root: ${shape}`);
  return { path, type };
}

// A program, an argument or a shell script that could delete behind the guard.
function checkOther(cmd, args) {
  const name = basename(cmd), shape = `${cmd} ${JSON.stringify(args)}`;
  const texts = args.map(String);
  if (DELETERS.includes(name)) throw new Error(`exec: ${name} is never run by the kit: ${shape}`);
  if (texts.some((a) => DELETE_WORD.test(a))) throw new Error(`exec: an argument names a delete: ${shape}`);
  if (texts.some((a) => RUN_FLAGS.includes(a))) throw new Error(`exec: -delete, -exec and -ok are never run by the kit: ${shape}`);
  if (RUNNERS.includes(name) && texts.some((a) => RUNNER_WORD.test(a))) throw new Error(`exec: ${name} may not run a delete: ${shape}`);
  if (SHELLS.includes(name)) {
    const c = texts.indexOf("-c");
    const scripts = c >= 0 ? [texts[c + 1] ?? ""] : texts;
    if (scripts.some((s) => SHELL_RM.test(s))) throw new Error(`exec: a shell script may not delete: ${shape}`);
  }
}

// A new temp world. root is a real path (macOS /var is /private/var), so paths the product reads with pwd -P match it.
export function world() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "herdsidian-images-")));
  const vault = join(root, "vault"), outside = join(root, "outside"), home = join(root, "home");
  for (const dir of [vault, outside, home]) mkdirSync(dir);
  const host = realHost({ root });
  const deletes = [];

  async function exec(cmd, args = [], opts = {}) {
    if (basename(cmd) === "rm") {
      const entry = checkRm(cmd, args, root);
      deletes.push(entry);
      return host.exec(cmd, args, opts);
    }
    checkOther(cmd, args);
    return host.exec(cmd, args, opts);
  }

  const under = (rel) => {
    const abs = resolve(root, rel);
    if (!inside(abs, root)) throw new Error(`world: ${rel} is not under the root`);
    mkdirSync(dirname(abs), { recursive: true });
    return abs;
  };

  const w = {
    root, vault, outside, home,
    cache: join(home, "herdsidian-cache", "images"),
    deps: { exec, readTextFile: host.readTextFile, appHome: () => home, platform: "macos" },
    deletes,
    // A file at rel (relative to root) with bytes (a Buffer or a string); returns its absolute path.
    file: (rel, bytes = "") => { const abs = under(rel); writeFileSync(abs, bytes); return abs; },
    // A link at rel to target, written as given (absolute or relative).
    link: (rel, target) => { const abs = under(rel); symlinkSync(target, abs); return abs; },
    dirLink: (rel, target) => { const abs = under(rel); symlinkSync(target, abs, "dir"); return abs; },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
      worlds.delete(w);
      if (current === w) current = null;
    },
  };
  worlds.add(w);
  current = w;
  return w;
}

const latest = () => { if (!current) throw new Error("images-fs-kit: call world() first"); return current; };
export const file = (rel, bytes) => latest().file(rel, bytes);
export const link = (rel, target) => latest().link(rel, target);
export const dirLink = (rel, target) => latest().dirLink(rel, target);

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

// A whole, valid PNG of w x h (8-bit gray, all black).
export function png(w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// Every entry below dir, links not followed: { rel: { type, size, hash } } (a link has its target instead of a
// hash; a folder has no size). null when dir is not there.
export function tree(dir) {
  if (typeOf(dir) === "missing") return null;
  const out = {};
  const visit = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const p = join(abs, name), rel = relative(dir, p), type = typeOf(p);
      if (type === "dir") { out[rel] = { type, size: null, hash: null }; visit(p); }
      else if (type === "link") out[rel] = { type, size: lstatSync(p).size, target: readlinkSync(p) };
      else out[rel] = { type, size: lstatSync(p).size, hash: type === "file" ? createHash("sha256").update(readFileSync(p)).digest("hex") : null };
    }
  };
  visit(dir);
  return out;
}

// Runs fn once, right after the next deps.exec call resolves and before that call returns, then puts exec back.
// The returned handle tells whether fn ran.
export function between(deps, fn) {
  const original = deps.exec;
  const handle = { ran: false };
  deps.exec = async (...args) => {
    deps.exec = original;
    const result = await original(...args);
    handle.ran = true;
    await fn();
    return result;
  };
  return handle;
}
