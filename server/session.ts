/** Where a session's requests go: `who` is "<provider>@<user>" for a signed-in account, "<provider>#<id>" for a key. */
export type Seat = { who: string; model: string; group: string | null };

type Entry = Seat & { at: number; own: boolean };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The group an agent's model names: "group/daily", "daily" and "daily[1m]" are the same. */
export const groupOf = (model: string) => model.replace(/^group\//, "").replace(/\[[^\]]*\]$/, "");

/**
 * Reads magpie's affinity.json, whose keys are "group/<group>|<session>", with "<outer>><inner>" for a nested group and
 * "|agent:<id>" after a subagent's session. A session has several entries: its subagents and the agent's own small side
 * requests can sit on other accounts, so the chat's own entry in the group of the agent's model goes first.
 */
export function seats(affinity: unknown): (session: string, model: string | null) => Seat | null {
  const bySession = new Map<string, Entry[]>();
  for (const [key, value] of Object.entries(isRecord(affinity) ? affinity : {})) {
    const [route, session, subagent] = key.split("|");
    if (!session || !isRecord(value)) continue;
    const { who, model, at } = value;
    const time = typeof at === "string" ? Date.parse(at) : NaN;
    if (typeof who !== "string" || typeof model !== "string" || Number.isNaN(time)) continue;
    const group = route.startsWith("group/") ? route.slice("group/".length).split(">")[0] : null;
    const list = bySession.get(session) ?? [];
    list.push({ who, model, group, at: time, own: subagent === undefined });
    bySession.set(session, list);
  }
  return (session, model) => {
    const wanted = model === null ? null : groupOf(model);
    const rank = (e: Entry) => (e.own ? 2 : 0) + (wanted !== null && e.group === wanted ? 1 : 0);
    const best = bySession.get(session)?.reduce((a, b) => (rank(b) - rank(a) || b.at - a.at) > 0 ? b : a);
    return best ? { who: best.who, model: best.model, group: best.group } : null;
  };
}
