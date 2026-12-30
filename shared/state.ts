import type { Account, Board, State, Window } from "./contracts.ts";
import { FULL, WEEK, forecast } from "./windows.ts";

const SIGN_IN = /sign(?:ed)?[\s-]?(?:in|out)|log(?:ged)?[\s-]?(?:in|out)|authenticat|unauthori[sz]ed|re-?auth|token (?:has )?expired/i;

export type Judged = Pick<Account, "state" | "shown" | "blockedBy" | "forecast" | "problem">;

const backAt = (w: Window) => (w.resetsAt ? Date.parse(w.resetsAt) : Infinity);

// "$0.00", "0 credits", "-$3.00"; a balance without a number says nothing.
function isEmpty(balance: string): boolean {
  const digits = /-?[^\d]*[\d.,]*\d/.exec(balance)?.[0];
  if (!digits) return false;
  return digits.trimStart().startsWith("-") || !/[1-9]/.test(digits);
}

/** Whether an account can be used now. */
export const isFree = (a: Pick<Account, "state">): boolean => a.state === "free" || a.state === "tight";

type Placed = { w: Window; i: number };
const isFull = ({ w }: Placed) => w.used >= FULL;
// An unknown return counts as the latest.
const last = (full: Placed[]): Placed | undefined => [...full].sort((x, y) => (backAt(y.w) > backAt(x.w) ? 1 : -1))[0];

/** Windows by the model or pool they count. */
function byPart(all: Placed[]): Placed[][] {
  const parts = new Map<string, Placed[]>();
  for (const p of all) {
    const name = "text" in p.w.label ? p.w.label.text : "";
    parts.set(name, [...(parts.get(name) ?? []), p]);
  }
  return [...parts.values()];
}

/** The full window that keeps the account out until it resets. */
function blocker(all: Placed[]): Placed | undefined {
  const whole = all.filter(({ w }) => w.stops === "alone");
  if (whole.length) return last(whole.filter(isFull));
  // Only models and pools: the account goes on while one of them does, so the first one back ends it.
  const out = byPart(all.filter(({ w }) => w.stops === "together")).map((part) => last(part.filter(isFull)));
  if (!out.every((p) => p !== undefined)) return undefined;
  return out.sort((x, y) => (backAt(x.w) > backAt(y.w) ? 1 : -1))[0];
}

export function judge(
  a: { windows: Window[]; balance: string | null; error: string | null; denied: boolean },
  now: number,
): Judged {
  const all = a.windows.map((w, i) => ({ w, i }));
  const blocking = blocker(all);
  const main = all.filter(({ w }) => !w.side);
  const tightest = (part: Placed[]) => part.reduce((a, b) => (b.w.used > a.w.used ? b : a));
  const shown = (main.length ? main : byPart(all).map(tightest)).slice(0, 2).map(({ i }) => i);
  if (blocking && !shown.includes(blocking.i)) shown[shown.length - 1] = blocking.i;

  const next = main
    .flatMap(({ w, i }) => {
      const at = w.stops === "alone" ? forecast(w, now) : null;
      return at ? [{ window: i, at }] : [];
    })
    .sort((x, y) => x.at.localeCompare(y.at))[0];

  const hasValues = a.windows.length > 0 || a.balance !== null;
  const problem: Account["problem"] =
    a.error === null || a.error === "" ? null : { kind: SIGN_IN.test(a.error) ? "signin" : "unread", text: a.error };

  const state = (): State => {
    if (a.denied) return "denied";
    if (problem?.kind === "signin" || (a.balance !== null && !a.windows.length && isEmpty(a.balance))) return "unusable";
    if (blocking) return "blocked";
    if (!hasValues) return "unknown";
    return main.some(({ w }) => w.stops === "alone" && w.tone !== "ok") ? "tight" : "free";
  };
  return { state: state(), shown, blockedBy: blocking?.i ?? null, forecast: next ?? null, problem };
}

/** The shown windows, left and right. A week or longer without a shorter one beside it stands right, like other accounts' weeks. */
export function places(a: Pick<Account, "windows" | "shown">): [Window | undefined, Window | undefined] {
  const [first, second]: (Window | undefined)[] = a.shown.map((i) => a.windows[i]);
  return !second && (first?.hours ?? 0) >= WEEK ? [undefined, first] : [first, second];
}

const RANK: Record<State, number> = { free: 0, tight: 0, blocked: 1, unusable: 2, unknown: 3, denied: 4 };

/** Usable accounts first, the one whose longer window lapses soonest in front; then the blocked ones by return. */
export function inOrder<T extends Pick<Account, "state" | "windows" | "shown" | "blockedBy">>(accounts: T[]): T[] {
  const due = (a: T): number => {
    if (a.state === "blocked" && a.blockedBy !== null) return backAt(a.windows[a.blockedBy]);
    const longest = a.shown.map((i) => a.windows[i]).sort((x, y) => (y.hours ?? 0) - (x.hours ?? 0))[0];
    return longest ? backAt(longest) : Infinity;
  };
  return accounts
    .map((a) => ({ a, rank: RANK[a.state], due: due(a) }))
    .sort((x, y) => x.rank - y.rank || (x.due === y.due ? 0 : x.due - y.due))
    .map(({ a }) => a);
}

/** A board another chat read, for a chat nobody has looked up yet: without the other's place in it and its rules. */
export function forOther(board: Board): Board {
  const now = Date.parse(board.at);
  const clear = (a: Account): Account => ({
    ...a,
    mine: false,
    ...judge({ windows: a.windows, balance: a.balance, error: a.problem?.text ?? null, denied: false }, now),
    denied: null,
    conditional: false,
  });
  return { ...board, providers: board.providers.map((p) => ({ ...p, accounts: inOrder(p.accounts.map(clear)) })), chat: null, quick: true };
}
