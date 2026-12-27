import assert from "node:assert/strict";
import { test } from "node:test";
import { isInside, readGroups, verdicts } from "../server/rules.ts";

const HOME = "/home/ann";
const CARDS = [
  { id: "claude/1", pin: "claude/1", provider: "claude" },
  { id: "claude/2", pin: "claude/2", provider: "claude" },
  { id: "claude/3", pin: "claude/3", provider: "claude" },
  { id: "glm/9", pin: "glm/9", provider: "glm" },
];
const ALL = ["claude/m#1", "claude/m#2", "claude/m#3"];
const groups = (...list: object[]) => readGroups({ groups: list, providers: [{ id: "glm", key: "sk-invented" }] });
const denied = (g: ReturnType<typeof groups>, cwd: string, group: string | null = "daily") =>
  Object.fromEntries([...verdicts(g, group, cwd, HOME, CARDS)].flatMap(([id, v]) => (v.denied ? [[id, v.denied]] : [])));

test("without a group nothing is denied", () => {
  assert.deepEqual(denied(groups({ id: "daily", members: ["claude/m#1"] }), HOME, null), {});
  assert.deepEqual(denied(groups({ id: "daily", members: ["claude/m#1"] }), HOME, "gone"), {});
});

test("an account kept to a folder is denied outside of it", () => {
  const g = groups({ id: "daily", members: ALL, rules: [{ use: "claude/m#2", exceptFolders: ["~/work/shop"], pause: true }] });
  const only = { "claude/2": { kind: "only", folders: ["~/work/shop"] } };
  assert.deepEqual(denied(g, "/home/ann/notes"), only);
  assert.deepEqual(denied(g, "/home/ann/work/shopping"), only);
  assert.deepEqual(denied(g, "/home/ann/work/shop"), {});
  assert.deepEqual(denied(g, "/home/ann/work/shop/api"), {});
});

test("an account kept out of a folder is denied inside of it", () => {
  const g = groups({ id: "daily", members: ALL, rules: [{ use: "claude/m#1", more: ["claude/m#3"], folders: ["/srv/shop/"], pause: true }] });
  const never = { kind: "never", folders: ["/srv/shop/"] };
  assert.deepEqual(denied(g, "/srv/shop/api"), { "claude/1": never, "claude/3": never });
  assert.deepEqual(denied(g, "/srv"), {});
});

test("a pause without any condition never holds, as in magpie", () => {
  const empty = { use: "claude/m#1", agents: [], intent: "", tokens: 0, useEffort: "high", pause: true };
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, rules: [empty] }), HOME), {});
});

test("a rule that is no pause denies nothing", () => {
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, rules: [{ use: "claude/m#1", folders: ["~"] }] }), HOME), {});
});

test("a pause with a condition we cannot check is only mentioned, and only where its folders fit", () => {
  const rule = { use: "claude/m#1", folders: ["~/work"], time: { from: "09:00", to: "17:00" }, pause: true };
  const g = groups({ id: "daily", members: ALL, rules: [rule] });
  assert.deepEqual(verdicts(g, "daily", "/home/ann/work", HOME, CARDS).get("claude/1"), { denied: null, conditional: true });
  assert.deepEqual(verdicts(g, "daily", HOME, HOME, CARDS).get("claude/1"), { denied: null, conditional: false });
});

test("a member without an account stands for all of its provider", () => {
  assert.deepEqual(denied(groups({ id: "daily", members: ["claude/m:high"] }), HOME), {});
});

test("accounts of a used provider outside the group are denied, other providers are not", () => {
  const g = { kind: "group", group: "daily" };
  assert.deepEqual(denied(groups({ id: "daily", members: ["claude/m#1"] }), HOME), { "claude/2": g, "claude/3": g });
});

test("a paused group keeps out its accounts, unless another member lets them in", () => {
  const pool = { id: "pool", members: ["claude/m#2", "claude/m#3"] };
  const rule = { use: "group/pool", exceptFolders: ["~/work"], pause: true };
  const g = groups({ id: "daily", members: ["claude/m#1", "claude/m#3", "group/pool"], rules: [rule] }, pool);
  assert.deepEqual(denied(g, HOME), { "claude/2": { kind: "only", folders: ["~/work"] } });
});

test("a pause of the outer group reaches into a nested one, and a nested group's own rules count", () => {
  const never = { kind: "never", folders: ["~"] };
  const pool = { id: "pool", members: ALL, rules: [{ use: "claude/m#2", folders: ["~"], pause: true }] };
  const g = groups({ id: "daily", members: ["group/pool"], rules: [{ use: "claude/m#1", folders: ["~"], pause: true }] }, pool);
  assert.deepEqual(denied(g, HOME), { "claude/1": never, "claude/2": never });
});

test("groups that name each other end", () => {
  const g = groups({ id: "daily", members: ["claude/m#1", "group/b"] }, { id: "b", members: ["group/daily", "claude/m#2", "claude/m#3"] });
  assert.deepEqual(denied(g, HOME), {});
});

test("of magpie's file nothing but the groups is kept", () => {
  const g = groups({ id: "daily", members: ALL, rules: [{ use: "claude/m#1", pause: true }], key: "sk-invented", note: "x" });
  assert.ok(!("key" in (g.get("daily") ?? {})) && !("note" in (g.get("daily") ?? {})));
  assert.doesNotMatch(JSON.stringify([...g]), /sk-/);
  assert.equal(readGroups(null).size, 0);
  assert.equal(readGroups({ groups: [{ id: 3 }, null, { id: "ok" }] }).size, 1);
});

const notUsed = { kind: "group", group: "daily" };

test("a member switched off in the group is not used by it", () => {
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, off: ["claude/m#2"] }), HOME), { "claude/2": notUsed });
});

test("a group held to some accounts uses no others of their provider", () => {
  const g = groups({ id: "daily", members: ["claude/m", "glm/m"], accounts: ["claude/1", "Claude/3"] });
  assert.deepEqual(denied(g, HOME), { "claude/2": notUsed });
});

test("the accounts of an outer and of a nested group both count", () => {
  const g = groups({ id: "daily", members: ["group/pool"], accounts: ["claude/1", "claude/2"] }, { id: "pool", members: ["claude/m"], accounts: ["claude/2", "claude/3"] });
  assert.deepEqual(denied(g, HOME), { "claude/1": notUsed, "claude/3": notUsed });
});

test("a manual group sends to its pick alone, or to its first member, whatever its rules say", () => {
  const rules = [{ use: "claude/m#2", folders: ["~"], pause: true }];
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, routing: "manual", pick: "claude/m#2", rules }), HOME), { "claude/1": notUsed, "claude/3": notUsed });
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, routing: "manual", pick: "claude/gone" }), HOME), { "claude/2": notUsed, "claude/3": notUsed });
  assert.deepEqual(denied(groups({ id: "daily", members: ALL, routing: "order", pick: "claude/m#2" }), HOME), {});
});

test("a nested group that is switched off lets nobody in", () => {
  const g = groups({ id: "daily", members: ["claude/m#1", "group/pool"] }, { id: "pool", members: ["claude/m#2"], disabled: true });
  assert.deepEqual(denied(g, HOME), { "claude/2": notUsed, "claude/3": notUsed });
});

test("a member kept for rules depends on what is not checked here", () => {
  const g = groups({ id: "daily", members: ["claude/m#1", "claude/m#2"], ruleOnly: ["claude/m#2"] });
  assert.deepEqual(verdicts(g, "daily", HOME, HOME, CARDS).get("claude/2"), { denied: null, conditional: true });
  assert.deepEqual(verdicts(g, "daily", HOME, HOME, CARDS).get("claude/1"), { denied: null, conditional: false });
});

test("an account that another member lets in without conditions depends on nothing", () => {
  const g = groups({ id: "daily", members: ["claude/m#1", "claude/n#1"], ruleOnly: ["claude/m#1"] });
  assert.equal(verdicts(g, "daily", HOME, HOME, CARDS).get("claude/1")?.conditional, false);
});

for (const [what, more] of [
  ["patterns", { match: ["claude/*"] }],
  ["a template", { template: "any" }],
  ["models magpie adds by itself", { seen: ["claude/m"] }],
  ["a nested group that is not in the file", { members: ["claude/m#1", "claude/m#2", "group/auto-m"] }],
] as const) {
  test(`a group with ${what} can hold more than the file says, so nobody is ruled out`, () => {
    const rules = [{ use: "claude/m#2", folders: ["~"], pause: true }];
    const g = groups({ id: "daily", members: ["claude/m#1", "claude/m#2"], rules, ...more });
    assert.deepEqual(denied(g, HOME), {});
    assert.equal(verdicts(g, "daily", HOME, HOME, CARDS).get("claude/2")?.conditional, true);
  });
}

test("a renamed group is found by its old name, a removed one is not", () => {
  assert.deepEqual(denied(groups({ id: "daily", former: ["old"], members: ["claude/m#1"] }), HOME, "old"), { "claude/2": notUsed, "claude/3": notUsed });
  assert.deepEqual(denied(groups({ id: "daily", hidden: true, members: ["claude/m#1"] }), HOME), {});
});

test("a card magpie gives no pin is never ruled out", () => {
  const cards = [{ id: "claude~0", pin: null, provider: "claude" }];
  assert.equal(verdicts(groups({ id: "daily", members: ["claude/m#1"] }), "daily", HOME, HOME, cards).get("claude~0")?.denied, null);
});

test("folders are compared as magpie does", () => {
  const inside = (cwd: string, folder: string, fold = false) => isInside(cwd, folder, HOME, fold);
  assert.equal(inside("/home/ann/work/shop", "~/work/"), true);
  assert.equal(inside("/home/ann/working", "~/work"), false);
  assert.equal(inside("/anything", "/"), true);
  assert.equal(inside("", "/"), false);
  assert.equal(inside("/home/ann/Work", "~/work"), false);
  assert.equal(inside("/home/ann/Work", "~/work", true), true);
  assert.equal(inside("C:\\Code\\shop", "/mnt/c/code"), true);
  assert.equal(inside("/mnt/c/code/shop", "c:/Code"), true);
  assert.equal(inside("/home/ann/work", "\\\\wsl$\\Ubuntu\\home\\ann"), true);
});
