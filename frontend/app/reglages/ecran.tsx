// Réglages › Affichage : la forme de l'écran, la fréquence de mise à jour et la batterie affichée.
import { BatteryDisplay, RefreshMinutes, ScreenCorners } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { CheckRow, Group, SubPage } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";
import { View } from "react-native";

const CORNERS: { v: ScreenCorners; label: string; sub: string }[] = [
  { v: "none", label: "Droits", sub: "L’écran tel quel" },
  { v: "soft", label: "Arrondis", sub: "Environ 5 mm, comme un téléphone" },
  { v: "round", label: "Très arrondis", sub: "Environ 9 mm" },
];
const REFRESH: { v: RefreshMinutes; label: string; sub: string }[] = [
  { v: 1, label: "Chaque minute", sub: "Le plus précis" },
  { v: 2, label: "Toutes les 2 minutes", sub: "La batterie tient environ deux fois plus" },
  { v: 5, label: "Toutes les 5 minutes", sub: "Pour un écran loin de la porte" },
];
const BATTERY: { v: BatteryDisplay; label: string }[] = [
  { v: "always", label: "Toujours" },
  { v: "low", label: "Seulement si faible" },
  { v: "never", label: "Jamais" },
];

export default function ScreenSettings() {
  const m = useMetro();
  const d = m.device;
  const corners = d?.screen_corners ?? "soft";
  const refresh = d?.refresh_minutes ?? 1;
  return (
    <SubPage title="Affichage" testID="settings-screen-look">
      <View style={{ marginTop: 16 }}>
        <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
      </View>

      <Group title="Coins de l’écran" footer="Les coins sont dessinés en noir sur l’écran de l’objet : il paraît arrondi dans son cadre.">
        {CORNERS.map((c) => (
          <CheckRow key={c.v} testID={`corners-${c.v}`} label={c.label} sub={c.sub} selected={corners === c.v} onPress={() => m.patchDevice({ screen_corners: c.v }, { screen_corners: c.v })} />
        ))}
      </Group>

      <Group title="Mise à jour des transports" footer="L’horloge, elle, change chaque minute. Batterie faible : l’objet espace tout seul ses mises à jour.">
        {REFRESH.map((r) => (
          <CheckRow key={r.v} testID={`refresh-${r.v}`} label={r.label} sub={r.sub} selected={refresh === r.v} onPress={() => m.patchDevice({ refresh_minutes: r.v }, { refresh_minutes: r.v })} />
        ))}
      </Group>

      <Group title="Batterie sur l’écran">
        {BATTERY.map((b) => (
          <CheckRow key={b.v} testID={`battery-${b.v}`} label={b.label} selected={(d?.battery_display ?? "always") === b.v} onPress={() => m.setBatteryDisplay(b.v)} />
        ))}
      </Group>
    </SubPage>
  );
}
