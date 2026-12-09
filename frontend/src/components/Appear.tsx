// Apparition douce (fondu + léger glissement vers le haut), décalée par `delay` : les cartes arrivent l'une après l'autre.
import React, { useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import { DUR, EASE, move } from "@/src/motion";

// V13 (point 20, épuré) : une seule entrée douce pour tout ce qui arrive ensemble — plus de décalage d'une carte à
// l'autre (« delay » est gardé pour ne rien casser, mais ignoré) ; un fondu et 6 points de montée, en 0,3 s
export function Appear({ children }: { children: React.ReactNode; delay?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    move(a, { toValue: 1, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start();
  }, [a]);
  return <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>{children}</Animated.View>;
}
