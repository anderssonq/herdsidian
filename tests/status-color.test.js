// statusColor (lib/tokens.js): D5 and S4 of the layout rework. A status color has 3:1 on every backdrop of
// the surface it sits on, the ink laid over it has 4.5:1, over the 8 themes, glass on (the sheet over a pure
// white and a pure black desktop) and glass off. The contrast is computed here, not taken from the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { themeOf } from "./support/themes.js";

const tokensModule = await import("../lib/tokens.js");
const { CLEAR, tokens } = tokensModule;

const NAMES = readdirSync(new URL("../themes", import.meta.url)).map((f) => f.match(/^hs_(.+)\.json$/)?.[1]).filter(Boolean).sort();
const STATUSES = ["working", "blocked", "done", "idle", "unknown"];
const SURFACES = ["sidebar", "tabs", "raised", "popover", "pane", "badge"];
const HEX = /^#[0-9a-f]{6}$/;

// The call under test; a missing export fails each test with a readable message.
const statusColor = (...args) => {
  assert.equal(typeof tokensModule.statusColor, "function", "lib/tokens.js must export statusColor");
  return tokensModule.statusColor(...args);
};

// ---- WCAG, written here
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = (hex) => {
  const [r, g, b] = channels(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// "#rrggbbaa" laid over an opaque "#rrggbb".
const over = (top, under) => {
  const a = parseInt(top.slice(7, 9) || "ff", 16) / 255;
  const [ct, cu] = [channels(top), channels(under)];
  return toHex(ct.map((c, i) => c * a + cu[i] * (1 - a)));
};

// ---- the backdrops of each surface (plan, Contracts: "Backdrops of a surface")
function backdrops(t, surface) {
  const k = tokens(t);
  const glass = t.background === CLEAR;
  // The sidebar sheet: over white and over black with the glass on, opaque over chrome with it off.
  const sheets = glass ? [over(k.glass, "#ffffff"), over(k.glass, "#000000")] : [over(k.glass, t.chrome)];
  const tinted = (bases) => bases.flatMap((b) => [b, over(k.pill, b), over(k.accentSoft, b)])
    .flatMap((b) => [b, over(k.blockedSoft, b)]);
  switch (surface) {
    case "sidebar": return [...new Set(tinted(sheets))];
    case "tabs": return (glass ? sheets : [t.chrome]).flatMap((b) => [b, over(k.pill, b)]);
    case "raised": return [t.raised];
    case "popover": return [...new Set(tinted([t.popover]))];
    case "pane": return [t.surface, over(k.blockedSoft, t.surface)];
    case "badge": { const b = over(k.glass, t.chrome); return [b, over(k.accentSoft, b)]; }
    default: throw new Error(`unknown surface ${surface}`);
  }
}

// A blend of raw toward an end, own code: w = 0 gives raw, w = 1 the end.
const mixOf = (raw, end, w) => toHex(channels(raw).map((v, i) => v + (channels(end)[i] - v) * w));
// markLetter's cap (0.6). The plan said 10 steps, but over the specified backdrops the first passing step of
// "unknown" is the 11th or 12th in nord, midnight and catppuccin with the glass on (checked with a reference
// recipe), so 10 cannot be met; a jump to plain black or white is caught by the first-step check anyway.
const MAX_STEPS = 12;
const isGray = (hex) => new Set(channels(hex)).size === 1;
const themeFor = (name, glass) => themeOf(name, { glass });

for (const name of NAMES) {
  for (const glass of [true, false]) {
    const label = `${name}, glass ${glass ? "on" : "off"}`;

    test(`${label}: every status color has 3:1 on every backdrop of every surface`, () => {
      const t = themeFor(name, glass);
      const failing = [];
      for (const surface of SURFACES) for (const status of STATUSES) {
        const { color } = statusColor(t, status, surface);
        if (!HEX.test(String(color).toLowerCase())) { failing.push(`${surface}/${status}: color ${color} is not #rrggbb`); continue; }
        for (const bg of backdrops(t, surface)) {
          const r = ratio(color, bg);
          if (r < 3) failing.push(`${surface}/${status}: ${color} on ${bg} is ${r.toFixed(2)}:1`);
        }
      }
      assert.deepEqual(failing, []);
    });

    test(`${label}: the ink is black or white and has 4.5:1 on the color`, () => {
      const t = themeFor(name, glass);
      const failing = [];
      for (const surface of SURFACES) for (const status of STATUSES) {
        const { color, ink } = statusColor(t, status, surface);
        if (ink !== "#000000" && ink !== "#ffffff") { failing.push(`${surface}/${status}: ink ${ink}`); continue; }
        const other = ink === "#000000" ? "#ffffff" : "#000000";
        if (ratio(ink, color) < 4.5) failing.push(`${surface}/${status}: ${ink} on ${color} is ${ratio(ink, color).toFixed(2)}:1`);
        if (ratio(ink, color) < ratio(other, color)) failing.push(`${surface}/${status}: ${other} reads better than ${ink} on ${color}`);
      }
      assert.deepEqual(failing, []);
    });

    test(`${label}: the raw theme color is kept where it already passes, and a pushed one is the first 0.05 step toward black or white that passes`, () => {
      const t = themeFor(name, glass);
      const failing = [];
      let kept = 0, pushed = 0;
      for (const surface of SURFACES) for (const status of STATUSES) {
        const raw = t[status];
        const { color } = statusColor(t, status, surface);
        const passes = backdrops(t, surface).every((bg) => ratio(raw, bg) >= 3);
        if (passes) {
          kept++;
          if (String(color).toLowerCase() !== raw.toLowerCase()) failing.push(`${surface}/${status}: ${raw} passes but got ${color}`);
          continue;
        }
        pushed++;
        // The first 0.05 step toward black or white that passes: at most MAX_STEPS, never the plain end, and
        // the step before it fails 3:1 on some backdrop.
        const c = channels(String(color).toLowerCase());
        const found = ["#000000", "#ffffff"].flatMap((end) => Array.from({ length: 20 }, (_, n) => ({ end, k: n + 1 })))
          .filter(({ end, k }) => channels(mixOf(raw, end, k * 0.05)).every((v, i) => Math.abs(v - c[i]) <= 1))
          .sort((x, y) => x.k - y.k)[0];
        if (!found) { failing.push(`${surface}/${status}: ${color} is not ${raw} pushed toward black or white in 0.05 steps`); continue; }
        if (found.k > MAX_STEPS) failing.push(`${surface}/${status}: ${color} took ${found.k} steps (${MAX_STEPS} at most)`);
        if (String(color).toLowerCase() === "#000000" || String(color).toLowerCase() === "#ffffff") failing.push(`${surface}/${status}: fell back to plain ${color}`);
        const before = mixOf(raw, found.end, (found.k - 1) * 0.05);
        if (backdrops(t, surface).every((bg) => ratio(before, bg) >= 3.02)) failing.push(`${surface}/${status}: ${color} is not the first passing step (${before} already passes)`);
      }
      // Statuses whose raw colors differ keep different colors on a surface.
      for (const surface of SURFACES) {
        const got = STATUSES.map((status) => ({ status, color: String(statusColor(t, status, surface).color).toLowerCase() }));
        for (let i = 0; i < got.length; i++) for (let j = i + 1; j < got.length; j++) {
          const [ra, rb] = [t[got[i].status].toLowerCase(), t[got[j].status].toLowerCase()];
          // Two pure grays pushed to 3:1 meet at the same gray (the window is one luminance), so they are not compared.
          if (ra !== rb && !(isGray(ra) && isGray(rb)) && got[i].color === got[j].color) {
            failing.push(`${surface}: ${got[i].status} and ${got[j].status} both give ${got[i].color}`);
          }
        }
      }
      assert.deepEqual(failing, []);
      assert.ok(kept + pushed === SURFACES.length * STATUSES.length);
    });
  }
}

test("a raw color that passes everywhere comes back as it is, and one that fails comes back different", () => {
  // carbon, glass off: a white working color passes on every surface; an idle color equal to the sidebar sheet does not.
  const t = { ...themeFor("carbon", false), working: "#ffffff" };
  assert.equal(statusColor(t, "working", "raised").color.toLowerCase(), "#ffffff");
  const dim = { ...themeFor("carbon", false), idle: themeFor("carbon", false).chrome };
  assert.notEqual(statusColor(dim, "idle", "sidebar").color.toLowerCase(), dim.chrome.toLowerCase());
});

test("an unknown status reads t.unknown (and never another status color)", () => {
  const t = { ...themeFor("carbon", false), unknown: "#ffffff", working: "#ff0000", idle: "#00ff00" };
  for (const bogus of ["nonsense", undefined, null, ""]) {
    assert.equal(statusColor(t, bogus, "raised").color.toLowerCase(), "#ffffff", String(bogus));
  }
  for (const surface of SURFACES) {
    assert.deepEqual(statusColor(t, "nonsense", surface), statusColor(t, "unknown", surface), surface);
  }
});

test("a theme with no color for a status falls back to t.muted", () => {
  for (const name of ["carbon", "nord_light"]) {
    const full = themeFor(name, false);
    for (const status of STATUSES) {
      const partial = { ...full };
      delete partial[status];
      for (const surface of SURFACES) {
        assert.deepEqual(statusColor(partial, status, surface), statusColor({ ...full, [status]: full.muted }, status, surface), `${name} ${status} ${surface}`);
      }
    }
  }
});

test("a theme with one color only does not throw and still answers a color and an ink", () => {
  const out = statusColor({ muted: "#999999" }, "working", "sidebar");
  assert.match(String(out.color).toLowerCase(), HEX);
  assert.ok(out.ink === "#000000" || out.ink === "#ffffff");
  for (const surface of SURFACES) for (const status of STATUSES) {
    assert.doesNotThrow(() => statusColor({ muted: "#999999" }, status, surface), `${surface}/${status}`);
  }
});

test("a Proxy theme (every key answers #808080, a spread of it is empty) does not throw", () => {
  const proxy = new Proxy({}, { get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : "#808080") });
  for (const surface of SURFACES) for (const status of STATUSES) {
    let out;
    assert.doesNotThrow(() => { out = statusColor(proxy, status, surface); }, `${surface}/${status}`);
    assert.match(String(out.color).toLowerCase(), HEX, `${surface}/${status}`);
    assert.ok(out.ink === "#000000" || out.ink === "#ffffff", `${surface}/${status}`);
  }
});

test("a Proxy theme with a glass-cleared background does not throw either", () => {
  const proxy = new Proxy({}, { get: (_t, key) => (key === "then" || typeof key === "symbol" ? undefined : key === "background" ? CLEAR : "#808080") });
  for (const surface of SURFACES) assert.doesNotThrow(() => statusColor(proxy, "blocked", surface), surface);
});

test("statusColor is not a key of tokens()", () => {
  assert.equal("statusColor" in tokens(themeFor("carbon", false)), false);
});
