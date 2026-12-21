// V12 (point 18, « Un raccourci s'ouvre depuis sa place ») : la page grandit depuis le raccourci touché, et y revient en
// fermant. Une carte de la couleur des pages part du raccourci et couvre l'écran (0,3 s) ; la page s'ouvre alors en
// fondu par-dessus (le lien porte « via=tile », voir app/_layout.tsx). Au retour, la carte se replie dans le raccourci
// (0,25 s). « Réduire les animations » : rien de tout ça, la page s'ouvre simplement.
import { useFocusEffect } from "expo-router";
import React, { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Dimensions, StyleSheet } from "react-native";
import Animated, { Easing, makeMutable, runOnJS, useAnimatedStyle, withTiming } from "react-native-reanimated";

import { reduceMotionNow } from "@/src/a11y";
import { DUR } from "@/src/motion";
import { useTheme, radii } from "@/src/theme";

type Rect = { x: number; y: number; w: number; h: number };
let cur: { rect: Rect; open: boolean } | null = null;
let ver = 0;
const subs = new Set<() => void>();
const notify = () => {
  ver++;
  subs.forEach((f) => f());
};
// V12.0.2 (fluidité) : l'animation tourne sur le fil de l'affichage (reanimated), plus sur celui de l'appli : elle ne
// saccade plus quand l'accueil ou la page qui s'ouvre travaillent en même temps
const k = makeMutable(0);
const rx = makeMutable(0);
const ry = makeMutable(0);
const rw = makeMutable(0);
const rh = makeMutable(0);

/** Ajoute « via=tile » à un lien (la page s'ouvre alors en fondu, par-dessus la carte qui a grandi) */
export const viaTile = (to: string) => `${to}${to.includes("?") ? "&" : "?"}via=tile`;

/** Ouvre une page depuis un raccourci : `ref` est la vue du raccourci, `nav` ouvre la page */
export function openFrom(ref: any, nav: (to: string) => void, to: string) {
  if (reduceMotionNow() || (globalThis as any).__STATIC || !ref?.measureInWindow) return nav(to);
  ref.measureInWindow((x: number, y: number, w: number, h: number) => {
    if (!w || !h) return nav(to);
    cur = { rect: { x, y, w, h }, open: true };
    rx.value = x;
    ry.value = y;
    rw.value = w;
    rh.value = h;
    k.value = 0;
    notify();
    const go = () => nav(viaTile(to));
    k.value = withTiming(1, { duration: DUR.open, easing: Easing.out(Easing.cubic) }, (done) => {
      if (done) runOnJS(go)();
    });
  });
}

/** La carte qui grandit puis se replie : à poser une fois sur l'accueil, par-dessus tout */
export function OpenFromLayer() {
  const { colors } = useTheme();
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => ver,
    () => ver,
  );
  const [, force] = useState(0);
  const back = useRef(false);
  const { width: W, height: H } = Dimensions.get("window");
  const style = useAnimatedStyle(() => {
    const t = k.value;
    return {
      left: rx.value * (1 - t),
      top: ry.value * (1 - t),
      width: rw.value + (W - rw.value) * t,
      height: rh.value + (H - rh.value) * t,
      borderRadius: radii.tile * (1 - t),
      opacity: t < 0.15 ? t / 0.15 : 1,
    };
  });
  const done = useCallback(() => {
    cur = null;
    back.current = false;
    force((n) => n + 1);
  }, []);
  useFocusEffect(
    useCallback(() => {
      // l'accueil revient : la carte se replie dans le raccourci
      if (!cur?.open || back.current) return;
      back.current = true;
      k.value = withTiming(0, { duration: DUR.close, easing: Easing.inOut(Easing.cubic) }, () => runOnJS(done)());
    }, [done]),
  );
  if (!cur) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { right: undefined, bottom: undefined, backgroundColor: colors.surfaceSecondary, zIndex: 50, elevation: 50 },
        style,
      ]}
    />
  );
}
