import type { Board, ReadResult } from "../shared/contracts.ts";

const PAUSE = 15_000;
// magpie reads its accounts at the vendors at most this often.
const REST = 30_000;
// The daemon ends a plugin's request after 30 s; a phone that slept through the answer never hears of it.
const GIVE_UP = 40_000;

export type Live = {
  board: Board | null;
  /** When `board` arrived, by this device's clock. */
  readAt: number | null;
  problem: null | "down" | { refused: number };
  /** Whether the app is in front. While it is not, nothing may run that the dialog started. */
  visible: boolean;
  reading: boolean;
  refreshing: boolean;
  refreshableAt: number;
};

/** null: resting, or the dialog closed in between; there is nothing to tell. */
type Refreshed = "done" | "failed" | null;

type Options = {
  read(refresh: boolean): Promise<ReadResult>;
  onChange(live: Live): void;
  last?: Live;
};

export type Poller = ReturnType<typeof createPoller>;

const NOTHING: Live = { board: null, readAt: null, problem: null, visible: true, reading: false, refreshing: false, refreshableAt: 0 };

/**
 * Reads the board while it is started and visible: at once, then 15 s after each answer, never two at a time.
 * Stopped or hidden, it has no timer and sends nothing.
 */
export function createPoller({ read, onChange, last }: Options) {
  let live: Live = { ...NOTHING, ...last, visible: true, reading: false, refreshing: false };
  let started = false;
  // Counts up whenever the answer on its way is no longer wanted.
  let turn = 0;
  let next: ReturnType<typeof setTimeout> | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let tellRefresh: ((result: Refreshed) => void) | null = null;

  const set = (part: Partial<Live>) => {
    live = { ...live, ...part };
    onChange(live);
  };

  const answerOf = (refresh: boolean) =>
    new Promise<ReadResult>((resolve) => {
      limit = setTimeout(() => resolve({ status: "down" }), GIVE_UP);
      read(refresh)
        .catch((): ReadResult => ({ status: "down" }))
        .then(resolve);
    });

  const tick = async () => {
    clearTimeout(next);
    const mine = ++turn;
    const tell = tellRefresh;
    set({ reading: true });
    const result = await answerOf(tell !== null);
    if (mine !== turn) return;
    clearTimeout(limit);

    if (tell) tellRefresh = null;
    const rest = { reading: false, refreshing: tellRefresh !== null };
    if (result.status === "ok") set({ ...rest, board: result.board, readAt: Date.now(), problem: null });
    else set({ ...rest, problem: result.status === "down" ? "down" : { refused: result.code } });
    tell?.(result.status === "ok" && result.board.refresh === "done" ? "done" : "failed");

    if (!live.visible) return;
    if (tellRefresh) void tick();
    else next = setTimeout(() => void tick(), PAUSE);
  };

  return {
    start() {
      started = true;
      if (live.visible) void tick();
    },
    stop() {
      started = false;
      turn++;
      clearTimeout(next);
      clearTimeout(limit);
      tellRefresh?.(null);
      tellRefresh = null;
    },
    setVisible(value: boolean) {
      if (value === live.visible) return;
      clearTimeout(next);
      set({ visible: value });
      if (value && started && !live.reading) void tick();
    },
    /** Asks magpie to read every account at the vendors again. */
    refresh(): Promise<Refreshed> {
      if (!started || Date.now() < live.refreshableAt) return Promise.resolve(null);
      return new Promise((resolve) => {
        tellRefresh = resolve;
        set({ refreshing: true, refreshableAt: Date.now() + REST });
        if (!live.reading) void tick();
      });
    },
  };
}
