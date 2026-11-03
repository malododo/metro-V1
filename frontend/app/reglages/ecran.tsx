// Accueil › Écran (Affichage) : police et coins de l'écran, fond noir la nuit, bande du jour, fréquence et netteté de l'encre,
// batterie. Chaque choix multiple s'ouvre en petit menu, comme dans les Réglages d'iPhone.
import { useRouter } from "expo-router";
import { View } from "react-native";

import { CleanMinutes, RefreshMinutes, ScreenCorners, ScreenFont } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

const SCREEN_FONTS: MenuOption<ScreenFont>[] = [
  { value: "helvetica", label: "Helvetica", sub: "La signalétique, nette et neutre" },
  { value: "moderne", label: "Moderne", sub: "Géométrique et aérée" },
  { value: "classique", label: "Classique", sub: "À empattements, pour une chambre" },
  { value: "machine", label: "Tableau", sub: "Chasse fixe, comme les afficheurs" },
  { value: "lucida", label: "Lucida", sub: "Très lisible de loin" },
];
const CORNERS: MenuOption<ScreenCorners>[] = [
  { value: "none", label: "Droits", sub: "L’écran tel quel" },
  { value: "soft", label: "Arrondis", sub: "Environ 5 mm, comme un téléphone" },
  { value: "round", label: "Très arrondis", sub: "Environ 9 mm" },
];
const REFRESH: MenuOption<RefreshMinutes>[] = [
  { value: 1, label: "Chaque minute", sub: "Le plus précis" },
  { value: 2, label: "Toutes les 2 min", sub: "Batterie : environ deux fois plus" },
  { value: 5, label: "Toutes les 5 min", sub: "Pour un écran loin de la porte" },
];
const CLEAN: MenuOption<CleanMinutes>[] = [
  { value: 15, label: "Chaque quart d’heure", sub: "Toujours net, un clignotement de plus" },
  { value: 60, label: "Chaque heure", sub: "Le bon équilibre" },
  { value: 240, label: "Toutes les 4 h", sub: "Le plus discret" },
];
const BATTERY_SHAPE = { barres: "Barres", jauge: "Jauge", chiffres: "Chiffres", anneau: "Anneau" } as const;

export default function ScreenSettings() {
  const m = useMetro();
  const router = useRouter();
  const d = m.device;
  const sun = m.v?.sun;
  const bdays = d?.birthdays?.length ?? 0;
  const batteryValue = d?.battery_display === "never" ? "Masquée" : BATTERY_SHAPE[d?.battery_style ?? "barres"];
  return (
    <SubPage title="Affichage" testID="settings-screen-look">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      <Group title="Écran" footer="La police vaut pour tous les textes de l’écran ; les grands chiffres gardent leur dessin. Les coins sont dessinés en noir : l’écran paraît arrondi dans son cadre.">
        <MenuRow testID="screen-font" icon="type" tint={TINT.gray} label="Police" value={d?.screen_font ?? "helvetica"} options={SCREEN_FONTS} onChange={(f) => m.patchDevice({ screen_font: f }, { screen_font: f })} />
        <MenuRow testID="screen-corners" icon="square-dashed" tint={TINT.blue} label="Coins" value={d?.screen_corners ?? "soft"} options={CORNERS} onChange={(c) => m.patchDevice({ screen_corners: c }, { screen_corners: c })} />
        <Row testID="row-battery" icon="battery-medium" tint={TINT.green} label="Batterie" value={batteryValue} onPress={() => router.push("/reglages/batterie")} />
      </Group>

      <Group title="La nuit" footer={sun ? `Ce soir : fond noir de ${sun.set} à ${sun.rise}, d’après le soleil chez vous. Plus doux dans une chambre.` : "Plus doux dans une chambre."}>
        <ToggleRow
          icon="sunset"
          tint={TINT.indigo}
          label="Fond noir la nuit"
          sub="Du coucher au lever du soleil"
          value={d?.auto_dark === "sun"}
          onChange={(x) => m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" })}
          testID="auto-dark"
        />
      </Group>

      <Group title="Bande du jour" footer="Un mot discret en bas de l’écran : un anniversaire, votre prochain rendez-vous, sinon une fête du jour ou une pensée.">
        <Row testID="band-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={bdays ? { wake: "Au réveil", day: "Toute la journée", never: "Jamais" }[d?.birthday_display ?? "wake"] : "Aucun"} onPress={() => router.push("/reglages/anniversaires")} />
        <Row testID="band-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" value={d?.agenda_on_screen === false ? "Non" : "Oui"} onPress={() => router.push("/reglages/agenda")} />
        <Row testID="band-quote" icon="quote" tint={TINT.orange} label="Pensée du jour" value={d?.quote_of_day === false ? "Non" : "Oui"} onPress={() => router.push("/reglages/message")} />
      </Group>

      <Group title="Encre" footer="L’horloge change chaque minute. Un écran e-ink garde de légères traces : l’objet le redessine entièrement (un bref clignotement) pour les effacer. Batterie faible : il espace tout seul ses mises à jour.">
        <MenuRow testID="refresh-menu" icon="refresh-cw" tint={TINT.teal} label="Départs" value={d?.refresh_minutes ?? 1} options={REFRESH} onChange={(r) => m.patchDevice({ refresh_minutes: r }, { refresh_minutes: r })} />
        <MenuRow testID="clean-menu" icon="sparkles" tint={TINT.purple} label="Netteté" value={d?.clean_minutes ?? 60} options={CLEAN} onChange={(c) => m.patchDevice({ clean_minutes: c }, { clean_minutes: c })} />
      </Group>
    </SubPage>
  );
}
