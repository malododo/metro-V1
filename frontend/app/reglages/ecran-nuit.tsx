// Réglages de l'écran › Aspect de l'écran › Nuit (V11, maquettes des réglages) : le fond noir la nuit (du coucher au
// lever du soleil, heures de ce soir en valeur) et le capteur de lumière.
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { LitPreview, useLit } from "@/src/components/LitPreview";
import { t } from "@/src/i18n";
import { SwitchRow } from "@/src/components/SettingsKit";
import { useMetro } from "@/src/useMetro";

export default function ScreenNight() {
  const m = useMetro();
  const d = m.device;
  const sun = m.v?.sun;
  const on = d?.auto_dark === "sun";
  const { lit, light } = useLit();
  return (
    <SubPage title="Nuit" back="Aspect" testID="settings-screen-night">
      <LitPreview lit={lit} />
      <Group>
        <SwitchRow icon="sunset" tint={TINT.indigo} label="Fond noir la nuit" value={on} onChange={(x) => (m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" }), light(x ? t("Fond noir, du coucher au lever du soleil") : t("Fond blanc toute la nuit"), 0.5))} testID="auto-dark" />
        {on && sun ? <Row testID="dark-tonight" icon="moon" tint={TINT.gray} label="Ce soir" value={`${sun.set} → ${sun.rise}`} chevron={false} /> : null}
        <SwitchRow icon="lightbulb" tint={TINT.yellow} label="Capteur de lumière" value={!!d?.light_sensor} onChange={(x) => (m.patchDevice({ light_sensor: x }, { light_sensor: x }), light(x ? t("L’écran suit la lumière de la pièce") : t("L’écran ne suit plus la lumière"), 0.5))} testID="light-sensor" />
      </Group>
    </SubPage>
  );
}
