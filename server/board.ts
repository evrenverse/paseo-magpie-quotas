import type { Account, Board, Part, ReadResult } from "../shared/contracts.ts";
import { inOrder, judge } from "../shared/state.ts";
import { toWindow } from "../shared/windows.ts";
import { GatewayError, whoIs, type Magpie, type RawAccount, type RawCard } from "./magpie.ts";
import { mask, names } from "./names.ts";
import { verdicts } from "./rules.ts";
import { groupOf, seats, type Seat } from "./session.ts";

export type AgentInfo = {
  id: string;
  title: string | null;
  status: string;
  session: string | null;
  cwd: string;
  model: string | null;
};

type Deps = {
  magpie: Magpie;
  agents: () => Promise<AgentInfo[]>;
  home: string;
  now: () => number;
  log: (line: string) => void;
};

const masked = (text: string | undefined) => (text ? mask(text) : null);

// What ends a pin is the account's id, for a key its fingerprint: the name magpie's files know a key by.
const idIn = (pin: string | undefined) => pin?.slice(pin.lastIndexOf("/") + 1);
// A key's card carries the key's name as its user.
const seatOf = (card: RawCard) =>
  whoIs(card.provider, card.kind === "plan" || card.kind === "balance" ? undefined : card.user, idIn(card.pin));
const ownerOf = (a: RawAccount) => whoIs(a.provider, a.kind === "key" ? undefined : a.user, a.id ?? idIn(a.pin));
/** Looks up a name of magpie's files: they keep an address as it was typed, `whoIs` does not. */
const under = <T>(map: Map<string, T>, who: string) => map.get(who.toLowerCase()) ?? map.get(who);

export async function readBoard(deps: Deps, input: { agentId: string; refresh: boolean; quick: boolean }): Promise<ReadResult> {
  const { magpie, log } = deps;
  const missing = new Set<Part>();
  // Only the quotas are indispensable. Any other part that fails is named, and what hangs on it stays unknown.
  const optional = <T>(part: Part, read: Promise<T>): Promise<T | null> =>
    read.catch((error: unknown) => {
      missing.add(part);
      log(`${part} not readable: ${error instanceof Error ? error.name : "failed"}`);
      return null;
    });

  // Only the quotas wait for it: together with the agent list, one after the other, it could outlast the daemon's 30 s.
  const refreshed = !input.refresh
    ? Promise.resolve(null)
    : magpie.refresh().then(
        () => "done" as const,
        () => "failed" as const,
      );

  const agents = optional("agents", deps.agents());
  const affinity = optional("agents", magpie.affinity());
  // The chat: which agent it is, and where its session sits.
  const chatOf = async (): Promise<{ cwd: string; seat: Seat | null } | null> => {
    const agent = (await agents)?.find((a) => a.id === input.agentId);
    if (!agent) return null;
    if (!agent.session) return { cwd: agent.cwd, seat: null };
    const held = seats(await affinity)(agent.session, agent.model);
    if (held || input.quick) return { cwd: agent.cwd, seat: held };
    const last = await optional("agents", magpie.lastRequest(agent.session));
    return { cwd: agent.cwd, seat: last && { ...last, group: agent.model === null ? null : groupOf(agent.model) } };
  };

  // A quick read takes what magpie has kept. Right after its start that can be nothing, which is not "no accounts".
  const quotas = async () => {
    const kept = input.quick ? await magpie.quotas(true) : [];
    return kept.length ? kept : magpie.quotas(input.refresh);
  };

  const [refresh, cards, accounts, busy, today, groups, chat] = await Promise.all([
    refreshed,
    refreshed
      .then(quotas)
      .catch((error: unknown) => (error instanceof GatewayError ? error : new GatewayError(null, "failed"))),
    optional("accounts", magpie.accounts()),
    optional("agents", magpie.busySessions()),
    input.quick ? null : optional("today", magpie.today()),
    optional("rules", magpie.groups()),
    chatOf(),
  ]);
  if (cards instanceof Error) {
    log(`quotas not readable: ${cards.message}`);
    return cards.code === 401 || cards.code === 403 ? { status: "refused", code: cards.code } : { status: "down" };
  }

  const now = deps.now();
  const offPins = new Set(accounts?.flatMap((a) => (!a.on && a.pin ? [a.pin] : [])));
  const taken = new Set<string>();
  const on = cards
    .filter((c) => !c.pin || !offPins.has(c.pin))
    .map((card, i) => {
      const id = card.pin && !taken.has(card.pin) ? card.pin : `${card.pin ?? card.provider}~${i}`;
      taken.add(id);
      return { id, card };
    });
  const byWho = new Map(
    on.flatMap(({ id, card }) => {
      const who = seatOf(card);
      return who ? [[who, id] as const] : [];
    }),
  );

  // The accounts magpie lists beside the cards: those whose provider tells no quota have none.
  const listed = accounts ?? [];
  const listedNames = names(listed.map((a) => ({ ...a, alias: a.label })));
  const others = new Map(
    listed.flatMap((a, i) => {
      const who = ownerOf(a);
      const own = listedNames[i];
      return who ? [[who, { on: a.on, name: own === a.providerName ? own : `${a.providerName} · ${own}` }] as const] : [];
    }),
  );
  // A card that names nobody can be any of its provider's accounts.
  const nameless = new Set(on.flatMap(({ card }) => (seatOf(card) ? [] : [card.provider])));
  const pins = new Set(on.map(({ card }) => card.pin));
  const cardless = new Map<string, number>(
    listed.flatMap((a) => {
      const who = ownerOf(a);
      const has = !who || byWho.has(who) || pins.has(a.pin) || nameless.has(a.provider);
      return a.on && !has ? [[who, 0] as const] : [];
    }),
  );

  // Agents at work, by the account their session sits on.
  const list = await agents;
  const held = await affinity;
  let working: Map<string, string[]> | null = null;
  let unassigned: number | null = null;
  if (list && held !== null && busy) {
    working = new Map(on.map(({ id }) => [id, []]));
    unassigned = 0;
    const seat = seats(held);
    for (const agent of list) {
      if (agent.status !== "running" && !(agent.session && busy.has(agent.session))) continue;
      const who = agent.session ? seat(agent.session, agent.model)?.who : undefined;
      const titles = who === undefined ? undefined : working.get(under(byWho, who) ?? "");
      const key = who === undefined ? undefined : [who.toLowerCase(), who].find((w) => cardless.has(w));
      if (titles) titles.push(agent.title?.trim() || agent.id.slice(0, 8));
      else if (key !== undefined) cardless.set(key, (cardless.get(key) ?? 0) + 1);
      else unassigned++;
    }
  }

  const mine = chat?.seat ? (under(byWho, chat.seat.who) ?? null) : null;
  const elsewhere = chat?.seat && !mine ? under(others, chat.seat.who) : undefined;
  const verdict = verdicts(
    groups ?? new Map(),
    chat?.seat?.group ?? null,
    chat?.cwd ?? "",
    deps.home,
    on.map(({ id, card }) => ({ id, pin: card.pin ?? null, provider: card.provider })),
  );
  const shownNames = names(on.map(({ card }) => ({ ...card, providerName: card.name })));

  const result = on.map(({ id, card }, i): Account & { provider: string } => {
    const { denied, conditional } = verdict.get(id) ?? { denied: null, conditional: false };
    const windows = card.windows.map((w) => toWindow({ ...w, ...(w.display ? { display: mask(w.display) } : {}) }, now));
    const balance = masked(card.balance);
    const who = seatOf(card);
    return {
      provider: card.provider,
      id,
      name: shownNames[i],
      plan: masked(card.plan) ?? "",
      mine: id === mine,
      windows,
      ...judge({ windows, balance, error: masked(card.error), denied: denied !== null }, now),
      balance,
      readError: masked(card.readError),
      denied,
      conditional,
      agents: working?.get(id)?.sort((a, b) => a.localeCompare(b)) ?? null,
      today: today && who ? (today.by.get(who) ?? { calls: 0, cost: 0 }) : null,
      lastUsedAt: card.lastServedAt ?? null,
      readAt: card.asOf ?? card.readAt ?? null,
    };
  });

  const ids = [...new Set(on.map(({ card }) => card.provider))];
  const own = result.find((a) => a.mine)?.provider;
  const providers: Board["providers"] = [...ids.filter((id) => id === own), ...ids.filter((id) => id !== own)].map((id) => ({
    id,
    name: on.find(({ card }) => card.provider === id)?.card.name ?? id,
    accounts: inOrder(result.filter((a) => a.provider === id)).map(({ provider: _, ...account }) => account),
  }));

  const off = new Map<string, number>();
  for (const a of accounts ?? []) if (!a.on) off.set(a.providerName, (off.get(a.providerName) ?? 0) + 1);

  return {
    status: "ok",
    board: {
      at: new Date(now).toISOString(),
      providers,
      chat: chat?.seat ? { account: mine, model: chat.seat.model, elsewhere: elsewhere ? { name: elsewhere.name, on: elsewhere.on } : null } : null,
      off: [...off].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)),
      unmetered: [...cardless].map(([who, agents]) => ({ name: others.get(who)?.name ?? "", agents: working && agents })),
      unassigned,
      today: today && { calls: today.calls, cost: today.cost },
      missing: [...missing],
      refresh,
      quick: input.quick,
    },
  };
}
