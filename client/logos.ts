import type { PluginSerializableIcon } from "@getpaseo/plugin";
import { LOGOS, PROVIDERS } from "./logo-data.ts";

const icons = new Map(Object.entries(PROVIDERS).map(([id, logo]) => [id, { svg: LOGOS[logo] }]));

/** A provider's logo by magpie's id for it, or a neutral icon. */
export function logoOf(provider: string): PluginSerializableIcon {
  // magpie counts a provider that is added again: "deepseek-2".
  return icons.get(provider) ?? icons.get(provider.replace(/-\d+$/, "")) ?? "Plug";
}
