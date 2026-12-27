import type { PluginClientContext } from "@getpaseo/plugin/client";
import { deviceLanguage } from "./client/language.ts";
import { QuotaPill } from "./client/pill.tsx";
import { Settings } from "./client/settings.tsx";
import { pickLanguage, texts } from "./shared/text.ts";

export default function contribute(client: PluginClientContext): () => void {
  // Registered once, so these follow the device and not the plugin's own setting.
  const t = texts[pickLanguage("auto", deviceLanguage())];
  const cleanups = [
    client.addComposerPillItem({ id: "quotas", title: t.title, Component: QuotaPill }),
    client.addSettingsScreen({ id: "settings", title: t.title, icon: "Gauge", Component: Settings }),
    client.addAction({ id: "open", context: "agent", title: t.open, icon: "Gauge" }),
    // Free among paseo's own combos on 0.22.4 (checked in its web bundle).
    client.addKeybinding({ action: "open", combo: "Mod+Shift+L" }),
  ];
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
