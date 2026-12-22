// V14 (FICHE-02 et FICHE-03, maquettes du lot 7 validées le 22/12) : la feuille d'une station sur la carte, à trois
// hauteurs. On la tire au doigt : posée en bas, réduite (la moitié de l'écran au plus), en grand (elle s'arrête à son
// contenu). Ce qui dépasse défile sous un fondu, en haut et en bas, comme dans les autres feuilles de l'appli
// (src/components/Sheet.tsx) ; la barre et le nom tirent toujours la feuille, la liste seulement quand elle est au bout.
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { GestureDetector, useNativeGesture, usePanGesture } from "react-native-gesture-handler";

import { haptic } from "@/src/a11y";
import { t } from "@/src/i18n";
import { DUR, EASE, move, SPRING, spring } from "@/src/motion";
import { sheetHeight, sheetLand, type SheetSizes, type Snap } from "@/src/map/stopSheetRules";
import { ink, radii, useTheme } from "@/src/theme";

const PAD_TOP = 8; // au-dessus de la barre
const GRAB_H = 21;
const FADE_TOP = 22;
const FADE_BOTTOM = 56;

export function StopSheet(p: {
  id: string; // la station montrée : une autre station repart en réduit
  top: number; // le bord haut de la feuille en grand
  winH: number;
  bottom: number; // la barre du système
  snap: Snap;
  allowBig?: boolean;
  onSnap: (s: Snap) => void;
  onClose: () => void;
  /** fermée (croix, retour, toucher la carte) : elle redescend, puis onGone la retire */
  open: boolean;
  onGone: () => void;
  /** la hauteur réduite, pour que la carte garde la station visible au-dessus */
  onMid?: (h: number) => void;
  head: React.ReactNode;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const full = p.winH - p.top;
  const allowBig = p.allowBig !== false;
  const big = p.snap === 2;
  const [head, setHead] = useState(0);
  const [mid, setMid] = useState<number | null>(null);
  const [bigC, setBigC] = useState<number | null>(null);
  const foot = p.bottom + 14;
  const sizes: SheetSizes = useMemo(() => ({ winH: p.winH, full, head: head ? head + PAD_TOP : 0, foot, mid, big: bigC }), [p.winH, full, head, foot, mid, bigC]);
  const y = useRef(new Animated.Value(full + 40)).current; // 0 : tout en haut
  const at = useRef({ y: full + 40, base: 0, top: true, end: true, scrolls: false, placed: "", closing: false, moved: false, on: false });
  const live = useRef({ sizes, snap: p.snap, allowBig, onSnap: p.onSnap, onClose: p.onClose });
  live.current = { sizes, snap: p.snap, allowBig, onSnap: p.onSnap, onClose: p.onClose };
  useEffect(() => {
    const id = y.addListener((v) => (at.current.y = v.value));
    return () => y.removeListener(id);
  }, [y]);

  // une autre station : ses mesures repartent de zéro, la feuille garde sa place jusqu'à la nouvelle mesure
  const lastId = useRef(p.id);
  if (lastId.current !== p.id) {
    lastId.current = p.id;
    at.current.closing = false;
  }
  useEffect(() => {
    setMid(null);
    setBigC(null);
  }, [p.id]);

  const visible = sheetHeight(p.snap, sizes);
  const midH = sheetHeight(1, sizes);
  const { onMid } = p;
  useEffect(() => {
    if (midH != null) onMid?.(midH);
  }, [midH, onMid]);
  // la place de la feuille : au ressort, dès que sa hauteur est connue ou change
  useEffect(() => {
    if (visible == null || !p.open || at.current.on || at.current.closing) return;
    const to = full - visible;
    if ((globalThis as any).__STATIC) return y.setValue(to);
    at.current.placed = p.id;
    spring(y, { toValue: to, useNativeDriver: true, ...SPRING }).start();
  }, [visible, full, y, p.id, p.open]);
  const gone = useRef(p.onGone);
  gone.current = p.onGone;
  useEffect(() => {
    if (p.open) return;
    if ((globalThis as any).__STATIC || at.current.y >= full) return gone.current();
    const a = move(y, { toValue: full + 40, duration: DUR.small, easing: EASE.in, useNativeDriver: true });
    a.start(({ finished }) => finished && gone.current());
    return () => a.stop();
  }, [p.open, full, y]);

  // la liste : la hauteur visible sous l'en-tête ; en descendant, elle garde la sienne (rien ne se coupe en route)
  const listH = Math.max(0, ((big ? visible : midH) ?? Math.round(p.winH / 2)) - sizes.head);

  const settle = useCallback(
    (h: number, vy: number) => {
      const l = live.current;
      const to = sheetLand(h, vy, l.snap, l.sizes, l.allowBig);
      if (to === -1) {
        at.current.closing = true;
        move(y, { toValue: l.sizes.full + 40, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start(() => {
          at.current.closing = false;
          l.onClose();
        });
        return;
      }
      if (to !== l.snap) {
        haptic("select");
        l.onSnap(to);
      }
      // la même taille, ou une taille pas encore mesurée : elle revient d'abord à une place connue
      const v = sheetHeight(to, l.sizes) ?? sheetHeight(l.snap, l.sizes);
      if (v != null) spring(y, { toValue: l.sizes.full - v, useNativeDriver: true, ...SPRING }).start();
    },
    [y],
  );
  const start = () => {
    y.stopAnimation();
    at.current.base = at.current.y;
    at.current.on = true;
  };
  const drag = (dy: number) => {
    const l = live.current;
    // jamais au-dessus de sa plus grande taille : au-delà, le doigt est freiné
    const topMost = l.allowBig ? Math.max(0, l.sizes.full - (sheetHeight(2, l.sizes) ?? l.sizes.full)) : l.sizes.full - (sheetHeight(1, l.sizes) ?? 0);
    const v = at.current.base + dy;
    y.setValue(v < topMost ? topMost + (v - topMost) / 8 : v);
  };
  const end = (vy: number) => {
    if (!at.current.on) return;
    at.current.on = false;
    settle(live.current.sizes.full - at.current.y, vy);
  };

  const headGesture = usePanGesture({
    runOnJS: true,
    activeOffsetY: [-6, 6],
    failOffsetX: [-24, 24],
    onActivate: () => start(),
    onUpdate: (e: { translationY: number }) => at.current.on && drag(e.translationY),
    onDeactivate: (e: { velocityY: number }) => end(e.velocityY / 1000),
    onFinalize: () => end(0),
  });
  const scrollGesture = useNativeGesture({});
  const from = useRef<number | null>(null);
  const bodyGesture = usePanGesture({
    runOnJS: true,
    activeOffsetY: [-10, 10],
    failOffsetX: [-24, 24],
    simultaneousWith: scrollGesture,
    onBegin: () => {
      from.current = null;
    },
    onUpdate: (e: { translationY: number }) => {
      if (at.current.on) return drag(e.translationY - (from.current ?? 0));
      if (from.current != null) return;
      const down = e.translationY > 0;
      // la liste défile d'abord ; la feuille suit quand elle est au bout (ou quand rien ne défile)
      if (at.current.scrolls && !(down ? at.current.top : at.current.end)) {
        from.current = Number.NaN; // ce geste-là est un défilement, jusqu'au bout
        return;
      }
      from.current = e.translationY;
      start();
    },
    onDeactivate: (e: { velocityY: number }) => end(e.velocityY / 1000),
    onFinalize: () => end(0),
  });

  // les bords : un fondu là où le contenu continue
  const box = useRef({ view: 0, content: 0, y: 0 });
  const [edges, setEdges] = useState({ top: false, bottom: false, fits: true });
  const update = () => {
    const b = box.current;
    const fits = b.content <= b.view + 1;
    const top = !fits && b.y > 2;
    const bottom = !fits && b.y < b.content - b.view - 2;
    at.current.scrolls = !fits;
    at.current.top = b.y <= 2;
    at.current.end = fits || !bottom;
    setEdges((e) => (e.top === top && e.bottom === bottom && e.fits === fits ? e : { top, bottom, fits }));
  };
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    box.current.y = 0;
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, big]);
  const bg = colors.surface;
  const clear = /^#[0-9a-f]{6}$/i.test(bg) ? `${bg}00` : "rgba(255,255,255,0)";

  return (
    <Animated.View pointerEvents={p.open ? "auto" : "none"} style={[st.card, { top: p.top, height: full + 60, backgroundColor: bg, transform: [{ translateY: y }] }]} testID="map-card">
      <View onLayout={(e) => setHead(e.nativeEvent.layout.height)}>
        <GestureDetector gesture={headGesture}>
          <View collapsable={false} style={{ paddingTop: PAD_TOP, paddingHorizontal: 20, paddingBottom: 6 }}>
            <Pressable
              onPress={() => (haptic("select"), p.onSnap(p.snap === 1 && allowBig ? 2 : 1))}
              hitSlop={{ top: 14, bottom: 6, left: 40, right: 40 }}
              style={{ height: GRAB_H }}
              testID="map-card-grab"
              accessibilityRole="button"
              accessibilityLabel={t(big ? "Réduire" : "Agrandir")}
            >
              <View style={[st.grab, { backgroundColor: colors.divider }]} />
            </Pressable>
            {p.head}
          </View>
        </GestureDetector>
      </View>
      <GestureDetector gesture={bodyGesture}>
        <View collapsable={false} style={{ height: listH }}>
          <GestureDetector gesture={scrollGesture}>
            <ScrollView
              ref={scroll}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: p.bottom + 18 }}
              scrollEnabled={!edges.fits && p.snap !== 0}
              overScrollMode="never"
              bounces={false}
              showsVerticalScrollIndicator={false}
              onLayout={(e) => ((box.current.view = e.nativeEvent.layout.height), update())}
              onContentSizeChange={(_w, h) => {
                box.current.content = h;
                (big ? setBigC : setMid)(Math.ceil(h));
                update();
              }}
              onScroll={(e) => ((box.current.y = e.nativeEvent.contentOffset.y), update())}
              scrollEventThrottle={16}
              testID={big ? "map-card-big" : "map-card-mid"}
            >
              {p.children}
            </ScrollView>
          </GestureDetector>
          {edges.top ? <LinearGradient pointerEvents="none" colors={[bg, clear]} style={[st.fade, { top: 0, height: FADE_TOP }]} /> : null}
          {edges.bottom ? <LinearGradient pointerEvents="none" colors={[clear, bg]} style={[st.fade, { bottom: 0, height: FADE_BOTTOM }]} testID="map-card-fade" /> : null}
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  card: { position: "absolute", left: 0, right: 0, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, elevation: 10, shadowColor: ink.black, shadowOpacity: 0.15, shadowRadius: 18, shadowOffset: { width: 0, height: -2 } },
  fade: { position: "absolute", left: 0, right: 0 },
  grab: { alignSelf: "center", width: 38, height: 5, borderRadius: radii.round },
});
