// Apparition douce (fondu + léger glissement vers le haut), décalée par `delay` : les cartes arrivent l'une après l'autre.
import React, { useEffect, useRef } from "react";
import { Animated, Easing } from "react-native";
import { move } from "@/src/motion";

export function Appear({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    move(a, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a, delay]);
  return <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>{children}</Animated.View>;
}
