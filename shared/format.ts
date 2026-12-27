import type { Label } from "./contracts.ts";
import type { Language } from "./text.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const WEEKDAYS = { en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], de: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"] };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const UNITS = {
  en: { hour: ["h", "h"], day: ["Day", "days"], week: ["Week", "weeks"], month: ["Month", "months"] },
  de: { hour: ["Std", "Std"], day: ["Tag", "Tage"], week: ["Woche", "Wochen"], month: ["Monat", "Monate"] },
};

const two = (n: number) => String(n).padStart(2, "0");

export type Formatter = ReturnType<typeof formatter>;

/** Times, numbers and names of windows as one language writes them, seen from `now` on this device's clock. */
export function formatter(language: Language, now: number) {
  const clock = (iso: string) => {
    const d = new Date(iso);
    return `${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  const weekday = (d: Date) => WEEKDAYS[language][d.getDay()];
  const when = (iso: string) => {
    const d = new Date(iso);
    if (d.toDateString() === new Date(now).toDateString()) return clock(iso);
    if (Math.abs(d.getTime() - now) <= 7 * DAY) return `${weekday(d)} ${clock(iso)}`;
    return language === "de" ? `${two(d.getDate())}.${two(d.getMonth() + 1)}.` : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  };
  const span = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${two(minutes % 60)}`);
  // Never under a minute: the clocks of this device and the daemon's computer can differ.
  const left = (iso: string) => span(Math.max(1, Math.round((Date.parse(iso) - now) / MINUTE)));
  const near = (iso: string) => Date.parse(iso) - now < DAY;
  const number = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, language === "de" ? "." : ",");
  const cents = (n: number) => n.toFixed(2).replace(".", language === "de" ? "," : ".");
  const money = (n: number) => (n > 0 && n < 9.995 ? cents(n) : number(n));
  const label = (l: Label): string => {
    if ("text" in l) return l.unit && l.n ? `${l.text} ${label({ unit: l.unit, n: l.n })}` : l.text;
    const [one, many] = UNITS[language][l.unit];
    return l.n === 1 && l.unit !== "hour" ? one : `${l.n} ${many}`;
  };
  return {
    clock,
    weekday,
    when,
    left,
    near,
    number,
    short: (iso: string) => (near(iso) ? left(iso) : when(iso)),
    until: (iso: string) => (near(iso) ? `in ${left(iso)}` : when(iso)),
    dollars: (n: number) => (language === "de" ? `${money(n)} $` : `$${money(n)}`),
    percent: (n: number) => (language === "de" ? `${n} %` : `${n}%`),
    label,
    lasting: (ms: number) => (ms < MINUTE ? `${Math.floor(ms / 1000)} s` : span(Math.floor(ms / MINUTE))),
    agents: (n: number) => (language === "de" ? `${n} ${n === 1 ? "Agent" : "Agents"}` : `${n} ${n === 1 ? "agent" : "agents"}`),
  };
}
