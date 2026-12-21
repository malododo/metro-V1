// Liste qu'on réordonne au doigt (7.0), comme l'écran « Modifier » d'iOS : on attrape la poignée ≡ d'une ligne, elle se
// soulève et suit le doigt, les autres glissent pour lui faire la place ; on la lâche, l'ordre est enregistré. Les
// lignes peuvent avoir des hauteurs différentes (mesurées). Pendant le geste, la page ne défile plus (ScrollLock).
import { SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, useWindowDimensions, View } from "react-native";

import { ScrollLock } from "@/src/components/IosList";
import { ScrollNudge } from "@/src/components/ScrollLock";
import { useTheme, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";

type Props<T> = {
  items: T[];
  keyOf: (it: T) => string;
  render: (it: T, i: number, handle: React.ReactNode, dragging: boolean) => React.ReactNode;
  onOrder: (keys: string[]) => void;
  separator?: (i: number) => React.ReactNode; // entre la ligne i et la suivante (hors geste)
  /** V11 (page Transport) : un séparateur qui reste visible pendant le geste (le titre « En réserve ») */
  keepSeparator?: (i: number) => boolean;
  testID?: string;
};

export function DragList<T>({ items, keyOf, render, onOrder, separator, keepSeparator, testID }: Props<T>) {
  const { colors } = useTheme();
  const lock = useContext(ScrollLock);
  const nudge = useContext(ScrollNudge);
  const win = useWindowDimensions();
  const winH = useRef(win.height);
  winH.current = win.height;
  const heights = useRef<Record<string, number>>({});
  // V11 : une valeur de position et une de taille par ligne, toujours les mêmes, animées sans le « pilote natif ».
  // Avant, la ligne tenue passait d'une valeur à une autre (lift ↔ shift) avec le pilote natif : sur Android, après le
  // lâché, des lignes restaient décalées ou agrandies (un trou dans « En réserve », une ligne plus large que les autres).
  const shifts = useRef<Record<string, Animated.Value>>({}).current;
  const scales = useRef<Record<string, Animated.Value>>({}).current;
  const [held, setHeld] = useState<string | null>(null);
  const st = useRef({ from: -1, to: -1, keys: [] as string[], dy: 0, y: 0, scrolled: 0, timer: null as any }).current;
  const live = useRef({ items, onOrder });
  live.current = { items, onOrder };
  const shiftOf = (k: string) => (shifts[k] ??= new Animated.Value(0));
  const scaleOf = (k: string) => (scales[k] ??= new Animated.Value(1));

  // où tombe la ligne tenue quand le doigt a bougé de dy
  const slotFor = (from: number, dy: number, keys: string[]) => {
    const h = (k: string) => heights.current[k] ?? 64;
    let to = from;
    let acc = 0;
    if (dy > 0) {
      for (let j = from + 1; j < keys.length; j++) {
        acc += h(keys[j]);
        if (dy > acc - h(keys[j]) / 2) to = j;
        else break;
      }
    } else {
      for (let j = from - 1; j >= 0; j--) {
        acc += h(keys[j]);
        if (-dy > acc - h(keys[j]) / 2) to = j;
        else break;
      }
    }
    return to;
  };
  const layoutShifts = (from: number, to: number, keys: string[]) => {
    const hh = heights.current[keys[from]] ?? 64;
    keys.forEach((k, j) => {
      if (j === from) return;
      const v = from < to && j > from && j <= to ? -hh : from > to && j < from && j >= to ? hh : 0;
      Animated.spring(shiftOf(k), { toValue: v, useNativeDriver: false, ...SPRING }).start();
    });
  };

  const makePan = (key: string) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (_e, g) => {
        if (pending.current) settle(live.current.items.map(keyOf));
        st.keys = live.current.items.map(keyOf);
        st.from = st.to = st.keys.indexOf(key);
        st.dy = 0;
        st.y = g.y0;
        st.scrolled = 0;
        for (const k of st.keys) {
          shiftOf(k).stopAnimation();
          shiftOf(k).setValue(0);
          scaleOf(k).setValue(k === key ? 1.02 : 1);
        }
        lock(true);
        setHeld(key);
        haptic("medium");
        // V11 suite, point 11 : près du haut ou du bas de l'écran, la feuille défile d'elle-même (la ligne reste sous le doigt)
        clearInterval(st.timer);
        if (nudge)
          st.timer = setInterval(() => {
            const edge = 130;
            const v = st.y < edge ? -Math.ceil((edge - st.y) / 14) : st.y > winH.current - edge ? Math.ceil((st.y - (winH.current - edge)) / 14) : 0;
            if (!v) return;
            const d = nudge(v);
            if (d) {
              st.scrolled += d;
              place(st.dy);
            }
          }, 16);
      },
      onPanResponderMove: (_e, g) => {
        st.dy = g.dy;
        st.y = g.moveY;
        place(g.dy);
      },
      onPanResponderRelease: () => finish(true),
      onPanResponderTerminate: () => finish(false),
    });
  // V11 suite, point 11 : la ligne tenue reste entre le haut et le bas de sa liste (au bord, elle résiste un peu, comme sur
  // iOS) ; avant, rien ne l'arrêtait : elle sortait de la liste et même de la feuille
  const place = (fingerDy: number) => {
    const { from, keys } = st;
    const h = (k: string) => heights.current[k] ?? 64;
    let up = 0;
    for (let j = 0; j < from; j++) up += h(keys[j]);
    let down = 0;
    for (let j = from + 1; j < keys.length; j++) down += h(keys[j]);
    const raw = fingerDy + st.scrolled;
    const bounded = raw < -up ? -up + (raw + up) / 4 : raw > down ? down + (raw - down) / 4 : raw;
    shiftOf(keys[from]).setValue(Math.max(-up - 24, Math.min(down + 24, bounded)));
    const to = slotFor(from, Math.max(-up, Math.min(down, raw)), keys);
    if (to !== st.to) {
      st.to = to;
      layoutShifts(from, to, keys);
      haptic("select");
    }
  };
  const finish = (commit: boolean) => {
    clearInterval(st.timer);
    st.timer = null;
    const { from, to, keys } = st;
    // la ligne glisse à sa nouvelle place, puis l'ordre est enregistré (et tout revient à zéro)
    let target = 0;
    if (commit && to !== from) {
      if (to > from) for (let j = from + 1; j <= to; j++) target += heights.current[keys[j]] ?? 64;
      else for (let j = to; j < from; j++) target -= heights.current[keys[j]] ?? 64;
    }
    const heldKey = keys[from];
    Animated.spring(shiftOf(heldKey), { toValue: target, useNativeDriver: false, ...SPRING }).start(() => {
      lock(false);
      if (commit && to !== from) {
        const next = [...keys];
        const [k] = next.splice(from, 1);
        next.splice(to, 0, k);
        // V13 (11/12, Malo : « un saut d'image quand je change l'ordre ») : avant, les décalages revenaient à zéro tout de
        // suite, alors que la liste n'avait pas encore été redessinée dans le nouvel ordre : pendant une image, la ligne
        // lâchée revenait à son ancienne place, puis sautait à la nouvelle. Maintenant les décalages restent tels quels
        // jusqu'à ce que la liste arrive dans le nouvel ordre, et reviennent à zéro dans la même image (voir plus bas).
        pending.current = { keys: next, old: keys.join("|"), timer: setTimeout(() => settle(keys), 700) };
        live.current.onOrder(next);
        setHeld(null);
        return;
      }
      settle(keys);
      setHeld(null);
    });
  };
  const pending = useRef<{ keys: string[]; old: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const settle = (keys: string[]) => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    keys.forEach((k) => {
      shiftOf(k).stopAnimation();
      shiftOf(k).setValue(0);
      scaleOf(k).setValue(1);
    });
  };
  // la liste vient d'arriver dans le nouvel ordre : on efface les décalages avant que l'image ne soit affichée
  const order = items.map(keyOf).join("|");
  useLayoutEffect(() => {
    const p = pending.current;
    // (dans l'ordre voulu, ou dans un autre ordre si la page en décide autrement : la liste a changé, on repart de zéro)
    if (p && order !== p.old) settle(order.split("|"));
  }, [order]); // eslint-disable-line react-hooks/exhaustive-deps
  const pans = useMemo(() => new Map<string, ReturnType<typeof makePan>>(), []);
  const panOf = (k: string) => {
    if (!pans.has(k)) pans.set(k, makePan(k));
    return pans.get(k)!;
  };

  return (
    <View testID={testID}>
      {items.map((it, i) => {
        const k = keyOf(it);
        const me = held === k;
        const handle = (
          <View {...panOf(k).panHandlers} hitSlop={{ top: 12, bottom: 12, left: 16, right: 12 }} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }} testID={`drag-${k}`}>
            <Lucide name="menu" size={22} color={me ? colors.brandPrimary : colors.muted} />
          </View>
        );
        return (
          <Animated.View
            key={k}
            onLayout={(e) => {
              heights.current[k] = e.nativeEvent.layout.height;
            }}
            style={{
              zIndex: me ? 10 : 0,
              elevation: me ? 8 : 0,
              transform: [{ translateY: shiftOf(k) }, { scale: scaleOf(k) }],
              shadowColor: ink.black,
              shadowOpacity: me ? 0.18 : 0,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 6 },
            }}
          >
            {render(it, i, handle, me)}
            {/* V11 (BUG 3) : le trait reste toujours là (caché pendant le geste) : les hauteurs ne changent plus quand on
                attrape une ligne, et aucune ne paraît plus haute que l'autre */}
            {separator && i < items.length - 1 ? <View style={{ opacity: held && !keepSeparator?.(i) ? 0 : 1 }}>{separator(i)}</View> : null}
          </Animated.View>
        );
      })}
    </View>
  );
}
