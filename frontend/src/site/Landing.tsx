// Le site (version web de l'appli, page d'accueil) : présenter le projet — l'objet et l'appli —, le lien de
// téléchargement de l'appli Android (à venir), et l'espace personnel (prochains passages de ses écrans).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fonts, makeStyles, useTheme } from "@/src/theme";

const APK_URL = ""; // lien de l'APK : à renseigner quand il sera public

const OBJECT = [
  ["clock", "Les prochains passages, en minutes", "Métro, RER, tram, bus : jusqu’à 4 lignes, le temps de marche compris."],
  ["cloud-sun", "L’heure, la météo, la journée", "Rendez-vous, anniversaires, pluie annoncée, un mot sur le trait."],
  ["alarm-clock", "Un vrai réveil", "Il sonne même sans Wi‑Fi, plus tôt si le trafic est perturbé."],
  ["battery-full", "Des semaines sur batterie", "L’encre garde l’image sans consommer ; rien ne clignote, rien n’éclaire la nuit."],
];
const APP = [
  ["triangle-alert", "Les perturbations en entier", "Plus c’est grave, plus la couleur fonce. Un appui pour tout lire."],
  ["layout-grid", "Un écran à votre goût", "Styles d’afficheurs (Paris, Londres, gare), cases à glisser, polices."],
  ["users", "À partager", "Toute la famille règle le même écran, chacun avec son compte."],
  ["music", "Votre musique", "Le morceau qui démarre s’affiche un instant sur l’écran."],
];
const BUILD = [
  ["cpu", "ESP32 FireBeetle", "Wi‑Fi, très basse consommation, mise à jour à distance."],
  ["monitor", "Écran e‑ink 7,5 pouces", "800 × 480, noir et blanc, lisible comme du papier."],
  ["server", "Un serveur ouvert", "Horaires Île-de-France Mobilités, SNCF, Suisse ; météo Open-Meteo."],
];

export function Landing() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const Section = ({ title, kicker, items }: { title: string; kicker: string; items: string[][] }) => (
    <View style={s.section}>
      <Text style={[s.kicker, { color: colors.brandPrimary }]}>{kicker}</Text>
      <Text style={s.h2}>{title}</Text>
      <View style={[s.grid, wide && { flexDirection: "row", flexWrap: "wrap" }]}>
        {items.map(([icon, t, d]) => (
          <View key={t} style={[s.card, wide && { width: "48%" }]}>
            <View style={[s.cardIcon, { backgroundColor: colors.brandPrimary }]}>
              <Lucide name={icon as any} size={20} color="#FFFFFF" />
            </View>
            <Text style={s.cardTitle}>{t}</Text>
            <Text style={s.cardText}>{d}</Text>
          </View>
        ))}
      </View>
    </View>
  );
  return (
    <ScrollView style={s.page} contentContainerStyle={s.content} testID="site-landing">
      <View style={s.nav}>
        <Text style={s.brand}>Quai d’heure</Text>
        <Pressable onPress={() => router.push("/espace")} style={[s.navBtn, { borderColor: colors.onSurface }]} testID="site-login">
          <Text style={s.navBtnText}>Mon espace</Text>
        </Pressable>
      </View>

      <View style={[s.hero, wide && { flexDirection: "row", alignItems: "center" }]}>
        <View style={{ flex: 1, gap: 18 }}>
          <Text style={s.h1}>L’heure du prochain métro,{"\n"}au mur, comme une page.</Text>
          <Text style={s.lead}>
            Quai d’heure est un petit écran à encre, sans lumière ni bruit, qui affiche vos départs, l’heure et votre journée. Une appli règle tout le reste.
          </Text>
          <View style={s.ctas}>
            <Pressable
              testID="site-download"
              disabled={!APK_URL}
              onPress={() => APK_URL && (globalThis as any).open?.(APK_URL, "_blank")}
              style={[s.cta, { backgroundColor: APK_URL ? colors.brandPrimary : colors.surfaceTertiary }]}
            >
              <Lucide name="download" size={18} color={APK_URL ? "#FFFFFF" : colors.muted} />
              <Text style={[s.ctaText, { color: APK_URL ? "#FFFFFF" : colors.muted }]}>{APK_URL ? "Télécharger pour Android" : "Appli Android : bientôt"}</Text>
            </Pressable>
            <Pressable testID="site-space" onPress={() => router.push("/espace")} style={[s.cta, { backgroundColor: colors.surfaceSecondary }]}>
              <Lucide name="log-in" size={18} color={colors.onSurface} />
              <Text style={[s.ctaText, { color: colors.onSurface }]}>Voir mes passages</Text>
            </Pressable>
          </View>
        </View>
        <View style={[s.device, wide ? { width: 460 } : { alignSelf: "stretch" }]}>
          <View style={s.screen}>
            <View style={s.row}>
              <View style={s.dot}><Text style={s.dotText}>1</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.st}>Nation</Text>
                <Text style={s.dir}>→ La Défense · Partir dans 2 min</Text>
              </View>
              <Text style={s.min}>6<Text style={s.minUnit}> min</Text></Text>
            </View>
            <View style={s.rule} />
            <View style={s.row}>
              <View style={[s.dot, { borderRadius: 6 }]}><Text style={s.dotText}>A</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.st}>Nation</Text>
                <Text style={s.dir}>→ Marne-la-Vallée · Partir dans 9 min</Text>
              </View>
              <Text style={s.min}>14<Text style={s.minUnit}> min</Text></Text>
            </View>
            <View style={[s.rule, { height: 2, marginTop: 14 }]} />
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.foot}>8:05</Text>
              <Text style={s.foot}>☁ 11°</Text>
            </View>
          </View>
        </View>
      </View>

      <Section kicker="L’objet" title="Voir, sans rien toucher" items={OBJECT} />
      <Section kicker="L’appli" title="Régler, être prévenu, partager" items={APP} />
      <Section kicker="Le projet" title="Comment c’est fait" items={BUILD} />

      <View style={s.section}>
        <Text style={[s.kicker, { color: colors.brandPrimary }]}>Crédits</Text>
        <Text style={s.h2}>Imaginé par Matthew et Raphaël</Text>
        <Text style={s.lead}>Ils ont eu l’idée et conçu l’objet. L’appli, le serveur et le programme de l’écran ont été réalisés avec l’aide de l’IA.</Text>
      </View>
      <Text style={s.footer}>© Quai d’heure · Horaires : Île-de-France Mobilités, SNCF, transport.opendata.ch · Météo : Open-Meteo</Text>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.surface },
  content: { width: "100%", maxWidth: 1080, alignSelf: "center", paddingHorizontal: 20, paddingBottom: 60 },
  nav: { height: 72, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { fontFamily: fonts.bold, fontSize: 20, letterSpacing: -0.4, color: c.onSurface },
  navBtn: { borderWidth: 1.5, borderRadius: 100, paddingHorizontal: 16, height: 38, justifyContent: "center" },
  navBtnText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  hero: { gap: 36, paddingVertical: 36 },
  h1: { fontFamily: fonts.bold, fontSize: 44, lineHeight: 50, letterSpacing: -1.4, color: c.onSurface },
  lead: { fontFamily: fonts.regular, fontSize: 18, lineHeight: 27, color: c.muted, maxWidth: 620 },
  ctas: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cta: { flexDirection: "row", alignItems: "center", gap: 8, height: 50, paddingHorizontal: 20, borderRadius: 14 },
  ctaText: { fontFamily: fonts.semibold, fontSize: 16 },
  device: { backgroundColor: "#2C2C2E", borderRadius: 26, padding: 16, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 16 } },
  screen: { backgroundColor: "#F2F1EC", borderRadius: 12, padding: 22, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  dot: { width: 30, height: 30, borderRadius: 15, backgroundColor: "#111", alignItems: "center", justifyContent: "center" },
  dotText: { color: "#F2F1EC", fontFamily: fonts.bold, fontSize: 15 },
  st: { fontFamily: fonts.bold, fontSize: 18, color: "#111" },
  dir: { fontFamily: fonts.regular, fontSize: 13, color: "#333" },
  min: { fontFamily: fonts.bold, fontSize: 38, color: "#111", letterSpacing: -1 },
  minUnit: { fontSize: 15, letterSpacing: 0 },
  rule: { height: 1, backgroundColor: "#111" },
  foot: { fontFamily: fonts.bold, fontSize: 16, color: "#111" },
  section: { paddingVertical: 34, gap: 12 },
  kicker: { fontFamily: fonts.semibold, fontSize: 14, textTransform: "uppercase", letterSpacing: 1 },
  h2: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.8, color: c.onSurface },
  grid: { gap: 14, marginTop: 8 },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 20, padding: 20, gap: 8 },
  cardIcon: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 18, color: c.onSurface },
  cardText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: c.muted },
  footer: { marginTop: 30, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textAlign: "center" },
}));
