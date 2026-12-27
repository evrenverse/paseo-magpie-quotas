import type { Account, Window } from "./contracts.ts";
import type { Language } from "./text.ts";

const HOUR = 3_600_000;
const NEAR = 5 * HOUR;
// A little over a week, so that a week that has just started is still on it.
const FAR = 7.05 * 24 * HOUR;
const DAYS = { en: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"], de: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"] };

type Tick = { at: number; text: string };

function place(time: number, now: number): number | null {
  const ahead = Math.max(0, time - now);
  if (ahead > FAR) return null;
  return ahead <= NEAR ? 6 + (ahead / NEAR) * 37 : 57 + ((ahead - NEAR) / (FAR - NEAR)) * 37;
}

/** Where a time stands on the track, in per cent: the next 5 hours on the left half, the 7 days on the right. */
export const position = (iso: string, now: number): number | null => place(Date.parse(iso), now);

export function ticks(now: number, language: Language, compact: boolean): { hours: Tick[]; days: Tick[]; midnights: number[] } {
  const hours: Tick[] = [];
  const hour = new Date(now);
  for (hour.setMinutes(60, 0, 0); hour.getTime() < now + NEAR; hour.setHours(hour.getHours() + 2)) {
    const at = place(hour.getTime(), now);
    // The outermost would run over the track's end or into the days.
    if (at !== null && at >= 9 && at <= 45) hours.push({ at, text: `${String(hour.getHours()).padStart(2, "0")}:00` });
  }

  const days: Tick[] = [];
  const midnights: number[] = [];
  const day = new Date(now);
  day.setHours(24, 0, 0, 0);
  for (let i = 0; day.getTime() < now + FAR; day.setDate(day.getDate() + 1), i++) {
    const midnight = place(day.getTime(), now);
    if (midnight !== null && midnight > 57) midnights.push(midnight);
    const noon = place(day.getTime() + 12 * HOUR, now);
    if (noon !== null && noon > 57 && noon < 95 && (!compact || i % 2 === 0)) {
      days.push({ at: noon, text: DAYS[language][day.getDay()] });
    }
  }
  return { hours, days, midnights };
}

export type Arranged = {
  /** Blocked accounts that come back within the track, soonest first. */
  back: Account[];
  lanes: Account[];
  later: { account: Account; window: Window }[];
  /** Nothing of theirs resets: a balance, or windows that have not started. */
  still: Account[];
  broken: Account[];
};

/** Which accounts get a lane, in which order, and what is left to say below. None is left out. */
export function arrange(accounts: Account[], now: number): Arranged {
  const isBroken = (a: Account) => a.problem !== null && (a.problem.kind === "signin" || a.windows.length === 0);
  const readable = accounts.filter((a) => !isBroken(a));
  const dated = (a: Account) =>
    a.shown.flatMap((i) => (a.windows[i].resetsAt ? [{ window: a.windows[i], at: Date.parse(a.windows[i].resetsAt ?? "") }] : []));

  const lanes = readable.flatMap((account) => {
    const near = dated(account).filter(({ at }) => place(at, now) !== null);
    if (!near.length) return [];
    const until = account.state === "blocked" && account.blockedBy !== null ? account.windows[account.blockedBy].resetsAt : null;
    const back = until && place(Date.parse(until), now) !== null ? Date.parse(until) : null;
    const rank = account.state === "denied" ? 2 : back === null ? 1 : 0;
    return [{ account, rank, due: back ?? Math.min(...near.map(({ at }) => at)) }];
  });
  lanes.sort((x, y) => x.rank - y.rank || x.due - y.due);

  return {
    back: lanes.filter(({ rank }) => rank === 0).map(({ account }) => account),
    lanes: lanes.map(({ account }) => account),
    later: readable.flatMap((account) =>
      dated(account).flatMap(({ window, at }) => (place(at, now) === null ? [{ account, window }] : [])),
    ),
    still: readable.filter((a) => !dated(a).length),
    broken: accounts.filter(isBroken),
  };
}
