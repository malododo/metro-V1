// Réglages de l'écran › Aspect de l'écran › En bas de l'écran (V11, maquettes des réglages) : la barre du bas de l'objet.
// D'abord une perturbation grave sur vos lignes, sinon le prochain rendez-vous dans l'heure (et le temps pour y aller).
import { InfoLead } from "@/src/api";
import { Group, MenuOption, MenuRow, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { LitPreview } from "@/src/components/LitPreview";
import { useMetro } from "@/src/useMetro";

const LEADS: MenuOption<InfoLead>[] = [
  { value: 10, label: "10 min" },
  { value: 15, label: "15 min" },
  { value: 20, label: "20 min" },
  { value: 30, label: "30 min" },
  { value: 45, label: "45 min" },
  { value: 60, label: "1 h" },
  { value: 0, label: "Ne pas l’indiquer" },
];

export default function InfoBarPage() {
  const m = useMetro();
  const d = m.device;
  return (
    <SubPage title="En bas de l’écran" back="Aspect" testID="settings-info-bar">
      {/* V12 (point 5) : l'aperçu de l'écran en haut, en direct, comme les autres petites pages (la barre du bas y est) */}
      <LitPreview transport />
      <Group>
        <ToggleRow testID="info-alerts" icon="triangle-alert" tint={TINT.red} label="Perturbations" value={d?.info_alerts ?? true} onChange={(v) => m.patchDevice({ info_alerts: v }, { info_alerts: v })} />
        <ToggleRow testID="agenda-on-screen" icon="calendar-days" tint={TINT.pink} label="Prochain rendez-vous" value={d?.agenda_on_screen ?? true} onChange={(x) => m.patchDevice({ agenda_on_screen: x }, { agenda_on_screen: x })} />
        <MenuRow testID="info-lead" icon="footprints" tint={TINT.purple} label="Temps pour y aller" value={(d?.info_lead ?? 20) as InfoLead} options={LEADS} onChange={(v) => m.patchDevice({ info_lead: v }, { info_lead: v })} />
      </Group>
    </SubPage>
  );
}
