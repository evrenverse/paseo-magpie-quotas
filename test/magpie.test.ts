import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { GatewayError, createMagpie, magpieDir } from "../server/magpie.ts";

async function setup(t: TestContext, answer: (url: string, method: string) => { code?: number; body?: unknown; hang?: boolean }, limit = 10_000) {
  const asked: string[] = [];
  const listener: RequestListener = (req, res) => {
    asked.push(`${req.method} ${req.url}`);
    const { code = 200, body = {}, hang } = answer(req.url ?? "", req.method ?? "");
    if (hang) return;
    res.writeHead(code, { "content-type": "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body));
  };
  const server = createServer(listener).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const dir = await mkdtemp(path.join(tmpdir(), "magpie-"));
  await writeFile(path.join(dir, "gateway.json"), JSON.stringify({ addr: `0.0.0.0:${(server.address() as AddressInfo).port}` }));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true });
  });
  let clock = 1_000_000;
  const logged: string[] = [];
  const magpie = createMagpie({ dir, now: () => clock, getLimit: limit, refreshLimit: limit, log: (line) => logged.push(line) });
  return { magpie, asked, dir, logged, pass: (ms: number) => (clock += ms) };
}
const ACCOUNT = { provider: "gemini", providerName: "Gemini CLI", id: "1", pin: "gemini/1", kind: "account", label: "ann", user: "ann@example.com", plan: "pro", on: false };
const code = (expected: number | null) => (error: unknown) => error instanceof GatewayError && error.code === expected;

test("the port comes from magpie's own file, the host is always this computer", async (t) => {
  const { magpie, asked } = await setup(t, () => ({ body: { data: [] } }));
  assert.deepEqual(await magpie.quotas(), []);
  assert.deepEqual(asked, ["GET /v1/magpie/quotas"]);
});

test("without the file magpie's default port is asked", async (t) => {
  const asked: string[] = [];
  const magpie = createMagpie({
    dir: "/nowhere",
    fetch: async (url) => {
      asked.push(String(url));
      return new Response('{"data":[]}');
    },
  });
  await magpie.quotas();
  assert.deepEqual(asked, ["http://127.0.0.1:3425/v1/magpie/quotas"]);
});

test("a malformed card or window is skipped, the rest stays, and the log names no account", async (t) => {
  const good = { provider: "claude", name: "Claude Code", kind: "subscription", user: "ann@example.com", windows: [{ name: "7 days", used: 4 }, { used: "x" }] };
  const { magpie, logged } = await setup(t, () => ({ body: { data: [good, { user: "bob@example.com" }, null, { ...good, windows: null, plan: 7 }] } }));
  const cards = await magpie.quotas();
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0].windows.map((w) => [w.name, w.used]), [["7 days", 4]]);
  assert.deepEqual([cards[1].windows, cards[1].plan], [[], undefined]);
  await magpie.quotas();
  // One line per kind of entry, however often it is read.
  assert.equal(logged.length, 2);
  assert.doesNotMatch(logged.join(), /@|bob/);
});

test("refusing, broken, silent and absent gateways are told apart", async (t) => {
  const refused = await setup(t, () => ({ code: 403 }));
  await assert.rejects(refused.magpie.quotas(), code(403));
  const broken = await setup(t, () => ({ body: "<html>" }));
  await assert.rejects(broken.magpie.quotas(), code(null));
  const shapeless = await setup(t, () => ({ body: { nope: 1 } }));
  await assert.rejects(shapeless.magpie.quotas(), code(null));
  const silent = await setup(t, () => ({ hang: true }), 100);
  await assert.rejects(silent.magpie.quotas(), code(null));
  const { magpie, dir } = await setup(t, () => ({}));
  await writeFile(path.join(dir, "gateway.json"), '{"addr":"127.0.0.1:1"}');
  await assert.rejects(magpie.quotas(), code(null));
});

test("accounts, busy sessions and the refresh", async (t) => {
  const { magpie, asked } = await setup(t, (url) => {
    if (url.endsWith("/accounts")) return { body: { data: [ACCOUNT, { on: true }] } };
    if (url.endsWith("/concurrency")) return { body: { active: [{ session: "s1" }, { session: "s1" }, {}, { session: "s2" }] } };
    return { body: { data: [] } };
  });
  assert.deepEqual(await magpie.accounts(), [ACCOUNT]);
  assert.deepEqual([...(await magpie.busySessions())], ["s1", "s2"]);
  await magpie.refresh();
  assert.equal(asked.at(-1), "POST /v1/magpie/quotas/refresh");
});

test("today's usage is joined by account and kept for a minute", async (t) => {
  const { magpie, asked, pass } = await setup(t, () => ({
    body: {
      calls: 9,
      cost: 3.5,
      accounts: [{ provider: "claude", account: "Ann@Example.com", calls: 5, cost: 2 }, { provider: 4 }],
      providerKeys: [{ provider: "glm", providerKeyId: "ab12", calls: 4, cost: 1.5 }],
    },
  }));
  const today = await magpie.today();
  assert.deepEqual([today.calls, today.cost], [9, 3.5]);
  assert.deepEqual(today.by.get("claude@ann@example.com"), { calls: 5, cost: 2 });
  assert.deepEqual(today.by.get("glm#ab12"), { calls: 4, cost: 1.5 });
  pass(59_000);
  await magpie.today();
  assert.equal(asked.length, 1);
  pass(2_000);
  await magpie.today();
  assert.equal(asked.length, 2);
});

test("a failed read of today's usage is not kept", async (t) => {
  let fail = true;
  const { magpie } = await setup(t, () => (fail ? { code: 500 } : { body: { calls: 1, cost: 1 } }));
  await assert.rejects(magpie.today(), code(500));
  fail = false;
  assert.equal((await magpie.today()).calls, 1);
});

test("a session's last request is its newest one that is no subagent's", async (t) => {
  const row = { provider: "claude", providerAccount: "Ann@example.com", model: "claude-daily-1" };
  const { magpie, asked } = await setup(t, () => ({
    body: { rows: [{ ...row, providerAccount: "bob@example.com", subagent: "a7" }, { ...row, subagent: "" }, { ...row, model: "older" }] },
  }));
  assert.deepEqual(await magpie.lastRequest("s 1"), { who: "claude@ann@example.com", model: "claude-daily-1" });
  await magpie.lastRequest("s 1");
  assert.deepEqual(asked, ["GET /v1/magpie/usage/requests?period=last%3A24h&q=s+1&limit=50"]);
});

test("a session without a request, and one answered by a key", async (t) => {
  let rows: object[] = [];
  const { magpie, pass } = await setup(t, () => ({ body: { rows } }));
  assert.equal(await magpie.lastRequest("s1"), null);
  rows = [{ provider: "glm", providerKeyId: "ab12", model: "glm-5" }];
  pass(61_000);
  assert.deepEqual(await magpie.lastRequest("s1"), { who: "glm#ab12", model: "glm-5" });
});

test("the files: absent ones reject, the groups come without the keys beside them", async (t) => {
  const { magpie, dir } = await setup(t, () => ({}));
  await assert.rejects(magpie.affinity());
  await assert.rejects(magpie.groups());
  await writeFile(path.join(dir, "affinity.json"), '{"group/daily|s1":{}}');
  await writeFile(path.join(dir, "providers.json"), '{"groups":[{"id":"daily","members":[]}],"providers":[{"key":"sk-invented"}]}');
  assert.deepEqual(await magpie.affinity(), { "group/daily|s1": {} });
  assert.deepEqual([...(await magpie.groups()).keys()], ["daily"]);
});

test("magpie's folder", () => {
  assert.equal(magpieDir({}, "/home/ann"), path.join("/home/ann", ".config", "magpie"));
  assert.equal(magpieDir({ XDG_CONFIG_HOME: "/etc/conf" }, "/home/ann"), path.join("/etc/conf", "magpie"));
  assert.equal(magpieDir({ XDG_CONFIG_HOME: "relative" }, "/home/ann"), path.join("/home/ann", ".config", "magpie"));
});

test("quotas may take magpie longer than anything else, and the kept values are asked for by name", async (t) => {
  const asked: string[] = [];
  const { dir } = await setup(t, () => ({}));
  const slow = (ms: number): typeof fetch => (url, init) => {
    asked.push(String(url).split("/v1/magpie/")[1]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response('{"data":[]}')), ms);
      init?.signal?.addEventListener("abort", () => (clearTimeout(timer), reject(new Error("late"))));
    });
  };
  const magpie = createMagpie({ dir, fetch: slow(120), getLimit: 40, quotasLimit: 2_000 });
  assert.deepEqual(await magpie.quotas(), []);
  await assert.rejects(magpie.accounts(), code(null));
  await assert.rejects(magpie.quotas(true), code(null));
  assert.deepEqual(asked, ["quotas", "accounts", "quotas?kept=1"]);
});
