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
  { icon: "map", tint: TINT.green, title: "La carte", text: "Toutes les stations sur un vrai plan. Touchez une station, ou un endroit.", go: "/carte?want=lines" },
  { icon: "train-front", tint: TINT.blue, title: "29 nouvelles villes", text: "Toulouse, Bordeaux, Lille, Nantes, Strasbourg… Et l’adresse trouvée du premier coup.", go: "/departs" },
  { icon: "smartphone", tint: TINT.gray, title: "Sur iPhone", text: "L’appli web s’installe depuis Safari, en plein écran." },
  { icon: "user-round", tint: TINT.orange, title: "Un compte qui marche", text: "Un code par e-mail, le mot de passe retenu.", go: "/reglages/compte" },
  { icon: "layout-grid", tint: TINT.purple, title: "Séparations et cases", text: "Relief, pointillés, étiquettes, aéré. Les tailles en miniatures.", go: "/reglages/ecran" },
  { icon: "layout-list", tint: TINT.teal, title: "Page Téléphone à la carte", text: "Montrez, cachez, rangez ses blocs.", go: "/dashboard?customize=1" },
  { icon: "tablet", tint: TINT.indigo, title: "Mode tableau", text: "Une tablette devient un Quai d’heure, en grand.", go: "/tableau" },
  { icon: "languages", tint: TINT.pink, title: "Treize langues", text: "Nederlands, Türkçe, 日本語 et 한국어 en plus.", go: "/reglages/langue" },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.lead}>{t("Quai d’heure 8.0")}</Text>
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
