// Présentation (premier lancement, puis Réglages › Revoir la présentation) : à quoi sert l'objet, à quoi sert l'appli,
// et comment démarrer. 5 pages qu'on fait défiler, « Passer » à tout moment.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Animated, Dimensions, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { t } from "@/src/i18n";

type Slide = { icon: string; tint: string; title: string; text: string; points: [string, string][] };
const SLIDES: Slide[] = [
  {
    icon: "tram-front", tint: "#0A84FF", title: "Bienvenue sur Quai d’heure",
    text: "Un écran au mur qui vous montre l’essentiel d’un coup d’œil, et une appli pour tout régler.",
    points: [["monitor", "L’objet : voir, sans rien toucher"], ["smartphone", "L’appli : régler, être prévenu, partager"]],
  },
  {
    icon: "monitor", tint: "#1C1C1E", title: "L’objet, au mur",
    text: "Il se met à jour tout seul. Un regard avant de sortir suffit.",
    points: [["clock", "Vos prochains passages, en minutes"], ["cloud-sun", "L’heure, la météo, votre journée"], ["alarm-clock", "Le réveil, même sans Wi‑Fi"]],
  },
  {
    icon: "smartphone", tint: "#FF9500", title: "L’appli, dans la poche",
    text: "Tout ce qui demande un téléphone : le détail, les rappels, les réglages.",
    points: [["triangle-alert", "Les perturbations en entier"], ["calendar-days", "Agenda, anniversaires, rappels"], ["users", "Partager l’écran avec vos proches"]],
  },
  {
    icon: "house", tint: "#34C759", title: "Vos lieux et vos départs",
    text: "Votre adresse, puis votre ligne et votre direction : trois étapes, et c’est prêt.",
    points: [["map-pin", "Domicile et travail, à changer quand vous voulez"], ["plus", "Jusqu’à 8 métros, RER, trams ou bus"], ["footprints", "Le temps de marche est calculé pour vous"]],
  },
  {
    icon: "sparkles", tint: "#AF52DE", title: "Faites-le vôtre",
    text: "Des styles d’afficheurs, des cases à glisser, des polices, une photo, un dessin, votre musique.",
    points: [["layout-grid", "Glissez et agrandissez les cases"], ["type", "Polices et en-têtes au choix"], ["music", "Le morceau en cours, un instant"]],
  },
];

export default function Tutorial() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const W = Dimensions.get("window").width;
  const ref = useRef<any>(null);
  const [page, setPage] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const done = async () => {
    await storage.setItem("tutorial_seen", "1");
    if (next) router.replace(next as any);
    else router.back();
  };
  const go = (i: number) => {
    ref.current?.scrollTo({ x: i * W, animated: true });
    setPage(i);
  };
  return (
    <View style={[s.screen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]} testID="tutorial">
      <View style={s.top}>
        <Pressable onPress={done} hitSlop={12} testID="tutorial-skip">
          <Text style={[s.skip, { color: colors.brandPrimary }]}>{t("Passer")}</Text>
        </Pressable>
      </View>
      <Animated.ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e: any) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
      >
        {SLIDES.map((sl, i) => {
          const scale = x.interpolate({ inputRange: [(i - 1) * W, i * W, (i + 1) * W], outputRange: [0.7, 1, 0.7], extrapolate: "clamp" });
          return (
            <View key={i} style={[s.slide, { width: W }]} testID={`tutorial-page-${i}`}>
              <Animated.View style={[s.hero, { backgroundColor: sl.tint, transform: [{ scale }] }]}>
                <Lucide name={sl.icon as any} size={64} color="#FFFFFF" />
              </Animated.View>
              <Text style={s.title}>{t(sl.title)}</Text>
              <Text style={s.text}>{t(sl.text)}</Text>
              <View style={s.points}>
                {sl.points.map(([ic, label]) => (
                  <View key={label} style={s.point}>
                    <View style={[s.pointIcon, { backgroundColor: sl.tint }]}>
                      <Lucide name={ic as any} size={17} color="#FFFFFF" />
                    </View>
                    <Text style={s.pointText}>{t(label)}</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })}
      </Animated.ScrollView>
      <View style={s.dots}>
        {SLIDES.map((_, i) => (
          <View key={i} style={[s.dot, { width: i === page ? 22 : 8, backgroundColor: i === page ? colors.brandPrimary : colors.border }]} />
        ))}
      </View>
      <View style={{ paddingHorizontal: 24 }}>
        <PrimaryButton testID="tutorial-next" label={page < SLIDES.length - 1 ? t("Suivant") : t("C’est parti")} onPress={() => (page < SLIDES.length - 1 ? go(page + 1) : done())} />
      </View>
    </View>
  );
}

export async function tutorialSeen() {
  return String(await storage.getItem("tutorial_seen", "")) === "1";
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  top: { height: 36, paddingHorizontal: 24, alignItems: "flex-end", justifyContent: "center" },
  skip: { fontFamily: fonts.semibold, fontSize: 17 },
  slide: { flex: 1, paddingHorizontal: 28, alignItems: "center", justifyContent: "center", gap: 14 },
  hero: { width: 132, height: 132, borderRadius: 36, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.6, color: c.onSurface, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center" },
  points: { alignSelf: "stretch", gap: 12, marginTop: 14 },
  point: { flexDirection: "row", alignItems: "center", gap: 12 },
  pointIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  pointText: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginVertical: 18 },
  dot: { height: 8, borderRadius: 4 },
}));
