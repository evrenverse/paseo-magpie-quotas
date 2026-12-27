import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast, faint, legible } from "../client/tint.ts";

test("a colour gets an alpha, in the short and the long form", () => {
  assert.equal(faint("#fff", 0.5), "#ffffff80");
  assert.equal(faint("#6CB17B", 0.16), "#6cb17b29");
  assert.equal(faint("rgb(1, 2, 3)", 0.5), null);
});

test("contrast is the one accessibility rules count in", () => {
  assert.equal(contrast("#000000", "#fff"), 21);
  assert.equal(contrast("#fff", "#fff"), 1);
  assert.equal(contrast("white", "#fff"), null);
});

test("an accent too dark for text is moved towards the text's colour until it can be read", () => {
  const accent = legible("#20744A", "#181B1A", "#fafafa");
  assert.ok((contrast(accent, "#181B1A") ?? 0) >= 4.5);
  // Still green, not simply the text's colour.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  assert.ok(g > r + 30 && g > b + 20, accent);
});

test("an accent that can be read stays as it is, and so does one that cannot be judged", () => {
  assert.equal(legible("#20744A", "#ffffff", "#09090b"), "#20744A");
  assert.equal(legible("tomato", "#ffffff", "#09090b"), "tomato");
});
