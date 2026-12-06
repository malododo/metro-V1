// 10.0 (animations) : « Réduire les animations » (notre réglage ou celui du téléphone, src/a11y.ts) appliqué aux
// mouvements de l'appli. Un ressort ou un glissement devient un saut immédiat à sa valeur ; les fondus courts restent.
import { Animated } from "react-native";

import { reduceMotionNow } from "@/src/a11y";

type Val = Animated.Value | Animated.ValueXY;

/** V12 (point 18) : une seule façon de bouger, partout : ouvrir 0,3 s, fermer 0,25 s, appui 0,1 s */
export const DUR = { open: 300, close: 250, press: 100 } as const;

/** Animated.spring, ou un saut immédiat quand on réduit les animations. */
export function spring(v: Val, cfg: Animated.SpringAnimationConfig): Animated.CompositeAnimation {
  return reduceMotionNow() ? Animated.timing(v, { toValue: cfg.toValue as any, duration: 0, useNativeDriver: cfg.useNativeDriver }) : Animated.spring(v, cfg);
}

/** Animated.timing d'un mouvement (glissement, rotation, échelle), ou un saut immédiat quand on réduit les animations. */
export function move(v: Val, cfg: Animated.TimingAnimationConfig): Animated.CompositeAnimation {
  return reduceMotionNow() ? Animated.timing(v, { ...cfg, duration: 0, delay: 0 }) : Animated.timing(v, cfg);
}

/** Captures d'écran du banc d'essai (globalThis.__STATIC) : une animation arrêtée à un instant choisi
 *  (globalThis.__STILL = { zoom, roll, sheetY, cascadeT }). Dans l'appli, toujours undefined. */
export function stillFrame<K extends "zoom" | "roll" | "sheetY" | "cascadeT">(key: K): any {
  const g = globalThis as any;
  return g.__STATIC ? g.__STILL?.[key] : undefined;
}
