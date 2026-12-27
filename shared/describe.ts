import type { Account, Window } from "./contracts.ts";
import type { Formatter } from "./format.ts";
import type { Texts } from "./text.ts";

const WEEK = 168;

export type Describer = ReturnType<typeof describer>;

/** An account and its windows in the words of one language. */
export function describer(t: Texts, f: Formatter) {
  const value = (w: Window): string => {
    if (w.reading === "unread") return "–";
    if (w.reading === "unlimited") return "∞";
    return w.reading === "text" ? (w.text ?? "–") : f.percent(w.used);
  };

  const detail = (w: Window): string => {
    if (w.reading === "unread") return t.notRead;
    if (w.reading === "unlimited") return t.unlimited;
    if (w.reading === "idle") return `${value(w)}, ${t.notStarted}`;
    if (!w.resetsAt) return value(w);
    return `${value(w)}, ${t.renews(f.when(w.resetsAt))}${f.near(w.resetsAt) ? ` (in ${f.left(w.resetsAt)})` : ""}`;
  };

  /** What keeps an account from being used, and what ends it if that is known; null for one that can be used. */
  const trouble = (a: Account): { why: string; next: string | null } | null => {
    if (a.state === "blocked" && a.blockedBy !== null) {
      const { label, resetsAt, reading, stops, text } = a.windows[a.blockedBy];
      const next = resetsAt ? f.until(resetsAt) : null;
      if (reading === "text") return { why: t.balanceEmpty, next: next ?? text ?? null };
      const several = stops === "together" && a.windows.filter((w) => w.stops === "together").length > 1;
      return { why: several ? t.allFull : t.full(f.label(label)), next };
    }
    if (a.state === "unusable") {
      return a.problem ? { why: t.signInInvalid, next: t.signInAgain } : { why: t.balanceEmpty, next: a.balance };
    }
    return a.state === "unknown" ? { why: t.unreadable, next: null } : null;
  };

  const inOneLine = ({ why, next }: { why: string; next: string | null }) => (next === null ? why : `${why}, ${next}`);

  const denial = (a: Account) => (a.denied ? `${t.notHere}, ${t.reason(a.denied)}` : t.notHere);

  /** The one thing to know about the chat's own account, if there is any. */
  const hint = (a: Account): string | null => {
    if (a.state === "denied") return denial(a);
    const stopped = trouble(a);
    if (stopped) return inOneLine(stopped);
    if (!a.forecast) return null;
    const { label, hours } = a.windows[a.forecast.window];
    const when = f.when(a.forecast.at);
    return t.fills(hours !== null && hours <= 24 ? null : f.label(label), when, when === f.clock(a.forecast.at));
  };

  const stateOf = (a: Account): string => {
    if (a.state === "denied") return denial(a);
    const stopped = trouble(a);
    if (stopped) return inOneLine(stopped);
    return a.state === "tight" ? t.isTight : t.isFree;
  };

  /** All that a tile, row or lane shows, for those who hear it. */
  const spoken = (a: Account): string =>
    [
      a.name,
      ...(a.mine ? [t.thisChat[0].toLowerCase() + t.thisChat.slice(1)] : []),
      stateOf(a),
      ...a.shown.map((i) => `${f.label(a.windows[i].label)} ${value(a.windows[i])}`),
      ...(a.balance === null ? [] : [`${t.balance} ${a.balance}`]),
      ...(a.agents ? [f.agents(a.agents.length)] : []),
    ].join(", ");

  return { value, detail, trouble, hint, spoken };
}

/** What a provider's heading counts. Accounts this chat may not use are left out of all but the agents. */
export function heading(accounts: Account[]) {
  const usable = accounts.filter((a) => a.state !== "denied");
  const weeks = usable.flatMap((a) => {
    const longest = a.shown.map((i) => a.windows[i]).sort((x, y) => (y.hours ?? 0) - (x.hours ?? 0))[0];
    return longest?.hours === WEEK && (longest.reading === "share" || longest.reading === "idle") ? [longest.used] : [];
  });
  return {
    free: usable.filter((a) => a.state === "free" || a.state === "tight").length,
    of: usable.length,
    here: usable.length < accounts.length,
    week: weeks.length > 1 ? Math.round(weeks.reduce((sum, used) => sum + used, 0) / weeks.length) : null,
    agents: accounts.reduce<number | null>((sum, a) => (sum === null || !a.agents ? null : sum + a.agents.length), 0),
  };
}

/** The window that counts only the model this chat runs on, such as "Fable" for "claude-fable-5-2". */
export function modelWindow(a: Account, model: string): Window | null {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const found = a.windows.find((w) => {
    const name = w.side && "text" in w.label ? plain(w.label.text) : "";
    return name !== "" && plain(model).includes(name);
  });
  return found ?? null;
}
