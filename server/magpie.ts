import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Spent } from "../shared/contracts.ts";
import type { RawWindow } from "../shared/windows.ts";
import { readGroups, type Group } from "./rules.ts";

const DEFAULT_PORT = 3425;
const KEEP = 60_000;

/** `code` is the gateway's HTTP status, or null when it gave no usable answer at all. */
export class GatewayError extends Error {
  readonly code: number | null;
  constructor(code: number | null, message: string) {
    super(message);
    this.code = code;
  }
}

// magpie leaves empty fields out and adds new ones with every version: what is absent or of another type is undefined.
const text = z.string().optional().catch(undefined);
const flag = z.boolean().optional().catch(undefined);
const count = z.number().catch(0);

const rawWindow = z.object({
  name: z.string(),
  used: z.number(),
  resetsAt: text,
  notReadSince: text,
  unlimited: flag,
  text: flag,
  display: text,
  lane: text,
  aside: flag,
  credits: flag,
  pool: text,
  group: flag,
  balance: z.number().optional().catch(undefined),
  balanceText: text,
  unit: text,
});
const rawCard = z.object({
  provider: z.string(),
  name: z.string(),
  kind: text,
  plan: text,
  user: text,
  alias: text,
  pin: text,
  windows: z.array(z.unknown()).nullish().catch(null),
  balance: text,
  error: text,
  readError: text,
  readAt: text,
  asOf: text,
  lastServedAt: text,
});
const rawAccount = z.object({
  provider: z.string(),
  providerName: z.string(),
  id: text,
  pin: text,
  kind: text,
  label: text,
  user: text,
  plan: text,
  on: z.boolean(),
});
const rawSpent = z.object({ provider: z.string(), account: text, providerKeyId: text, calls: count, cost: count });
const rawRequest = z.object({
  provider: z.string(),
  providerAccount: text,
  providerKeyId: text,
  model: z.string(),
  subagent: text,
});

export type RawCard = Omit<z.infer<typeof rawCard>, "windows"> & { windows: RawWindow[] };
export type RawAccount = z.infer<typeof rawAccount>;
/** `by` is keyed like a seat's `who`. */
export type Today = Spent & { by: Map<string, Spent> };

export type Magpie = {
  /** `kept`: the values last read, without asking any provider. */
  quotas(kept?: boolean): Promise<RawCard[]>;
  accounts(): Promise<RawAccount[]>;
  busySessions(): Promise<Set<string>>;
  today(): Promise<Today>;
  lastRequest(session: string): Promise<{ who: string; model: string } | null>;
  refresh(): Promise<void>;
  affinity(): Promise<unknown>;
  groups(): Promise<Map<string, Group>>;
};

type Options = {
  dir: string;
  fetch?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  getLimit?: number;
  quotasLimit?: number;
  refreshLimit?: number;
};

/** magpie's own rule, on every system. A portable magpie keeps its files elsewhere and is not found. */
export function magpieDir(env: NodeJS.ProcessEnv, home: string): string {
  const base = env.XDG_CONFIG_HOME;
  return path.join(base && path.isAbsolute(base) ? base : path.join(home, ".config"), "magpie");
}

/** An account as magpie's files name it: a signed-in one by its user, a key by its fingerprint. */
export function whoIs(provider: string, user: string | undefined, key: string | undefined): string | null {
  if (user) return `${provider}@${user.toLowerCase()}`;
  return key ? `${provider}#${key}` : null;
}

// React Native's global types hide this one of Node's.
export const limitedTo = (ms: number) => (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout(ms);

export function createMagpie(options: Options): Magpie {
  const { dir, now = Date.now, log = console.warn, getLimit = 8_000, quotasLimit = 14_000, refreshLimit = 18_000 } = options;
  const request = options.fetch ?? fetch;
  const logged = new Set<string>();

  const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(path.join(dir, file), { encoding: "utf8" }));

  async function port(): Promise<number> {
    const file = await readJson("gateway.json").catch(() => null);
    const found = z.object({ addr: z.string() }).safeParse(file).data?.addr.match(/:(\d+)$/)?.[1];
    return found ? Number(found) : DEFAULT_PORT;
  }

  async function ask(what: string, limit: number, method: "GET" | "POST" = "GET"): Promise<unknown> {
    let response: Response;
    try {
      const url = `http://127.0.0.1:${await port()}/v1/magpie/${what}`;
      response = await request(url, { method, signal: limitedTo(limit) });
      if (response.ok) return await response.json();
    } catch (error) {
      throw new GatewayError(null, error instanceof Error ? error.name : "failed");
    }
    throw new GatewayError(response.status, `HTTP ${response.status}`);
  }

  const within = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new GatewayError(null, "unexpected answer");
    return parsed.data;
  };

  // One odd entry must not cost the view all the others. Counts only: entries name accounts.
  function each<T>(schema: z.ZodType<T>, list: unknown[], what: string): T[] {
    const good = list.flatMap((entry) => {
      const parsed = schema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    });
    if (good.length < list.length && !logged.has(what)) {
      logged.add(what);
      log(`skipped ${list.length - good.length} of ${list.length} ${what} with an unexpected shape`);
    }
    return good;
  }

  function kept<T>(read: (key: string) => Promise<T>): (key: string) => Promise<T> {
    const store = new Map<string, { at: number; value: T }>();
    return async (key) => {
      for (const [k, v] of store) if (now() - v.at >= KEEP) store.delete(k);
      const hit = store.get(key);
      if (hit) return hit.value;
      const value = await read(key);
      store.set(key, { at: now(), value });
      return value;
    };
  }

  const list = z.object({ data: z.array(z.unknown()) });
  const entries = z.array(z.unknown()).nullish();

  const today = kept(async (): Promise<Today> => {
    const schema = z.object({ calls: z.number(), cost: z.number(), accounts: entries, providerKeys: entries });
    const body = within(schema, await ask("usage?period=today", getLimit));
    const by = new Map<string, Spent>();
    for (const { provider, account, providerKeyId, calls, cost } of each(
      rawSpent,
      [...(body.accounts ?? []), ...(body.providerKeys ?? [])],
      "usage entries",
    )) {
      const who = whoIs(provider, account, providerKeyId);
      if (who) by.set(who, { calls, cost });
    }
    return { calls: body.calls, cost: body.cost, by };
  });

  // Further back than a day this takes magpie many seconds.
  const lastRequest = kept(async (session: string) => {
    const query = new URLSearchParams({ period: "last:24h", q: session, limit: "50" });
    const body = within(z.object({ rows: entries }), await ask(`usage/requests?${query}`, getLimit));
    const last = each(rawRequest, body.rows ?? [], "requests").find((row) => !row.subagent);
    const who = last && whoIs(last.provider, last.providerAccount, last.providerKeyId);
    return last && who ? { who, model: last.model } : null;
  });

  return {
    async quotas(kept = false) {
      // magpie gives slow providers 12 s before it answers with what it has.
      const { data } = within(list, await (kept ? ask("quotas?kept=1", getLimit) : ask("quotas", quotasLimit)));
      return each(rawCard, data, "accounts").map((card) => ({ ...card, windows: each(rawWindow, card.windows ?? [], "windows") }));
    },
    async accounts() {
      return each(rawAccount, within(list, await ask("accounts", getLimit)).data, "account entries");
    },
    async busySessions() {
      const { active } = within(z.object({ active: entries }), await ask("concurrency", getLimit));
      const sessions = (active ?? []).map((a) => z.object({ session: z.string() }).safeParse(a).data?.session);
      return new Set(sessions.filter((s): s is string => Boolean(s)));
    },
    today: () => today(""),
    lastRequest,
    async refresh() {
      await ask("quotas/refresh", refreshLimit, "POST");
    },
    affinity: () => readJson("affinity.json"),
    groups: async () => readGroups(await readJson("providers.json")),
  };
}
