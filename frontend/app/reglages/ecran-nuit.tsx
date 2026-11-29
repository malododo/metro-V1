// Réglages de l'écran › Aspect de l'écran › Nuit (V11, maquettes des réglages) : le fond noir la nuit (du coucher au
// lever du soleil, heures de ce soir en valeur) et le capteur de lumière.
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { ScreenLookPreview } from "@/src/components/ScreenLookPreview";
import { SwitchRow } from "@/src/components/SettingsKit";
import { useMetro } from "@/src/useMetro";

export default function ScreenNight() {
  const m = useMetro();
  const d = m.device;
  const sun = m.v?.sun;
  const on = d?.auto_dark === "sun";
  return (
    <SubPage title="Nuit" back="Aspect" testID="settings-screen-night">
      <ScreenLookPreview />
      <Group>
        <SwitchRow icon="sunset" tint={TINT.indigo} label="Fond noir la nuit" value={on} onChange={(x) => m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" })} testID="auto-dark" />
        {on && sun ? <Row testID="dark-tonight" icon="moon" tint={TINT.gray} label="Ce soir" value={`${sun.set} → ${sun.rise}`} chevron={false} /> : null}
        <SwitchRow icon="lightbulb" tint={TINT.yellow} label="Capteur de lumière" value={!!d?.light_sensor} onChange={(x) => m.patchDevice({ light_sensor: x }, { light_sensor: x })} testID="light-sensor" />
      </Group>
    </SubPage>
  );
}
