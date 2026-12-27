import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, Window } from "../shared/contracts.ts";
import { arrange, position, ticks } from "../shared/timeline.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// A Monday, 21:30 on the clock of whatever computer runs this.
const NOW = new Date(2026, 2, 2, 21, 30).getTime();
const at = (ms: number) => new Date(NOW + ms).toISOString();

test("the left half holds the next 5 hours, the right half the days after", () => {
  assert.equal(position(at(0), NOW), 6);
  assert.equal(position(at(2.5 * HOUR), NOW), 24.5);
  assert.equal(position(at(5 * HOUR), NOW), 43);
  assert.ok((position(at(5 * HOUR + MINUTE), NOW) ?? 0) > 57);
  const week = position(at(7 * DAY), NOW) ?? 0;
  assert.ok(week > 93 && week < 94);
  assert.equal(position(at(8 * DAY), NOW), null);
});

test("a reset that has just passed stands at now", () => {
  assert.equal(position(at(-MINUTE), NOW), 6);
});

test("full hours are marked across midnight, days by their names", () => {
  const { hours, days, midnights } = ticks(NOW, "de", false);
  assert.deepEqual(hours.map((t) => t.text), ["22:00", "00:00", "02:00"]);
  assert.deepEqual(days.map((t) => t.text), ["Di", "Mi", "Do", "Fr", "Sa", "So", "Mo"]);
  assert.equal(midnights.length, 6);
  assert.ok(midnights.every((p) => p > 57 && p < 94));
  assert.deepEqual(ticks(NOW, "en", false).days.map((t) => t.text), ["Tu", "We", "Th", "Fr", "Sa", "Su", "Mo"]);
});

test("labels never touch, at any time of the day", () => {
  for (let h = 0; h < 24; h++) {
    for (const [compact, apart] of [[false, 5], [true, 8]] as const) {
      const { hours, days } = ticks(NOW + h * HOUR, "en", compact);
      const all = [...hours, ...days].map((t) => t.at);
      assert.ok(all.length >= 5);
      assert.ok(all.every((p) => p >= 8 && p <= 95), `${h}: ${all}`);
      for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] >= apart, `${h}: ${all}`);
    }
  }
});

const span = (used: number, resetsAt: string | null, hours = 5): Window => ({
  label: { unit: "hour", n: hours },
  side: false,
  stops: "alone",
  hours,
  used,
  reading: "share",
  resetsAt,
  tone: "ok",
});
const account = (name: string, windows: Window[], more: Partial<Account> = {}): Account => ({
  id: name,
  name,
  plan: "",
  mine: false,
  state: "free",
  windows,
  shown: windows.map((_, i) => i),
  blockedBy: null,
  forecast: null,
  balance: null,
  problem: null,
  readError: null,
  denied: null,
  conditional: false,
  agents: [],
  today: null,
  lastUsedAt: null,
  readAt: null,
  ...more,
});

test("blocked accounts come first by return, then the others by their next reset, then those not allowed", () => {
  const { back, lanes } = arrange(
    [
      account("late", [span(10, at(4 * HOUR))]),
      account("soon", [span(10, at(3 * DAY)), span(10, at(HOUR))]),
      account("not here", [span(10, at(MINUTE))], { state: "denied" }),
      account("back tomorrow", [span(100, at(DAY))], { state: "blocked", blockedBy: 0 }),
      account("back soon", [span(100, at(HOUR)), span(5, at(MINUTE))], { state: "blocked", blockedBy: 0 }),
    ],
    NOW,
  );
  assert.deepEqual(back.map((a) => a.name), ["back soon", "back tomorrow"]);
  assert.deepEqual(lanes.map((a) => a.name), ["back soon", "back tomorrow", "soon", "late", "not here"]);
});

test("every account is somewhere, whatever it reports", () => {
  const { lanes, later, still, broken } = arrange(
    [
      account("both", [span(10, at(HOUR)), span(40, at(20 * DAY), 720)]),
      account("month only", [span(40, at(20 * DAY), 720)]),
      account("balance", [], { balance: "$5.00" }),
      account("untouched", [span(0, null)]),
      account("signed out", [span(10, at(HOUR))], { state: "unusable", problem: { kind: "signin", text: "signed out" } }),
      account("unreadable", [], { state: "unknown", problem: { kind: "unread", text: "HTTP 500" } }),
    ],
    NOW,
  );
  assert.deepEqual(lanes.map((a) => a.name), ["both"]);
  assert.deepEqual(later.map((l) => [l.account.name, l.window.used]), [["both", 40], ["month only", 40]]);
  assert.deepEqual(still.map((a) => a.name), ["balance", "untouched"]);
  assert.deepEqual(broken.map((a) => a.name), ["signed out", "unreadable"]);
});
