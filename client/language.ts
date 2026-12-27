import { useSettings } from "@getpaseo/plugin/client";
import { viewSettings, type ViewSettings } from "../shared/contracts.ts";
import { pickLanguage, type Language } from "../shared/text.ts";

const DEFAULTS: ViewSettings = { view: "overview", language: "auto" };

/** The device's own; React Native has no `navigator.language`, and not every client a full `Intl`. */
export function deviceLanguage(): string | undefined {
  try {
    const { navigator } = globalThis as { navigator?: { language?: string } };
    return navigator?.language ?? Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** This device's settings, their defaults until they are read or when they cannot be. */
export function useView(): { ready: boolean; values: ViewSettings; language: Language; save(part: Partial<ViewSettings>): void } {
  const settings = useSettings(viewSettings);
  const values = settings.status === "ready" ? settings.values : DEFAULTS;
  return {
    ready: settings.status !== "loading",
    values,
    language: pickLanguage(values.language, deviceLanguage()),
    save(part) {
      // Never throws. A choice that could not be kept still holds while the dialog is open.
      if (settings.status === "ready" || settings.status === "invalid") void settings.save({ ...values, ...part }, settings.revision);
    },
  };
}
