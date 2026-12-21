// Page de référence des composants (10.0, harmonisation) : tous les morceaux communs de l'appli, en clair puis en
// sombre, pour vérifier l'harmonie d'un coup d'œil — l'en-tête de page (titre, phrase, action), les listes, les tuiles
// de la page Téléphone, les boutons, les pastilles de ligne. Seulement dans l'appli de développement (lien dans
// À propos quand __DEV__) ; ses textes ne sont pas traduits.
import React, { useState } from "react";
import { View } from "react-native";

import { CheckRow, Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { PhoneCard } from "@/src/components/PhoneShortcuts";
import { TrainCars } from "@/src/components/ShakeTrain";
import { Text } from "@/src/components/TText";
import { LineBadge, PrimaryButton, Segmented } from "@/src/components/ui";
import { internalOnly } from "@/src/internal";
import { ColorScheme, fonts, ForceScheme, makeStyles, radii } from "@/src/theme";

const LINES = [
  { id: "m12", code: "12", color: "#007852", text_color: "#FFFFFF", mode: "metro" as const },
  { id: "rera", code: "A", color: "#E3051C", text_color: "#FFFFFF", mode: "rer" as const },
  { id: "t2", code: "T2", color: "#CF009E", text_color: "#FFFFFF", mode: "tram" as const },
  { id: "b40", code: "40", color: "#8C5E24", text_color: "#FFFFFF", mode: "bus" as const },
];

function Sample() {
  const s = useStyles();
  const g = useGrouped();
  const [on, setOn] = useState(true);
  const [pick, setPick] = useState("a");
  const [seg, setSeg] = useState<"week" | "sat" | "sun">("week");
  return (
    <View style={[s.panel, { backgroundColor: g.page }]}>
      <Group title="Liste" footer="Le pied de groupe : une phrase qui explique, en petit.">
        <Row icon="alarm-clock" tint={TINT.red} label="Réveils" value="7:10" onPress={() => undefined} />
        <Row icon="map" tint={TINT.green} label="Carte" sub="Une ligne avec un sous-titre, qui peut tenir sur deux lignes sans être coupée" onPress={() => undefined} />
        <Row icon="refresh-cw" tint={TINT.gray} label="Dernière mise à jour du préchargement" value="cette nuit, 3:12" chevron={false} />
        <ToggleRow icon="sunset" tint={TINT.indigo} label="Fond noir la nuit" value={on} onChange={setOn} testID="ref-toggle" />
        <MenuRow icon="sun-moon" tint={TINT.indigo} label="Thème" value={pick} options={[{ value: "a", label: "Automatique" }, { value: "b", label: "Clair" }]} onChange={setPick} testID="ref-menu" />
        <Row icon="bell" tint={TINT.red} label="Avec une pastille" badge={2} onPress={() => undefined} />
        <Row icon="trash-2" tint={TINT.red} label="Action destructrice" danger chevron={false} onPress={() => undefined} />
      </Group>
      <Group title="Choix">
        <CheckRow label="Choisi" selected onPress={() => undefined} />
        <CheckRow label="Pas choisi" sub="Avec une précision" selected={false} onPress={() => undefined} />
      </Group>
      <Text style={s.head}>Tuiles</Text>
      <View style={s.tiles}>
        <PhoneCard testID="ref-tile" icon="table-2" tint={TINT.teal} title="Horaires" />
        <PhoneCard testID="ref-tile-on" icon="bell-ring" tint={TINT.orange} title="Me prévenir" on />
      </View>
      <Text style={s.head}>Boutons et pastilles</Text>
      <View style={{ gap: 12 }}>
        <Segmented testID="ref-seg" value={seg} onChange={setSeg} options={[{ value: "week", label: "Semaine" }, { value: "sat", label: "Samedi" }, { value: "sun", label: "Dimanche" }]} />
        <PrimaryButton testID="ref-primary" label="Bouton principal" onPress={() => undefined} />
        <View style={s.badges}>
          {LINES.map((l) => (
            <LineBadge key={l.id} line={l as any} />
          ))}
        </View>
      </View>
      <Text style={s.head}>La rame qu’on secoue</Text>
      <View style={{ gap: 10 }}>
        {LINES.slice(0, 2).map((l) => (
          <TrainCars key={l.id} line={l as any} />
        ))}
      </View>
    </View>
  );
}

export default internalOnly(Reference);

function Reference() {
  const s = useStyles();
  return (
    <SubPage title="Composants" back="À propos" testID="reference" lead="Les morceaux communs de l’appli, en clair puis en sombre." action={{ label: "L’action principale", icon: "play", onPress: () => undefined }}>
      {(["light", "dark"] as ColorScheme[]).map((k) => (
        <View key={k} style={{ marginTop: 24 }}>
          <Text style={s.mode}>{k === "light" ? "Clair" : "Sombre"}</Text>
          <ForceScheme value={k}>
            <Sample />
          </ForceScheme>
        </View>
      ))}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  mode: { paddingHorizontal: 4, marginBottom: 8, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface },
  panel: { borderRadius: radii.card, padding: 12, paddingTop: 0, paddingBottom: 18 },
  head: { marginTop: 26, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.medium, fontSize: 13.5, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  tiles: { flexDirection: "row", gap: 10 },
  badges: { flexDirection: "row", gap: 8, paddingHorizontal: 4 },
}));
