// Réglages › Transport › Informations (V11 suite, point 1, maquette « Transport › Informations ») : ce que l'écran
// ajoute sous les minutes. Avant sur la page Transport ; désormais dans sa sous-page, la page Transport n'en montre
// que le compte (« 4 sur 4 »).
// V12.1 (point 5) : l'aperçu de l'écran en haut ; toucher un interrupteur allume en orange ce qu'il change.
import { Group, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { LitPreview, useLit } from "@/src/components/LitPreview";
import { t } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

export default function InformationsPage() {
  const m = useMetro();
  const p = m.profile;
  const t0 = p?.toggles;
  const { lit, light } = useLit();
  return (
    <SubPage title="Informations" back="Transport" testID="settings-informations">
      <LitPreview lit={lit} transport />
      <Group>
        <ToggleRow icon="footprints" tint={TINT.purple} label="Temps de marche" value={!!t0?.walking} onChange={(x) => (m.setToggle("walking", x), light(x ? t("« Partir dans 5 min »") : t("« Partir dans… » disparaît"), 0.5))} testID="toggle-walking" />
        <ToggleRow icon="list-ordered" tint={TINT.blue} label="Passages suivants" value={!!t0?.departures} onChange={(x) => (m.setToggle("departures", x), light(x ? t("« Puis 20:15 · 20:22 »") : t("La ligne « Puis… » disparaît"), 0.6))} testID="toggle-departures" />
        <ToggleRow icon="radio" tint={TINT.green} label="Direct ou prévu" value={t0?.live !== false} onChange={(x) => (m.setToggle("live", x), light(x ? t("Le signe du direct, à côté des minutes") : t("Le signe du direct disparaît"), 0.36))} testID="toggle-live" />
        <ToggleRow icon="cloud-rain" tint={TINT.teal} label="Pluie annoncée" value={p?.rain_alert ?? true} onChange={(x) => (m.patchProfile({ rain_alert: x }), light(x ? t("« Pluie vers 23h », en bas") : t("La pluie annoncée disparaît"), 0.86))} testID="toggle-rain" />
      </Group>
    </SubPage>
  );
}
