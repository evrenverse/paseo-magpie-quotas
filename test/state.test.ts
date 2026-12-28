import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, isFree, judge, places } from "../shared/state.ts";
import { forecast, toWindow, type RawWindow } from "../shared/windows.ts";

const NOW = Date.parse("2026-03-02T12:00:00Z");
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const w = (name: string, used: number, resetInHours: number | null, more: Partial<RawWindow> = {}) =>
  toWindow({ name, used, ...(resetInHours === null ? {} : { resetsAt: inHours(resetInHours) }), ...more }, NOW);
const state = (windows: ReturnType<typeof w>[], more: object = {}) =>
  judge({ windows, balance: null, error: null, denied: false, ...more }, NOW);

test("room in every window is free", () => {
  const s = state([w("5 hours", 20, 2), w("7 days", 40, 80)]);
  assert.deepEqual([s.state, s.shown, s.blockedBy], ["free", [0, 1], null]);
});

test("one full window blocks", () => assert.equal(state([w("5 hours", 98, 2), w("7 days", 40, 80)]).state, "blocked"));

test("of two full windows the one that resets last decides", () => {
  assert.equal(state([w("5 hours", 100, 2), w("7 days", 99, 80)]).blockedBy, 1);
  assert.equal(state([w("5 hours", 100, 4), w("7 days", 99, 1)]).blockedBy, 0);
});

test("a full window without a known reset decides over all others", () => {
  assert.equal(state([w("5 hours", 100, 2), w("Credits", 100, null)]).blockedBy, 1);
});

test("a full third window is shown in place of the second", () => {
  const s = state([w("5 hours", 10, 2), w("7 days", 30, 80), w("Month", 100, 300)]);
  assert.deepEqual([s.state, s.shown], ["blocked", [0, 2]]);
});

test("a full window backed by credits does not block", () => {
  assert.equal(state([w("5 hours", 100, 2, { credits: true })]).state, "free");
});

test("an account with side windows only still shows them", () => {
  const s = state([w("7 days · Opus", 100, 80), w("7 days · Fable", 10, 80), w("MCP · Month", 5, 80)]);
  assert.deepEqual([s.state, s.shown], ["free", [0, 1]]);
});

test("a full side window does not block", () => {
  assert.equal(state([w("7 days", 40, 80), w("7 days · Fable", 100, 80)]).state, "free");
});

test("a week without a shorter window beside it keeps the place it has in other accounts", () => {
  const drawn = (...windows: ReturnType<typeof w>[]) => places({ windows, shown: state(windows).shown }).map((x) => x?.hours);
  assert.deepEqual(drawn(w("5 hours", 20, 2), w("7 days", 40, 80)), [5, 168]);
  assert.deepEqual(drawn(w("7 days", 40, 80), w("7 days · Fable", 10, 80)), [undefined, 168]);
  assert.deepEqual(drawn(w("Month", 40, 300)), [undefined, 720]);
  assert.deepEqual(drawn(w("5 hours", 20, 2)), [5, undefined]);
  assert.deepEqual(drawn(w("Credits", 20, null)), [null, undefined]);
  assert.deepEqual(drawn(), [undefined, undefined]);
});

test("only a free or nearly full account can be used now", () => {
  const usable = (["free", "tight", "blocked", "unusable", "unknown", "denied"] as const).filter((s) => isFree({ state: s }));
  assert.deepEqual(usable, ["free", "tight"]);
});

test("90 per cent is tight, 75 only when it fills up before the reset", () => {
  assert.equal(state([w("7 days", 90, 1)]).state, "tight");
  assert.equal(state([w("7 days", 75, 100)]).state, "tight");
  assert.equal(state([w("7 days", 75, 10)]).state, "free");
});

test("a sign-in error makes the account unusable, any other failed read unknown", () => {
  const signIn = state([], { error: "could not authenticate this account; sign in again" });
  assert.deepEqual([signIn.state, signIn.problem?.kind], ["unusable", "signin"]);
  const failed = state([], { error: "timeout while asking" });
  assert.deepEqual([failed.state, failed.problem?.kind], ["unknown", "unread"]);
});

test("a failed read beside kept values keeps the state of the values", () => {
  assert.equal(state([w("7 days", 40, 80)], { error: "timeout while asking" }).state, "free");
});

test("nothing to show is unknown", () => assert.equal(state([]).state, "unknown"));

test("windows that hold no reading do not make an account unknown", () => {
  assert.equal(state([w("5 hours", 0, null)]).state, "free");
});

for (const [balance, expected] of [
  ["$0.00", "unusable"],
  ["0 credits", "unusable"],
  ["$12.40", "free"],
  ["1,200", "free"],
  ["¥0.50", "free"],
  ["-$3.00", "unusable"],
] as const) {
  test(`balance ${balance} is ${expected}`, () => assert.equal(state([], { balance }).state, expected));
}

test("denied wins over everything", () => {
  assert.equal(state([w("7 days", 100, 80)], { denied: true }).state, "denied");
  assert.equal(state([], { denied: true, error: "sign in again" }).state, "denied");
});

test("the forecast spreads the use so far evenly up to 98 per cent", () => {
  // Half of a 10-hour window has passed with 50 % used: 98 % after 9.8 hours, so in 4.8.
  assert.equal(forecast(w("10 hours", 50, 5), NOW), inHours(4.8));
});

test("no forecast after the reset, early in a window, without a length, or when full", () => {
  assert.equal(forecast(w("10 hours", 40, 5), NOW), null);
  assert.equal(forecast(w("10 hours", 4, 9.6), NOW), null);
  assert.equal(forecast(w("Credits", 50, 5), NOW), null);
  assert.equal(forecast(w("10 hours", 98, 5), NOW), null);
  assert.equal(forecast(w("10 hours", 0, 5), NOW), null);
});

test("the nearest forecast is the account's", () => {
  const s = state([w("5 hours", 80, 2), w("7 days", 70, 100)]);
  assert.equal(s.forecast?.window, 0);
});

test("order: what resets first is used first, then by return, then what is out", () => {
  const make = (id: string, windows: ReturnType<typeof w>[], more: object = {}) => ({ id, windows, ...state(windows, more) });
  const list = [
    make("denied", [w("7 days", 10, 5)], { denied: true }),
    make("signin", [], { error: "sign in again" }),
    make("back-late", [w("7 days", 100, 50)]),
    make("free-late", [w("5 hours", 5, 1), w("7 days", 10, 90)]),
    make("back-soon", [w("5 hours", 100, 1)]),
    make("free-soon", [w("5 hours", 5, 4), w("7 days", 95, 20)]),
  ];
  assert.deepEqual(
    inOrder(list).map((a) => a.id),
    ["free-soon", "free-late", "back-soon", "back-late", "signin", "denied"],
  );
});

test("one full model leaves an account of model windows free, all of them block it until the first is back", () => {
  const flash = (used: number) => w("Gemini 3.8 Flash", used, 9);
  assert.equal(state([w("Gemini 3.8 Pro", 100, 5), flash(20)]).state, "free");
  const all = state([w("Gemini 3.8 Pro", 100, 12), flash(100)]);
  assert.deepEqual([all.state, all.blockedBy], ["blocked", 1]);
});

test("a pool is out while any of its windows is, and the account while all its pools are", () => {
  const pool = (name: string, used: number, reset: number, of: string) => w(name, used, reset, { pool: of, aside: true });
  const open = [pool("5 hours", 100, 2, "Gemini"), pool("7 days", 30, 90, "Gemini"), pool("5 hours", 10, 2, "Claude & GPT")];
  assert.equal(state(open).state, "free");
  const shut = [pool("5 hours", 100, 2, "Gemini"), pool("7 days", 100, 90, "Gemini"), pool("7 days", 100, 40, "Claude & GPT")];
  assert.deepEqual([state(shut).state, state(shut).blockedBy], ["blocked", 2]);
});

test("beside a window for everything, model windows decide nothing", () => {
  assert.equal(state([w("7 days", 40, 80), w("7 days Opus", 100, 80)]).state, "free");
});

test("an empty wallet blocks, one with something left does not", () => {
  const wallet = (balance: number) => w("Points", 0, null, { balance, unit: "points" });
  assert.deepEqual([state([wallet(0)]).state, state([wallet(3)]).state], ["blocked", "free"]);
});

test("of an account of pools the tightest window of each is shown", () => {
  const pool = (name: string, used: number, reset: number, of: string) => w(name, used, reset, { pool: of, aside: true });
  const s = state([pool("5 hours", 30, 2, "Gemini"), pool("7 days", 55, 90, "Gemini"), pool("5 hours", 70, 2, "Claude & GPT"), pool("7 days", 55, 90, "Claude & GPT")]);
  assert.deepEqual(s.shown, [1, 2]);
});
