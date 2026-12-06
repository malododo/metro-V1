// V12 (point 18, « Un raccourci s'ouvre depuis sa place ») : la page grandit depuis le raccourci touché, et y revient en
// fermant. Une carte de la couleur des pages part du raccourci et couvre l'écran (0,3 s) ; la page s'ouvre alors en
// fondu par-dessus (le lien porte « via=tile », voir app/_layout.tsx). Au retour, la carte se replie dans le raccourci
// (0,25 s). « Réduire les animations » : rien de tout ça, la page s'ouvre simplement.
import { useFocusEffect } from "expo-router";
import React, { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { Animated, Dimensions, Easing, StyleSheet } from "react-native";

import { reduceMotionNow } from "@/src/a11y";
import { DUR } from "@/src/motion";
import { useTheme } from "@/src/theme";

type Rect = { x: number; y: number; w: number; h: number };
let cur: { rect: Rect; open: boolean } | null = null;
let ver = 0;
const subs = new Set<() => void>();
const notify = () => {
  ver++;
  subs.forEach((f) => f());
};
const k = new Animated.Value(0);

/** Ajoute « via=tile » à un lien (la page s'ouvre alors en fondu, par-dessus la carte qui a grandi) */
export const viaTile = (to: string) => `${to}${to.includes("?") ? "&" : "?"}via=tile`;

/** Ouvre une page depuis un raccourci : `ref` est la vue du raccourci, `nav` ouvre la page */
export function openFrom(ref: any, nav: (to: string) => void, to: string) {
  if (reduceMotionNow() || (globalThis as any).__STATIC || !ref?.measureInWindow) return nav(to);
  ref.measureInWindow((x: number, y: number, w: number, h: number) => {
    if (!w || !h) return nav(to);
    cur = { rect: { x, y, w, h }, open: true };
    notify();
    k.setValue(0);
    Animated.timing(k, { toValue: 1, duration: DUR.open, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => nav(viaTile(to)));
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
  useFocusEffect(
    useCallback(() => {
      // l'accueil revient : la carte se replie dans le raccourci
      if (!cur?.open || back.current) return;
      back.current = true;
      Animated.timing(k, { toValue: 0, duration: DUR.close, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => {
        cur = null;
        back.current = false;
        force((n) => n + 1);
      });
    }, []),
  );
  if (!cur) return null;
  const { width: W, height: H } = Dimensions.get("window");
  const r = cur.rect;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          left: k.interpolate({ inputRange: [0, 1], outputRange: [r.x, 0] }),
          top: k.interpolate({ inputRange: [0, 1], outputRange: [r.y, 0] }),
          width: k.interpolate({ inputRange: [0, 1], outputRange: [r.w, W] }),
          height: k.interpolate({ inputRange: [0, 1], outputRange: [r.h, H] }),
          right: undefined,
          bottom: undefined,
          borderRadius: k.interpolate({ inputRange: [0, 1], outputRange: [15, 0] }),
          opacity: k.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
          backgroundColor: colors.surfaceSecondary,
          zIndex: 50,
          elevation: 50,
        },
      ]}
    />
  );
}
