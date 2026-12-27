import { SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { texts } from "../shared/text.ts";
import { useView } from "./language.ts";

export function Settings() {
  const { values, language, save } = useView();
  const t = texts[language];
  return (
    <SettingsSection title={t.title}>
      <SettingsCard>
        <SettingsSelect
          label={t.settings}
          hint={t.settingsHint}
          value={values.language}
          options={[
            { value: "auto", label: t.automatic },
            { value: "en", label: "English" },
            { value: "de", label: "Deutsch" },
          ]}
          onValueChange={(choice) => save({ language: choice })}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
