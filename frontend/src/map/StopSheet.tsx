// V14 (FICHE-02 et FICHE-03, maquettes du lot 7 validées le 22/12) : la feuille d'une station sur la carte, à trois
// hauteurs. On la tire au doigt : posée en bas, réduite (la moitié de l'écran au plus), en grand (elle s'arrête à son
// contenu). La barre et le nom tirent toujours la feuille ; la liste ne défile qu'en grand.
// V14 (FICHE-04, vidéo de Malo du 22/12, 90 images par seconde) : le contenu court était remplacé par le long d'un coup, au
// lâcher, et la liste était coupée à la moitié de l'écran pendant qu'on tirait (un vide blanc dessous). Les deux contenus
// sont maintenant posés l'un sur l'autre sur toute la hauteur, et se fondent selon la place de la feuille : le doigt découvre
// la suite, rien ne saute. En réduit, tirer la liste vers le haut agrandit la feuille (comme Plans) au lieu de défiler.
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { GestureDetector, useNativeGesture, usePanGesture } from "react-native-gesture-handler";

import { haptic } from "@/src/a11y";
import { t } from "@/src/i18n";
import { DUR, EASE, move, SPRING, spring } from "@/src/motion";
import { bodyPull, measured, sheetHeight, sheetLand, type SheetSizes, type Snap } from "@/src/map/stopSheetRules";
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
  /** le contenu réduit (false) et le contenu en grand (true) */
  render: (big: boolean) => React.ReactNode;
}) {
  const { colors } = useTheme();
  const full = p.winH - p.top;
  const allowBig = p.allowBig !== false;
  const big = p.snap === 2;
  const [head, setHead] = useState(0);
  // V14 (FICHE-06, vidéo de Malo du 22/12 : « des fois les stations ne s'ouvrent pas ») : chaque mesure porte sa station.
  // Avant, un effet les effaçait à l'ouverture ; quand le contenu (déjà en mémoire) était mesuré avant cet effet, la hauteur
  // était perdue pour de bon et la feuille restait sous l'écran.
  const [midOf, setMidOf] = useState<{ id: string; h: number } | null>(null);
  const [bigOf, setBigOf] = useState<{ id: string; h: number } | null>(null);
  const mid = measured(midOf, p.id);
  const bigC = measured(bigOf, p.id);
  const foot = p.bottom + 14;
  const sizes: SheetSizes = useMemo(() => ({ winH: p.winH, full, head, foot, mid, big: bigC }), [p.winH, full, head, foot, mid, bigC]);
  const y = useRef(new Animated.Value(full + 40)).current; // 0 : tout en haut
  const at = useRef({ y: full + 40, to: Number.NaN, base: 0, top: true, held: true, scrolls: false, closing: false, on: false });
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
    at.current.to = Number.NaN;
  }
  // le grand contenu se prépare juste après l'ouverture (et sa hauteur est déjà connue quand on tire)
  const [ready, setReady] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    setReady(false);
    const h = setTimeout(() => setReady(true), 350);
    return () => clearTimeout(h);
  }, [p.id]);
  const scroll = useRef<any>(null);
  // un seul ressort à la fois, qui part à la vitesse du doigt ; déjà en route vers la même place : on n'y touche pas
  // (relancé à l'arrêt par le rendu suivant, il faisait un à-coup au lâcher)
  const go = useCallback(
    (to: number, vy = 0) => {
      if (at.current.to === to && !vy) return;
      at.current.to = to;
      // amorti juste ce qu'il faut, et jamais plus vite que ce que la distance absorbe : elle se pose sans dépasser
      const most = Math.sqrt(SPRING.stiffness) * Math.abs(to - at.current.y);
      spring(y, { toValue: to, useNativeDriver: true, ...SPRING, damping: SPRING.damping * 1.24, velocity: Math.max(-most, Math.min(most, vy * 1000)) }).start(({ finished }) => {
        // redescendue : la liste, qu'on ne voit plus, repart du haut
        if (finished && live.current.snap !== 2) scroll.current?.scrollTo({ y: 0, animated: false });
      });
    },
    [y],
  );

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
    go(to);
  }, [visible, full, y, go, p.id, p.open]);
  const gone = useRef(p.onGone);
  gone.current = p.onGone;
  useEffect(() => {
    if (p.open) return;
    at.current.to = Number.NaN;
    if ((globalThis as any).__STATIC || at.current.y >= full) return gone.current();
    const a = move(y, { toValue: full + 40, duration: DUR.small, easing: EASE.in, useNativeDriver: true });
    a.start(({ finished }) => finished && gone.current());
    return () => a.stop();
  }, [p.open, full, y]);

  const bodyH = Math.max(0, full - sizes.head);
  const bigH = sheetHeight(2, sizes);
  // la place réduite et la grande, puis le fondu : le contenu réduit s'efface au tout début du chemin
  const yMid = full - (midH ?? Math.round(p.winH / 2));
  const yBig = Math.min(yMid - 1, full - (bigH ?? full));
  const small = allowBig ? y.interpolate({ inputRange: [yMid - Math.max(1, (yMid - yBig) * 0.18), yMid], outputRange: [0, 1], extrapolate: "clamp" }) : 1;
  // V14 (FICHE-05, photo de Malo du 22/12) : posée en bas, il ne reste que le nom et les lignes ; les boutons et la liste
  // apparaissent dès que la feuille monte (avant : le haut des boutons dépassait, coupé net)
  const yLow = full - (sheetHeight(0, sizes) ?? full);
  const shown = y.interpolate({ inputRange: [Math.min(yLow - 1, Math.max(yMid, yLow - 70)), yLow], outputRange: [1, 0], extrapolate: "clamp" });
  const midOver = mid != null && midH != null && sizes.head + mid > midH + 1;
  // le fondu du bas suit le bord de l'écran, quelle que soit la hauteur de la feuille
  const fadeY = y.interpolate({ inputRange: [0, full], outputRange: [bodyH - FADE_BOTTOM, bodyH - FADE_BOTTOM - full] });

  const settle = useCallback(
    (h: number, vy: number) => {
      const l = live.current;
      const to = sheetLand(h, vy, l.snap, l.sizes, l.allowBig);
      if (to === -1) {
        at.current.closing = true;
        at.current.to = Number.NaN;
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
      if (v != null) go(l.sizes.full - v, vy || 0.001);
    },
    [y, go],
  );
  const start = () => {
    y.stopAnimation();
    at.current.base = at.current.y;
    at.current.to = Number.NaN;
    at.current.on = true;
    setReady(true);
    setHeld(true);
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
    setHeld(false);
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
      at.current.held = at.current.top; // où en était la liste quand le doigt s'est posé
    },
    onUpdate: (e: { translationY: number }) => {
      if (at.current.on) return drag(e.translationY - (from.current ?? 0));
      if (from.current != null) return;
      // en grand, la liste défile ; la feuille ne descend que si elle est tout en haut. Ailleurs, on tire la feuille.
      const who = bodyPull(live.current.snap, at.current.scrolls, at.current.held, e.translationY);
      if (who === "wait") return;
      if (who === "scroll") {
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
    setEdges((e) => (e.top === top && e.bottom === bottom && e.fits === fits ? e : { top, bottom, fits }));
  };
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    box.current.y = 0;
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);
  const hide = (on: boolean) => ({ pointerEvents: on ? ("none" as const) : ("auto" as const), accessibilityElementsHidden: on, importantForAccessibility: on ? ("no-hide-descendants" as const) : ("auto" as const), "aria-hidden": on });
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
        <Animated.View collapsable={false} style={{ height: bodyH, overflow: "hidden", opacity: sizes.head && midH != null && yLow - yMid > 1 ? shown : 1 }}>
          <View {...hide(!big)} style={[st.layer, { height: Math.max(0, (bigH ?? full) - sizes.head) }]}>
              <GestureDetector gesture={scrollGesture}>
                <ScrollView
                  ref={scroll}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: p.bottom + 18 }}
                  scrollEnabled={!edges.fits && big && !held}
                  overScrollMode="never"
                  bounces={false}
                  showsVerticalScrollIndicator={false}
                  onLayout={(e) => ((box.current.view = e.nativeEvent.layout.height), update())}
                  onContentSizeChange={(_w, h) => ((box.current.content = h), update())}
                  onScroll={(e) => ((box.current.y = e.nativeEvent.contentOffset.y), update())}
                  scrollEventThrottle={16}
                  testID={big ? "map-card-big" : undefined}
                >
                  <View key={p.id} onLayout={(e) => e.nativeEvent.layout.height > 1 && setBigOf({ id: p.id, h: Math.ceil(e.nativeEvent.layout.height) + p.bottom + 18 })}>{allowBig && (ready || big) ? p.render(true) : null}</View>
                </ScrollView>
              </GestureDetector>
              {edges.top ? <LinearGradient pointerEvents="none" colors={[bg, clear]} style={[st.fade, { top: 0, height: FADE_TOP }]} /> : null}
            </View>
          {/* le contenu réduit, par-dessus, opaque : il s'efface et laisse voir le grand déjà en place */}
          <Animated.View {...hide(big)} style={[st.layer, { height: bodyH, backgroundColor: bg, opacity: small }]} testID={big ? undefined : "map-card-mid"}>
            {/* une ScrollView qui ne défile pas : son contenu garde sa vraie hauteur (dans une vue bornée, la destination
                d'un train se réduisait à rien) */}
            <ScrollView scrollEnabled={false} showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
              <View key={p.id} style={{ paddingHorizontal: 20, paddingBottom: p.bottom + 18 }} onLayout={(e) => setMidOf({ id: p.id, h: Math.ceil(e.nativeEvent.layout.height) })}>
                {p.render(false)}
              </View>
            </ScrollView>
          </Animated.View>
          {held || (big ? edges.bottom : midOver) ? (
            <Animated.View pointerEvents="none" style={[st.fade, { top: 0, height: FADE_BOTTOM, transform: [{ translateY: fadeY }] }]} testID="map-card-fade">
              <LinearGradient colors={[clear, bg]} style={{ flex: 1 }} />
            </Animated.View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  card: { position: "absolute", left: 0, right: 0, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, elevation: 10, shadowColor: ink.black, shadowOpacity: 0.15, shadowRadius: 18, shadowOffset: { width: 0, height: -2 } },
  layer: { position: "absolute", top: 0, left: 0, right: 0 },
  fade: { position: "absolute", left: 0, right: 0 },
  grab: { alignSelf: "center", width: 38, height: 5, borderRadius: radii.round },
});
