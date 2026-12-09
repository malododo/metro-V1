// V11 suite n°2, point 3 (planches A, C, E, F, HyperOS 3) : ce qui s'affiche par-dessus l'accueil flou pendant l'appui
// long sur un raccourci — le raccourci soulevé, net ; une fois le doigt levé sans bouger, le menu en verre au-dessus
// (Changer, Modifier l'accueil, Retirer) et l'arc blanc du coin. Tirer l'arc (ou toucher − et +) change la taille :
// le flou part, une pastille « Large · 2 places » reste au-dessus du raccourci, « Plus de place : retirez-en un » si ça
// ne tient pas. Toucher à côté (ou retour) ferme tout.
import { DUR } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { closeTileFocus, patchTileFocus, TileAction, useTileEdit } from "@/src/tileEdit";
import { fonts, useTheme } from "@/src/theme";

const MENU: { key: TileAction; label: string; icon: string; danger?: boolean }[] = [
  { key: "change", label: "Changer", icon: "repeat" },
  { key: "edit", label: "Modifier l’accueil", icon: "square-pen" },
  { key: "remove", label: "Retirer", icon: "trash-2", danger: true },
];
const MENU_W = 236;
const MENU_H = 3 * 52 + 12;

export function TileFocusLayer() {
  const { focus } = useTileEdit();
  const { scheme, colors } = useTheme();
  const win = useWindowDimensions();
  const ref = useRef<any>(null);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });
  const appear = useSharedValue(0);
  const phase = focus?.phase ?? null;
  useEffect(() => {
    appear.value = 0;
    if (phase) appear.value = reduceMotionNow() ? 1 : withTiming(1, { duration: DUR.small });
  }, [phase, focus?.key, appear]);
  useEffect(() => {
    if (!focus) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (closeTileFocus(), true));
    return () => sub.remove();
  }, [!!focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuStyle = useAnimatedStyle(() => ({ opacity: appear.value, transform: [{ scale: 0.94 + 0.06 * appear.value }] }));
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.06 * Math.min(1, appear.value * 1.6) }] }));
  const api = focus?.api;
  // V13 (09/12, Malo : « regarde comment HyperOS 4 fait ») : comme sur HyperOS, le raccourci change de taille EN
  // CONTINU sous le doigt. Pendant qu'on tire le coin, une copie du raccourci suit exactement le doigt (son fond s'étire,
  // son contenu grandit ou rapetisse avec lui), bornée entre sa plus petite et sa plus grande taille ; les voisins se
  // rangent dès qu'une nouvelle taille est franchie. Au lâcher, la copie glisse jusqu'à la taille choisie et le vrai
  // raccourci reprend sa place. Tout est calculé sur le fil de l'affichage (rien ne dépend de l'appli pendant le geste).
  const lx = useSharedValue(0); // le cadre au départ du geste (gauche, haut, largeur, hauteur), dans la couche
  const ly = useSharedValue(0);
  const lw = useSharedValue(0);
  const lh = useSharedValue(0);
  const tx = useSharedValue(0); // le déplacement du doigt
  const ty = useSharedValue(0);
  const gx = useSharedValue(0); // le cadre de la taille d'aujourd'hui
  const gy = useSharedValue(0);
  const gw = useSharedValue(1);
  const gh = useSharedValue(1);
  const minW = useSharedValue(0);
  const minH = useSharedValue(0);
  const maxW = useSharedValue(9999);
  const maxH = useSharedValue(9999);
  const holding = useSharedValue(0);
  const liveSV = useSharedValue(0); // 1 du début du geste jusqu'à ce que la copie soit posée
  const apiRef = useRef(api);
  apiRef.current = api;
  const arcMove = React.useCallback((dx: number, dy: number) => apiRef.current?.onArcMove(dx, dy), []);
  const arcEnd = React.useCallback(() => apiRef.current?.onArcEnd(), []);
  const setLive = React.useCallback((on: boolean) => {
    if (on) {
      const b = apiRef.current?.bounds?.();
      if (b) {
        minW.value = b.minW;
        minH.value = b.minH;
        maxW.value = b.maxW;
        maxH.value = b.maxH;
      }
    }
    patchTileFocus({ live: on });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const arc = usePanGesture({
    minDistance: 0,
    onActivate: () => {
      "worklet";
      holding.value = 1;
      liveSV.value = 1;
      // le geste part du cadre tel qu'il est maintenant (y compris s'il glissait encore vers sa place)
      lx.value = gx.value;
      ly.value = gy.value;
      lw.value = gw.value;
      lh.value = gh.value;
      tx.value = 0;
      ty.value = 0;
      runOnJS(setLive)(true);
    },
    onUpdate: (e) => {
      "worklet";
      tx.value = e.translationX;
      ty.value = e.translationY;
      runOnJS(arcMove)(e.translationX, e.translationY);
    },
    onDeactivate: () => {
      "worklet";
      holding.value = 0;
      // la copie part de là où le doigt l'a laissée et glisse jusqu'à la taille choisie
      lw.value = Math.min(maxW.value, Math.max(minW.value, lw.value + tx.value));
      lh.value = Math.min(maxH.value, Math.max(minH.value, lh.value + ty.value));
      tx.value = 0;
      ty.value = 0;
      lx.value = withTiming(gx.value, { duration: DUR.small });
      ly.value = withTiming(gy.value, { duration: DUR.small });
      lw.value = withTiming(gw.value, { duration: DUR.small });
      lh.value = withTiming(gh.value, { duration: DUR.small }, (done) => {
        if (done && !holding.value) {
          liveSV.value = 0;
          runOnJS(setLive)(false);
        }
      });
      runOnJS(arcEnd)();
    },
  });
  // la taille vivante : celle du doigt, bornée
  const liveW = () => {
    "worklet";
    return Math.min(maxW.value, Math.max(minW.value, lw.value + tx.value));
  };
  const liveH = () => {
    "worklet";
    return Math.min(maxH.value, Math.max(minH.value, lh.value + ty.value));
  };
  const live = !!focus?.live;
  const arcStyle = useAnimatedStyle(() => {
    const on = liveSV.value === 1;
    const x = on ? lx.value + liveW() : gx.value + gw.value;
    const y = on ? ly.value + liveH() : gy.value + gh.value;
    return { transform: [{ translateX: x - 30 }, { translateY: y - 30 }] };
  });
  const liveStyle = useAnimatedStyle(() => ({ left: lx.value, top: ly.value, width: liveW(), height: liveH() }));
  // le contenu grandit avec le cadre, depuis son coin haut-gauche (comme les icônes d'un dossier sur HyperOS)
  const liveContent = useAnimatedStyle(() => ({ transform: [{ scale: Math.min(liveW() / Math.max(1, gw.value), liveH() / Math.max(1, gh.value)) }] }));
  const focusId = focus ? `${focus.owner}:${focus.key}` : "";
  const shownFor = useRef("");
  // le cadre de la taille d'aujourd'hui (dans la couche) ; doigt levé, tout y va
  const goal = focus ? { x: focus.rect.x - origin.x + focus.frame.x, y: focus.rect.y - origin.y + focus.frame.y, w: focus.frame.w, h: focus.frame.h } : null;
  React.useLayoutEffect(() => {
    if (!goal) return;
    if (shownFor.current !== focusId || holding.value) {
      shownFor.current = focusId;
      gx.value = goal.x;
      gy.value = goal.y;
      gw.value = goal.w;
      gh.value = goal.h;
    } else {
      gx.value = withTiming(goal.x, { duration: DUR.small });
      gy.value = withTiming(goal.y, { duration: DUR.small });
      gw.value = withTiming(goal.w, { duration: DUR.small });
      gh.value = withTiming(goal.h, { duration: DUR.small });
    }
  }, [goal?.x, goal?.y, goal?.w, goal?.h, focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!focus || !api) return <View ref={ref} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={() => ref.current?.measureInWindow((x: number, y: number) => setOrigin({ x, y }))} />;
  const r = { x: focus.rect.x - origin.x, y: focus.rect.y - origin.y, w: focus.rect.w, h: focus.rect.h };
  const f = focus.frame;
  const dark = scheme === "dark";
  const glass = dark ? "rgba(44,44,46,0.94)" : "rgba(248,248,251,0.95)";
  const above = r.y + f.y - 14 - MENU_H > 40;
  const menuTop = above ? r.y + f.y - 14 - MENU_H : r.y + f.y + f.h + 14;
  const menuLeft = Math.max(12, Math.min(r.x + f.x - 10, win.width - MENU_W - 12));
  const pillTop = r.y + f.y - 50 > 30 ? r.y + f.y - 50 : r.y + f.y + f.h + 12;
  const pillLeft = Math.max(12, Math.min(r.x + f.x + f.w / 2 - 95, win.width - 190 - 12));
  const showCopy = focus.phase === "lift" || focus.phase === "menu";
  const interactive = focus.phase !== "lift";
  return (
    <View ref={ref} pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={() => ref.current?.measureInWindow((x: number, y: number) => setOrigin({ x, y }))} testID="tile-focus">
      {interactive ? <Pressable style={StyleSheet.absoluteFill} onPress={closeTileFocus} testID="tile-focus-backdrop" accessibilityLabel={t("Fermer")} /> : null}
      {showCopy ? (
        <>
          {/* un voile très léger en plus du flou (le flou n'existe pas avant Android 12) */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)" }]} />
          <Animated.View pointerEvents="none" style={[st.copy, { left: r.x, top: r.y, width: r.w, height: r.h }, liftStyle]} testID="tile-focus-copy">
            {api.render()}
          </Animated.View>
        </>
      ) : null}
      {focus.phase === "menu" ? (
        <Animated.View style={[st.menu, { left: menuLeft, top: menuTop, width: MENU_W, backgroundColor: glass, borderColor: dark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.9)" }, menuStyle]} testID="shortcut-menu">
          {MENU.map((o) => {
            const off = o.key === "remove" && !api.canRemove;
            const c = o.danger ? "#FF3B30" : colors.onSurface;
            return (
              <Pressable
                key={o.key}
                testID={`shortcut-menu-${o.key}`}
                onPress={() => (off ? undefined : api.onAction(o.key))}
                style={({ pressed }: { pressed: boolean }) => [st.item, pressed && { backgroundColor: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" }, off && { opacity: 0.35 }]}
              >
                <Lucide name={o.icon as any} size={20} color={c} />
                <Text style={[st.label, { color: c }]} numberOfLines={1}>{t(o.label)}</Text>
              </Pressable>
            );
          })}
        </Animated.View>
      ) : null}
      {/* V13 (09/12, Malo : « la pilule ne sert à rien, c'est lourd ») : plus de pilule − taille + pendant qu'on change la
          taille ; on tire le coin, c'est tout. Seul « Plus de place » reste, quand le raccourci ne tient pas. */}
      {focus.phase === "size" && focus.noRoom ? (
        <View pointerEvents="none" style={[st.pillRow, { top: pillTop, left: pillLeft }]} testID="tile-size">
          <View style={[st.pill, { paddingHorizontal: 12, paddingVertical: 8 }]} testID="tile-noroom">
            <Text style={st.pillText} numberOfLines={1}>{t("Plus de place : retirez-en un")}</Text>
          </View>
        </View>
      ) : null}
      {live ? (
        // la copie qui suit le doigt (le vrai raccourci est caché dessous le temps du geste)
        <Animated.View pointerEvents="none" style={[st.live, { borderRadius: api.radius, backgroundColor: dark ? "rgba(58,58,62,0.62)" : "rgba(255,255,255,0.6)" }, liveStyle]} testID="tile-live">
          <Animated.View style={[{ position: "absolute", left: 0, top: 0, width: f.w, height: f.h, transformOrigin: "left top" } as any, liveContent]}>
            <View style={{ position: "absolute", left: -f.x, top: -f.y, width: r.w, height: r.h }}>{api.render()}</View>
          </Animated.View>
        </Animated.View>
      ) : null}
      {interactive ? (
        <GestureDetector gesture={arc}>
          <Animated.View collapsable={false} hitSlop={14} style={[st.arc, { left: 0, top: 0 }, arcStyle]} testID="tile-arc" accessibilityRole="adjustable" accessibilityLabel={t("Changer la taille")}>
            <Svg width={40} height={40} viewBox="0 0 40 40">
              <Path d="M34 10 A24 24 0 0 1 10 34" stroke="rgba(0,0,0,0.25)" strokeWidth={8} fill="none" strokeLinecap="round" />
              <Path d="M34 10 A24 24 0 0 1 10 34" stroke="#FFFFFF" strokeWidth={5.5} fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  copy: { position: "absolute" },
  menu: { position: "absolute", borderRadius: 24, borderWidth: 1, paddingVertical: 6, overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 26, shadowOffset: { width: 0, height: 12 }, elevation: 16 },
  item: { height: 52, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18 },
  label: { fontFamily: fonts.medium, fontSize: 17 },
  pillRow: { position: "absolute", width: 190, alignItems: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "#1C1C1E", borderRadius: 18, paddingHorizontal: 6, paddingVertical: 5, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 10 },
  pillText: { fontFamily: fonts.semibold, fontSize: 13.5, color: "#FFFFFF", paddingHorizontal: 4 },
  arc: { position: "absolute", width: 40, height: 40, zIndex: 30 },
  live: { position: "absolute", overflow: "hidden", zIndex: 20 },
});
