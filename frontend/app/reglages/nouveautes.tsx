// Réglages › Nouveautés : ce qui change avec la dernière version, en grandes lignes (le détail est dans À propos).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Appear } from "@/src/components/Appear";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

const NEWS: { icon: string; tint: string; title: string; text: string; go?: string }[] = [
  { icon: "map", tint: TINT.green, title: "Une vraie carte", text: "Nette à tous les zooms, les noms partout, l’eau et les parcs en couleur.", go: "/carte?want=lines" },
  { icon: "search", tint: TINT.blue, title: "Les lieux trouvés du premier coup", text: "IGN et OpenStreetMap réunis, et bien classés.", go: "/itineraire" },
  { icon: "train-front", tint: TINT.teal, title: "Plus de 90 villes", text: "Perpignan, Limoges, Amiens, Le Havre, Bayonne, Ajaccio… 57 réseaux de plus.", go: "/departs" },
  { icon: "train-front-tunnel", tint: TINT.indigo, title: "Où se placer dans la rame", text: "La bonne voiture pour la correspondance ou la sortie, jusque sur l’objet.", go: "/itineraire" },
  { icon: "alarm-clock", tint: TINT.orange, title: "Le réveil du téléphone, fiable", text: "Le rappel du coucher ne gêne plus, et Xiaomi ne bloque plus.", go: "/reglages/reveils" },
  { icon: "tablet", tint: TINT.teal, title: "Mode tableau", text: "Départs, grande horloge ou comme l’objet, et une veilleuse la nuit.", go: "/reglages/tableau" },
  { icon: "sparkles", tint: TINT.purple, title: "Une case décrite avec vos mots", text: "« Mon trajet du mardi et la météo de la salle de sport ».", go: "/screen-editor?screen=home" },
  { icon: "palette", tint: TINT.pink, title: "Ma ligne", text: "L’appli prend la couleur de votre ligne.", go: "/reglages/apparence" },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.lead}>{t("Quai d’heure 9.0")}</Text>
      {NEWS.map((n, i) => (
        <Appear key={n.title} delay={60 + i * 50}>
          <PressableScale disabled={!n.go} onPress={() => n.go && router.push(n.go as any)} scaleTo={0.98} style={[s.card, { backgroundColor: g.card }]}>
            <View style={[s.icon, { backgroundColor: n.tint }]}>
              <Lucide name={n.icon as any} size={22} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={s.title}>{t(n.title)}</Text>
              <Text style={s.text}>{t(n.text)}</Text>
            </View>
            {n.go ? <Lucide name="chevron-right" size={18} color={colors.border} /> : null}
          </PressableScale>
        </Appear>
      ))}
      <PressableScale onPress={() => router.push("/reglages/apropos")} scaleTo={0.98} style={s.more}>
        <Text style={[s.moreText, { color: colors.brandPrimary }]}>{t("Tout le détail, version par version")}</Text>
      </PressableScale>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { paddingHorizontal: 4, marginTop: 2, marginBottom: 8, fontFamily: fonts.medium, fontSize: 15, color: c.muted },
  card: { marginTop: 10, borderRadius: radii.card, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 16.5, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted },
  more: { alignItems: "center", paddingVertical: 20 },
  moreText: { fontFamily: fonts.semibold, fontSize: 15.5 },
}));
