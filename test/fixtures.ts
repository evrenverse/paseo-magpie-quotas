import type { AgentInfo } from "../server/board.ts";
import type { Magpie, RawAccount, RawCard } from "../server/magpie.ts";
import { readGroups } from "../server/rules.ts";

export const NOW = Date.parse("2026-03-02T12:00:00Z");
export const HOME = "/home/ann";
export const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

export const card = (n: number, user: string, short: number, week: number, more: Partial<RawCard> = {}): RawCard => ({
  provider: "claude",
  name: "Claude Code",
  kind: "subscription",
  plan: "max",
  user,
  pin: `claude/${n}`,
  windows: [
    { name: "5 hours", used: short, resetsAt: inHours(2) },
    { name: "7 days", used: week, resetsAt: inHours(20 * n) },
  ],
  readAt: inHours(-0.01),
  lastServedAt: inHours(-0.02),
  ...more,
});

export const CARDS: RawCard[] = [
  { provider: "glm", name: "GLM Coding", kind: "plan", plan: "pro", pin: "glm/ab12", windows: [{ name: "Weekly", used: 71, resetsAt: inHours(75) }] },
  card(1, "Ann@example.com", 20, 40),
  card(2, "bob@example.com", 100, 30),
  card(3, "cat@example.com", 10, 10),
];

export const AGENTS: AgentInfo[] = [
  { id: "a1", title: "Write the docs", status: "running", session: "s1", cwd: "/home/ann/notes", model: "daily" },
  { id: "a2", title: "Fix the tests", status: "running", session: "s2", cwd: "/home/ann/work", model: "daily[1m]" },
  { id: "a3", title: "Idle, but its helper works", status: "idle", session: "s3", cwd: "/home/ann/work", model: "daily" },
  { id: "a4", title: "Idle", status: "idle", session: "s4", cwd: "/home/ann/work", model: "daily" },
  { id: "a5", title: null, status: "running", session: null, cwd: "/home/ann/work", model: null },
];

/** An account as the gateway's `accounts` lists it. */
export const listed = (provider: string, providerName: string, id: string, user: string, more: Partial<RawAccount> = {}): RawAccount => ({
  provider,
  providerName,
  id,
  pin: `${provider}/${id}`,
  kind: "account",
  label: user,
  user,
  on: true,
  ...more,
});

const entry = (who: string) => ({ who, model: "claude-daily-1", at: "2026-03-02T11:59:00Z" });

/** A gateway with every part working; a test replaces the part it is about. */
export const magpie = (over: Partial<Magpie> = {}): Magpie & { calls: string[] } => {
  const calls: string[] = [];
  const parts: Magpie = {
    quotas: async () => CARDS,
    accounts: async () => [
      listed("claude", "Claude Code", "1", "ann@example.com"),
      listed("gemini", "Gemini CLI", "1", "ann@example.com", { on: false }),
    ],
    busySessions: async () => new Set(["s1", "s3"]),
    today: async () => ({ calls: 900, cost: 120, by: new Map([["claude@ann@example.com", { calls: 500, cost: 80 }]]) }),
    lastRequest: async () => null,
    refresh: async () => {},
    affinity: async () => ({
      "group/daily|s1": entry("claude@ann@example.com"),
      "group/daily|s2": entry("claude@bob@example.com"),
      "group/daily|s3|agent:h1": entry("glm#ab12"),
      "group/daily|s4": entry("claude@ann@example.com"),
    }),
    groups: async () =>
      readGroups({
        groups: [
          {
            id: "daily",
            members: ["claude/m", "glm/m"],
            rules: [{ use: "claude/m", exceptFolders: ["~/nowhere"], pause: false }],
          },
        ],
        providers: [{ id: "glm", key: "sk-invented-0123456789" }],
      }),
    ...over,
  };
  const logged = Object.entries(parts).map(([name, read]) => [
    name,
    (...args: never[]) => {
      calls.push(name);
      return (read as (...a: never[]) => unknown)(...args);
    },
  ]);
  return { ...(Object.fromEntries(logged) as Magpie), calls };
};
