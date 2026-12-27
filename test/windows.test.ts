import assert from "node:assert/strict";
import { test } from "node:test";
import { readName, toWindow } from "../shared/windows.ts";

const NOW = Date.parse("2026-03-02T12:00:00Z");
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

const NAMES: [string, ReturnType<typeof readName>][] = [
  ["5 hours", { label: { unit: "hour", n: 5 }, hours: 5, side: false }],
  ["5-hour", { label: { unit: "hour", n: 5 }, hours: 5, side: false }],
  ["10 hours", { label: { unit: "hour", n: 10 }, hours: 10, side: false }],
  ["1 day", { label: { unit: "day", n: 1 }, hours: 24, side: false }],
  ["Daily", { label: { unit: "day", n: 1 }, hours: 24, side: false }],
  ["7 days", { label: { unit: "week", n: 1 }, hours: 168, side: false }],
  ["Weekly", { label: { unit: "week", n: 1 }, hours: 168, side: false }],
  ["week", { label: { unit: "week", n: 1 }, hours: 168, side: false }],
  ["30 days", { label: { unit: "month", n: 1 }, hours: 720, side: false }],
  [" Month ", { label: { unit: "month", n: 1 }, hours: 720, side: false }],
  ["monthly", { label: { unit: "month", n: 1 }, hours: 720, side: false }],
  ["3 days", { label: { unit: "day", n: 3 }, hours: 72, side: false }],
  ["7 days · Fable", { label: { text: "Fable" }, hours: 168, side: true }],
  ["7 days Opus", { label: { text: "Opus" }, hours: 168, side: true }],
  ["Opus weekly", { label: { text: "Opus" }, hours: 168, side: true }],
  ["MCP · Month", { label: { text: "MCP" }, hours: 720, side: true }],
  ["Search · 1 hour", { label: { text: "Search" }, hours: 1, side: true }],
  ["Daily credits", { label: { unit: "day", n: 1 }, hours: 24, side: false }],
  ["Total credits", { label: { text: "Total credits" }, hours: null, side: false }],
  ["14 days", { label: { unit: "day", n: 14 }, hours: 336, side: false }],
  ["2 weeks", { label: { unit: "week", n: 2 }, hours: 336, side: false }],
  ["Credits", { label: { text: "Credits" }, hours: null, side: false }],
  ["", { label: { text: "?" }, hours: null, side: false }],
  ["Gemini 3.8 Flash", { label: { text: "Gemini 3.8 Flash" }, hours: null, side: true }],
  ["gemini-3-pro-preview", { label: { text: "gemini-3-pro-preview" }, hours: null, side: true }],
  ["Premium requests", { label: { text: "Premium requests" }, hours: null, side: false }],
];

for (const [name, expected] of NAMES) {
  test(`window name ${JSON.stringify(name)}`, () => assert.deepEqual(readName(name), expected));
}

test("usage is rounded once and the rounded value sets the tone", () => {
  const w = toWindow({ name: "7 days", used: 97.6, resetsAt: inHours(48) }, NOW);
  assert.equal(w.used, 98);
  assert.equal(w.tone, "bad");
});

test("a full short window is amber, a full long one red", () => {
  assert.equal(toWindow({ name: "5 hours", used: 100, resetsAt: inHours(1) }, NOW).tone, "warn");
  assert.equal(toWindow({ name: "7 days", used: 100, resetsAt: inHours(90) }, NOW).tone, "bad");
});

test("a window that has not started is idle, not at 0 per cent", () => {
  const w = toWindow({ name: "5 hours", used: 0 }, NOW);
  assert.equal(w.reading, "idle");
  assert.equal(w.resetsAt, null);
});

test("a window nobody read since its reset is no reading", () => {
  assert.equal(toWindow({ name: "5 hours", used: 0, notReadSince: inHours(-1) }, NOW).reading, "unread");
});

test("a reset that has passed since the read is no reading either", () => {
  const w = toWindow({ name: "5 hours", used: 100, resetsAt: inHours(-0.1) }, NOW);
  assert.equal(w.reading, "unread");
  assert.equal(w.tone, "ok");
});

test("unlimited and text windows carry no share", () => {
  assert.equal(toWindow({ name: "Weekly", used: 0, unlimited: true }, NOW).reading, "unlimited");
  const w = toWindow({ name: "Gift", used: 100, text: true, display: "1 to claim" }, NOW);
  assert.deepEqual([w.reading, w.text, w.side, w.tone], ["text", "1 to claim", true, "ok"]);
});

test("lanes and windows that do not stop the account are side windows", () => {
  assert.equal(toWindow({ name: "Month", used: 10, lane: "images" }, NOW).side, true);
  assert.equal(toWindow({ name: "Extra credits", used: 10, aside: true }, NOW).side, true);
});

test("bought credits keep a full window from holding the account up", () => {
  const w = toWindow({ name: "5 hours", used: 100, resetsAt: inHours(2), credits: true }, NOW);
  assert.deepEqual([w.used, w.tone, w.stops], [100, "ok", "never"]);
});

test("what a full window does to its account", () => {
  const stops = (more: object) => toWindow({ name: "7 days", used: 10, ...more }, NOW).stops;
  assert.equal(stops({}), "alone");
  assert.equal(stops({ name: "7 days Opus" }), "together");
  assert.equal(stops({ name: "Gemini 3.8 Flash" }), "together");
  assert.equal(stops({ pool: "Gemini", aside: true }), "together");
  assert.equal(stops({ aside: true }), "never");
  assert.equal(stops({ lane: "images" }), "never");
});

test("the owner's own quota group counts for the whole account, whatever it is called", () => {
  const w = toWindow({ name: "Claude", used: 100, group: true }, NOW);
  assert.deepEqual([w.side, w.stops], [false, "alone"]);
});

test("a pool's windows carry its name and their length", () => {
  const w = toWindow({ name: "7 days", used: 40, resetsAt: inHours(50), pool: "Gemini", aside: true }, NOW);
  assert.deepEqual([w.label, w.hours, w.side], [{ text: "Gemini", unit: "week", n: 1 }, 168, true]);
});

test("a wallet's window tells what is left, never 0 per cent", () => {
  const left = toWindow({ name: "Points", used: 0, balance: 1200.5, unit: "points" }, NOW);
  assert.deepEqual([left.reading, left.text, left.tone, left.stops], ["text", "1200.5 points", "ok", "alone"]);
  assert.equal(toWindow({ name: "Points", used: 0, balance: 12, balanceText: "12 left" }, NOW).text, "12 left");
  assert.equal(toWindow({ name: "Points", used: 0, balance: 0, unit: "points" }, NOW).tone, "bad");
  assert.equal(toWindow({ name: "Booster pack", used: 0, balance: 0, unit: "credits", aside: true }, NOW).stops, "never");
});
