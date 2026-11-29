// Réglages de l'écran › Aspect de l'écran › En bas de l'écran (V11, maquettes des réglages) : la barre du bas de l'objet.
// D'abord une perturbation grave sur vos lignes, sinon le prochain rendez-vous dans l'heure (et le temps pour y aller).
import Lucide from "@react-native-vector-icons/lucide";
import { View } from "react-native";

import { InfoLead } from "@/src/api";
import { Group, MenuOption, MenuRow, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { inkFonts, makeStyles } from "@/src/theme";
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
  const s = useStyles();
  const d = m.device;
  // l'aperçu : ce que la barre montre en ce moment (une perturbation ou le prochain rendez-vous)
  const item = m.v?.info_bar?.items?.[0];
  return (
    <SubPage title="En bas de l’écran" back="Aspect" testID="settings-info-bar">
      {item ? (
        <View style={s.bar} testID="info-bar-preview">
          <Lucide name={item.kind === "alert" ? "triangle-alert" : "calendar-days"} size={18} color="#000000" />
          <Text style={s.barText} numberOfLines={1}>{item.kind === "alert" ? item.short || item.title : `${item.title} · ${item.time}`}</Text>
          {item.kind === "event" && item.leave ? <Text style={s.barText}>{`Partir à ${item.leave}`}</Text> : null}
        </View>
      ) : null}
      <Group>
        <ToggleRow testID="info-alerts" icon="triangle-alert" tint={TINT.red} label="Perturbations" value={d?.info_alerts ?? true} onChange={(v) => m.patchDevice({ info_alerts: v }, { info_alerts: v })} />
        <ToggleRow testID="agenda-on-screen" icon="calendar-days" tint={TINT.pink} label="Prochain rendez-vous" value={d?.agenda_on_screen ?? true} onChange={(x) => m.patchDevice({ agenda_on_screen: x }, { agenda_on_screen: x })} />
        <MenuRow testID="info-lead" icon="footprints" tint={TINT.purple} label="Temps pour y aller" value={(d?.info_lead ?? 20) as InfoLead} options={LEADS} onChange={(v) => m.patchDevice({ info_lead: v }, { info_lead: v })} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles(() => ({
  bar: { marginTop: 16, borderRadius: 14, borderWidth: 1.5, borderColor: "#111111", backgroundColor: "#FFFFFF", paddingHorizontal: 18, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  barText: { fontFamily: inkFonts.bold, fontSize: 15, color: "#000000", flexShrink: 1 },
}));
