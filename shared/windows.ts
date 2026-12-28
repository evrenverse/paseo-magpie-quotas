import type { Label, Tone, Window } from "./contracts.ts";

/** One entry of a card's `windows` as magpie sends it. */
export type RawWindow = {
  name: string;
  used: number;
  resetsAt?: string;
  notReadSince?: string;
  unlimited?: boolean;
  text?: boolean;
  display?: string;
  lane?: string;
  aside?: boolean;
  credits?: boolean;
  /** Models that share one allowance. */
  pool?: string;
  /** Named by the owner of a provider of their own. */
  group?: boolean;
  /** What is left in a wallet; `used` is then no reading. */
  balance?: number;
  balanceText?: string;
  unit?: string;
};

/** magpie takes an account as used up from here on. */
export const FULL = 98;
const NEARLY = 90;
const RISING = 75;
const HOUR = 3_600_000;
/** In hours. */
export const WEEK = 168;
const HOURS = { hour: 1, day: 24, week: WEEK, month: 720 } as const;
type Unit = keyof typeof HOURS;

const COUNTED = /(\d+)[\s-]*(hour|hr|h|day|d|week|wk|w|month)s?\b/i;
const BARE = /\b(?:(hour)(?:ly)?|(day)(?:'s)?|(dai)ly|(week)(?:ly)?|(month)(?:ly)?)\b/i;
// Words beside the time that name no model and no purpose.
const NEUTRAL = /\b(?:credits?|usage|limits?|quota|total|tokens?|requests?|allowance|grant|plan)\b/gi;

const MODEL = /\b(?:gemini|gemma|claude|opus|sonnet|haiku|fable|gpt|glm|deepseek|qwen|kimi|minimax|grok|llama|mistral)\b/i;

function timeIn(name: string): { unit: Unit; n: number; match: string } | null {
  const counted = COUNTED.exec(name);
  if (counted) {
    const unit = ({ h: "hour", d: "day", w: "week", m: "month" } as const)[counted[2][0].toLowerCase() as "h" | "d" | "w" | "m"];
    return { unit, n: Number(counted[1]), match: counted[0] };
  }
  const bare = BARE.exec(name);
  if (!bare) return null;
  const unit = bare[1] ? "hour" : bare[2] || bare[3] ? "day" : bare[4] ? "week" : "month";
  return { unit, n: 1, match: bare[0] };
}

/** What a window's name says: its length, and the model or purpose it is limited to. The vendors name them freely. */
export function readName(name: string): { label: Label; hours: number | null; side: boolean } {
  const time = timeIn(name);
  if (!time) return { label: { text: name.trim() || "?" }, hours: null, side: MODEL.test(name) };
  const hours = HOURS[time.unit] * time.n;
  const rest = name
    .replace(time.match, " ")
    .replace(NEUTRAL, " ")
    .replace(/[·:()|–-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (rest) return { label: { text: rest }, hours, side: true };
  if (hours === HOURS.week) return { label: { unit: "week", n: 1 }, hours, side: false };
  if (hours === HOURS.month) return { label: { unit: "month", n: 1 }, hours, side: false };
  return { label: { unit: time.unit, n: time.n }, hours, side: false };
}

/** When the window reaches FULL if it goes on as it has since it started, or null if that is not before its reset. */
export function forecast(
  w: Pick<Window, "reading" | "used" | "hours" | "resetsAt">,
  now: number,
): string | null {
  if (w.reading !== "share" || !w.resetsAt || !w.hours || w.used <= 0 || w.used >= FULL) return null;
  const reset = Date.parse(w.resetsAt);
  const length = w.hours * HOUR;
  const passed = now - (reset - length);
  // Too early in the window, a single request would be stretched over all of it.
  if (passed < length * 0.05) return null;
  const at = now + ((FULL - w.used) / w.used) * passed;
  return at < reset ? new Date(at).toISOString() : null;
}

export function toWindow(raw: RawWindow, now: number): Window {
  const read = readName(raw.name);
  const { hours } = read;
  // A pool's windows are called "5 hours" and "7 days", like the account's own.
  const label = raw.pool ? { ...read.label, text: raw.pool } : read.label;
  const part = !raw.group && (read.side || Boolean(raw.pool));
  const side = part || Boolean(raw.lane || raw.text || raw.aside);
  const wallet = raw.balance !== undefined;
  const over = raw.notReadSince !== undefined || (raw.resetsAt !== undefined && Date.parse(raw.resetsAt) <= now);
  const reading: Window["reading"] = raw.text || wallet
    ? "text"
    : raw.unlimited
      ? "unlimited"
      : over
        ? "unread"
        : raw.used <= 0 && !raw.resetsAt && hours !== null
          ? "idle"
          : "share";
  const spent = raw.balance !== undefined && raw.balance <= 0;
  const used = reading === "share" ? Math.min(100, Math.max(0, Math.round(raw.used))) : spent ? 100 : 0;
  const never = raw.credits || raw.lane || raw.text || (raw.aside && !raw.pool);
  const stops = never ? "never" : part ? "together" : "alone";
  const text = wallet ? raw.balanceText || `${Math.round((raw.balance ?? 0) * 100) / 100} ${raw.unit ?? ""}`.trim() : raw.display;
  const resetsAt = over ? null : (raw.resetsAt ?? null);
  const base = { label, side, stops, hours, used, reading, resetsAt, ...(text ? { text } : {}) } as const;
  return { ...base, tone: toneOf(base, now) };
}

// Amber: nearly full, or full but back within a day. Red: gone for longer.
function toneOf(w: Omit<Window, "tone">, now: number): Tone {
  if (w.used >= FULL) return w.stops === "never" && !w.side ? "ok" : w.hours !== null && w.hours <= 24 ? "warn" : "bad";
  return w.used >= NEARLY || (w.used >= RISING && forecast(w, now) !== null) ? "warn" : "ok";
}
