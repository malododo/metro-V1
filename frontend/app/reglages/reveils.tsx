// Réglages › Réveils et son (V11, maquette « Réveil : l'état confirmé par l'objet ») : les réveils (une carte chacun,
// avec ce que l'objet a confirmé), le Diagnostic, puis le Son en deux lignes : Sonnerie (sa page : sonnerie, volume,
// votre son, clic, carillon) et Écouter sur l'objet.
import { useState } from "react";

import { DEFAULT_SOUND, Sound } from "@/src/api";
import { Group, Row, Section, SubPage, TINT } from "@/src/components/IosList";
import { RINGTONES } from "@/src/sections/son";
import AlarmsPart, { alarmAdd } from "@/src/sections/reveils";
import { GlassButton } from "@/src/components/GlassButton";
import { t } from "@/src/i18n";
import { useTheme } from "@/src/theme";
import { useRouter } from "expo-router";
import { useMetro } from "@/src/useMetro";

export default function AlarmsAndSound() {
  const m = useMetro();
  const router = useRouter();
  const { colors } = useTheme();
  const snd: Sound = { ...DEFAULT_SOUND, ...(m.device?.sound ?? {}) };
  const tone = snd.ringtone === "fichier" ? m.device?.sound_file?.name : RINGTONES.find((x) => x.value === snd.ringtone)?.label;
  const [sent, setSent] = useState(false);
  const test = () => {
    m.patchDevice({}, { sound_test: true });
    setSent(true);
    setTimeout(() => setSent(false), 60000);
  };
  return (
    <SubPage
      title="Réveils et son"
      testID="settings-alarms-sound"
      // V14 (maquette B4) : « Ajouter » devient le « + » en haut à droite
      right={<GlassButton testID="alarm-add" icon="plus" size={24} tint={colors.brandPrimary} label={t("Ajouter un réveil")} onPress={() => alarmAdd.fn?.()} />}
    >
      <Section title="Réveils">
        <AlarmsPart />
      </Section>
      <Group title="Son">
        <Row testID="sound-ringtone-page" icon="bell" tint={TINT.red} label="Sonnerie" value={tone ?? "Bips"} onPress={() => router.push("/reglages/son" as any)} />
        <Row testID="sound-test" icon="volume-2" tint={TINT.blue} label="Écouter sur l’objet" value={sent ? "Envoyé" : undefined} onPress={sent ? undefined : test} />
      </Group>
    </SubPage>
  );
}
