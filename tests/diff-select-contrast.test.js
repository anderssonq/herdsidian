// S10, T8 and C5: the fill under the selected characters and the text drawn on it, in the 8 themes with the glass on and off.
// textSelectTokens(t) -> { fill, text }: the text has 4.5:1 on the fill over the plain, added and deleted rows, and the fill over each
// of them is told apart from that row and from its word tint.
// Model: tests/changes-v2-contrast.test.js and tests/theme-selection.test.js. The math is written here, not taken from the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import * as lib from "../lib/tokens.js";
import { themeOf } from "./support/themes.js";

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const linear = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (c) => { const [r, g, b] = rgb(c).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
// "#rrggbbaa" over an opaque "#rrggbb"; a color with no alpha is opaque.
const over = (top, under) => {
  const a = top.length >= 9 ? parseInt(top.slice(7, 9), 16) / 255 : 1;
  const t = rgb(top), u = rgb(under);
  return "#" + t.map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
};
// CIE76 color difference, as tests/theme-selection.test.js measures it.
function lab(hex) {
  const [r, g, b] = rgb(hex).map(linear);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const deltaE = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

const names = readdirSync(new URL("../themes/", import.meta.url)).map((f) => /^hs_(.*)\.json$/.exec(f)?.[1]).filter(Boolean);

// The surfaces of the code area (as tests/changes-v2-contrast.test.js): glass off, the sidebar is the glass sheet over chrome and the
// code area is the sidebar; glass on, the sidebar is the sheet over white and over black, and the code area is the well over each.
// Every row a selected part can sit on, with the word tint of the changed ones.
function rowsOf(t, glass) {
  const k = lib.tokens(t), d = lib.diffTokens(t);
  const sidebars = glass ? ["#ffffff", "#000000"].map((b) => over(k.glass, b)) : [over(k.glass, t.chrome)];
  return sidebars.flatMap((sidebar) => {
    const code = glass ? over(d.well, sidebar) : sidebar;
    const add = over(d.addLine, code), del = over(d.delLine, code);
    return [{ name: "plain", row: code, tint: null }, { name: "added", row: add, tint: over(d.addWord, add) }, { name: "deleted", row: del, tint: over(d.delWord, del) }];
  });
}

// textSelectTokens, or a failure that names what is missing.
const tokensOf = (t) => {
  if (typeof lib.textSelectTokens !== "function") assert.fail("lib/tokens.js has no export textSelectTokens");
  return lib.textSelectTokens(t);
};

test("there are 8 theme files", () => assert.equal(names.length, 8));

for (const name of names) {
  for (const glass of [false, true]) {
    const label = `hs_${name}, glass ${glass ? "on" : "off"}`;
    const t = themeOf(name, { glass });

    test(`C5 ${label}: textSelectTokens gives a fill with alpha and an opaque text color, and nothing else`, () => {
      const s = tokensOf(t);
      assert.deepEqual(Object.keys(s).sort(), ["fill", "text"]);
      assert.match(s.fill, /^#[0-9a-f]{8}$/i, "the fill is #rrggbbaa");
      assert.match(s.text, /^#[0-9a-f]{6}$/i, "the text is #rrggbb");
    });

    test(`S10 ${label}: the text reaches 4.5:1 on the fill over the plain, added and deleted rows`, () => {
      const s = tokensOf(t);
      for (const { name: kind, row } of rowsOf(t, glass)) {
        const under = over(s.fill, row);
        assert.ok(ratio(s.text, under) >= 4.5, `text ${s.text} on the fill over the ${kind} row ${row}: ${ratio(s.text, under).toFixed(2)}`);
      }
    });

    test(`S10 ${label}: the fill over a row is told apart from that row and from its word tint (CIE76 >= 5)`, () => {
      const s = tokensOf(t);
      for (const { name: kind, row, tint } of rowsOf(t, glass)) {
        const under = over(s.fill, row);
        assert.ok(deltaE(under, row) >= 5, `fill over the ${kind} row ${row}: dE ${deltaE(under, row).toFixed(1)}`);
        if (tint) assert.ok(deltaE(under, tint) >= 5, `fill over the ${kind} row vs its word tint ${tint}: dE ${deltaE(under, tint).toFixed(1)}`);
      }
    });
  }
}

test("T8 the fill is its own: neither a line tint, a word tint nor the hunk tint of diffTokens", () => {
  for (const name of names) {
    const t = themeOf(name, { glass: false });
    const s = tokensOf(t), d = lib.diffTokens(t);
    for (const tint of [d.addLine, d.delLine, d.addWord, d.delWord, d.hunk]) assert.notEqual(s.fill.toLowerCase(), tint.toLowerCase(), `${name}`);
  }
});

test("C5 lineSelectTokens is gone: the selection is by character", () => {
  assert.equal(lib.lineSelectTokens, undefined);
});
