import path from "node:path";
import type { Reason } from "../shared/contracts.ts";

/** A pause rule of a magpie group: it leaves the members it names out while its conditions hold. */
type Pause = { names: string[]; folders: string[]; except: string[]; conditional: boolean };
export type Group = {
  id: string;
  /** What a request can go to: without the members switched off, and in a manual group only the one picked. */
  members: string[];
  /** Members that take a request only when a rule names them. */
  ruleOnly: string[];
  rules: Pause[];
  /** "<provider>/<account>": of a provider named here, only these accounts serve. */
  accounts: string[];
  disabled: boolean;
  /** magpie adds members of its own to it, which are not in the file. */
  open: boolean;
};
export type Card = { id: string; pin: string | null; provider: string };
export type Verdict = { denied: Reason | null; conditional: boolean };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const isEmpty = (v: unknown) => !v || (Array.isArray(v) && v.length === 0);
// What a rule says besides its conditions, and the conditions evaluated here.
const KNOWN = new Set(["use", "more", "useEffort", "pause", "folders", "exceptFolders"]);

function readGroup(g: Record<string, unknown>, id: string): Group {
  const manual = g.routing === "manual";
  const members = strings(g.members);
  const off = strings(g.off);
  const picked = members.find((m) => m === g.pick) ?? members[0];
  const pauses = (Array.isArray(g.rules) ? g.rules : [])
    .filter(isRecord)
    .filter((r) => r.pause === true)
    .map((r) => ({
      names: [...strings([r.use]), ...strings(r.more)],
      folders: strings(r.folders),
      except: strings(r.exceptFolders),
      conditional: Object.entries(r).some(([key, value]) => !KNOWN.has(key) && !isEmpty(value)),
    }));
  return {
    id,
    members: manual ? (picked === undefined ? [] : [picked]) : members.filter((m) => !off.includes(m)),
    ruleOnly: manual ? [] : strings(g.ruleOnly),
    // magpie skips a pause that names no condition, and in a manual group every rule.
    rules: manual ? [] : pauses.filter((r) => r.folders.length || r.except.length || r.conditional),
    accounts: strings(g.accounts).map((a) => a.trim().toLowerCase()),
    disabled: g.disabled === true,
    open: !isEmpty(g.match) || !isEmpty(g.template) || !isEmpty(g.seen),
  };
}

/**
 * The groups of magpie's providers.json by id, renamed ones by their old ids too. The same file holds API keys, so
 * nothing else of it leaves this function.
 */
export function readGroups(file: unknown): Map<string, Group> {
  const groups = new Map<string, Group>();
  const former: [string, Group][] = [];
  for (const g of isRecord(file) && Array.isArray(file.groups) ? file.groups : []) {
    if (!isRecord(g) || typeof g.id !== "string" || g.hidden === true) continue;
    const group = readGroup(g, g.id);
    groups.set(g.id, group);
    for (const id of strings(g.former)) former.push([id, group]);
  }
  for (const [id, group] of former) if (!groups.has(id)) groups.set(id, group);
  return groups;
}

const FOLDS = process.platform === "darwin" || process.platform === "win32";

/** One spelling per folder, magpie's own: C:\x is /mnt/c/x, a WSL share the distribution's own path. "" for no whole path. */
function folderKey(folder: string, home: string, fold: boolean): string {
  const slashed = (p: string) => p.trim().replaceAll("\\", "/");
  let p = slashed(folder);
  if (p === "~" || p.startsWith("~/")) p = slashed(home) + p.slice(1);
  p = p.replace(/^\/\/wsl(?:\$|\.localhost)\/[^/]+\/?/i, "/").replace(/^([a-z]):(?=\/|$)/i, "/mnt/$1");
  if (!p.startsWith("/")) return "";
  p = path.posix.normalize(p).replace(/(?<=.)\/$/, "");
  return fold || /^\/mnt\/[a-z](\/|$)/i.test(p) ? p.toLowerCase() : p;
}

export function isInside(cwd: string, folder: string, home: string, fold = FOLDS): boolean {
  const [inner, outer] = [folderKey(cwd, home, fold), folderKey(folder, home, fold)];
  if (!inner || !outer) return false;
  return inner === outer || outer === "/" || inner.startsWith(`${outer}/`);
}

const reasonOf = (rule: Pause): Reason =>
  rule.folders.length ? { kind: "never", folders: rule.folders } : { kind: "only", folders: rule.except };

/** Which accounts magpie leaves out for a request of `group` from `cwd`. Where the file does not settle it, none. */
export function verdicts(
  groups: Map<string, Group>,
  group: string | null,
  cwd: string,
  home: string,
  cards: Card[],
): Map<string, Verdict> {
  const used = new Set<string>();
  const allowed = new Set<string>();
  const depends = new Set<string>();
  const denied = new Map<string, Reason>();
  let open = false;

  const cardsOf = (member: string) => {
    const [name, account] = member.split("#");
    const provider = name.split("/")[0];
    return cards.filter((c) => c.provider === provider && (account === undefined || c.pin === `${provider}/${account}`));
  };
  const serves = (accounts: string[], { provider, pin }: Card) => {
    const own = accounts.filter((a) => a.slice(0, a.lastIndexOf("/")) === provider.toLowerCase());
    return own.length === 0 || (pin !== null && own.includes(pin.toLowerCase()));
  };
  const applies = (rule: Pause) =>
    (rule.folders.length === 0 || rule.folders.some((f) => isInside(cwd, f, home))) &&
    !rule.except.some((f) => isInside(cwd, f, home));

  // From the groups around this one: their rules and account lists, the pause that already holds, an open condition.
  type Around = { rules: Pause[]; held: string[][]; out: Reason | null; maybe: boolean; seen: string[] };
  const walk = (g: Group, around: Around) => {
    if (g.open) open = true;
    const rules = [...around.rules, ...g.rules.filter(applies)];
    const held = [...around.held, g.accounts];
    for (const member of g.members) {
      const naming = rules.filter((r) => r.names.includes(member));
      const pause = naming.find((r) => !r.conditional);
      const out = around.out ?? (pause ? reasonOf(pause) : null);
      const maybe = around.maybe || naming.some((r) => r.conditional) || g.ruleOnly.includes(member);
      if (member.startsWith("group/")) {
        const inner = groups.get(member.slice("group/".length));
        // One that magpie found by itself is not in the file.
        if (!inner) open = true;
        else if (!inner.disabled && !around.seen.includes(inner.id)) {
          walk(inner, { rules, held, out, maybe, seen: [...around.seen, inner.id] });
        }
        continue;
      }
      used.add(member.split("/")[0]);
      for (const c of cardsOf(member)) {
        if (!held.every((accounts) => serves(accounts, c))) continue;
        if (out) denied.set(c.id, denied.get(c.id) ?? out);
        else (maybe ? depends : allowed).add(c.id);
      }
    }
  };

  const start = group === null ? undefined : groups.get(group);
  if (start) walk(start, { rules: [], held: [], out: null, maybe: false, seen: [start.id] });
  return new Map(
    cards.map((c) => {
      const lets = allowed.has(c.id) || depends.has(c.id);
      const unsettled = !start || open || !used.has(c.provider) || c.pin === null;
      return [
        c.id,
        {
          denied: lets || unsettled ? null : (denied.get(c.id) ?? { kind: "group" as const, group: start.id }),
          conditional: !allowed.has(c.id) && (depends.has(c.id) || (open && denied.has(c.id))),
        },
      ];
    }),
  );
}
