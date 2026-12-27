import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createPoller, type Live } from "../client/poller.ts";
import type { Board, ReadResult } from "../shared/contracts.ts";

const START = Date.parse("2030-01-07T12:00:00Z");

const board = (refresh: Board["refresh"] = null): Board => ({
  at: new Date().toISOString(),
  providers: [],
  chat: null,
  off: [],
  unmetered: [],
  unassigned: 0,
  today: null,
  missing: [],
  refresh,
});
const ok = (refresh: Board["refresh"] = null): ReadResult => ({ status: "ok", board: board(refresh) });

/** Lets the promises that hang on an answer run. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const pass = async (ms: number) => {
  mock.timers.tick(ms);
  await settle();
};

function setup(last?: Live) {
  const reads: { refresh: boolean; answer(r: ReadResult): Promise<void>; fail(): Promise<void> }[] = [];
  const seen: Live[] = [];
  const poller = createPoller({
    last,
    onChange: (live) => seen.push(live),
    read: (refresh) =>
      new Promise((resolve, reject) => {
        reads.push({
          refresh,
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
  assert.equal(live().board, null);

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
  await reads[0].answer(ok());
  assert.notEqual(live().board, null);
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
