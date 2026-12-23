// V14 (vidéo de Malo du 23/12, 90 images par seconde) : quand une page glisse par-dessus une autre, les deux ont le même gris.
// Rien ne montrait le bord de celle du dessus : ses cartes blanches semblaient coupées net, au milieu de nulle part. Comme sur
// iPhone, la page du dessous s'assombrit un peu pendant que l'autre la couvre, et s'éclaire quand elle revient. L'ombre suit
// la transition elle-même (react-native-screens), sur le fil de l'affichage. Le site a sa version, vide : PageShade.web.tsx.
import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useTransitionProgress } from "react-native-screens";

import { ink, useTheme } from "@/src/theme";

type Progress = { progress: Animated.Value; closing: Animated.Value; goingForward: Animated.Value };

/** L'avancée de la transition, ou rien si la page n'est pas dans une pile (alors : pas d'ombre). */
function useProgress(): Progress | null {
  try {
    return useTransitionProgress() as unknown as Progress;
  } catch {
    return null;
  }
}

export function PageShade({ children }: { children: React.ReactNode }) {
  const p = useProgress();
  const { scheme } = useTheme();
  const opacity = React.useMemo(() => {
    if (!p) return null;
    p.progress.setValue(1); // une page qui n'a jamais bougé (la première) est « arrivée » : sans ombre
    const one = new Animated.Value(1);
    const max = scheme === "dark" ? 0.4 : 0.16;
    const covered = Animated.multiply(Animated.multiply(p.closing, p.goingForward), p.progress); // couverte : 0 → 1
    const back = Animated.multiply(Animated.multiply(Animated.subtract(one, p.closing), Animated.subtract(one, p.goingForward)), Animated.subtract(one, p.progress)); // découverte : 1 → 0
    return Animated.multiply(Animated.add(covered, back), max);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.progress, p?.closing, p?.goingForward, scheme]);
  return (
    <View style={{ flex: 1 }}>
      {children}
      {opacity ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: ink.black, opacity }]} /> : null}
    </View>
  );
}
