// Présentation (premier lancement, puis Réglages › Revoir la présentation) — refaite en 9.0 pour être claire d'un coup
// d'œil : cinq pages, chacune une image qui montre la chose (l'objet tel qu'il est, ses trois écrans, l'appli, les
// alertes, les trois étapes), un titre court et une phrase. Une barre de progression en haut, « Passer » à tout moment,
// on glisse ou on touche « Continuer ».
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { Device, ObjectKind } from "@/src/site/Landing";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

const STATIC = !!(globalThis as any).__STATIC;

type Page = { title: string; text: string; art: "object" | "three" | "app" | "alerts" | "steps" };
const PAGES: Page[] = [
  { art: "object", title: "Le prochain départ, au mur", text: "Quai d’heure affiche vos métros, RER, trams et bus, et vous dit quand partir de chez vous." },
  { art: "three", title: "Trois écrans", text: "Transport, Horloge et Maison. L’objet passe de l’un à l’autre selon l’heure, ou d’un appui sur son bouton." },
  { art: "app", title: "Tout se règle ici", text: "Vos lieux, vos lignes, vos réveils, vos cases : chaque changement part vers l’objet par le Wi‑Fi." },
  { art: "alerts", title: "Prévenu à temps", text: "Les perturbations de vos lignes, l’heure de partir, et un réveil avancé si votre ligne est en panne." },
  { art: "steps", title: "Prêt en trois étapes", text: "Il ne faut qu’une minute." },
];

// une image réduite sans changer sa mise en page (l'objet est dessiné à 360 px puis mis à l'échelle)
function Scaled({ w, h, inner, innerH, children }: { w: number; h: number; inner: number; innerH: number; children: React.ReactNode }) {
  const k = Math.min(w / inner, h / innerH);
  return (
    <View style={{ width: w, height: h }}>
      <View style={{ position: "absolute", width: inner, height: innerH, left: (w - inner) / 2, top: (h - innerH) / 2, transform: [{ scale: k }] }}>{children}</View>
    </View>
  );
}

export function Art({ kind, w, on }: { kind: Page["art"]; w: number; on: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [k, setK] = useState<ObjectKind>("transport");
  // la première page : l'objet passe d'un écran à l'autre, comme au mur
  useEffect(() => {
    if (kind !== "object" || !on || STATIC) return;
    const order: ObjectKind[] = ["transport", "clock", "home"];
    const h = setInterval(() => setK((x) => order[(order.indexOf(x) + 1) % 3]), 2600);
    return () => clearInterval(h);
  }, [kind, on]);
  const H = Math.min(w * 0.82, 330);
  if (kind === "object")
    return (
      <Scaled w={w} h={H} inner={360} innerH={300}>
        <Device k={k} width={360} />
      </Scaled>
    );
  if (kind === "three")
    return (
      <View style={{ width: w, height: H, justifyContent: "center", gap: 14 }}>
        {(["transport", "clock", "home"] as ObjectKind[]).map((x, i) => (
          <View key={x} style={[s.threeRow, { marginLeft: i === 1 ? 26 : 0 }]}>
            <Scaled w={w * 0.46} h={H / 3 - 12} inner={360} innerH={300}>
              <Device k={x} width={360} />
            </Scaled>
            <View style={{ flex: 1 }}>
              <Text style={s.threeTitle}>{t(x === "transport" ? "Transport" : x === "clock" ? "Horloge" : "Maison")}</Text>
              <Text style={s.threeSub} numberOfLines={2}>{t(x === "transport" ? "Vos départs en minutes" : x === "clock" ? "L’heure, la date, la météo" : "Agenda, messages, tâches")}</Text>
            </View>
          </View>
        ))}
      </View>
    );
  if (kind === "app")
    return (
      <View style={{ width: w, height: H, alignItems: "center", justifyContent: "center" }}>
        <View style={[s.phone, { borderColor: colors.onSurface }]}>
          <View style={[s.notch, { backgroundColor: colors.onSurface }]} />
          {[
            ["train-front", "#0A84FF", "Mes départs", "2 lignes"],
            ["map-pin", "#34C759", "Mes lieux", "Domicile, Travail"],
            ["alarm-clock", "#FF9500", "Réveils", "7:00 · lun. – ven."],
            ["layout-grid", "#AF52DE", "Écran Maison", "6 cases"],
            ["map", "#30B0C7", "Carte", "Les stations autour"],
          ].map(([ic, tint, label, sub]) => (
            <View key={label} style={s.appRow}>
              <View style={[s.appIcon, { backgroundColor: tint }]}>
                <Lucide name={ic as any} size={14} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.appLabel}>{t(label)}</Text>
                <Text style={s.appSub} numberOfLines={1}>{t(sub)}</Text>
              </View>
              <Lucide name="chevron-right" size={14} color={colors.muted} />
            </View>
          ))}
        </View>
      </View>
    );
  if (kind === "alerts")
    return (
      <View style={{ width: w, height: H, justifyContent: "center", gap: 12 }}>
        {[
          ["footprints", "#0A84FF", "Partez dans 3 min", "Ligne 6 · Nation, dans 9 min", 0],
          ["triangle-alert", "#FF9500", "Ligne 13 perturbée", "Trafic ralenti jusqu’à 10 h", 18],
          ["alarm-clock", "#FF3B30", "Réveil avancé à 6:45", "Votre ligne est en panne ce matin", 36],
        ].map(([ic, tint, title, sub, ml]) => (
          <View key={title as string} style={[s.notif, { backgroundColor: colors.surfaceSecondary, marginLeft: ml as number, marginRight: 36 - (ml as number) }]}>
            <View style={[s.notifIcon, { backgroundColor: tint as string }]}>
              <Lucide name={ic as any} size={16} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.notifTitle} numberOfLines={1}>{t(title as string)}</Text>
              <Text style={s.notifSub} numberOfLines={1}>{t(sub as string)}</Text>
            </View>
            <Text style={s.notifTime}>{t("maint.")}</Text>
          </View>
        ))}
      </View>
    );
  return (
    <View style={{ width: w, height: H, justifyContent: "center", gap: 18 }}>
      {[
        ["map-pin", "Votre adresse", "Pour mesurer le temps de marche"],
        ["train-front", "Vos lignes", "La station, la ligne, la direction"],
        ["qr-code", "Le code de l’objet", "Affiché sur son écran au premier allumage"],
      ].map(([ic, title, sub], i) => (
        <View key={title} style={s.step}>
          <View style={[s.stepNum, { backgroundColor: colors.brandPrimary }]}>
            <Text style={s.stepNumText}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.stepTitle}>{t(title)}</Text>
            <Text style={s.stepSub}>{t(sub)}</Text>
          </View>
          <Lucide name={ic as any} size={22} color={colors.muted} />
        </View>
      ))}
    </View>
  );
}

export default function Tutorial() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: W } = useWindowDimensions();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const ref = useRef<any>(null);
  const [page, setPage] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const last = page === PAGES.length - 1;
  const done = async () => {
    await storage.setItem("tutorial_seen", "1");
    if (next) router.replace(next as any);
    else router.back();
  };
  const go = (i: number) => {
    ref.current?.scrollTo({ x: i * W, animated: true });
    setPage(i);
  };
  const artW = Math.min(W - 48, 420);
  return (
    <View style={[s.screen, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 18 }]} testID="tutorial">
      {/* la progression, comme des « stories », et Passer */}
      <View style={s.top}>
        <View style={s.bars}>
          {PAGES.map((_, i) => (
            <View key={i} style={[s.bar, { backgroundColor: colors.border }]}>
              <View style={[s.barFill, { backgroundColor: colors.onSurface, width: i <= page ? "100%" : "0%" }]} />
            </View>
          ))}
        </View>
        {!last ? (
          <Pressable onPress={done} hitSlop={12} testID="tutorial-skip">
            <Text style={[s.skip, { color: colors.muted }]}>{t("Passer")}</Text>
          </Pressable>
        ) : null}
      </View>
      <Animated.ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(e: any) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
        style={{ flex: 1 }}
      >
        {PAGES.map((p, i) => {
          const fade = x.interpolate({ inputRange: [(i - 0.6) * W, i * W, (i + 0.6) * W], outputRange: [0, 1, 0], extrapolate: "clamp" });
          const rise = x.interpolate({ inputRange: [(i - 1) * W, i * W, (i + 1) * W], outputRange: [40, 0, -40], extrapolate: "clamp" });
          return (
            <View key={i} style={[s.slide, { width: W }]} testID={`tutorial-page-${i}`}>
              <Animated.View style={{ opacity: STATIC ? 1 : fade, transform: [{ translateX: STATIC ? 0 : rise }], alignItems: "center" }}>
                <Art kind={p.art} w={artW} on={page === i} />
              </Animated.View>
              <View style={s.words}>
                <Text style={s.title}>{t(p.title)}</Text>
                <Text style={s.text}>{t(p.text)}</Text>
              </View>
            </View>
          );
        })}
      </Animated.ScrollView>
      <View style={{ paddingHorizontal: 24 }}>
        <PrimaryButton testID="tutorial-next" label={last ? t("Commencer") : t("Continuer")} onPress={() => (last ? done() : go(page + 1))} />
      </View>
    </View>
  );
}

export async function tutorialSeen() {
  return String(await storage.getItem("tutorial_seen", "")) === "1";
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  top: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 24, height: 36 },
  bars: { flex: 1, flexDirection: "row", gap: 5 },
  bar: { flex: 1, height: 3.5, borderRadius: 2, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 2 },
  skip: { fontFamily: fonts.semibold, fontSize: 16 },
  slide: { flex: 1, paddingHorizontal: 24, alignItems: "center", justifyContent: "center", gap: 30 },
  words: { gap: 10, alignItems: "center", paddingHorizontal: 8 },
  title: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.8, color: c.onSurface, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center", maxWidth: 360 },
  threeRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  threeTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  threeSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted, marginTop: 2 },
  phone: { width: 230, height: 300, borderRadius: 34, borderWidth: 6, paddingHorizontal: 12, paddingTop: 30, gap: 4, overflow: "hidden" },
  notch: { position: "absolute", top: 8, alignSelf: "center", left: 85, width: 48, height: 10, borderRadius: 5 },
  appRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 7 },
  appIcon: { width: 26, height: 26, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  appLabel: { fontFamily: fonts.semibold, fontSize: 13.5, color: c.onSurface },
  appSub: { fontFamily: fonts.regular, fontSize: 11, color: c.muted },
  notif: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 20, padding: 13 },
  notifIcon: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  notifTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  notifSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  notifTime: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, alignSelf: "flex-start" },
  step: { flexDirection: "row", alignItems: "center", gap: 14 },
  stepNum: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  stepNumText: { fontFamily: fonts.bold, fontSize: 16, color: "#FFFFFF" },
  stepTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  stepSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted, marginTop: 1 },
}));
