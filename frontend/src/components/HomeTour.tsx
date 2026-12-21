// V10.5 : la découpe suit l'arrondi de l'élément (un seul voile, dessiné en SVG, troué par un rectangle arrondi) avec
// un fin liseré blanc ; la bulle a une petite pointe vers la zone ; trois points d'étape et un vrai bouton ;
// « Passer » toujours visible en haut à droite.
// (V11 : six étapes sur Mes transports ; voir STEPS.) La présentation (V10, point 16) : trois bulles sur le vrai accueil, juste après le premier réglage (domicile et premier
// transport), le reste de la page assombri, « Passer » toujours là. 1 l'aperçu de l'écran ; 2 le choix Transport,
// Horloge, Maison ; 3 les réglages. Réglages › « Revoir la présentation » la relance. Elle remplace les cinq pages
// qui défilaient avant le premier réglage (app/tutoriel.tsx).
// Ce qu'on montre est repéré par `tourRef(id)` posé sur la vue (son cadre est mesuré à l'écran, étape par étape).
import { DUR, EASE } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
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

// V11 suite (point 14, maquettes « Tutoriel » 1 à 6) : six bulles, trois sur Mon écran (l'aperçu, Transport · Horloge ·
// Maison, les raccourcis de l'écran) puis trois sur Mes transports (Où allez-vous, les lignes, les réglages) ; l'appli
// passe toute seule d'une page à l'autre. En tête de chaque bulle : « Mon écran · 2 sur 6 » ; à la fin, « Terminer ».
// radius -1 : la forme de l'élément (une pilule, un rond) — la moitié de son côté le plus court.
const STEPS: { id: string; page: 0 | 1; title: string; text: string; pad: number; radius: number }[] = [
  { id: "preview", page: 0, title: "Votre écran, en direct", text: "Ce que l’objet affiche en ce moment. « Au mur » dit quand il s’est mis à jour.", pad: 4, radius: 22 },
  { id: "modes", page: 0, title: "Ce qu’il affiche", text: "Transport, Horloge ou Maison : touchez, l’objet change tout de suite.", pad: 4, radius: -1 },
  { id: "tiles", page: 0, title: "Les raccourcis de l’écran", text: "Un mot, un dessin, le réveil… Appui long pour changer, tirez le coin pour agrandir.", pad: 4, radius: 22 },
  { id: "journey", page: 1, title: "Où allez-vous ?", text: "Une adresse ou une station : OptiGo vous dit quand partir.", pad: 4, radius: -1 },
  { id: "lines", page: 1, title: "Vos lignes, en direct", text: "Les prochains départs et le trafic. Touchez une ligne pour ses horaires.", pad: 4, radius: 22 },
  { id: "settings", page: 1, title: "Tout se règle ici", text: "Vos lieux, l’écran, les notifications, les widgets et l’aide.", pad: 4, radius: -1 },
];
type Box = { x: number; y: number; w: number; h: number };
const DIM = "rgba(0,0,0,0.56)";

/** `onStep` : la page (0 Mon écran, 1 Mes transports) et ce que montre l'étape, pour que l'accueil s'y place. */
export function HomeTour({ visible, onDone, onStep }: { visible: boolean; onDone: () => void; onLink?: () => void; onStep?: (page: 0 | 1, id: string) => void }) {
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
  // la vue de l'étape, mesurée là où elle est (après que l'accueil a changé de page ou défilé) ; une vue absente : l'étape suivante
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setBox(null);
    const st = STEPS[i];
    const moved = i === 0 || STEPS[i - 1].page !== st.page || st.id === "tiles" || STEPS[i - 1].id === "tiles";
    onStep?.(st.page, st.id);
    const h = setTimeout(() => {
      const r = targets[st.id];
      if (!r) return alive && (i < STEPS.length - 1 ? setI(i + 1) : finish());
      r.measureInWindow((x, y, w, hh) => {
        if (!alive) return;
        if (!w || !hh || y > win.height || y + hh < 0) return i < STEPS.length - 1 ? setI(i + 1) : finish();
        const p = st.pad;
        setBox({ x: x - p, y: y - p, w: w + 2 * p, h: hh + 2 * p });
        a.setValue(reduceMotionNow() ? 1 : 0);
        Animated.timing(a, { toValue: 1, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start();
      });
    }, moved ? 650 : 280);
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
  const bubbleH = 178;
  const r = box ? (st.radius < 0 ? Math.min(box.w, box.h) / 2 : st.radius) : 0;
  const below = !box || box.y + box.h + 12 + bubbleH < win.height - 24;
  const top = box ? (below ? box.y + box.h + 12 : Math.max(insets.top + 12, box.y - 12 - bubbleH)) : win.height / 2 - bubbleH / 2;
  const card = scheme === "dark" ? ink.nightCard : ink.white;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={finish}>
      <View style={{ flex: 1 }} testID="home-tour">
        {box ? (
          <>
            {/* le reste assombri, troué à la forme de ce qu'on montre */}
            <Svg width={win.width} height={win.height} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
              <Path d={`M0 0H${win.width}V${win.height}H0Z ${roundRect(box, r)}`} fill={DIM} fillRule="evenodd" />
            </Svg>
            <View pointerEvents="none" style={[s.ring, { left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: r, borderColor: colors.brandPrimary }]} />
            <Animated.View
              testID={`home-tour-${i + 1}`}
              style={[
                s.bubble,
                { top, backgroundColor: card },
                { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [below ? -8 : 8, 0] }) }] },
              ]}
            >
              <View style={s.pg}>
                <Lucide name={st.page === 0 ? "monitor" : "smartphone"} size={15} color={colors.muted} />
                <Text style={s.pgText}>{`${t(st.page === 0 ? "Mon écran" : "Mes transports")} · ${i + 1} ${t("sur")} ${STEPS.length}`}</Text>
              </View>
              <Text style={s.title}>{t(st.title)}</Text>
              <Text style={s.text}>{t(st.text)}</Text>
              <View style={s.actions}>
                <View style={s.dots}>
                  {STEPS.map((_, k) => (
                    <View key={k} style={[s.dot, k === i ? { width: 18, backgroundColor: colors.brandPrimary } : { backgroundColor: colors.border }]} />
                  ))}
                </View>
                <View style={s.right}>
                  <Pressable onPress={finish} hitSlop={10} testID="home-tour-skip">
                    <Text style={s.skip}>{t("Passer")}</Text>
                  </Pressable>
                  <Pressable onPress={() => (last ? finish() : setI(i + 1))} hitSlop={10} testID="home-tour-next" style={[s.nextBtn, { backgroundColor: colors.brandPrimary }]}>
                    <Text style={[s.next, { color: colors.onBrandPrimary }]}>{t(last ? "Terminer" : "Suivant")}</Text>
                  </Pressable>
                </View>
              </View>
            </Animated.View>
          </>
        ) : (
          <View style={[s.dim, { left: 0, right: 0, top: 0, bottom: 0 }]} />
        )}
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
  pg: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 0 },
  pgText: { fontFamily: fonts.semibold, fontSize: fs.small, color: c.muted },
  right: { flexDirection: "row", alignItems: "center", gap: 18 },
  bubble: { position: "absolute", left: 16, right: 16, borderRadius: radii.card, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14, gap: 6, shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 22, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  step: { fontFamily: fonts.semibold, fontSize: fs.text },
  title: { fontFamily: fonts.semibold, fontSize: fs.heading, lineHeight: 25, color: c.onSurface },
  text: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  tip: { position: "absolute", width: 14, height: 14, transform: [{ rotate: "45deg" }], borderRadius: 2 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: radii.round },
  nextBtn: { height: 40, paddingHorizontal: 18, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  skipTop: { position: "absolute", paddingHorizontal: 14, height: 34, borderRadius: radii.round, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
  skipTopText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.night },
  skip: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  next: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
