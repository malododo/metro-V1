// 10.0 (animations) : « Réduire les animations » (notre réglage ou celui du téléphone, src/a11y.ts) appliqué aux
// mouvements de l'appli. Un ressort ou un glissement devient un saut immédiat à sa valeur ; les fondus courts restent.
import { Animated, Easing } from "react-native";

import { getA11y, MotionSpeed, reduceMotionNow } from "@/src/a11y";

type Val = Animated.Value | Animated.ValueXY;

/** V12 (point 18) : une seule façon de bouger, partout : ouvrir 0,3 s, fermer 0,25 s, appui 0,1 s.
 *  V13 (point 20, « plus fluide, plus logique, plus épuré ») : la grammaire entière de l'appli, et plus aucune durée
 *  écrite à la main ailleurs — trois vitesses (appui 0,1 s ; petit changement 0,2 s ; ouverture 0,3 s, fermeture
 *  0,25 s), deux mouvements : un ralenti en fin de course (EASE.out) pour ce qui arrive, et un ressort doux, sans rebond
 *  visible (SPRING), pour ce qui suit le doigt ou se remet en place. */
// 9/12 (Malo : « un réglage pour la vitesse des animations ») : Réglages › Accessibilité › Vitesse des animations.
// Chaque durée est multipliée par le facteur choisi au moment où l'animation part ; le ressort ralentit d'autant
// (raideur ÷ k², amorti ÷ k : il garde la même forme, sans rebond).
export const MOTION_SPEEDS: { value: MotionSpeed; label: string; k: number }[] = [
  { value: "rapide", label: "Rapide", k: 0.75 },
  { value: "normale", label: "Normale", k: 1 },
  { value: "douce", label: "Douce", k: 1.35 },
  { value: "lente", label: "Lente", k: 1.8 },
];
export function motionK(): number {
  const v = getA11y().motionSpeed ?? "normale";
  return MOTION_SPEEDS.find((x) => x.value === v)?.k ?? 1;
}
const BASE = { open: 300, close: 250, press: 100, small: 200 };
export const DUR = {
  get open() {
    return Math.round(BASE.open * motionK());
  },
  get close() {
    return Math.round(BASE.close * motionK());
  },
  get press() {
    return Math.round(BASE.press * motionK());
  },
  get small() {
    return Math.round(BASE.small * motionK());
  },
};
/** Le freinage d'un carrousel à crans (cadrans de l'Horloge, écrans de l'accueil) : doux, sauf en vitesse « Rapide » */
export const pagerDecel = (): "fast" | "normal" => (motionK() < 0.9 ? "fast" : "normal");
export const EASE = { out: Easing.out(Easing.cubic), in: Easing.in(Easing.cubic), inOut: Easing.inOut(Easing.cubic) };
/** Le ressort de l'appli (Animated et Reanimated) : amorti à 80 %, il se pose sans rebondir. */
export const SPRING = {
  get damping() {
    return 26 / motionK();
  },
  get stiffness() {
    return 260 / (motionK() * motionK());
  },
  mass: 1,
};

/** 12/12 (vidéo HyperOS 4 de Malo, décomposée image par image, 90 i/s) : le dossier qui change de taille suit un
 *  ressort sans rebond (amorti critique, ω ≈ 22 rad/s) : départ en douceur, moitié du chemin à 77 ms, 90 % à 170 ms,
 *  posé vers 230 ms. Les raccourcis (case, voisins, arc) prennent le même. Suit la Vitesse des animations. */
export const RESIZE_SPRING = {
  get damping() {
    return 44 / motionK();
  },
  get stiffness() {
    return 480 / (motionK() * motionK());
  },
  mass: 1,
  overshootClamping: true,
};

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
