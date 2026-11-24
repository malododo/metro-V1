// Réglages › Nouveautés : ce qui change avec la dernière version, en grandes lignes (le détail est dans À propos).
// V10 : un bandeau « OptiGo 10 », puis une grande carte par nouveauté.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Image, View } from "react-native";

import { SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Appear } from "@/src/components/Appear";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { markNewsSeen } from "@/src/news";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

// V10 : une grande carte par nouveauté, avec une vraie image de l'appli (assets/images/news), et un lien pour essayer
const IMG = {
  accueil: require("../../assets/images/news/accueil.jpg"),
  programme: require("../../assets/images/news/programme.jpg"),
  reglages: require("../../assets/images/news/reglages.jpg"),
  horaires: require("../../assets/images/news/horaires.jpg"),
  lieux: require("../../assets/images/news/lieux.jpg"),
  trains: require("../../assets/images/news/trains.jpg"),
  magazine: require("../../assets/images/news/magazine.jpg"),
};
const NEWS: { icon: string; tint: string; title: string; text: string; img?: keyof typeof IMG; go?: string }[] = [
  { icon: "house", tint: TINT.blue, title: "Un accueil plus clair", text: "L’aperçu dans son cadre, la couleur de l’appli au choix.", img: "accueil", go: "/reglages/apparence" },
  { icon: "download", tint: TINT.green, title: "Mises à jour sans réinstaller", text: "L’appli se met à jour toute seule, sans nouvel APK.", go: "/reglages/mise-a-jour" },
  { icon: "calendar-clock", tint: TINT.purple, title: "Le Programme", text: "La semaine et le week-end, des moments dans la journée, la nuit.", img: "programme", go: "/reglages/planning?from=home" },
  { icon: "sliders-horizontal", tint: TINT.gray, title: "Des réglages plus simples", text: "Chaque réglage à un seul endroit, les pages réunies.", img: "reglages", go: "/mon-ecran" },
  { icon: "clock", tint: TINT.orange, title: "Des horaires plus légers", text: "La fréquence pour le métro, les trains d’une gare.", img: "horaires", go: "/horaires" },
  { icon: "map", tint: TINT.teal, title: "Toute la France", text: "Chaque réseau partout où il passe, le direct pour 35 réseaux de plus.", img: "lieux", go: "/departs" },
  { icon: "train-front", tint: TINT.indigo, title: "Les gares SNCF", text: "Retards et trains supprimés, sans clé à créer.", img: "trains", go: "/horaires" },
  { icon: "newspaper", tint: TINT.red, title: "Le nouveau Magazine", text: "Sur l’objet : les départs comme une page de journal.", img: "magazine", go: "/reglages/style" },
];

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  useEffect(() => {
    markNewsSeen(); // la carte de l'accueil ne revient plus
  }, []);
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <View style={[s.hero, { backgroundColor: colors.brandPrimary }]}>
        <Text style={s.heroTitle}>{t("OptiGo 10")}</Text>
        <Text style={s.heroText}>{t("Plus clair, plus simple, et toute la France en direct.")}</Text>
      </View>
      {NEWS.map((n, i) => (
        <Appear key={n.title} delay={60 + i * 50}>
          <PressableScale disabled={!n.go} onPress={() => n.go && router.push(n.go as any)} scaleTo={0.98} style={[s.card, { backgroundColor: g.card }]} testID={`news-${i}`}>
            {n.img ? (
              <View style={[s.img, { borderColor: colors.divider }]}>
                <Image source={IMG[n.img]} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: "100%", height: "100%" }} resizeMode="contain" />
              </View>
            ) : (
              <View style={[s.img, s.imgIcon, { backgroundColor: n.tint + "1F", borderColor: colors.divider }]}>
                <Lucide name={n.icon as any} size={52} color={n.tint} />
              </View>
            )}
            <View style={s.body}>
              <Text style={s.title}>{t(n.title)}</Text>
              <Text style={s.text}>{t(n.text)}</Text>
              {n.go ? <Text style={[s.go, { color: colors.brandPrimary }]}>{t("Essayer")} ›</Text> : null}
            </View>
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
  hero: { marginTop: 14, borderRadius: radii.card, padding: 18, gap: 4 },
  heroTitle: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.5, color: "#FFFFFF" },
  heroText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: "rgba(255,255,255,0.9)" },
  card: { marginTop: 12, borderRadius: radii.card, overflow: "hidden" },
  img: { width: "100%", aspectRatio: 690 / 316, borderBottomWidth: 1, overflow: "hidden" },
  imgIcon: { alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14, gap: 3 },
  title: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted },
  go: { fontFamily: fonts.semibold, fontSize: 14, marginTop: 6 },
  more: { alignItems: "center", paddingVertical: 20 },
  moreText: { fontFamily: fonts.semibold, fontSize: 15.5 },
}));
