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
  { icon: "move", tint: TINT.blue, title: "Des cases qui suivent le doigt", text: "Déplacez, agrandissez : les autres cases s’écartent, comme les widgets d’un téléphone.", go: "/screen-editor" },
  { icon: "message-circle", tint: TINT.green, title: "Messages sur l’écran", text: "WhatsApp, SMS, Telegram… qui vous écrit, et le dernier message. Lu, il s’en va.", go: "/reglages/messages" },
  { icon: "list-checks", tint: TINT.orange, title: "Google Tasks", text: "La case « À faire » affiche la liste Google de votre choix.", go: "/reglages/taches" },
  { icon: "leaf", tint: TINT.teal, title: "Itinéraire serein", text: "Ce que coûte un départ raté, les correspondances trop justes, et un réveil calculé pour votre trajet.", go: "/itineraire" },
  { icon: "calendar-clock", tint: TINT.purple, title: "Un cadran pour les horaires", text: "Le programme des écrans se règle d’un doigt, sur 24 heures.", go: "/reglages/planning" },
  { icon: "layout-grid", tint: TINT.indigo, title: "L’écran Maison en cadres", text: "Chaque case dans son cadre, pour tout lire d’un coup d’œil.", go: "/screen-editor?screen=home" },
  { icon: "languages", tint: TINT.pink, title: "Quatre nouvelles langues", text: "Español, Português, Русский et हिन्दी." },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.lead}>{t("Quai d’heure 6.0")}</Text>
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
