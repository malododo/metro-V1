// 10.0 (animations, planche 14 « Les minutes défilent ») : quand un nombre change (5 → 4 min), l'ancien glisse vers le
// haut et s'efface pendant que le nouveau monte d'en dessous, comme un compteur. Le premier affichage ne bouge pas.
// « Réduire les animations » : le nombre change sur place. Le lecteur d'écran ne lit que la valeur du moment.
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleProp, TextStyle, View } from "react-native";

import { useReduceMotion } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { DUR, EASE, stillFrame } from "@/src/motion";

export function Rolling({ value, style, testID }: { value: string | number; style?: StyleProp<TextStyle>; testID?: string }) {
  const reduce = useReduceMotion();
  const cur = String(value);
  const frame = stillFrame("roll"); // banc d'essai : { value, prev, k, h } (seul le nombre qui vaut `value` est arrêté)
  const still = frame && frame.value === cur ? frame : null;
  const [prev, setPrev] = useState<string | null>(still?.prev ?? null);
  const last = useRef(cur);
  const k = useRef(new Animated.Value(still?.k ?? 1)).current; // 0 : le changement commence, 1 : posé
  const [h, setH] = useState(still?.h ?? 0);

  useEffect(() => {
    if (cur === last.current) return;
    const old = last.current;
    last.current = cur;
    if (reduce || !h) return setPrev(null);
    // V11 suite n°2, bug 3 : l'ancien chiffre est toujours effacé, que l'animation aille au bout ou soit coupée (nouvelle
    // minute, appli en arrière-plan) ; avant, coupée, elle laissait les deux nombres l'un sur l'autre (« 4:23 », « 5 min »)
    k.stopAnimation();
    setPrev(old);
    k.setValue(0);
    const done = setTimeout(() => setPrev(null), 600);
    Animated.timing(k, { toValue: 1, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start(() => {
      clearTimeout(done);
      setPrev(null);
    });
    return () => clearTimeout(done);
  }, [cur, reduce, h, k]);

  const up = k.interpolate({ inputRange: [0, 1], outputRange: [0, -h] });
  const fromBelow = k.interpolate({ inputRange: [0, 1], outputRange: [h, 0] });
  return (
    <View style={{ overflow: "hidden" }} onLayout={(e) => setH(e.nativeEvent.layout.height)} testID={testID}>
      <Animated.View style={prev != null ? { transform: [{ translateY: fromBelow }] } : null}>
        <Text style={style} numberOfLines={1}>{cur}</Text>
      </Animated.View>
      {prev != null ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          // calé à droite et à sa propre largeur : « 10 min » qui devient « 9 min » ne passe pas à la ligne
          style={{ position: "absolute", right: 0, top: 0, opacity: k.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 0.2, 0] }), transform: [{ translateY: up }] }}
        >
          <Text style={style} numberOfLines={1}>{prev}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}
