// AC9 (computed): the selected row of the Changes IDE list. Over the 8 themes, glass off and on, on each sidebar surface:
// the bar reaches 3:1 on the selected fill; the fill is CIE76 deltaE 5 or more from the hover fill and from the row at rest;
// the file name reaches 4.5:1; muted and errorText reach 3:1; the fill alpha is 0.18 to 0.30. The WCAG and CIELAB code is
// written here, not taken from the code under test. The surfaces are the ones of the Changes actions contrast test: the
// sidebar is tokens(t).glass over the chrome (glass off) or over white and over black (glass on); the hover fill is
// tokens(t).pill over it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import * as lib from "../lib/tokens.js";
import { themeOf } from "./support/themes.js";

// Loaded by name so a missing export fails each test that needs it, not the file.
const selectTokens = (t) => {
  if (typeof lib.selectTokens !== "function") throw new Error("lib/tokens.js has no selectTokens export");
  return lib.selectTokens(t);
};

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (c) => { const [r, g, b] = rgb(c).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// "#rrggbbaa" over an opaque "#rrggbb".
const over = (top, under) => {
  const a = parseInt(top.slice(7, 9), 16) / 255;
  const t = rgb(top), u = rgb(under);
  return "#" + t.map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
};
const alphaOf = (c) => parseInt(c.slice(7, 9), 16) / 255;

// CIE76: Euclidean distance in CIELAB (D65 white) of two opaque colors.
const lab = (c) => {
  const [r, g, b] = rgb(c).map(lin);
  const xyz = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / 1,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883,
  ];
  const f = (v) => (v > 216 / 24389 ? Math.cbrt(v) : (24389 / 27 * v + 16) / 116);
  const [fx, fy, fz] = xyz.map(f);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
const deltaE = (a, b) => { const [p, q] = [lab(a), lab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

const names = readdirSync(new URL("../themes/", import.meta.url)).map((f) => /^hs_(.*)\.json$/.exec(f)?.[1]).filter(Boolean);

// The sidebar rows: `rest` is the row as drawn, `hover` the hover fill, `fill` the selected fill, all opaque.
const surfaces = (t, glass, fillColor) => {
  const k = lib.tokens(t);
  const sidebars = glass ? ["#ffffff", "#000000"].map((b) => over(k.glass, b)) : [over(k.glass, t.chrome)];
  return sidebars.map((rest) => ({ rest, hover: over(k.pill, rest), fill: over(fillColor, rest) }));
};

// The small theme of changes-kit.js: no ansi3 to ansi6.
const SMALL = { foreground: "#eeeeee", background: "#111111", chrome: "#222222", canvas: "#333333", raised: "#2a2a2a", accent: "#ff00aa",
  muted: "#999999", dim: "#555555", hover: "#444444", blocked: "#ffaa00", ansi1: "#ff0001", ansi2: "#00ff02" };

test("there are 8 theme files", () => assert.equal(names.length, 8));

for (const name of names) {
  for (const glass of [false, true]) {
    const label = `hs_${name}, glass ${glass ? "on" : "off"}`;

    test(`AC9 ${label}: the bar reaches 3:1 on the selected fill`, () => {
      const t = themeOf(name, { glass });
      const { fill, bar } = selectTokens(t);
      for (const s of surfaces(t, glass, fill)) assert.ok(ratio(bar, s.fill) >= 3, `bar on fill: ${ratio(bar, s.fill).toFixed(2)}`);
    });

    test(`AC9 ${label}: the fill is deltaE (CIE76) 5 or more from the hover fill and from the row at rest`, () => {
      const t = themeOf(name, { glass });
      const { fill } = selectTokens(t);
      for (const s of surfaces(t, glass, fill)) {
        assert.ok(deltaE(s.fill, s.hover) >= 5, `fill vs hover: ${deltaE(s.fill, s.hover).toFixed(2)}`);
        assert.ok(deltaE(s.fill, s.rest) >= 5, `fill vs rest: ${deltaE(s.fill, s.rest).toFixed(2)}`);
      }
    });

    test(`AC9 ${label}: the file name (text) reaches 4.5:1 on the selected fill`, () => {
      const t = themeOf(name, { glass });
      const { fill, text } = selectTokens(t);
      for (const s of surfaces(t, glass, fill)) assert.ok(ratio(text, s.fill) >= 4.5, `text on fill: ${ratio(text, s.fill).toFixed(2)}`);
    });

    test(`AC9 ${label}: muted and changeTokens errorText reach 3:1 on the selected fill`, () => {
      const t = themeOf(name, { glass });
      const { fill } = selectTokens(t);
      const { errorText } = lib.changeTokens(t);
      for (const s of surfaces(t, glass, fill)) {
        assert.ok(ratio(t.muted, s.fill) >= 3, `muted on fill: ${ratio(t.muted, s.fill).toFixed(2)}`);
        assert.ok(ratio(errorText, s.fill) >= 3, `errorText on fill: ${ratio(errorText, s.fill).toFixed(2)}`);
      }
    });

    test(`AC9 ${label}: the fill alpha is between 0.18 and 0.30`, () => {
      const t = themeOf(name, { glass });
      const { fill } = selectTokens(t);
      assert.match(fill, /^#[0-9a-f]{8}$/i);
      // One byte of rounding (1/255) either side.
      assert.ok(alphaOf(fill) >= 0.18 - 1 / 255 && alphaOf(fill) <= 0.3 + 1 / 255, `alpha ${alphaOf(fill).toFixed(3)}`);
    });

    test(`AC9 ${label}: the fill is the accent tint (same rgb as t.accent) and bar and text are opaque colors`, () => {
      const t = themeOf(name, { glass });
      const { fill, bar, text } = selectTokens(t);
      assert.equal(fill.slice(0, 7).toLowerCase(), t.accent.slice(0, 7).toLowerCase());
      assert.match(bar, /^#[0-9a-f]{6}$/i);
      assert.match(text, /^#[0-9a-f]{6}$/i);
    });
  }
}

// ---- The recipe of Decision 4, computed here with the helpers above (not the code under test).

const hexOf = (ch) => "#" + ch.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("");
const mixc = (a, b, w) => { const [ca, cb] = [rgb(a), rgb(b)]; return hexOf(ca.map((c, i) => c + (cb[i] - c) * w)); };
const isLightTheme = (t) => lum(t.background === lib.CLEAR ? t.canvas : t.background) > 0.5;
const alphaHex = (color, a) => color.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0");
// Same color, 8-bit rounding allowed: each channel (and the alpha byte, if any) within 1. Case-insensitive.
const closeColor = (a, b) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  if (x.length !== y.length) return false;
  const bytes = (c) => (c.length === 9 ? [1, 3, 5, 7] : [1, 3, 5]).map((i) => parseInt(c.slice(i, i + 2), 16));
  return bytes(x).every((v, i) => Math.abs(v - bytes(y)[i]) <= 1);
};

// The first alpha of 0.18, 0.20, ... 0.30 whose fill is deltaE 5 from the hover fill on every surface (0.30 if none).
const expectedAlpha = (t, glass) => {
  const steps = [0.18, 0.2, 0.22, 0.24, 0.26, 0.28, 0.3];
  const found = steps.find((a) => surfaces(t, glass, alphaHex(t.accent, a)).every((s) => deltaE(s.fill, s.hover) >= 5));
  return found ?? 0.3;
};
// `base` itself when it already reaches `min`:1 on the fill over every surface, else pushed toward black (light theme) or
// white (dark theme) in 0.05 steps, at the first step that passes.
const expectedPush = (t, glass, base, min, fill) => {
  const toward = isLightTheme(t) ? "#000000" : "#ffffff";
  const ss = surfaces(t, glass, fill);
  for (let i = 0; i <= 20; i++) {
    const c = mixc(base, toward, i / 20);
    if (ss.every((s) => ratio(c, s.fill) >= min)) return c;
  }
  return toward;
};

for (const name of names) {
  for (const glass of [false, true]) {
    const label = `hs_${name}, glass ${glass ? "on" : "off"}`;

    test(`AC9 recipe ${label}: the fill alpha is the first of 0.18, 0.20, ... 0.30 that is deltaE 5 from the hover fill`, () => {
      const t = themeOf(name, { glass });
      const a = expectedAlpha(t, glass);
      const { fill } = selectTokens(t);
      assert.ok(closeColor(fill, alphaHex(t.accent, a)), `fill ${fill}, expected alpha ${a}`);
      // When 0.18 already works, the fill is the Notes accentSoft fill.
      if (a === 0.18) assert.ok(closeColor(fill, lib.tokens(t).accentSoft), `fill ${fill} is not accentSoft`);
    });

    test(`AC9 recipe ${label}: the bar is t.accent, or t.accent pushed in 0.05 steps to the first 3:1`, () => {
      const t = themeOf(name, { glass });
      const fill = alphaHex(t.accent, expectedAlpha(t, glass));
      const { bar } = selectTokens(t);
      const want = expectedPush(t, glass, t.accent, 3, fill);
      assert.ok(closeColor(bar, want), `bar ${bar}, expected ${want}`);
    });

    test(`AC9 recipe ${label}: the text is t.foreground, or t.foreground pushed in 0.05 steps to the first 4.5:1`, () => {
      const t = themeOf(name, { glass });
      const fill = alphaHex(t.accent, expectedAlpha(t, glass));
      const { text } = selectTokens(t);
      const want = expectedPush(t, glass, t.foreground, 4.5, fill);
      assert.ok(closeColor(text, want), `text ${text}, expected ${want}`);
    });
  }
}

// Controls: the maths above must be able to fail. Fixed literal colors with known results, so a theme change cannot turn
// them red. Each pair has one color that fails the check and one that passes it.
test("control: a mid grey bar on a near grey fill is under 3:1, black on white passes", () => {
  assert.ok(ratio("#777777", "#808080") < 3);
  assert.ok(ratio("#000000", "#ffffff") >= 3);
});

test("control: two near greys are under deltaE 5, black against white passes", () => {
  assert.ok(deltaE("#808080", "#858585") < 5);
  assert.ok(deltaE("#000000", "#ffffff") >= 5);
});

test("control: mid grey text on a near grey fill is under 4.5:1, white on black passes", () => {
  assert.ok(ratio("#777777", "#808080") < 4.5);
  assert.ok(ratio("#ffffff", "#000000") >= 4.5);
});

test("control: over() mixes 50 % white over black to mid grey, and a clear top changes nothing", () => {
  assert.equal(over("#ffffff80", "#000000"), "#808080");
  assert.equal(over("#ff000000", "#123456"), "#123456");
});

test("control: deltaE is 0 for equal colors and large for black against white", () => {
  assert.equal(deltaE("#336699", "#336699"), 0);
  assert.ok(deltaE("#000000", "#ffffff") > 99);
});

test("control: the Lab values of known colors (white, and sRGB red at about 53.24, 80.09, 67.20)", () => {
  const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) < 0.1);
  assert.ok(near(lab("#ffffff"), [100, 0, 0]), String(lab("#ffffff")));
  assert.ok(near(lab("#ff0000"), [53.24, 80.09, 67.2]), String(lab("#ff0000")));
  assert.ok(Math.abs(deltaE("#ff0000", "#000000") - Math.hypot(53.24, 80.09, 67.2)) < 0.2);
});

// ---- selectTokens with the small theme (no ansi3 to ansi6), and the keys of the other token sets.

for (const glass of [false, true]) {
  test(`selectTokens works with the small theme of changes-kit.js, glass ${glass ? "on" : "off"}`, () => {
    const t = glass ? { ...SMALL, background: lib.CLEAR } : SMALL;
    const { fill, bar, text } = selectTokens(t);
    assert.match(fill, /^#[0-9a-f]{8}$/i);
    for (const s of surfaces(t, glass, fill)) {
      assert.ok(ratio(bar, s.fill) >= 3, `bar on fill: ${ratio(bar, s.fill).toFixed(2)}`);
      assert.ok(ratio(text, s.fill) >= 4.5, `text on fill: ${ratio(text, s.fill).toFixed(2)}`);
      assert.ok(deltaE(s.fill, s.hover) >= 5, `fill vs hover: ${deltaE(s.fill, s.hover).toFixed(2)}`);
    }
  });
}

test("selectTokens has exactly the keys fill, bar and text", () => {
  for (const name of names) assert.deepEqual(Object.keys(selectTokens(themeOf(name))).sort(), ["bar", "fill", "text"], name);
});

test("tokens, diffTokens, changeTokens and gitTokens keep their key sets", () => {
  const sets = {
    tokens: ["accentSoft", "accentTrack", "blockedSoft", "changeMark", "dot", "edge", "edgeHot", "glass", "glow", "glowEnd", "highlight",
      "line", "mainGlass", "node", "nodeFar", "pill"],
    diffTokens: ["addLine", "addMark", "addText", "addWord", "delLine", "delMark", "delText", "delWord", "hunk", "numText", "text", "well"],
    changeTokens: ["errorText", "noteText"],
    gitTokens: ["errorText", "lanes"],
  };
  for (const name of names) {
    for (const glass of [false, true]) {
      const t = themeOf(name, { glass });
      for (const [fn, keys] of Object.entries(sets)) {
        assert.deepEqual(Object.keys(lib[fn](t)).sort(), keys, `${fn} in hs_${name}, glass ${glass ? "on" : "off"}`);
      }
    }
  }
});
