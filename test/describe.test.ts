import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, Window } from "../shared/contracts.ts";
import { describer, heading, modelWindow } from "../shared/describe.ts";
import { formatter } from "../shared/format.ts";
import { texts } from "../shared/text.ts";

const HOUR = 3_600_000;
// A Monday, noon, on the clock of whatever computer runs this.
const NOW = new Date(2026, 2, 2, 12, 0).getTime();
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const say = (language: "en" | "de") => describer(texts[language], formatter(language, NOW));

const win = (more: Partial<Window> = {}): Window => ({
  label: { unit: "hour", n: 5 },
  side: false,
  stops: "alone",
  hours: 5,
  used: 71,
  reading: "share",
  resetsAt: at(2),
  tone: "ok",
  ...more,
});
const week = (more: Partial<Window> = {}) => win({ label: { unit: "week", n: 1 }, hours: 168, used: 40, resetsAt: at(50), ...more });
const account = (more: Partial<Account> = {}): Account => ({
  id: "claude/1",
  name: "ann",
  plan: "max",
  mine: false,
  state: "free",
  windows: [win(), week()],
  shown: [0, 1],
  blockedBy: null,
  forecast: null,
  balance: null,
  problem: null,
  readError: null,
  denied: null,
  conditional: false,
  agents: ["one", "two"],
  today: null,
  lastUsedAt: null,
  readAt: null,
  ...more,
});

test("a window's value says when it is no reading", () => {
  const { value, detail } = say("de");
  assert.equal(value(win()), "71 %");
  assert.equal(detail(win()), "71 %, neu 14:00 (in 2 h 00)");
  assert.equal(detail(week()), "40 %, neu Mi 14:00");
  assert.equal(value(win({ reading: "idle", used: 0, resetsAt: null })), "0 %");
  assert.equal(detail(win({ reading: "idle", used: 0, resetsAt: null })), "0 %, läuft noch nicht");
  assert.equal(value(win({ reading: "unread", used: 0, resetsAt: null })), "–");
  assert.equal(detail(win({ reading: "unread", used: 0, resetsAt: null })), "seit dem Reset nicht gelesen");
  assert.equal(value(win({ reading: "unlimited", used: 0, resetsAt: null })), "∞");
  assert.equal(detail(win({ reading: "unlimited", used: 0, resetsAt: null })), "unbegrenzt");
  assert.equal(detail(win({ reading: "text", text: "3 of 9 left", used: 0, resetsAt: null })), "3 of 9 left");
  assert.equal(detail(win({ resetsAt: null })), "71 %");
});

test("why an account is not free, and when it is back", () => {
  const { trouble } = say("de");
  assert.equal(trouble(account()), null);
  assert.deepEqual(trouble(account({ state: "blocked", blockedBy: 1, windows: [win(), week({ used: 100 })] })), {
    why: "Woche voll",
    next: "Mi 14:00",
  });
  assert.deepEqual(trouble(account({ state: "blocked", blockedBy: 0, windows: [win({ used: 99 })] })), {
    why: "5 Std voll",
    next: "in 2 h 00",
  });
  assert.deepEqual(trouble(account({ state: "blocked", blockedBy: 0, windows: [win({ used: 99, resetsAt: null })] })), {
    why: "5 Std voll",
    next: null,
  });
  assert.deepEqual(trouble(account({ state: "unusable", problem: { kind: "signin", text: "signed out" } })), {
    why: "Anmeldung ungültig",
    next: "neu anmelden",
  });
  assert.deepEqual(trouble(account({ state: "unusable", windows: [], shown: [], balance: "$0.00" })), {
    why: "Guthaben leer",
    next: "$0.00",
  });
  const wallet = win({ label: { text: "Points" }, reading: "text", text: "0 points", used: 100, hours: null, resetsAt: null });
  assert.deepEqual(trouble(account({ state: "blocked", blockedBy: 0, windows: [wallet] })), { why: "Guthaben leer", next: "0 points" });
  // One model's name would say too little: the others are full as well.
  const model = win({ label: { text: "Gemini 3.8 Flash" }, side: true, stops: "together", used: 100 });
  assert.deepEqual(trouble(account({ state: "blocked", blockedBy: 0, windows: [model, model] })), { why: "Alle Modelle voll", next: "in 2 h 00" });
  assert.equal(trouble(account({ state: "blocked", blockedBy: 0, windows: [model] }))?.why, "Gemini 3.8 Flash voll");
  assert.deepEqual(trouble(account({ state: "unknown", windows: [], shown: [], problem: { kind: "unread", text: "HTTP 500" } })), {
    why: "Nicht lesbar",
    next: null,
  });
});

test("the chat's card says what matters most", () => {
  const { hint } = say("de");
  assert.equal(hint(account()), null);
  assert.equal(hint(account({ forecast: { window: 0, at: at(1.5) } })), "Bei diesem Tempo gegen 13:30 voll");
  assert.equal(hint(account({ forecast: { window: 1, at: at(26) } })), "Bei diesem Tempo Woche am Di 14:00 voll");
  assert.equal(hint(account({ forecast: { window: 1, at: at(3) } })), "Bei diesem Tempo Woche gegen 15:00 voll");
  assert.equal(hint(account({ state: "blocked", blockedBy: 0, windows: [win({ used: 100 })], forecast: null })), "5 Std voll, in 2 h 00");
  assert.equal(
    hint(account({ state: "denied", denied: { kind: "only", folders: ["~/work"] }, forecast: { window: 0, at: at(1) } })),
    "Hier nicht erlaubt, nur in ~/work",
  );
  assert.equal(hint(account({ state: "blocked", blockedBy: 0, windows: [win({ used: 100, resetsAt: null })] })), "5 Std voll");
  assert.equal(hint(account({ state: "unknown", windows: [], shown: [] })), "Nicht lesbar");
  assert.equal(say("en").hint(account({ forecast: { window: 1, at: at(26) } })), "At this pace full on Tue 14:00 (Week)");
});

test("spoken, an account is its name, its state, its use and its agents", () => {
  assert.equal(say("en").spoken(account()), "ann, free, 5 h 71%, Week 40%, 2 agents");
  assert.equal(
    say("de").spoken(account({ mine: true, state: "blocked", blockedBy: 0, windows: [win({ used: 100 }), week()], agents: null })),
    "ann, dieser Chat, 5 Std voll, in 2 h 00, 5 Std 100 %, Woche 40 %",
  );
  assert.equal(say("de").spoken(account({ windows: [], shown: [], balance: "$87.50", agents: [] })), "ann, frei, Guthaben $87.50, 0 Agents");
});

test("a provider's heading counts what this chat may use", () => {
  const blocked = account({ state: "blocked", blockedBy: 0 });
  const denied = account({ state: "denied", windows: [win(), week({ used: 90 })] });
  assert.deepEqual(heading([account(), account({ state: "tight", windows: [win(), week({ used: 60 })] }), blocked]), {
    free: 2,
    of: 3,
    here: false,
    week: 47,
    agents: 6,
  });
  assert.deepEqual(heading([account(), denied]), { free: 1, of: 1, here: true, week: null, agents: 4 });
  assert.equal(heading([account({ agents: null })]).agents, null);
});

test("an average week needs readings", () => {
  const unread = account({ windows: [win(), week({ reading: "unread", used: 0 })] });
  assert.equal(heading([account(), unread]).week, null);
  assert.equal(heading([account(), account(), unread]).week, 40);
  // Not started yet is a reading: nothing used.
  assert.equal(heading([account(), account({ windows: [win(), week({ reading: "idle", used: 0, resetsAt: null })] })]).week, 20);
});

test("a chat on a model with its own window finds it", () => {
  const own = win({ label: { text: "Fable" }, side: true, stops: "together", used: 34 });
  const a = account({ windows: [win(), week(), own] });
  assert.equal(modelWindow(a, "claude-fable-5-2"), own);
  assert.equal(modelWindow(a, "claude-opus-5-6"), null);
  assert.equal(modelWindow(account({ windows: [win({ label: { text: "Opus 5" }, side: true })] }), "claude-opus-5-6")?.used, 71);
  assert.equal(modelWindow(account({ windows: [win({ label: { text: "?" }, side: true })] }), "claude-opus-5-6"), null);
});
