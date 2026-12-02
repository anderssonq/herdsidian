// The test kit of the note-images view tests: a fake image io with held calls, image header bytes as hex,
// a Notes pane mounted on one note, and readers for the image nodes, the rows and the text views of a tree.
// images-pre.js comes first: it sets the image() stub before onboarding-kit loads the mods.
import "./images-pre.js";
import { crc32 } from "node:zlib";
import { state, fakeCx, findById, walk, settle, cxWithSleep, STORE, LAYOUT_STORE, HIDDEN, handler, press, release, text } from "./onboarding-kit.js";

export { state, fakeCx, findById, walk, settle, cxWithSleep, STORE, LAYOUT_STORE, HIDDEN, handler, press, release, text };

export const VAULT = "/vault/img";
export const NOTE = "n.md";
export const IO_NAMES = ["vaultIndex", "locate", "ensure", "cleanCache", "cachedText", "openFile", "revealFile", "openChecked"];

// The io of the plan's contract, recorded. script[name] is the answer: a value, or a function of the arguments.
// io.hold(name) makes the next call of that name wait until release(value); with no value it gets the script's answer.
// With no script for it, openChecked(vault, path) hands off to io.openFile(path), so a test that scripts openFile
// (or reads its calls) still sees the open when the controller goes through openChecked.
export function fakeIo(script = {}) {
  const calls = [], held = new Map();
  const defaults = { openChecked: (_vault, path) => io.openFile(path) };
  const answer = (name, args) => {
    const given = name in script ? script[name] : defaults[name];
    return typeof given === "function" ? given(...args) : given;
  };
  const io = { calls };
  for (const name of IO_NAMES) {
    io[name] = (...args) => {
      calls.push([name, ...args]);
      const wait = held.get(name)?.shift();
      if (!wait) return Promise.resolve().then(() => answer(name, args));
      return wait.promise.then((given) => (given.length ? given[0] : answer(name, args)));
    };
  }
  io.hold = (name) => {
    if (!IO_NAMES.includes(name)) throw new Error(`fakeIo: no io function ${name}`);
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    if (!held.has(name)) held.set(name, []);
    held.get(name).push({ promise });
    return { release: (...value) => resolve(value) };
  };
  return io;
}

const u32 = (n) => n.toString(16).padStart(8, "0");
const le16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b.toString("hex"); };
const be16 = (n) => n.toString(16).padStart(4, "0");

// The signature and the IHDR chunk (8-bit RGBA) with its real CRC.
export function pngHex(w, h) {
  const body = Buffer.from(`49484452${u32(w)}${u32(h)}0806000000`, "hex");
  return `89504e470d0a1a0a0000000d${body.toString("hex")}${u32(crc32(body))}`;
}

// GIF89a, the logical screen size (little-endian), no color table.
export function gifHex(w, h) {
  return `474946383961${le16(w)}${le16(h)}000000`;
}

// SOI, a JFIF APP0 segment, then a baseline SOF0 with height before width and three components.
export function jpegHex(w, h) {
  return `ffd8ffe000104a46494600010100000100010000ffc0001108${be16(h)}${be16(w)}03012200021101031101`;
}

const DEFAULT_LAYOUT = { id: "root", children: [{ id: "herdsidian", size: { px: 380 } }] };

// Notes on the vault /vault/img with the note n.md in Read mode. layout is Herdr's layout tree (state.layout);
// shared seeds the stores. files are vault-relative paths besides n.md: with no io, the default fake answers
// vaultIndex with their index. The io is set on view.images before the note opens (when Notes has one).
export async function mountNote({ text = "", files = [], layout, shared, io } = {}) {
  state.shared = { ...(shared ?? {}) };
  state.runs = []; state.toasts = []; state.closed = []; state.overlays = []; state.commands = [];
  state.files = { [`${VAULT}/${NOTE}`]: text };
  state.layout = layout ?? DEFAULT_LAYOUT;
  localStorage.setItem("vault", VAULT);
  const { default: Notes } = await import("../../mods/herdsidian/main.js");
  const view = new Notes(), cx = cxWithSleep();
  view.init({}, cx);
  await settle();
  const used = io ?? await defaultIo(files);
  if (view.images) view.images.io = used;
  view.open(NOTE, cx);
  await settle();
  const tree = () => view.render(cx);
  return { view, cx, io: used, tree, reader: () => findById(tree(), "notes-read") };
}

async function defaultIo(files) {
  const { indexFiles } = await import("../../mods/herdsidian/refs.js");
  return fakeIo({ vaultIndex: () => ({ index: indexFiles([NOTE, ...files]), folder: null }) });
}

const lastArg = (node, name) => node.calls.findLast(([n]) => n === name)?.[1][0];
const strings = (node) => (typeof node === "string" ? [node] : node && typeof node === "object" && "kids" in node ? node.kids.flatMap(strings) : []);

// Every image() node of a tree: its path and the last w() and h() it was given.
export const images = (tree) => walk(tree).filter((n) => n.kind === "image").map((n) => ({ path: n.arg, w: lastArg(n, "w"), h: lastArg(n, "h") }));

// The strings of each note-image-row-<n>, in tree order, one array per row.
export const rows = (tree) => walk(tree).filter((n) => n.nodeId?.startsWith("note-image-row-")).map(strings);

export const textViews = (tree) => walk(tree).filter((n) => n.kind === "text-view");
