import assert from "node:assert/strict";
import { test } from "node:test";
import { readBoard, type AgentInfo } from "../server/board.ts";
import { GatewayError, type Magpie } from "../server/magpie.ts";
import { readGroups } from "../server/rules.ts";
import { readRpc, type Board } from "../shared/contracts.ts";
import { forOther } from "../shared/state.ts";
import { AGENTS, CARDS, HOME, NOW, card, inHours, listed, magpie } from "./fixtures.ts";

const read = (over: Partial<Magpie> = {}, input = {}, agents: () => Promise<AgentInfo[]> = async () => AGENTS) =>
  readBoard({ magpie: magpie(over), agents, home: HOME, now: () => NOW, log: () => {} }, { agentId: "a1", refresh: false, quick: false, ...input });
const board = async (...args: Parameters<typeof read>): Promise<Board> => {
  const result = await read(...args);
  assert.equal(result.status, "ok");
  // What goes over the wire is what the contract says.
  assert.deepEqual(readRpc.output.parse(result), result);
  return (result as { board: Board }).board;
};
const find = (b: Board, id: string) => b.providers.flatMap((p) => p.accounts).find((a) => a.id === id)!;
const fails = async () => {
  throw new Error("broken");
};

test("a full board: the chat's provider first, its accounts in order of use", async () => {
  const b = await board();
  assert.deepEqual(b.providers.map((p) => [p.name, p.accounts.map((a) => a.name)]), [
    ["Claude Code", ["Ann", "cat", "bob"]],
    ["GLM Coding", ["GLM Coding"]],
  ]);
  assert.deepEqual(b.chat, { account: "claude/1", model: "claude-daily-1", elsewhere: null });
  assert.deepEqual([find(b, "claude/1").mine, find(b, "claude/2").mine], [true, false]);
  assert.deepEqual([find(b, "claude/2").state, find(b, "claude/2").blockedBy], ["blocked", 0]);
  assert.deepEqual([b.today, b.missing, b.refresh, b.at], [{ calls: 900, cost: 120 }, [], null, new Date(NOW).toISOString()]);
  assert.deepEqual(find(b, "claude/1").today, { calls: 500, cost: 80 });
  assert.deepEqual(find(b, "claude/3").today, { calls: 0, cost: 0 });
  assert.deepEqual([find(b, "claude/1").plan, find(b, "claude/1").readAt], ["max", inHours(-0.01)]);
});

test("agents at work count for their account, idle ones only while a helper of theirs works", async () => {
  const b = await board();
  assert.deepEqual(find(b, "claude/1").agents, ["Write the docs"]);
  assert.deepEqual(find(b, "claude/2").agents, ["Fix the tests"]);
  assert.deepEqual(find(b, "glm/ab12").agents, ["Idle, but its helper works"]);
  assert.deepEqual(find(b, "claude/3").agents, []);
  assert.equal(b.unassigned, 1);
});

test("switched-off accounts are listed by provider, with a card or without", async () => {
  const off = (n: number) => listed("claude", "Claude Code", `${n}`, `u${n}@example.com`, { on: false });
  const b = await board({ accounts: async () => [off(3), off(8), listed("gemini", "Gemini CLI", "1", "ann@example.com", { on: false })] });
  assert.deepEqual(b.off, ["Claude Code ×2", "Gemini CLI"]);
  assert.equal(find(b, "claude/3"), undefined);
});

test("a rule for the chat's folder keeps an account apart", async () => {
  const groups = async () =>
    readGroups({ groups: [{ id: "daily", members: ["claude/m#1", "claude/m#2", "claude/m#3"], rules: [{ use: "claude/m#3", exceptFolders: ["~/work"], pause: true }] }] });
  const b = await board({ groups });
  assert.deepEqual([find(b, "claude/3").state, find(b, "claude/3").denied], ["denied", { kind: "only", folders: ["~/work"] }]);
  assert.equal(find(b, "glm/ab12").state, "free");
  assert.equal(find(await board({ groups }, { agentId: "a2" }), "claude/3").state, "free");
});

test("without quotas there is no board", async () => {
  assert.deepEqual(await read({ quotas: fails }), { status: "down" });
  const answer = (code: number | null) => async () => {
    throw new GatewayError(code, "x");
  };
  assert.deepEqual(await read({ quotas: answer(null) }), { status: "down" });
  assert.deepEqual(await read({ quotas: answer(500) }), { status: "down" });
  assert.deepEqual(await read({ quotas: answer(403) }), { status: "refused", code: 403 });
  assert.deepEqual(await read({ quotas: answer(401) }), { status: "refused", code: 401 });
});

for (const [name, over, part] of [
  ["accounts", { accounts: fails }, "accounts"],
  ["requests in flight", { busySessions: fails }, "agents"],
  ["affinity", { affinity: fails }, "agents"],
  ["groups", { groups: fails }, "rules"],
  ["today's usage", { today: fails }, "today"],
] as const) {
  test(`unreadable ${name}: the rest stays and the board says what is missing`, async () => {
    const b = await board(over);
    assert.deepEqual(b.missing, [part]);
    assert.equal(b.providers.length, 2);
    if (part === "agents") assert.deepEqual([find(b, "claude/1").agents, b.unassigned], [null, null]);
    if (part === "today") assert.deepEqual([find(b, "claude/1").today, b.today], [null, null]);
  });
}

test("an unreadable agent list leaves counts and chat unknown, not zero", async () => {
  const b = await board({}, {}, fails);
  assert.deepEqual([b.missing, b.chat, b.unassigned, find(b, "claude/1").agents], [["agents"], null, null, null]);
});

test("a chat magpie no longer holds is looked up by its last request", async () => {
  const over = { affinity: async () => ({}), lastRequest: async () => ({ who: "claude@bob@example.com", model: "m" }) };
  assert.deepEqual((await board(over)).chat, { account: "claude/2", model: "m", elsewhere: null });
  assert.equal((await board({ affinity: async () => ({}) })).chat, null);
  // That is no "no request": the board says that it could not be read.
  const failed = await board({ affinity: async () => ({}), lastRequest: fails });
  assert.deepEqual([failed.chat, failed.missing], [null, ["agents"]]);
});

test("the group of a chat found that way is the one its model names", async () => {
  const over = {
    affinity: async () => ({}),
    lastRequest: async () => ({ who: "claude@ann@example.com", model: "m" }),
    groups: async () => readGroups({ groups: [{ id: "daily", members: ["claude/m#1"] }] }),
  };
  assert.deepEqual(find(await board(over), "claude/3").denied, { kind: "group", group: "daily" });
});

test("a chat whose account is gone says so", async () => {
  const affinity = async () => ({ "group/daily|s1": { who: "claude@gone@example.com", model: "m", at: "2026-03-02T11:00:00Z" } });
  assert.deepEqual((await board({ affinity })).chat, { account: null, model: "m", elsewhere: null });
});

test("a refresh is asked for first, once, and a failed one still brings a board", async () => {
  const gateway = magpie();
  const deps = { magpie: gateway, agents: async () => AGENTS, home: HOME, now: () => NOW, log: () => {} };
  const done = await readBoard(deps, { agentId: "a1", refresh: true, quick: false });
  assert.equal(done.status === "ok" && done.board.refresh, "done");
  assert.equal(gateway.calls[0], "refresh");
  assert.equal(gateway.calls.filter((c) => c === "refresh").length, 1);
  assert.equal((await board({ refresh: fails }, { refresh: true })).refresh, "failed");
});

test("while magpie reads everything again, only the quotas wait for it", async () => {
  let finish = () => {};
  const gateway = magpie({ refresh: () => new Promise<void>((resolve) => (finish = resolve)) });
  let listed = false;
  const agents = async () => ((listed = true), AGENTS);
  const reading = readBoard({ magpie: gateway, agents, home: HOME, now: () => NOW, log: () => {} }, { agentId: "a1", refresh: true, quick: false });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listed, true);
  assert.ok(gateway.calls.includes("busySessions"));
  assert.ok(!gateway.calls.includes("quotas"));
  finish();
  const result = await reading;
  assert.equal(result.status === "ok" && result.board.refresh, "done");
  assert.equal(gateway.calls.at(-1), "quotas");
});

test("no address and no key leaves the server, whatever the vendors write", async () => {
  const quotas = async () => [
    ...CARDS,
    card(4, "info@shop.example.com", 0, 0, { error: "sign in as info@shop.example.com again", windows: [] }),
    card(5, "info@bakery.example.com", 5, 5, { alias: "eve@example.com", readError: "key sk-invented-0123456789 refused" }),
    card(6, "dan@example.com", 5, 5, { windows: [{ name: "Gift", used: 0, text: true, display: "for dan@example.com" }], balance: "$3 (dan@example.com)" }),
  ];
  const text = JSON.stringify(await read({ quotas }));
  assert.doesNotMatch(text, /@|sk-/);
  assert.match(text, /"signin"/);
});

test("an account magpie names by nothing has no usage of its own, not none", async () => {
  const b = await board({ quotas: async () => [card(1, "", 1, 1, { user: undefined, pin: undefined })] });
  assert.equal(b.providers[0].accounts[0].today, null);
});

test("accounts without a pin, or with the same one, keep separate ids", async () => {
  const b = await board({ quotas: async () => [card(1, "a@example.com", 1, 1), card(1, "b@example.com", 1, 1), card(2, "c@example.com", 1, 1, { pin: undefined })] });
  assert.equal(new Set(b.providers[0].accounts.map((a) => a.id)).size, 3);
});

test("magpie without any account gives an empty board", async () => {
  assert.deepEqual((await board({ quotas: async () => [], accounts: async () => [] })).providers, []);
});

const seatedOn = (who: string) => async () => ({ "group/daily|s1": { who, model: "m", at: "2026-03-02T11:00:00Z" } });

test("several keys of one provider: chat, agents and usage find the right one, whatever name the card carries", async () => {
  const key = (id: string, user: string, kind: string) => ({ provider: "glm", name: "GLM Coding", kind, user, pin: `glm/${id}`, windows: [{ name: "Weekly", used: 10, resetsAt: inHours(9) }] });
  const b = await board({
    quotas: async () => [key("ab12", "work", "plan"), key("cd34", "sk-1…cd34", "balance")],
    affinity: async () => ({ ...(await seatedOn("glm#ab12")()), "group/daily|s2": { who: "glm#cd34", model: "m", at: "2026-03-02T11:00:00Z" } }),
    today: async () => ({ calls: 9, cost: 9, by: new Map([["glm#ab12", { calls: 7, cost: 5 }]]) }),
  });
  assert.equal(b.chat?.account, "glm/ab12");
  assert.deepEqual([find(b, "glm/ab12").name, find(b, "glm/ab12").agents, find(b, "glm/ab12").today], ["work", ["Write the docs"], { calls: 7, cost: 5 }]);
  assert.deepEqual(find(b, "glm/cd34").agents, ["Fix the tests"]);
});

test("an account whose provider tells no quota is named with its agents, not called gone", async () => {
  const accounts = async () => [listed("claude", "Claude Code", "1", "ann@example.com"), listed("ollama", "Ollama", "k7", "", { kind: "key", label: "ab…yz", user: undefined })];
  const b = await board({ accounts, affinity: seatedOn("ollama#k7") });
  assert.deepEqual(b.chat, { account: null, model: "m", elsewhere: { name: "Ollama", on: true } });
  assert.deepEqual(b.unmetered, [{ name: "Ollama", agents: 1 }]);
  // s2 and s3 sit nowhere, a5 has no session.
  assert.equal(b.unassigned, 3);
});

test("two accounts without a quota are told apart, without an address", async () => {
  const accounts = async () => ["ann@example.com", "bob@example.com"].map((user, i) => listed("ollama", "Ollama", `${i}`, user));
  const b = await board({ accounts, affinity: seatedOn("ollama@bob@example.com") });
  assert.equal(b.chat?.elsewhere?.name, "Ollama · bob");
  assert.deepEqual(b.unmetered.map((a) => a.name), ["Ollama · ann", "Ollama · bob"]);
  assert.doesNotMatch(JSON.stringify(b), /@/);
});

test("a chat on an account that is switched off now says that", async () => {
  const b = await board({ accounts: async () => [listed("claude", "Claude Code", "2", "bob@example.com", { on: false })], affinity: seatedOn("claude@bob@example.com") });
  assert.deepEqual([b.chat?.account, b.chat?.elsewhere], [null, { name: "Claude Code", on: false }]);
  assert.deepEqual([b.off, b.unmetered], [["Claude Code"], []]);
});

test("an account is not called unmetered while a card of its provider names nobody", async () => {
  const accounts = async () => [listed("claude", "Claude Code", "1", "ann@example.com")];
  const b = await board({ accounts, quotas: async () => [card(1, "", 5, 5, { user: undefined, pin: undefined })] });
  assert.deepEqual(b.unmetered, []);
});

test("without the agents, accounts without a quota have no count", async () => {
  const b = await board({ accounts: async () => [listed("ollama", "Ollama", "1", "ann@example.com")] }, {}, fails);
  assert.deepEqual(b.unmetered, [{ name: "Ollama", agents: null }]);
});

test("after a refresh the kept values are read, so no provider is asked twice", async () => {
  const asked: (boolean | undefined)[] = [];
  const quotas = async (kept?: boolean) => (asked.push(kept), CARDS);
  await board({ quotas }, { refresh: true });
  await board({ quotas });
  assert.deepEqual(asked, [true, false]);
});

test("a quick read asks for nothing that can take magpie seconds, and says that it is one", async () => {
  const asked: (boolean | undefined)[] = [];
  const quotas = async (kept?: boolean) => (asked.push(kept), CARDS);
  const never = () => new Promise<never>(() => {});
  const b = await board({ quotas, today: never, lastRequest: never }, { quick: true });
  assert.deepEqual(asked, [true]);
  assert.deepEqual([b.quick, b.today, b.missing, b.chat?.account], [true, null, [], "claude/1"]);
  assert.equal(b.providers.length, 2);
  // A chat that magpie's files do not know stays open until the whole read.
  assert.equal((await board({ affinity: async () => ({}), lastRequest: never }, { quick: true })).chat, null);
  assert.equal((await board()).quick, false);
});

test("a magpie that keeps no values yet is asked for new ones, not called empty", async () => {
  const quotas = async (kept?: boolean) => (kept ? [] : CARDS);
  assert.equal((await board({ quotas }, { quick: true })).providers.length, 2);
});

test("shown in another chat, a board says what one for a chat not known yet would say", async () => {
  const groups = async () => readGroups({ groups: [{ id: "daily", members: ["claude/m#1"] }] });
  const quotas = async () => [...CARDS, card(4, "dan@example.com", 100, 5), card(5, "eve@example.com", 0, 0, { windows: [], error: "Signed out" })];
  const read = await board({ groups, quotas });
  assert.equal(find(read, "claude/4").state, "denied");
  const other = forOther(read);
  const unknown = await board({ groups, quotas }, { agentId: "nobody" });
  // The other chat's provider stays in front until the next read.
  const byId = (b: Board) => b.providers.toSorted((x, y) => x.id.localeCompare(y.id));
  assert.deepEqual(byId(other), byId(unknown));
  assert.deepEqual([other.chat, other.quick, other.today], [null, true, read.today]);
  assert.deepEqual([find(other, "claude/4").state, find(other, "claude/5").state], ["blocked", "unusable"]);
});
