// V14 (UI-03) : le glissement de l'aperçu, version du site (fil JavaScript, comme HomeTabs.web.tsx). Même principe que sur
// le téléphone : l'appli tient la position, et la page va toujours à la plus proche quand le doigt se lève.
import React, { useMemo, useRef } from "react";
import { PanResponder, View } from "react-native";
import { cancelAnimation, runOnJS, withSpring } from "react-native-reanimated";

import { strip } from "@/src/components/HomeSwipe";
import { SPRING as APP_SPRING } from "@/src/motion";
import type { PagerPanProps } from "@/src/components/PagerPan";

export const pagerSpring = () => ({ damping: APP_SPRING.damping, stiffness: APP_SPRING.stiffness, mass: 1, overshootClamping: true });

export function PagerPan({ x, pw, n, onStart, onLand, onRest, children }: PagerPanProps) {
  const live = useRef({ x, pw, n, onStart, onLand, onRest });
  live.current = { x, pw, n, onStart, onLand, onRest };
  const g0 = useRef({ x: 0, page: 0, on: false });
  const rest = React.useCallback(() => live.current.onRest(), []);
  const pan = useMemo(() => {
    const end = (dx: number, vx: number) => {
      strip.active = false;
      const { x: p, pw: w, n: count } = live.current;
      if (!g0.current.on) return;
      g0.current.on = false;
      const from = g0.current.page, v = vx * 1000;
      let to = from;
      if (dx < -w * 0.2 || (v < -300 && dx < -8)) to = from + 1;
      else if (dx > w * 0.2 || (v > 300 && dx > 8)) to = from - 1;
      to = Math.max(0, Math.min(count - 1, to));
      p.value = withSpring(-to * w, { ...pagerSpring(), velocity: v }, (done) => {
        "worklet";
        if (done) runOnJS(rest)();
      });
      live.current.onLand(to);
    };
    const mine = (g: { dx: number; dy: number }) => Math.abs(g.dx) >= 8 && Math.abs(g.dx) > Math.abs(g.dy) * 0.84;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => mine(g),
      onMoveShouldSetPanResponderCapture: (_e, g) => mine(g),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { x: p, pw: w, n: count } = live.current;
        cancelAnimation(p);
        g0.current = { x: p.value, page: Math.max(0, Math.min(count - 1, Math.round(-p.value / w))), on: true };
        live.current.onStart();
      },
      onPanResponderMove: (_e, g) => {
        const { x: p, pw: w, n: count } = live.current;
        const last = -(count - 1) * w;
        let v = g0.current.x + g.dx;
        if (v > 0) v /= 3;
        if (v < last) v = last + (v - last) / 3;
        p.value = v;
      },
      onPanResponderRelease: (_e, g) => end(g.dx, g.vx),
      onPanResponderTerminate: (_e, g) => end(g.dx, 0),
    });
  }, [rest]);
  // au bout de l'aperçu, le glissement passe à l'accueil voisin (lu par HomeTabs.web.tsx avant de prendre le geste)
  const touch = () => {
    const page = Math.round(-x.value / pw);
    strip.active = true;
    strip.atStart = page <= 0;
    strip.atEnd = page >= n - 1;
  };
  const done = () => {
    strip.active = false;
  };
  return (
    <View {...pan.panHandlers} onTouchStart={touch} onTouchEnd={done} onTouchCancel={done} onPointerDown={touch} style={{ touchAction: "pan-y" } as any}>
      {children}
    </View>
  );
}
