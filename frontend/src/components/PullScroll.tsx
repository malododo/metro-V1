// V12.5.6 (V13, point 2 « Feuilles et défilement ») : le défilement vertical de l'accueil, avec « tirer pour mettre à
// jour » qui ne part que d'un NOUVEAU geste commencé tout en haut. On remonte la page : elle s'arrête en haut ; c'est un
// second tirage qui met à jour (avant, la suite du même geste relançait tout).
// Et le bord de l'écran ne s'étire plus (overScrollMode « never ») : en glissant d'un écran à l'autre dans l'aperçu,
// le doigt qui descend un peu faisait descendre puis remonter toute la page (le « knockback » vu par Malo). Pendant
// qu'un doigt est posé sur l'aperçu (PullGate), le tirage n'est permis que si le geste est franchement vertical.
import React, { useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView } from "react-native";

import { HomeVScroll } from "@/src/components/HomeSwipe";

export type PullGate = { held: boolean; set: (held: boolean) => void; listen: (f: (held: boolean) => void) => () => void };
export function makePullGate(): PullGate {
  const fs = new Set<(held: boolean) => void>();
  const g: PullGate = {
    held: false,
    set: (held) => {
      if (g.held === held) return;
      g.held = held;
      fs.forEach((f) => f(held));
    },
    listen: (f) => {
      fs.add(f);
      return () => {
        fs.delete(f);
      };
    },
  };
  return g;
}

type Props = React.ComponentProps<typeof ScrollView> & {
  refreshing: boolean;
  onRefresh: () => void;
  tintColor?: string;
  progressViewOffset?: number;
  gate?: PullGate;
};

export const PullScroll = React.forwardRef<any, Props>(function PullScroll({ refreshing, onRefresh, tintColor, progressViewOffset, gate, onScroll, onScrollBeginDrag, onScrollEndDrag, onMomentumScrollEnd, ...props }, ref) {
  const y = useRef(0);
  const [free, setFree] = useState(true); // le geste en cours a commencé tout en haut
  const [held, setHeld] = useState(false);
  useEffect(() => (gate ? gate.listen(setHeld) : undefined), [gate]);
  const atTop = () => y.current <= 1;
  return (
    <HomeVScroll
      ref={ref}
      {...props}
      overScrollMode="never"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} enabled={(free && !held) || refreshing} tintColor={tintColor} progressViewOffset={progressViewOffset} />}
      onScroll={(e) => {
        y.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      }}
      onScrollBeginDrag={(e) => {
        y.current = e.nativeEvent.contentOffset.y;
        if (!atTop() && free) setFree(false);
        onScrollBeginDrag?.(e);
      }}
      onScrollEndDrag={(e) => {
        y.current = e.nativeEvent.contentOffset.y;
        if (atTop() && !free) setFree(true);
        onScrollEndDrag?.(e);
      }}
      onMomentumScrollEnd={(e) => {
        y.current = e.nativeEvent.contentOffset.y;
        if (atTop() && !free) setFree(true);
        onMomentumScrollEnd?.(e);
      }}
    />
  );
});
