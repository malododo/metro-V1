// V14 (UI-03) : le glissement de l'aperçu Transport · Horloge · Maison. L'appli tient elle-même la position : la page suit
// le doigt sur le fil de l'affichage, et dès que le doigt se lève (ou que le geste est coupé, quelle qu'en soit la raison)
// elle va à la page la plus proche. Avant, le défilement d'Android tenait la position et l'appli attendait qu'il annonce la
// fin du geste ; quand il ne l'annonçait pas, l'aperçu restait entre deux écrans (réparé trois fois sans changer ce
// principe : V12, V12.5, V13). Le site a sa version : PagerPan.web.tsx.
import React from "react";
import { GestureDetector, GestureStateManager, usePanGesture } from "react-native-gesture-handler";
import { cancelAnimation, runOnJS, SharedValue, useSharedValue, withSpring } from "react-native-reanimated";

import { useHomeSwipe } from "@/src/components/HomeSwipe";
import { SPRING as APP_SPRING } from "@/src/motion";

export type PagerPanProps = {
  x: SharedValue<number>; // la position : 0, −1 page, −2 pages
  pw: number; // largeur d'une page
  n: number;
  onStart: () => void; // le doigt part de côté
  onLand: (i: number) => void; // la page choisie, au moment où le doigt se lève
  onRest: () => void; // la page est posée
  children: React.ReactElement;
};

/** Le ressort de l'appli, sans dépassement : la page s'arrête pile à sa place. */
export const pagerSpring = () => ({ damping: APP_SPRING.damping, stiffness: APP_SPRING.stiffness, mass: 1, overshootClamping: true });

/** La page où se poser : la voisine après un petit coup rapide ou plus d'un cinquième de la largeur, sinon la même. */
export function pagerTarget(from: number, moved: number, velocity: number, pw: number, n: number): number {
  "worklet";
  let to = from;
  if (moved < -pw * 0.2 || (velocity < -450 && moved < 0)) to = from + 1;
  else if (moved > pw * 0.2 || (velocity > 450 && moved > 0)) to = from - 1;
  return Math.max(0, Math.min(n - 1, to));
}

export function PagerPan({ x, pw, n, onStart, onLand, onRest, children }: PagerPanProps) {
  const home = useHomeSwipe();
  const tag: number | undefined = home?.pan?.handlerTag;
  const w = useSharedValue(pw);
  React.useEffect(() => {
    w.value = pw;
  }, [pw, w]);
  const on = useSharedValue(0); // le doigt tient la page
  const start = useSharedValue(0); // la position au départ du geste
  const from = useSharedValue(0); // la page de départ
  const speed = useSharedValue(0);
  const edge = useSharedValue(0); // poussé au-delà du bout : on passe à l'accueil voisin
  // les fonctions passent par une référence : le geste n'est jamais reconfiguré pendant un appui
  const cb = React.useRef({ onStart, onLand, onRest, go: home?.go });
  cb.current = { onStart, onLand, onRest, go: home?.go };
  const jsStart = React.useCallback(() => cb.current.onStart(), []);
  const jsLand = React.useCallback((i: number) => cb.current.onLand(i), []);
  const jsRest = React.useCallback(() => cb.current.onRest(), []);
  const jsEdge = React.useCallback((d: number) => cb.current.go?.(d > 0 ? 1 : -1), []);
  const SP = pagerSpring(); // un objet simple, lu par le geste
  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-12, 12],
    block: home?.pan, // sans « … » : la fabrication pour Android ne sait pas lire un objet étalé dans un geste
    onBegin: () => {
      "worklet";
      // dès que le doigt se pose sur l'aperçu, le glissement d'un accueil à l'autre est mis de côté pour ce geste
      if (tag != null) GestureStateManager.fail(tag);
    },
    onActivate: () => {
      "worklet";
      cancelAnimation(x);
      on.value = 1;
      start.value = x.value;
      from.value = Math.max(0, Math.min(n - 1, Math.round(-x.value / w.value)));
      speed.value = 0;
      edge.value = 0;
      runOnJS(jsStart)();
    },
    onUpdate: (e: { translationX: number; velocityX: number }) => {
      "worklet";
      if (!on.value) return;
      const last = -(n - 1) * w.value;
      let v = start.value + e.translationX;
      edge.value = v > 48 ? -1 : v < last - 48 ? 1 : 0;
      if (v > 0) v /= 3; // au bout, la page résiste
      if (v < last) v = last + (v - last) / 3;
      x.value = v;
      speed.value = e.velocityX;
    },
    // toujours appelé, que le geste se termine ou qu'il soit coupé : la page ne reste jamais entre deux écrans
    onFinalize: () => {
      "worklet";
      if (!on.value) return;
      on.value = 0;
      const to = pagerTarget(from.value, x.value + from.value * w.value, speed.value, w.value, n);
      x.value = withSpring(-to * w.value, { ...SP, velocity: speed.value }, (done) => {
        "worklet";
        if (done) runOnJS(jsRest)();
      });
      runOnJS(jsLand)(to);
      if (edge.value) runOnJS(jsEdge)(edge.value);
    },
  });
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}
