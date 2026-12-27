import assert from "node:assert/strict";
import { test } from "node:test";
import { mask, names } from "../server/names.ts";

const claude = (user: string, more: object = {}) => ({ provider: "claude", providerName: "Claude Code", user, ...more });

test("a provider's only account is called like the provider", () => {
  assert.deepEqual(names([claude("ann@example.com"), { provider: "glm", providerName: "GLM Coding", user: "work" }]), ["Claude Code", "GLM Coding"]);
});

test("the alias goes before the user, whose domain is left out", () => {
  assert.deepEqual(names([claude("ann@example.com"), claude("bob@example.com", { alias: "Bob's plan" })]), ["ann", "Bob's plan"]);
});

test("an alias that is an address is treated as one", () => {
  assert.deepEqual(names([claude("a@example.com", { alias: "cat@example.org" }), claude("bob@example.com")]), ["cat", "bob"]);
});

test("the same name on two domains is told apart by the domain's first label", () => {
  assert.deepEqual(names([claude("info@shop.example"), claude("info@bakery.example"), claude("ann@shop.example")]), ["info · shop", "info · bakery", "ann"]);
});

test("the same name twice on one domain falls back to the plan, then to a number", () => {
  assert.deepEqual(names([claude("info@shop.example", { plan: "max" }), claude("info@shop.example", { plan: "pro" })]), ["info · max", "info · pro"]);
  assert.deepEqual(names([claude("info@shop.example"), claude("info@shop.example")]), ["info", "info 2"]);
});

test("an account without a user is called like its provider, with a number", () => {
  const key = { provider: "glm", providerName: "GLM Coding" };
  assert.deepEqual(names([key, key]), ["GLM Coding", "GLM Coding 2"]);
});

test("addresses and keys are masked, ordinary words are not", () => {
  assert.equal(mask("no access for ann.b+x@mail.example.com today"), "no access for … today");
  assert.equal(mask("key sk-ant-REDACTED refused"), "key … refused");
  assert.equal(mask("token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.x"), "token …");
  assert.equal(mask("id 0123456789abcdef0123456789abcdef"), "id …");
  const plain = "rate limited, try again in 30 s (HTTP 429, claude-opus-5-6)";
  assert.equal(mask(plain), plain);
});
