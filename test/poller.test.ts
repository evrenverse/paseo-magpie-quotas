import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createPoller, lastFor, type Live } from "../client/poller.ts";
import type { Board, ReadResult } from "../shared/contracts.ts";

const START = Date.parse("2030-01-07T12:00:00Z");

const board = (refresh: Board["refresh"] = null, quick = false): Board => ({
  at: new Date().toISOString(),
  providers: [],
  chat: null,
  off: [],
  unmetered: [],
  unassigned: 0,
  today: null,
  missing: [],
  refresh,
  quick,
});
const ok = (refresh: Board["refresh"] = null): ReadResult => ({ status: "ok", board: board(refresh) });

/** What a dialog opened before starts with; `null` is one that has never had a board. */
const before = (): Live => ({ board: board(), readAt: START - 60_000, problem: null, visible: true, reading: false, refreshing: false, refreshableAt: 0 });

/** Lets the promises that hang on an answer run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
  mock.timers.tick(ms);
  await settle();
};

function setup(last: Live | null = before()) {
  const reads: { refresh: boolean; quick: boolean; answer(r: ReadResult): Promise<void>; fail(): Promise<void> }[] = [];
  const seen: Live[] = [];
  const poller = createPoller({
    last: last ?? undefined,
    onChange: (live) => seen.push(live),
    read: (refresh, quick) =>
      new Promise((resolve, reject) => {
        reads.push({
          refresh,
          quick,
          answer: (r) => (resolve(r), settle()),
          fail: () => (reject(new Error("closed")), settle()),
        });
      }),
  });
  return { poller, reads, seen, live: () => seen.at(-1) as Live };
}

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: START });
});

test("reads at once, then 15 s after each answer", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  assert.equal(reads.length, 1);
  assert.equal(live().reading, true);

  await pass(9_000);
  await reads[0].answer(ok());
  assert.equal(live().reading, false);
  assert.equal(live().readAt, START + 9_000);
  await pass(14_999);
  assert.equal(reads.length, 1);
  await pass(1);
  assert.equal(reads.length, 2);
});

test("never reads twice at a time", async () => {
  const { poller, reads } = setup();
  poller.start();
  await pass(30_000);
  poller.setVisible(false);
  poller.setVisible(true);
  void poller.refresh();
  await settle();
  assert.equal(reads.length, 1);
});

test("a read that never comes back is given up", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await pass(40_000);
  assert.equal(live().problem, "down");
  await pass(15_000);
  assert.equal(reads.length, 2);
  await reads[0].answer({ status: "refused", code: 401 });
  assert.equal(live().problem, "down");
});

test("stopping drops the answer on its way and leaves no timer", async () => {
  const { poller, reads, seen } = setup();
  poller.start();
  poller.stop();
  const before = seen.length;
  await reads[0].answer(ok());
  await pass(120_000);
  assert.equal(seen.length, before);
  assert.equal(reads.length, 1);
});

test("stopping between two reads ends them", async () => {
  const { poller, reads } = setup();
  poller.start();
  await reads[0].answer(ok());
  poller.stop();
  await pass(120_000);
  assert.equal(reads.length, 1);
});

test("hidden reads nothing, and visible again reads at once", async () => {
  const { poller, reads } = setup();
  poller.start();
  await reads[0].answer(ok());
  poller.setVisible(false);
  await pass(600_000);
  assert.equal(reads.length, 1);
  poller.setVisible(true);
  assert.equal(reads.length, 2);
});

test("an answer that arrives while hidden is kept, without a next read", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  poller.setVisible(false);
  await reads[0].answer(ok("done"));
  assert.equal(live().board?.refresh, "done");
  await pass(600_000);
  assert.equal(reads.length, 1);
});

test("saying visible twice does not read again", async () => {
  const { poller, reads } = setup();
  poller.start();
  await reads[0].answer(ok());
  poller.setVisible(true);
  assert.equal(reads.length, 1);
});

test("no answer keeps the last board and its time, and tries again", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await reads[0].answer(ok());
  const first = live();
  await pass(15_000);
  await reads[1].answer({ status: "down" });
  assert.equal(live().problem, "down");
  assert.equal(live().board, first.board);
  assert.equal(live().readAt, first.readAt);
  await pass(15_000);
  await reads[2].answer(ok());
  assert.equal(live().problem, null);
});

test("a failed request counts as no answer", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await reads[0].fail();
  assert.equal(live().problem, "down");
  await pass(15_000);
  assert.equal(reads.length, 2);
});

test("a refusal keeps its code", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await reads[0].answer({ status: "refused", code: 403 });
  assert.deepEqual(live().problem, { refused: 403 });
});

test("reading everything again does not wait for the next turn and rests for 30 s", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await reads[0].answer(ok());
  const result = poller.refresh();
  assert.deepEqual(reads.map((r) => r.refresh), [false, true]);
  assert.equal(live().refreshing, true);
  assert.equal(live().refreshableAt, START + 30_000);

  await pass(7_000);
  await reads[1].answer(ok("done"));
  assert.equal(await result, "done");
  assert.equal(live().refreshing, false);
  assert.equal(await poller.refresh(), null);
  assert.equal(reads.length, 2);

  await pass(15_000);
  assert.equal(reads[2].refresh, false);
  await reads[2].answer(ok());
  await pass(8_000);
  void poller.refresh();
  assert.equal(reads[3].refresh, true);
});

test("asked during a read, it follows right after", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  const result = poller.refresh();
  assert.equal(live().refreshing, true);
  await reads[0].answer(ok());
  assert.equal(live().refreshing, true);
  assert.equal(reads[1].refresh, true);
  await reads[1].answer(ok("failed"));
  assert.equal(await result, "failed");
});

test("no answer to it is a failure", async () => {
  const { poller, reads, live } = setup();
  poller.start();
  await reads[0].answer(ok());
  const result = poller.refresh();
  await reads[1].answer({ status: "down" });
  assert.equal(await result, "failed");
  assert.equal(live().refreshing, false);
});

test("closing during it says nothing afterwards", async () => {
  const { poller, reads } = setup();
  poller.start();
  await reads[0].answer(ok());
  const result = poller.refresh();
  poller.stop();
  assert.equal(await result, null);
});

test("opening again shows the last board first, with its own time", async () => {
  const first = setup();
  first.poller.start();
  await first.reads[0].answer(ok());
  await first.poller.stop();
  await pass(60_000);

  const second = setup(first.live());
  second.poller.start();
  assert.equal(second.live().board, first.live().board);
  assert.equal(second.live().readAt, START);
  assert.equal(second.reads.length, 1);
});

test("a board kept from a refresh that was cut off is not refreshing any more", async () => {
  const first = setup();
  first.poller.start();
  await first.reads[0].answer(ok());
  void first.poller.refresh();
  first.poller.stop();
  const second = setup(first.live());
  second.poller.start();
  assert.equal(second.live().refreshing, false);
  await second.reads[0].answer(ok());
  assert.equal(second.live().reading, false);
});

test("opened while hidden it reads nothing until it is seen", async () => {
  const { poller, reads } = setup();
  poller.setVisible(false);
  poller.start();
  await pass(600_000);
  assert.equal(reads.length, 0);
  poller.setVisible(true);
  assert.equal(reads.length, 1);
});

test("what draws the dialog hears when it is hidden, and one opened again starts as seen", async () => {
  const first = setup();
  first.poller.start();
  await first.reads[0].answer(ok());
  assert.equal(first.live().visible, true);
  first.poller.setVisible(false);
  assert.equal(first.live().visible, false);
  first.poller.stop();
  const second = setup(first.live());
  second.poller.start();
  assert.equal(second.live().visible, true);
});

test("without a board the first read is the quick one, and the whole one follows at once", async () => {
  const { poller, reads, live } = setup(null);
  poller.start();
  assert.equal(live().board, null);
  await reads[0].answer({ status: "ok", board: board(null, true) });
  assert.equal(live().board?.quick, true);
  // Kept values can be of any age.
  assert.equal(live().readAt, null);
  assert.deepEqual(reads.map((r) => r.quick), [true, false]);
  assert.equal(live().reading, true);
  await reads[1].answer(ok());
  assert.deepEqual([live().board?.quick, live().readAt], [false, START]);
  await pass(14_999);
  assert.equal(reads.length, 2);
  await pass(1);
  assert.deepEqual(reads.map((r) => r.quick), [true, false, false]);
});

test("with a board to show, no read is a quick one", async () => {
  const { poller, reads } = setup();
  poller.start();
  await reads[0].answer(ok());
  await pass(15_000);
  assert.deepEqual(reads.map((r) => r.quick), [false, false]);
});

test("a quick read that fails is followed at once by a whole one, then by the pause", async () => {
  const { poller, reads, live } = setup(null);
  poller.start();
  await reads[0].answer({ status: "down" });
  assert.deepEqual(reads.map((r) => r.quick), [true, false]);
  await reads[1].answer({ status: "down" });
  assert.equal(live().problem, "down");
  assert.equal(reads.length, 2);
});

test("reading everything again, asked during the quick read, takes the place of the whole one", async () => {
  const { poller, reads } = setup(null);
  poller.start();
  void poller.refresh();
  await reads[0].answer({ status: "ok", board: board(null, true) });
  assert.deepEqual(reads.map((r) => [r.refresh, r.quick]), [[false, true], [true, false]]);
});

test("hidden during the quick read, the whole one waits until it is seen", async () => {
  const { poller, reads } = setup(null);
  poller.start();
  poller.setVisible(false);
  await reads[0].answer({ status: "ok", board: board(null, true) });
  await pass(600_000);
  assert.equal(reads.length, 1);
  poller.setVisible(true);
  assert.equal(reads[1].quick, false);
});

test("a chat never opened starts with the accounts another chat read last, and with their time", () => {
  const chat = { account: "claude/1", model: "m", elsewhere: null };
  const at = (readAt: number | null, more: Partial<Board> = {}): Live => ({ ...before(), readAt, board: { ...board(), chat, ...more } });
  const lasts = new Map([["a", at(1_000)], ["b", at(3_000, { off: ["newest"] })], ["c", at(2_000)], ["d", at(null, { quick: true })], ["e", { ...before(), board: null, readAt: null }]]);
  const start = lastFor("new", lasts);
  assert.deepEqual([start?.readAt, start?.board?.off, start?.board?.chat, start?.board?.quick], [3_000, ["newest"], null, true]);
  // Its own board knows the chat's account, so it goes first, unless it is a borrowed or a quick one.
  assert.equal(lastFor("a", lasts), lasts.get("a"));
  assert.equal(lastFor("d", lasts)?.readAt, 3_000);
  assert.equal(lastFor("e", lasts)?.readAt, 3_000);
  assert.equal(lastFor("new", new Map()), undefined);
  const quick = at(null, { quick: true });
  assert.equal(lastFor("d", new Map([["d", quick]])), quick);
});
