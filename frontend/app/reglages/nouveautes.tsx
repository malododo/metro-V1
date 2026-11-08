// Réglages › Nouveautés : ce qui change avec la dernière version, en grandes lignes (le détail est dans À propos).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Appear } from "@/src/components/Appear";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const NEWS: { icon: string; tint: string; title: string; text: string; go?: string }[] = [
  { icon: "house", tint: TINT.green, title: "L’écran Maison", text: "Un troisième écran pour la maison : agenda, tâches, mails, anniversaires… et un transport si vous voulez.", go: "/screen-editor?screen=home" },
  { icon: "route", tint: TINT.blue, title: "Itinéraire", text: "Partir à, arriver avant, moins de marche, éviter le bus. Le trajet sur l’écran, un rappel pour partir, un réveil avant de descendre.", go: "/itineraire" },
  { icon: "clock", tint: TINT.orange, title: "Trois nouveaux cadrans", text: "Empilé, Points et Soleil, dans une galerie qu’on fait défiler comme des cadrans de montre.", go: "/reglages/horloge" },
  { icon: "mail", tint: TINT.blue, title: "Mails sur l’écran", text: "Qui vous a écrit, et l’objet. Lu sur le téléphone, le mail quitte l’écran.", go: "/reglages/mails" },
  { icon: "calendar-clock", tint: TINT.purple, title: "Programme des écrans", text: "Jusqu’à trois plages : Transports le matin, Maison le soir, l’horloge le reste du temps.", go: "/reglages/planning" },
  { icon: "map", tint: TINT.teal, title: "Nouvelles villes", text: "Menton, Lyon, Marseille et Milan rejoignent Paris, Nancy, Nice et la Suisse. Tous les arrêts, partout." },
  { icon: "smartphone", tint: TINT.pink, title: "Un accueil en deux pages", text: "Ce que montre l’écran d’un côté, ce que fait le téléphone de l’autre, d’un glissement." },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.lead}>{t("Quai d’heure 5.0")}</Text>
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
  card: { marginTop: 10, borderRadius: 18, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 16.5, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted },
  more: { alignItems: "center", paddingVertical: 20 },
  moreText: { fontFamily: fonts.semibold, fontSize: 15.5 },
}));
