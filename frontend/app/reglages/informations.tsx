// Réglages › Transport › Informations (V11 suite, point 1, maquette « Transport › Informations ») : ce que l'écran
// ajoute sous les minutes. Avant sur la page Transport ; désormais dans sa sous-page, la page Transport n'en montre
// que le compte (« 4 sur 4 »).
import { Group, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

export default function InformationsPage() {
  const m = useMetro();
  const p = m.profile;
  const t0 = p?.toggles;
  return (
    <SubPage title="Informations" back="Transport" testID="settings-informations">
      <Group>
        <ToggleRow icon="footprints" tint={TINT.purple} label="Temps de marche" value={!!t0?.walking} onChange={(x) => m.setToggle("walking", x)} testID="toggle-walking" />
        <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => m.setToggle("departures", x)} testID="toggle-departures" />
        <ToggleRow icon="radio" tint={TINT.green} label="Direct ou prévu" value={t0?.live !== false} onChange={(x) => m.setToggle("live", x)} testID="toggle-live" />
        <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" value={p?.rain_alert ?? true} onChange={(x) => m.patchProfile({ rain_alert: x })} testID="toggle-rain" />
      </Group>
    </SubPage>
  );
}
