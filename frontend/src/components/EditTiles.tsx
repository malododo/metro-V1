// V11 suite, point 7 : des raccourcis qu'on bouge et qu'on agrandit au doigt, comme iOS et HyperOS 4.
// Hors modification, les tuiles sont dessinées telles quelles (`render`). En modification (« Modifier les raccourcis »
// dans le menu de l'appui long) : toutes les tuiles bougent un peu, chacune a un « − » pour la retirer et un coin
// pour l'agrandir ; on glisse une tuile, elle suit le doigt, sa place vide reste en pointillés et les autres se
// poussent en direct ; on tire le coin : la tuile change de taille tout de suite.
// Utilisé par Mes transports (une rangée de quatre places) et par Mon écran (deux colonnes).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, LayoutAnimation, LayoutRectangle, PanResponder, PanResponderInstance, Pressable, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { haptic, reduceMotionNow } from "@/src/a11y";
import { t } from "@/src/i18n";
import { setTileDragging } from "@/src/tileEdit";
import { useTheme } from "@/src/theme";

/** Une tuile qui grandit, rétrécit, bouge ou s'en va — toutes les tuiles se replacent ensemble, d'un seul ressort
 * (rien, si « Réduire les animations » est allumé). */
export function springLayout() {
  if (reduceMotionNow()) return;
  LayoutAnimation.configureNext({
    duration: 380,
    create: { type: "easeInEaseOut", property: "opacity", duration: 220 },
    update: { type: "spring", springDamping: 0.82 },
    delete: { type: "easeInEaseOut", property: "scaleXY", duration: 200 },
  });
}

export type Frame = { x: number; y: number; w: number; h: number };

type Props<K extends string> = {
  keys: K[];
  editing: boolean;
  testID: string;
  style: StyleProp<ViewStyle>;
  /** la case de la tuile dans la rangée (sa largeur) */
  cellStyle: (k: K) => StyleProp<ViewStyle>;
  /** où est la tuile visible dans sa case (le « − » et le coin s'y accrochent) */
  frameOf: (k: K, cell: { w: number; h: number }) => Frame;
  /** la tuile ; `still` : une copie qu'on ne touche pas (tuile qui suit le doigt, place vide) */
  render: (k: K, still: boolean) => React.ReactNode;
  onReorder: (keys: K[]) => void;
  onRemove: (k: K) => void;
  canRemove: boolean;
  size: (k: K) => number;
  maxSize: number;
  /** `live` : pendant le geste (on peut refuser : false) ; sinon au lever du doigt */
  onResize: (k: K, size: number, live: boolean) => boolean;
  radius: number;
  trailing?: React.ReactNode;
};

export function EditTiles<K extends string>(p: Props<K>) {
  const { colors, scheme } = useTheme();
  const P = useRef(p);
  P.current = p;
  const layouts = useRef<Partial<Record<K, LayoutRectangle>>>({});
  const [cells, setCells] = useState<Partial<Record<K, { w: number; h: number }>>>({});
  const [drag, setDrag] = useState<{ k: K; x: number; y: number; w: number; h: number } | null>(null);
  const [order, setOrder] = useState<K[]>(p.keys);
  const orderRef = useRef<K[]>(p.keys);
  const settled = useRef(true);
  const pos = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const lift = useRef(new Animated.Value(0)).current;
  const dragRef = useRef<{ k: K; x: number; y: number; w: number; h: number } | null>(null);
  const pans = useRef<Partial<Record<K, PanResponderInstance>>>({});
  const corners = useRef<Partial<Record<K, PanResponderInstance>>>({});

  useEffect(() => {
    if (!drag) {
      orderRef.current = p.keys;
      setOrder(p.keys);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.keys.join("|")]);
  useEffect(() => () => setTileDragging(false), []);

  const dragPan = (k: K) => {
    if (pans.current[k]) return pans.current[k]!;
    const end = () => {
      const start = dragRef.current;
      if (!start) return;
      const L = layouts.current[start.k];
      const done = () => {
        const changed = orderRef.current.join("|") !== P.current.keys.join("|");
        if (changed) P.current.onReorder(orderRef.current);
        dragRef.current = null;
        setDrag(null);
        setTileDragging(false);
      };
      Animated.timing(lift, { toValue: 0, duration: 160, useNativeDriver: false }).start();
      if (!L || reduceMotionNow()) return done();
      Animated.spring(pos, { toValue: { x: L.x - start.x, y: L.y - start.y }, useNativeDriver: false, speed: 22, bounciness: 4 }).start(done);
    };
    const r = PanResponder.create({
      onStartShouldSetPanResponder: () => P.current.editing,
      onMoveShouldSetPanResponder: () => P.current.editing,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        const L = layouts.current[k];
        if (!L) return;
        haptic("medium");
        const start = { k, x: L.x, y: L.y, w: L.width, h: L.height };
        dragRef.current = start;
        orderRef.current = P.current.keys;
        settled.current = true;
        pos.setValue({ x: 0, y: 0 });
        lift.setValue(0);
        Animated.timing(lift, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
        setOrder(P.current.keys);
        setDrag(start);
        setTileDragging(true);
      },
      onPanResponderMove: (_e, g) => {
        const start = dragRef.current;
        if (!start) return;
        pos.setValue({ x: g.dx, y: g.dy });
        if (!settled.current) return;
        const cx = start.x + start.w / 2 + g.dx;
        const cy = start.y + start.h / 2 + g.dy;
        const over = orderRef.current.find((o) => {
          if (o === start.k) return false;
          const R = layouts.current[o];
          return !!R && cx >= R.x && cx <= R.x + R.width && cy >= R.y && cy <= R.y + R.height;
        });
        if (!over) return;
        const next = orderRef.current.filter((o) => o !== start.k);
        const at = next.indexOf(over);
        const was = orderRef.current.indexOf(start.k);
        next.splice(at >= was ? at + 1 : at, 0, start.k);
        if (next.join("|") === orderRef.current.join("|")) return;
        settled.current = false;
        setTimeout(() => (settled.current = true), 280);
        haptic("select");
        springLayout();
        orderRef.current = next;
        setOrder(next);
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
    pans.current[k] = r;
    return r;
  };
  const cornerPan = (k: K) => {
    if (corners.current[k]) return corners.current[k]!;
    const st = { base: 0, applied: 0, dx: 0, dy: 0 };
    const want = (dx: number, dy: number) => {
      const max = P.current.maxSize;
      let s = dx > 30 ? 1 : dx < -30 ? -1 : 0;
      if (max > 1) s += dy > 40 ? 1 : dy < -40 ? -1 : 0;
      return Math.max(0, Math.min(max, st.base + s));
    };
    const r = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        st.base = st.applied = P.current.size(k);
        st.dx = st.dy = 0;
        setTileDragging(true);
      },
      onPanResponderMove: (_e, g) => {
        st.dx = g.dx;
        st.dy = g.dy;
        const w = want(g.dx, g.dy);
        if (w !== st.applied && P.current.onResize(k, w, true)) {
          st.applied = w;
          haptic("select");
        }
      },
      onPanResponderRelease: (_e, g) => {
        setTileDragging(false);
        const max = P.current.maxSize;
        if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) {
          haptic("medium");
          P.current.onResize(k, st.base >= max ? 0 : st.base + 1, false); // un toucher : la taille d'après
          return;
        }
        const w = want(g.dx, g.dy);
        if (w !== st.applied) {
          haptic("medium");
          P.current.onResize(k, w, false);
        }
      },
      // le geste coupé en route (la page, le système) : la taille visée est quand même posée
      onPanResponderTerminate: () => {
        setTileDragging(false);
        const w = want(st.dx, st.dy);
        if ((Math.abs(st.dx) >= 8 || Math.abs(st.dy) >= 8) && w !== st.applied) P.current.onResize(k, w, false);
      },
    });
    corners.current[k] = r;
    return r;
  };

  const list = drag ? order : p.keys;
  const badge = scheme === "dark" ? "#636366" : "#8E8E93";
  const cornerBg = scheme === "dark" ? "#3A3A3C" : "#FFFFFF";
  return (
    <View style={[p.style, { overflow: "visible" }, p.editing && ({ userSelect: "none" } as any)]} testID={p.testID}>
      {list.map((k, i) => {
        const c = cells[k];
        const f = c ? p.frameOf(k, c) : null;
        return (
          <View
            key={k}
            collapsable={false}
            style={p.cellStyle(k)}
            onLayout={(e) => {
              const L = e.nativeEvent.layout;
              layouts.current[k] = L;
              const prev = cells[k];
              if (!prev || Math.abs(prev.w - L.width) > 0.5 || Math.abs(prev.h - L.height) > 0.5) setCells((x) => ({ ...x, [k]: { w: L.width, h: L.height } }) as Partial<Record<K, { w: number; h: number }>>);
            }}
          >
            {/* V11 suite, point 7 : la tuile tenue reste montée à sa place (vidée, en pointillés) : c'est elle qui garde le
                doigt jusqu'au bout du geste (la démonter l'arrêtait net) */}
            {p.editing || drag?.k === k ? (
              <Wobble index={i} still={drag?.k === k}>
                <View {...dragPan(k).panHandlers} testID={drag?.k === k ? `${p.testID}-hole` : `${p.testID}-edit-${k}`}>
                  <View pointerEvents="none" style={drag?.k === k ? { opacity: 0 } : undefined}>
                    {p.render(k, true)}
                  </View>
                  {drag?.k === k && f ? (
                    <View pointerEvents="none" style={{ position: "absolute", left: f.x, top: f.y, width: f.w, height: f.h, borderRadius: p.radius, borderWidth: 2, borderStyle: "dashed", borderColor: colors.muted }} />
                  ) : null}
                </View>
                {f && drag?.k !== k ? (
                  <>
                    <Pressable
                      testID={`${p.testID}-remove-${k}`}
                      onPress={() => {
                        if (!p.canRemove) return;
                        haptic("select");
                        springLayout();
                        p.onRemove(k);
                      }}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={t("Retirer")}
                      style={[st.minus, { left: f.x - 8, top: f.y - 8, backgroundColor: badge, opacity: p.canRemove ? 1 : 0.4 }]}
                    >
                      <View style={st.minusBar} />
                    </Pressable>
                    <View
                      {...cornerPan(k).panHandlers}
                      testID={`${p.testID}-corner-${k}`}
                      accessibilityRole="button"
                      accessibilityLabel={t(p.size(k) >= p.maxSize ? "Réduire" : "Agrandir")}
                      hitSlop={{ top: 10, left: 10, right: 10, bottom: 10 }}
                      style={[st.corner, { left: f.x + f.w - 14, top: f.y + f.h - 14, backgroundColor: cornerBg }]}
                    >
                      <Lucide name="arrow-down-right" size={13} color={colors.brandPrimary} />
                    </View>
                  </>
                ) : null}
              </Wobble>
            ) : (
              p.render(k, false)
            )}
          </View>
        );
      })}
      {p.trailing}
      {drag ? (
        <Animated.View
          pointerEvents="none"
          testID={`${p.testID}-lifted`}
          style={[
            st.float,
            {
              left: drag.x,
              top: drag.y,
              width: drag.w,
              transform: [...pos.getTranslateTransform(), { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }, { rotate: lift.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-2.5deg"] }) }],
              shadowOpacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0, 0.28] }) as any,
            },
          ]}
        >
          {p.render(drag.k, true)}
        </Animated.View>
      ) : null}
    </View>
  );
}

// les tuiles en modification bougent un peu, chacune à contretemps de sa voisine
function Wobble({ index, children, still = false }: { index: number; children: React.ReactNode; still?: boolean }) {
  const r = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotionNow() || still) return;
    const d = index % 2 ? -1 : 1;
    const step = (to: number) => Animated.timing(r, { toValue: to, duration: 130, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(d), step(-d)]));
    loop.start();
    return () => {
      loop.stop();
      r.setValue(0);
    };
  }, [index, r, still]);
  return <Animated.View style={{ transform: [{ rotate: r.interpolate({ inputRange: [-1, 1], outputRange: ["-1.3deg", "1.3deg"] }) }] }}>{children}</Animated.View>;
}

const st = StyleSheet.create({
  minus: { position: "absolute", width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", zIndex: 3, borderWidth: 1.5, borderColor: "#FFFFFF" },
  minusBar: { width: 10, height: 2.2, borderRadius: 1.1, backgroundColor: "#FFFFFF" },
  corner: { position: "absolute", width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", zIndex: 3, shadowColor: "#000", shadowOpacity: 0.22, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 4 },
  float: { position: "absolute", zIndex: 30, elevation: 20, shadowColor: "#000", shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
});
