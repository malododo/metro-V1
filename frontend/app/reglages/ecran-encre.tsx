// Réglages de l'écran › Aspect de l'écran › Encre (V11, maquettes des réglages) : à quelle fréquence l'objet redessine
// les départs, et à quelle fréquence il efface les traces de l'encre (netteté).
import { CleanMinutes, RefreshMinutes } from "@/src/api";
import { Group, MenuOption, MenuRow, SubPage, TINT } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

const REFRESH: MenuOption<RefreshMinutes>[] = [
  { value: 1, label: "Chaque minute" },
  { value: 2, label: "Toutes les 2 min" },
  { value: 5, label: "Toutes les 5 min" },
];
const CLEAN: MenuOption<CleanMinutes>[] = [
  { value: 15, label: "Chaque quart d’heure" },
  { value: 60, label: "Chaque heure" },
  { value: 240, label: "Toutes les 4 h" },
];

export default function ScreenInk() {
  const m = useMetro();
  const d = m.device;
  return (
    <SubPage title="Encre" back="Aspect" testID="settings-screen-ink">
      <Group>
        <MenuRow testID="refresh-menu" icon="refresh-cw" tint={TINT.teal} label="Départs" value={d?.refresh_minutes ?? 1} options={REFRESH} onChange={(r) => m.patchDevice({ refresh_minutes: r }, { refresh_minutes: r })} />
        <MenuRow testID="clean-menu" icon="sparkles" tint={TINT.purple} label="Netteté" value={d?.clean_minutes ?? 60} options={CLEAN} onChange={(c) => m.patchDevice({ clean_minutes: c }, { clean_minutes: c })} />
      </Group>
    </SubPage>
  );
}
