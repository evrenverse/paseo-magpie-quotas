import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute, { listAgents } from "../index.server.ts";

type ListOptions = { page?: { limit: number; cursor?: string } };
const agent = (n: number, more: object = {}) => ({ id: `a${n}`, title: `Agent ${n}`, status: "idle", cwd: "/x", model: "m", ...more });

function paseo(agents: object[]) {
  const asked: ListOptions[] = [];
  const list = async (options: ListOptions) => {
    asked.push(options);
    const start = Number(options.page?.cursor ?? 0);
    const end = start + (options.page?.limit ?? 50);
    return { entries: agents.slice(start, end).map((a) => ({ agent: a })), pageInfo: { hasMore: end < agents.length, nextCursor: String(end) } };
  };
  return { asked, api: { agents: { list } } as unknown as Parameters<typeof listAgents>[0] };
}

test("all pages of the agent list are read", async () => {
  const { api, asked } = paseo(Array.from({ length: 250 }, (_, n) => agent(n)));
  assert.equal((await listAgents(api)).length, 250);
  assert.deepEqual(asked.map((o) => o.page?.limit), [200, 200]);
});

test("the session comes from the running session, else from the stored one", async () => {
  const { api } = paseo([
    agent(1, { runtimeInfo: { sessionId: "live" }, persistence: { sessionId: "stored" } }),
    agent(2, { runtimeInfo: { sessionId: null }, persistence: { sessionId: "stored" } }),
    agent(3),
  ]);
  assert.deepEqual((await listAgents(api)).map((a) => a.session), ["live", "stored", null]);
});

test("archived agents and background helpers are left out", async () => {
  const { api } = paseo([agent(1, { archivedAt: "2026-03-02T12:00:00Z" }), agent(2, { background: true }), agent(3)]);
  assert.deepEqual((await listAgents(api)).map((a) => a.id), ["a3"]);
});

test("an agent list that never comes is given up", async () => {
  const api = { agents: { list: () => new Promise(() => {}) } } as unknown as Parameters<typeof listAgents>[0];
  await assert.rejects(listAgents(api, 50));
});

test("loading the plugin registers one call and nothing that runs by itself", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const used: string[] = [];
  const server = new Proxy({}, { get: (_, name) => (...args: { name?: string }[]) => used.push(`${String(name)} ${args[0]?.name ?? ""}`) });
  contribute(server as PluginServerContext)();
  assert.deepEqual(used, ["handle magpie-quotas.read"]);
});
