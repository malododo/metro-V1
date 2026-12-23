// L'accueil en deux pages, comme la Galerie de Xiaomi ou Photos d'Apple : « Écran » (ce que montre l'objet au mur) et
// « Téléphone » (ce que seul le téléphone fait). On passe de l'une à l'autre d'un glissement du doigt ou avec la barre
// flottante en bas ; la page suit le doigt et se pose avec un léger ressort.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, Extrapolation, interpolate, runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme, radii, ink } from "@/src/theme";
import { haptic, reduceMotionNow } from "@/src/a11y";
import { SPRING as APP_SPRING } from "@/src/motion";
import { HomeSwipeContext, stripHold } from "@/src/components/HomeSwipe";

// `tint` : couleur du texte et de l'icône quand l'onglet est choisi ; `halo` : couleur du curseur derrière lui.
// Sans l'un ni l'autre : la couleur de l'appli (bleu) — c'est le cas de l'onglet Téléphone.
export type HomeTab = { key: string; label: string; icon: string; tint?: string; halo?: string };

// V12.1 : le haut de la pilule au-dessus du bas sûr de l'écran (14 de marge + 4 + 46 + 4) ; l'accueil s'arrête 16 points
// au-dessus
export const PILL_TOP = 68;

// V14 (point 5, une seule façon de bouger) : le ressort de l'appli (src/motion.ts), qui suit aussi la Vitesse des
// animations — avant, l'accueil avait le sien (24 / 220 / 0,9)

// V11 (Q02) : le glissement d'un accueil à l'autre passe par la gestion des gestes native (et non plus par le fil
// JavaScript) : la direction se décide dans les premiers millimètres — 8 px de côté avant 12 px en hauteur : on change
// d'accueil, sinon la page défile — et ne change plus jusqu'au lever du doigt ; la page suit le doigt sur le fil de
// l'affichage, sans retard ; un petit coup rapide suffit (vitesse), même sur une courte distance.
export function HomeTabs({ tabs, index, onChange, render, locked = false }: { tabs: HomeTab[]; index: number; onChange: (i: number) => void; render: (i: number) => React.ReactNode; locked?: boolean }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: W } = useWindowDimensions();
  const SPRING = { damping: APP_SPRING.damping, stiffness: APP_SPRING.stiffness, mass: 1 }; // un objet simple pour les worklets
  const x = useSharedValue(-index * W);
  const start = useSharedValue(0);
  const cur = useSharedValue(index);
  const wv = useSharedValue(W);
  const n = tabs.length;
  // les pages déjà ouvertes restent montées (le retour est instantané), les autres se dessinent à la première visite
  const [seen, setSeen] = useState<Set<number>>(() => new Set([index]));
  // V10.5 : l'autre page se dessine en coulisse juste après l'ouverture, pour qu'elle arrive déjà prête au premier
  // glissement (sinon son contenu apparaissait en fondu pendant la transition)
  useEffect(() => {
    const id = setTimeout(() => setSeen(new Set(tabs.map((_, i) => i))), 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setSeen((p) => (p.has(index) ? p : new Set([...p, index])));
    cur.value = index;
    wv.value = W;
    x.value = reduceMotionNow() ? withTiming(-index * W, { duration: 0 }) : withSpring(-index * W, SPRING);
  }, [index, W, x, cur, wv]);

  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const settle = useCallback((to: number) => {
    haptic("select");
    changeRef.current(to);
  }, []);
  // V11 suite, point 7 : pendant la modification des raccourcis, la page ne change pas d'onglet sous le doigt
  // V11 (téléphone) : le geste n'est jamais reconfiguré pendant un appui (ça coupait l'appui long d'un raccourci) ;
  // le verrou est une valeur lue par le geste
  const lockedSV = useSharedValue(locked ? 1 : 0);
  useEffect(() => {
    lockedSV.value = locked ? 1 : 0;
  }, [locked, lockedSV]);
  const heldG = useSharedValue(0); // ce geste a commencé sur une bande qui défile de côté
  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    onActivate: () => {
      "worklet";
      heldG.value = stripHold.value;
      if (heldG.value) return;
      cancelAnimation(x);
      start.value = x.value;
    },
    onUpdate: (e) => {
      "worklet";
      if (lockedSV.value || heldG.value) return;
      const w = wv.value;
      let v = start.value + e.translationX;
      if (v > 0) v /= 3; // au bord, la page résiste
      if (v < -(n - 1) * w) v = -(n - 1) * w + (v + (n - 1) * w) / 3;
      x.value = v;
    },
    onDeactivate: (e) => {
      "worklet";
      const w = wv.value;
      const i = cur.value;
      if (heldG.value) {
        heldG.value = 0;
        return; // la page n'a pas bougé : rien à reposer
      }
      // V12.5.12 : arrêté parce que le doigt est sur une bande qui défile de côté : la page revient à sa place
      if (lockedSV.value || stripHold.value) {
        x.value = withSpring(-i * w, SPRING);
        return;
      }
      const moved = x.value + i * w; // déplacement depuis la page de départ
      let to = i;
      if ((moved < -w * 0.18 || e.velocityX < -450) && i < n - 1) to = i + 1;
      else if ((moved > w * 0.18 || e.velocityX > 450) && i > 0) to = i - 1;
      x.value = withSpring(-to * w, { ...SPRING, velocity: e.velocityX });
      if (to !== i) {
        cur.value = to;
        runOnJS(settle)(to);
      }
    },
  });

  // les bandes qui défilent dans la page passent la main ici, à leur bout (src/components/HomeSwipe.tsx)
  const swipe = React.useMemo(
    () => ({
      pan,
      go: (d: 1 | -1) => {
        const to = Math.max(0, Math.min(n - 1, cur.value + d));
        if (to !== cur.value) settle(to);
      },
    }),
    [pan, n, cur, settle],
  );
  const TAB_W = 76; // V11 : les dessins seuls, sans les mots (le nom reste lu par le lecteur d'écran)

  return (
    <View style={{ flex: 1 }}>
      <HomeSwipeContext.Provider value={swipe}>
        <GestureDetector gesture={pan}>
          <View style={{ flex: 1, overflow: "hidden" }} testID="home-pager">
            <Pages x={x} W={W} tabs={tabs} seen={seen} render={render} />
          </View>
        </GestureDetector>
      </HomeSwipeContext.Provider>
      {/* barre flottante : une pastille, l'onglet actif en couleur, qui glisse avec la page */}
      <View pointerEvents="box-none" style={[s.barWrap, { bottom: insets.bottom + 14 }]}>
        <View style={[s.bar, { backgroundColor: scheme === "dark" ? "rgba(44,44,46,0.96)" : "rgba(255,255,255,0.97)", width: TAB_W * tabs.length + 8 }]} testID="home-tabs">
          {/* un curseur par onglet, tous au même endroit : celui de la page affichée apparaît, les autres s'effacent
              (le fondu d'une couleur à l'autre ne peut pas passer par le moteur natif, l'opacité si) */}
          {tabs.map((tb, i) => (
            <Knob key={`knob-${tb.key}`} x={x} W={W} i={i} n={n} tabW={TAB_W} color={tb.halo ?? colors.brandHalo} style={s.knob} />
          ))}
          {tabs.map((tb, i) => {
            const on = i === index;
            return (
              <Pressable
                key={tb.key}
                testID={`home-tab-${tb.key}`}
                onPress={() => {
                  if (i === index) return;
                  haptic("select");
                  onChange(i);
                }}
                style={[s.tab, { width: TAB_W }]}
                hitSlop={6}
                accessibilityRole="tab"
                accessibilityLabel={tb.label}
                accessibilityState={{ selected: on }}
              >
                <Lucide name={tb.icon as any} size={23} color={on ? tb.tint ?? colors.brandPrimary : colors.muted} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

// les pages côte à côte, qui suivent le doigt ; celle qui part s'assombrit à peine (comme l'appli Photos)
function Pages({ x, W, tabs, seen, render }: { x: SharedValue<number>; W: number; tabs: HomeTab[]; seen: Set<number>; render: (i: number) => React.ReactNode }) {
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View style={[{ flex: 1, flexDirection: "row", width: W * tabs.length }, row]}>
      {tabs.map((tb, i) => (
        <View key={tb.key} style={{ width: W, flex: 1, overflow: "hidden" }} testID={`home-page-${tb.key}`}>
          {seen.has(i) ? render(i) : null}
          <Shade x={x} W={W} i={i} />
        </View>
      ))}
    </Animated.View>
  );
}

function Shade({ x, W, i }: { x: SharedValue<number>; W: number; i: number }) {
  const st = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [-(i + 1) * W, -i * W, -(i - 1) * W], [0.12, 0, 0.12], Extrapolation.CLAMP) }));
  return <Animated.View pointerEvents="none" style={[{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: ink.black }, st]} />;
}

// un curseur par onglet, tous au même endroit : celui de la page affichée apparaît, les autres s'effacent
function Knob({ x, W, i, n, tabW, color, style }: { x: SharedValue<number>; W: number; i: number; n: number; tabW: number; color: string; style: any }) {
  const st = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, [-(i + 1) * W, -i * W, -(i - 1) * W], [0, 1, 0], Extrapolation.CLAMP),
    transform: [{ translateX: interpolate(-x.value / W, [0, n - 1], [0, (n - 1) * tabW], Extrapolation.CLAMP) }],
  }));
  return <Animated.View pointerEvents="none" style={[style, { width: tabW, backgroundColor: color }, st]} />;
}

const useStyles = makeStyles((c) => ({
  barWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: radii.round, // V14 (UI-02) : ronde jusqu'au bout (54 de haut)
    shadowColor: ink.black,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  knob: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: radii.round },
  tab: { height: 46, alignItems: "center", justifyContent: "center" },
}));
