import assert from "node:assert/strict";
import { test } from "node:test";
import { seats } from "../server/session.ts";

const entry = (who: string, minute: number, model = "claude-daily-1") => ({
  who,
  model,
  at: `2026-03-02T12:${String(minute).padStart(2, "0")}:00.123456789+01:00`,
});

test("the chat's own entry wins over a newer one of its subagent", () => {
  const seat = seats({
    "group/daily|s1": entry("claude@ann@example.com", 1),
    "group/daily|s1|agent:a7": entry("claude@bob@example.com", 9),
  });
  assert.deepEqual(seat("s1", "daily"), { who: "claude@ann@example.com", model: "claude-daily-1", group: "daily" });
});

test("a small side request in another group does not move the chat", () => {
  const seat = seats({
    "group/daily|s1": entry("claude@ann@example.com", 1),
    "group/small|s1": entry("claude@bob@example.com", 9, "claude-small-1"),
  });
  for (const model of ["daily", "daily[1m]", "group/daily"]) assert.equal(seat("s1", model)?.group, "daily", model);
  // Without a group of the agent's model the newest one counts.
  assert.equal(seat("s1", "other")?.group, "small");
  assert.equal(seat("s1", null)?.group, "small");
});

test("a nested group is named by its outer one, and the newer of the two entries counts", () => {
  const seat = seats({
    "group/daily>pool|s1": entry("claude@bob@example.com", 5),
    "group/daily|s1": entry("claude@ann@example.com", 4),
  });
  assert.deepEqual([seat("s1", "daily")?.group, seat("s1", "daily")?.who], ["daily", "claude@bob@example.com"]);
});

test("with subagent entries only, the newest of them counts", () => {
  const seat = seats({
    "group/daily|s1|agent:a": entry("claude@ann@example.com", 1),
    "group/daily|s1|agent:b": entry("claude@bob@example.com", 2),
  });
  assert.equal(seat("s1", "daily")?.who, "claude@bob@example.com");
});

test("times are compared as times, whatever their offset", () => {
  const seat = seats({
    "group/daily>a|s1": { who: "glm#ab12", model: "m", at: "2026-03-02T12:00:00Z" },
    "group/daily>b|s1": { who: "glm#cd34", model: "m", at: "2026-03-02T12:30:00+01:00" },
  });
  assert.equal(seat("s1", null)?.who, "glm#ab12");
});

test("a request outside any group has a seat without a group", () => {
  assert.deepEqual(seats({ "claude/daily-1|s1": entry("claude@ann@example.com", 1) })("s1", null)?.group, null);
});

test("unknown sessions and malformed entries have no seat", () => {
  const seat = seats({ "group/daily|s1": { who: 7 }, "group/daily": entry("x", 1), "group/daily|s2": null, "group/daily|s3": { who: "a", model: "m", at: "x" } });
  for (const s of ["s1", "s2", "s3", "nope"]) assert.equal(seat(s, null), null);
  assert.equal(seats(undefined)("s1", null), null);
  assert.equal(seats([1])("s1", null), null);
});
