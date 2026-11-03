// Réglages › Affichage : la forme de l'écran, le fond noir la nuit, la bande du jour, la fréquence et l'entretien de l'encre.
import { useRouter } from "expo-router";
import { View } from "react-native";

import { BatteryDisplay, CleanMinutes, RefreshMinutes, ScreenCorners } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { CheckRow, Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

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
const CLEAN: { v: CleanMinutes; label: string; sub: string }[] = [
  { v: 15, label: "Tous les quarts d’heure", sub: "Encre toujours nette, un clignotement de plus" },
  { v: 60, label: "Toutes les heures", sub: "Le bon équilibre" },
  { v: 240, label: "Toutes les 4 heures", sub: "Le plus discret" },
];
const BATTERY: { v: BatteryDisplay; label: string }[] = [
  { v: "always", label: "Toujours" },
  { v: "low", label: "Seulement si faible" },
  { v: "never", label: "Jamais" },
];

export default function ScreenSettings() {
  const m = useMetro();
  const router = useRouter();
  const d = m.device;
  const sun = m.v?.sun;
  const bdays = d?.birthdays?.length ?? 0;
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

      <Group
        title="La nuit"
        footer={sun ? `Ce soir : fond noir de ${sun.set} à ${sun.rise}, d’après le soleil chez vous. Plus doux dans une chambre.` : "Plus doux dans une chambre."}
      >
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

      <Group title="Bande du jour" footer="Un mot discret sur le trait de l’écran : un anniversaire au réveil, sinon votre prochain rendez-vous.">
        <Row testID="band-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={bdays ? { wake: "Au réveil", day: "Toute la journée", never: "Jamais" }[d?.birthday_display ?? "wake"] : "Aucun"} onPress={() => router.push("/reglages/anniversaires")} />
        <Row testID="band-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" value={d?.agenda_on_screen === false ? "Non" : "Oui"} onPress={() => router.push("/reglages/agenda")} />
      </Group>

      <Group title="Mise à jour des transports" footer="L’horloge, elle, change chaque minute. Batterie faible : l’objet espace tout seul ses mises à jour.">
        {REFRESH.map((r) => (
          <CheckRow key={r.v} testID={`refresh-${r.v}`} label={r.label} sub={r.sub} selected={refresh === r.v} onPress={() => m.patchDevice({ refresh_minutes: r.v }, { refresh_minutes: r.v })} />
        ))}
      </Group>

      <Group title="Netteté de l’encre" footer="Un écran e-ink garde de légères traces. L’objet le redessine entièrement (un bref clignotement) pour les effacer.">
        {CLEAN.map((c) => (
          <CheckRow key={c.v} testID={`clean-${c.v}`} label={c.label} sub={c.sub} selected={(d?.clean_minutes ?? 60) === c.v} onPress={() => m.patchDevice({ clean_minutes: c.v }, { clean_minutes: c.v })} />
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
