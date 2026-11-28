// V10.5 : la découpe suit l'arrondi de l'élément (un seul voile, dessiné en SVG, troué par un rectangle arrondi) avec
// un fin liseré blanc ; la bulle a une petite pointe vers la zone ; trois points d'étape et un vrai bouton ;
// « Passer » toujours visible en haut à droite.
// (V11 : six étapes sur Mes transports ; voir STEPS.) La présentation (V10, point 16) : trois bulles sur le vrai accueil, juste après le premier réglage (domicile et premier
// transport), le reste de la page assombri, « Passer » toujours là. 1 l'aperçu de l'écran ; 2 le choix Transport,
// Horloge, Maison ; 3 les réglages. Réglages › « Revoir la présentation » la relance. Elle remplace les cinq pages
// qui défilaient avant le premier réglage (app/tutoriel.tsx).
// Ce qu'on montre est repéré par `tourRef(id)` posé sur la vue (son cadre est mesuré à l'écran, étape par étape).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

// ce qu'on sait d'une vue posée à l'écran : son cadre, mesuré à la demande
export type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
const targets: Record<string, Measurable | null> = {};
/** À poser en `ref` (avec collapsable={false}) sur ce que montre une bulle. */
export const tourRef = (id: string) => (r: any) => {
  targets[id] = r as Measurable | null;
};

/** La présentation reste à voir (premier lancement, ou relancée depuis les réglages). */
export async function tourPending() {
  return String(await storage.getItem("tutorial_seen", "")) !== "1";
}
export async function restartTour() {
  await storage.setItem("tutorial_seen", "");
}

// V11 (D21, maquettes « tuto-v11-1 » et « tuto-v11-3 », six étapes à la demande de Malo) : la présentation commence
// sur Mes transports et apprend à se servir de l'appli ; l'écran OptiGo vient en dernier, en option (Relier · Plus tard).
// id null : une carte au milieu, sans zone montrée.
const STEPS: { id: string | null; title: string; text: string; pad: number; radius: number; icon?: string }[] = [
  { id: "journey", title: "Où allez-vous ?", text: "Tapez une adresse, un lieu ou une station : OptiGo vous dit quand partir.", pad: 4, radius: -1 },
  { id: "lines", title: "Vos lignes, en direct", text: "Les prochains départs de vos lignes et leur trafic. Touchez une ligne pour ses horaires.", pad: 4, radius: 22 },
  { id: "shortcuts", title: "Me prévenir de partir", text: "Touchez « Me prévenir » : le téléphone sonne à l’heure de partir, marche comprise.", pad: 4, radius: 22 },
  { id: "shortcuts", title: "Vos raccourcis, à votre main", text: "Appui long sur un raccourci : le changer, le déplacer, ou tirer son coin pour l’agrandir.", pad: 4, radius: 22 },
  // radius -1 : la forme de l'élément (une pilule, un rond) — la moitié de son côté le plus court
  { id: "settings", title: "Tout se règle ici", text: "Vos lieux, les notifications, les widgets, l’apparence et l’aide : tout est dans les réglages.", pad: 4, radius: -1 },
  { id: null, icon: "monitor", title: "Vous avez un écran OptiGo ?", text: "Reliez-le maintenant, ou plus tard depuis l’onglet Mon écran. L’appli marche très bien sans.", pad: 0, radius: 0 },
];
type Box = { x: number; y: number; w: number; h: number };
const DIM = "rgba(0,0,0,0.56)";

export function HomeTour({ visible, onDone, onLink }: { visible: boolean; onDone: () => void; onLink?: () => void }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [i, setI] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const a = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) setI(0);
  }, [visible]);
  // la vue de l'étape, mesurée là où elle est ; une vue absente (pas encore là) : l'étape suivante
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setBox(null);
    const h = setTimeout(() => {
      const id = STEPS[i].id;
      if (id === null) {
        // la dernière carte, au milieu de l'écran
        setBox({ x: 0, y: 0, w: 0, h: 0 });
        a.setValue(reduceMotionNow() ? 1 : 0);
        Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        return;
      }
      const r = targets[id];
      if (!r) return alive && (i < STEPS.length - 1 ? setI(i + 1) : finish());
      r.measureInWindow((x, y, w, hh) => {
        if (!alive) return;
        if (!w || !hh) return i < STEPS.length - 1 ? setI(i + 1) : finish();
        const p = STEPS[i].pad;
        setBox({ x: x - p, y: y - p, w: w + 2 * p, h: hh + 2 * p });
        a.setValue(reduceMotionNow() ? 1 : 0);
        Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      });
    }, 260);
    return () => {
      alive = false;
      clearTimeout(h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, i]);

  const finish = () => {
    storage.setItem("tutorial_seen", "1").catch(() => undefined);
    onDone();
  };
  if (!visible) return null;
  const st = STEPS[i];
  const last = i === STEPS.length - 1;
  const bubbleH = 150;
  const r = box ? (st.radius < 0 ? Math.min(box.w, box.h) / 2 : st.radius) : 0;
  const below = !box || box.y + box.h + 12 + bubbleH < win.height - 24;
  const top = box ? (below ? box.y + box.h + 12 : Math.max(24, box.y - 12 - bubbleH)) : win.height / 2 - bubbleH / 2;
  const center = st.id === null;
  const card = scheme === "dark" ? "#2C2C2E" : "#FFFFFF";
  const dots = (
    <View style={s.dots}>
      {STEPS.map((_, k) => (
        <View key={k} style={[s.dot, { backgroundColor: k === i ? colors.brandPrimary : colors.border }]} />
      ))}
    </View>
  );
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={finish}>
      <View style={{ flex: 1 }} testID="home-tour">
        {box && !center ? (
          <>
            {/* le reste assombri, troué à la forme de ce qu'on montre */}
            <Svg width={win.width} height={win.height} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
              <Path d={`M0 0H${win.width}V${win.height}H0Z ${roundRect(box, r)}`} fill={DIM} fillRule="evenodd" />
            </Svg>
            <View pointerEvents="none" style={[s.ring, { left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: r, borderColor: colors.brandPrimary }]} />
          </>
        ) : (
          <View style={[s.dim, { left: 0, right: 0, top: 0, bottom: 0 }]} />
        )}
        {box && center ? (
          <Animated.View testID={`home-tour-${i + 1}`} style={[s.bubble, s.center, { top: win.height / 2 - 170, backgroundColor: card }, { opacity: a, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }]}>
            <View style={[s.iconTile, { backgroundColor: "#2F5A4C" }]}>
              <Lucide name={(st.icon ?? "monitor") as any} size={26} color="#FFFFFF" />
            </View>
            <Text style={s.title}>{t(st.title)}</Text>
            <Text style={s.text}>{t(st.text)}</Text>
            <Pressable testID="home-tour-link" onPress={() => (finish(), onLink?.())} style={[s.bigBtn, { backgroundColor: colors.brandPrimary }]}>
              <Text style={[s.next, { color: colors.onBrandPrimary }]}>{t("Relier mon écran")}</Text>
            </Pressable>
            <Pressable testID="home-tour-later" onPress={finish} hitSlop={8} style={{ alignSelf: "center", paddingVertical: 6 }}>
              <Text style={[s.next, { color: colors.brandPrimary }]}>{t("Plus tard")}</Text>
            </Pressable>
            <View style={{ alignItems: "center", marginTop: 2 }}>{dots}</View>
          </Animated.View>
        ) : box ? (
          <Animated.View
            testID={`home-tour-${i + 1}`}
            style={[
              s.bubble,
              { top, backgroundColor: card },
              { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [below ? -8 : 8, 0] }) }] },
            ]}
          >
            <Text style={s.title}>{t(st.title)}</Text>
            <Text style={s.text}>{t(st.text)}</Text>
            <View style={s.actions}>
              {dots}
              <View style={s.right}>
                <Pressable onPress={finish} hitSlop={10} testID="home-tour-skip">
                  <Text style={s.skip}>{t("Passer")}</Text>
                </Pressable>
                <Pressable onPress={() => (last ? finish() : setI(i + 1))} hitSlop={10} testID="home-tour-next" style={[s.nextBtn, { backgroundColor: colors.brandPrimary }]}>
                  <Text style={[s.next, { color: colors.onBrandPrimary }]}>{t("Suivant")}</Text>
                </Pressable>
              </View>
            </View>
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

// un rectangle arrondi, en chemin SVG (le trou du voile)
function roundRect(b: Box, r: number) {
  const k = Math.max(0, Math.min(r, b.w / 2, b.h / 2));
  const x = b.x, y = b.y, w = b.w, h = b.h;
  return `M${x + k} ${y}H${x + w - k}A${k} ${k} 0 0 1 ${x + w} ${y + k}V${y + h - k}A${k} ${k} 0 0 1 ${x + w - k} ${y + h}H${x + k}A${k} ${k} 0 0 1 ${x} ${y + h - k}V${y + k}A${k} ${k} 0 0 1 ${x + k} ${y}Z`;
}

const useStyles = makeStyles((c) => ({
  dim: { position: "absolute", backgroundColor: DIM },
  ring: { position: "absolute", borderWidth: 3 },
  center: { paddingTop: 20, paddingBottom: 16, gap: 8 },
  iconTile: { width: 48, height: 48, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  bigBtn: { marginTop: 10, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  right: { flexDirection: "row", alignItems: "center", gap: 18 },
  bubble: { position: "absolute", left: 16, right: 16, borderRadius: 22, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14, gap: 6, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 22, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  step: { fontFamily: fonts.semibold, fontSize: 15 },
  title: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 25, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  tip: { position: "absolute", width: 14, height: 14, transform: [{ rotate: "45deg" }], borderRadius: 2 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  nextBtn: { height: 40, paddingHorizontal: 18, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  skipTop: { position: "absolute", paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
  skipTopText: { fontFamily: fonts.semibold, fontSize: 15, color: "#1C1C1E" },
  skip: { fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  next: { fontFamily: fonts.semibold, fontSize: 17 },
}));
