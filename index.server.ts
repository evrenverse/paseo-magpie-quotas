import { homedir } from "node:os";
import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { readBoard, type AgentInfo } from "./server/board.ts";
import { createMagpie, limitedTo, magpieDir } from "./server/magpie.ts";
import { readRpc } from "./shared/contracts.ts";

type Paseo = PluginHandlerContext["paseo"];

/** Every agent a person can open: background helpers and archived agents are left out, as in paseo's own list. */
export async function listAgents(paseo: Paseo, limit = 8_000): Promise<AgentInfo[]> {
  const signal = limitedTo(limit);
  const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
  return Promise.race([readAgents(paseo), late]);
}

async function readAgents(paseo: Paseo): Promise<AgentInfo[]> {
  const agents: AgentInfo[] = [];
  let cursor: string | undefined;
  do {
    const { entries, pageInfo } = await paseo.agents.list({ page: { limit: 200, ...(cursor ? { cursor } : {}) } });
    for (const { agent } of entries) {
      if (agent.archivedAt || agent.background) continue;
      agents.push({
        id: agent.id,
        title: agent.title,
        status: agent.status,
        session: agent.runtimeInfo?.sessionId ?? agent.persistence?.sessionId ?? null,
        cwd: agent.cwd,
        model: agent.model,
      });
    }
    cursor = pageInfo.hasMore ? (pageInfo.nextCursor ?? undefined) : undefined;
  } while (cursor);
  return agents;
}

export default function contribute(server: PluginServerContext): () => void {
  const home = homedir();
  const log = (line: string) => console.warn(line);
  const magpie = createMagpie({ dir: magpieDir(process.env, home), log });
  // Runs only when an open dialog asks; the plugin does nothing by itself.
  server.handle(readRpc, (input, { paseo }) =>
    readBoard({ magpie, agents: () => listAgents(paseo), home, now: Date.now, log }, input),
  );
  return () => {};
}
