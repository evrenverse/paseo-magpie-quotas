import assert from "node:assert/strict";
import { test } from "node:test";
import { findSvgIconProblem } from "@getpaseo/plugin";
import { logoOf } from "../client/logos.ts";
import { LOGOS, PROVIDERS } from "../client/logo-data.ts";

test("paseo draws every logo", () => {
  assert.ok(Object.keys(LOGOS).length > 40);
  for (const [name, svg] of Object.entries(LOGOS)) assert.equal(findSvgIconProblem(svg), null, name);
});

test("every logo is used, and every provider has one", () => {
  assert.deepEqual([...new Set(Object.values(PROVIDERS))].sort(), Object.keys(LOGOS).sort());
});

test("magpie's provider ids lead to their logo", () => {
  assert.deepEqual(logoOf("claude"), { svg: LOGOS["claudecode-color"] });
  assert.deepEqual(logoOf("codex"), { svg: LOGOS.openai });
  assert.deepEqual(logoOf("openrouter"), { svg: LOGOS.openrouter });
});

test("a provider added a second time keeps its logo", () => {
  assert.deepEqual(logoOf("deepseek-2"), logoOf("deepseek"));
  assert.notEqual(logoOf("deepseek"), logoOf("unknown"));
});

test("an unknown provider gets a neutral icon", () => {
  assert.equal(logoOf("my-own-relay"), "Plug");
  assert.equal(logoOf("constructor"), "Plug");
});
