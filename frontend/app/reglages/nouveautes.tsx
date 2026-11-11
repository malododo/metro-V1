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
  { icon: "train-front", tint: TINT.blue, title: "Des transports bien rangés", text: "Trams, Transilien, RER : chacun à sa place. Recherche par mots, arrêts proches de tous les modes.", go: "/departs" },
  { icon: "radio", tint: TINT.green, title: "Synchronisation en direct", text: "Appli ouverte, l’écran se met à jour en quelques secondes." },
  { icon: "navigation", tint: TINT.teal, title: "Autour de moi", text: "Les prochains passages des arrêts les plus proches, sur la page Téléphone." },
  { icon: "coffee", tint: TINT.orange, title: "Rien ne presse", text: "L’itinéraire dit quand partir plus tard sans arriver plus tard. Départ et arrivée ensemble.", go: "/itineraire" },
  { icon: "maximize-2", tint: TINT.indigo, title: "Agrandir les cases", text: "La poignée répond à tous les coups.", go: "/screen-editor" },
  { icon: "mail", tint: TINT.red, title: "Gmail en direct", text: "Relié par Google, sans les notifications.", go: "/reglages/mails" },
  { icon: "menu", tint: TINT.gray, title: "Glisser pour ranger", text: "Mes départs : attrapez une ligne par sa poignée.", go: "/departs" },
  { icon: "languages", tint: TINT.pink, title: "Neuf langues", text: "Une page Langue, et русский, हिन्दी en plus.", go: "/reglages/langue" },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.lead}>{t("Quai d’heure 7.0")}</Text>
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
