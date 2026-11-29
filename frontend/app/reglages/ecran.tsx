// Réglages de l'écran › Aspect de l'écran (V11, maquettes des réglages) : l'aperçu de l'objet puis six lignes ; chaque
// partie a sa sous-page (Texte, En bas de l'écran, Nuit, Veille, Encre), les coins se choisissent dans un menu. Le
// message se règle dans « Message et dessin » ; la séparation des cases dans Transport et dans Maison.
import { useRouter } from "expo-router";

import { fontLabel, ScreenCorners } from "@/src/api";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT } from "@/src/components/IosList";
import { ScreenLookPreview } from "@/src/components/ScreenLookPreview";
import { useMetro } from "@/src/useMetro";

const CORNERS: MenuOption<ScreenCorners>[] = [
  { value: "none", label: "Droits" },
  { value: "soft", label: "Arrondis" },
  { value: "round", label: "Très arrondis" },
];

export default function ScreenSettings() {
  const m = useMetro();
  const router = useRouter();
  const d = m.device;
  const paused = m.v?.pause_minutes_left != null;
  return (
    <SubPage title="Aspect de l’écran" testID="settings-screen-look">
      <ScreenLookPreview />

      <Group>
        <Row testID="screen-text-link" icon="type" tint={TINT.blue} label="Texte" value={fontLabel(d?.screen_font)} onPress={() => router.push("/reglages/police")} />
        <Row testID="screen-bar-link" icon="triangle-alert" tint={TINT.red} label="En bas de l’écran" onPress={() => router.push("/reglages/barre-info")} />
        <MenuRow testID="screen-corners" icon="square-dashed" tint={TINT.gray} label="Coins" value={d?.screen_corners ?? "soft"} options={CORNERS} onChange={(c) => m.patchDevice({ screen_corners: c }, { screen_corners: c })} />
      </Group>

      <Group>
        <Row testID="screen-night-link" icon="moon" tint={TINT.indigo} label="Nuit" value={d?.auto_dark === "sun" || d?.light_sensor ? "Fond noir" : "Non"} onPress={() => router.push("/reglages/ecran-nuit" as any)} />
        <Row testID="screen-sleep-link" icon="power" tint={TINT.green} label="Veille" value={paused ? "En pause" : m.profile?.toggles.screen ? "Allumé" : "Éteint"} onPress={() => router.push("/reglages/ecran-veille" as any)} />
        <Row testID="screen-ink-link" icon="refresh-cw" tint={TINT.teal} label="Encre" onPress={() => router.push("/reglages/ecran-encre" as any)} />
      </Group>
    </SubPage>
  );
}
