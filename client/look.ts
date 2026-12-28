import type { PluginHostProps } from "@getpaseo/plugin/client";
import { createContext, useContext } from "react";
import type { Account, Tone } from "../shared/contracts.ts";
import type { Describer } from "../shared/describe.ts";
import type { Formatter } from "../shared/format.ts";
import { isFree } from "../shared/state.ts";
import type { Language, Texts } from "../shared/text.ts";
import { faint } from "./tint.ts";

export type Colors = PluginHostProps["theme"]["colors"];

/** What every part of the dialog needs to draw itself. */
export type Look = {
  c: Colors;
  compact: boolean;
  language: Language;
  t: Texts;
  f: Formatter;
  say: Describer;
  now: number;
  /** The account whose details are open, and how to open or close them. */
  open: string | null;
  toggle(id: string): void;
};

export const LookContext = createContext<Look | null>(null);

export function useLook(): Look {
  const look = useContext(LookContext);
  if (!look) throw new Error("drawn outside the dialog");
  return look;
}

export const toneColor = (c: Colors, tone: Tone): string =>
  tone === "ok" ? c.statusSuccess : tone === "warn" ? c.statusWarning : c.statusDanger;

export function stateColor(c: Colors, a: Account): string {
  // A nearly full account is still a free one; its bar is what warns.
  if (isFree(a)) return c.statusSuccess;
  if (a.state === "unusable") return c.statusDanger;
  if (a.state === "blocked" && a.blockedBy !== null) return toneColor(c, a.windows[a.blockedBy].tone);
  return c.foregroundMuted;
}

/** The empty part of a bar. */
export const track = (c: Colors): string => faint(c.foreground, 0.08) ?? c.surface2;
