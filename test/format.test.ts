import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { formatter } from "../shared/format.ts";
import { pickLanguage, texts } from "../shared/text.ts";

// Local time on purpose: the formats follow the clock of the device that shows them.
const NOW = new Date(2026, 0, 5, 11, 50).getTime(); // a Monday
const at = (day: number, hour: number, minute: number) => new Date(2026, 0, day, hour, minute).toISOString();
const de = formatter("de", NOW);
const en = formatter("en", NOW);

test("a time today is a clock time, also in the past", () => {
  assert.equal(de.when(at(5, 14, 5)), "14:05");
  assert.equal(en.when(at(5, 9, 0)), "09:00");
});

test("within a week the weekday goes with it, beyond the date alone", () => {
  assert.equal(de.when(at(6, 14, 5)), "Di 14:05");
  assert.equal(en.when(at(6, 0, 0)), "Tue 00:00");
  assert.equal(de.when(at(14, 14, 5)), "14.01.");
  assert.equal(en.when(at(14, 14, 5)), "Jan 14");
  assert.equal(de.when(at(-10, 14, 5)), "21.12.");
});

test("time left in minutes and hours, never under a minute", () => {
  assert.equal(de.left(at(5, 12, 49)), "59 min");
  assert.equal(de.left(at(5, 14, 5)), "2 h 15");
  assert.equal(de.left(at(5, 12, 50)), "1 h 00");
  assert.equal(de.left(at(5, 11, 50)), "1 min");
  assert.equal(de.left(at(5, 11, 0)), "1 min");
});

test("from a day on, time left in days and hours", () => {
  assert.equal(de.left(at(6, 11, 49)), "23 h 59");
  assert.equal(de.left(at(6, 11, 50)), "1 T 0 h");
  assert.equal(de.left(at(7, 14, 5)), "2 T 2 h");
  assert.equal(en.left(at(23, 10, 50)), "17 d 23 h");
});

test("how long something lasts, from seconds to hours", () => {
  assert.deepEqual([de.lasting(0), de.lasting(59_400), de.lasting(60_000), de.lasting(3_600_000 * 2.5)], ["0 s", "59 s", "1 min", "2 h 30"]);
});

test("a return is told as time left, however far away", () => {
  assert.equal(de.until(at(5, 14, 5)), "in 2 h 15");
  assert.equal(de.until(at(7, 14, 5)), "in 2 T 2 h");
});

test("numbers, money and per cent", () => {
  assert.deepEqual([de.number(1234.4), en.number(1234567)], ["1.234", "1,234,567"]);
  assert.deepEqual([de.dollars(1234.4), en.dollars(1234.4)], ["1.234 $", "$1,234"]);
  // Under ten the cents count: 42 of them are not nothing.
  assert.deepEqual([de.dollars(0.42), en.dollars(9.5), en.dollars(0), en.dollars(9.999)], ["0,42 $", "$9.50", "$0", "$10"]);
  assert.deepEqual([de.percent(42), en.percent(42)], ["42 %", "42%"]);
});

test("window labels", () => {
  assert.deepEqual([de.label({ unit: "hour", n: 5 }), en.label({ unit: "hour", n: 5 })], ["5 Std", "5 h"]);
  assert.deepEqual([de.label({ unit: "week", n: 1 }), en.label({ unit: "week", n: 1 })], ["Woche", "Week"]);
  assert.deepEqual([de.label({ unit: "day", n: 1 }), de.label({ unit: "day", n: 3 })], ["Tag", "3 Tage"]);
  assert.deepEqual([de.label({ unit: "month", n: 1 }), en.label({ unit: "week", n: 2 })], ["Monat", "2 weeks"]);
  assert.equal(de.label({ text: "Fable" }), "Fable");
  assert.deepEqual([de.label({ text: "Gemini", unit: "week", n: 1 }), en.label({ text: "Gemini", unit: "hour", n: 5 })], ["Gemini Woche", "Gemini 5 h"]);
});

test("agents are counted in words", () => {
  assert.deepEqual([de.agents(1), en.agents(1), de.agents(0)], ["1 Agent", "1 agent", "0 Agents"]);
});

test("the device decides the language unless the setting does", () => {
  assert.equal(pickLanguage("auto", "de-AT"), "de");
  assert.equal(pickLanguage("auto", "fr"), "en");
  assert.equal(pickLanguage("auto", undefined), "en");
  assert.equal(pickLanguage("de", "en-US"), "de");
  assert.equal(pickLanguage("en", "de"), "en");
});

test("both languages have a text for the same things", () => {
  const shape = (t: object) => Object.entries(t).map(([k, v]) => `${k}:${typeof v}`).sort();
  assert.deepEqual(shape(texts.de), shape(texts.en));
  for (const [key, value] of Object.entries(texts.de)) assert.notEqual(value, "", key);
});

test("texts with values", () => {
  assert.equal(texts.de.free(3, 5, false).join(" "), "3 von 5 frei");
  assert.equal(texts.de.free(3, 5, true).join(" "), "3 von 5 hier frei");
  assert.equal(texts.en.free(3, 5, true).join(" "), "3 of 5 free here");
  assert.equal(texts.de.reason({ kind: "only", folders: ["~/work/shop", "~/work/blog"] }), "nur in ~/work/shop, ~/work/blog");
  assert.equal(texts.en.reason({ kind: "never", folders: ["~/work/shop"] }), "blocked in ~/work/shop");
  assert.equal(texts.de.reason({ kind: "group", group: "daily" }), "von der Gruppe daily nicht benutzt");
});

test("formats are written by hand, since not every client has a full Intl", async () => {
  for (const file of ["format.ts", "text.ts"]) {
    assert.doesNotMatch(await readFile(path.join(import.meta.dirname, "../shared", file), { encoding: "utf8" }), /Intl|toLocale/);
  }
});
