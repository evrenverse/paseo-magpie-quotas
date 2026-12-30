import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const unit = z.enum(["hour", "day", "week", "month"]);

// A window's name, split so that each language can write it: the vendor's own word, a length of time, or both.
const label = z.union([
  z.object({ text: z.string(), unit: unit.optional(), n: z.number().optional() }),
  z.object({ unit, n: z.number() }),
]);

const quotaWindow = z.object({
  label,
  // Counts only part of the account: one model, one purpose.
  side: z.boolean(),
  // What a full one does to the account. "alone": stops it. "together": stops it once every other model or pool is full
  // as well, if nothing counts the whole account. "never": it goes on, on bought credits for example.
  stops: z.enum(["alone", "together", "never"]),
  hours: z.number().nullable(),
  used: z.number(),
  // "share": `used` is a reading. "idle": the window starts with the next request. "unread": it started again and
  // nothing has read it since. "text": only `text` says something.
  reading: z.enum(["share", "idle", "unread", "unlimited", "text"]),
  text: z.string().optional(),
  resetsAt: z.string().nullable(),
  tone: z.enum(["ok", "warn", "bad"]),
});

const reason = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("only"), folders: z.array(z.string()) }),
  z.object({ kind: z.literal("never"), folders: z.array(z.string()) }),
  z.object({ kind: z.literal("group"), group: z.string() }),
]);

const spent = z.object({ calls: z.number(), cost: z.number() });

const account = z.object({
  id: z.string(),
  name: z.string(),
  plan: z.string(),
  mine: z.boolean(),
  state: z.enum(["free", "tight", "blocked", "unusable", "unknown", "denied"]),
  windows: z.array(quotaWindow),
  // Indexes into `windows`: the one or two to draw, and the one that holds the account up.
  shown: z.array(z.number()),
  blockedBy: z.number().nullable(),
  forecast: z.object({ window: z.number(), at: z.string() }).nullable(),
  balance: z.string().nullable(),
  problem: z.object({ kind: z.enum(["signin", "unread"]), text: z.string() }).nullable(),
  readError: z.string().nullable(),
  denied: reason.nullable(),
  // A pause rule with conditions this plugin does not evaluate names the account.
  conditional: z.boolean(),
  // Titles of the agents at work; null when they could not be read.
  agents: z.array(z.string()).nullable(),
  today: spent.nullable(),
  lastUsedAt: z.string().nullable(),
  readAt: z.string().nullable(),
});

const part = z.enum(["accounts", "agents", "rules", "today"]);

const board = z.object({
  at: z.string(),
  // Providers and their accounts, both in the order they are shown.
  providers: z.array(z.object({ id: z.string(), name: z.string(), accounts: z.array(account) })),
  // `account` is null when the chat's account has no card here. `elsewhere` then names it, unless magpie has it no more.
  chat: z
    .object({
      account: z.string().nullable(),
      model: z.string(),
      elsewhere: z.object({ name: z.string(), on: z.boolean() }).nullable(),
    })
    .nullable(),
  off: z.array(z.string()),
  // Accounts whose provider tells magpie no quota, and how many agents are at work on each.
  unmetered: z.array(z.object({ name: z.string(), agents: z.number().nullable() })),
  unassigned: z.number().nullable(),
  today: spent.nullable(),
  missing: z.array(part),
  refresh: z.enum(["done", "failed"]).nullable(),
  // Only what magpie had at hand: today's use is left out, and `chat` can be null because nobody looked further yet.
  quick: z.boolean(),
});

const readResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), board }),
  z.object({ status: z.literal("down") }),
  z.object({ status: z.literal("refused"), code: z.number() }),
]);

export type Label = z.infer<typeof label>;
export type Window = z.infer<typeof quotaWindow>;
export type Tone = Window["tone"];
export type Reason = z.infer<typeof reason>;
export type Spent = z.infer<typeof spent>;
export type Account = z.infer<typeof account>;
export type State = Account["state"];
export type Part = z.infer<typeof part>;
export type Board = z.infer<typeof board>;
export type ReadResult = z.infer<typeof readResult>;

export const readRpc = defineRpc({
  name: "magpie-quotas.read",
  input: z.object({ agentId: z.string(), refresh: z.boolean(), quick: z.boolean() }),
  output: readResult,
});

export const viewSettings = defineSettings({
  id: "view",
  scope: "device",
  version: 1,
  schema: z.object({
    view: z.enum(["overview", "table", "timeline"]).default("overview"),
    language: z.enum(["auto", "en", "de"]).default("auto"),
  }),
});

export type ViewSettings = z.infer<typeof viewSettings.schema>;
