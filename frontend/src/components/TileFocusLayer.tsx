// V11 suite n°2, point 3 (planches A, C, E, F, HyperOS 3) : ce qui s'affiche par-dessus l'accueil flou pendant l'appui
// long sur un raccourci — le raccourci soulevé, net ; une fois le doigt levé sans bouger, le menu en verre au-dessus
// (Changer, Modifier l'accueil, Retirer) et l'arc blanc du coin. Tirer l'arc (ou toucher − et +) change la taille :
// le flou part, une pastille « Large · 2 places » reste au-dessus du raccourci, « Plus de place : retirez-en un » si ça
// ne tient pas. Toucher à côté (ou retour) ferme tout.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { closeTileFocus, TileAction, useTileEdit } from "@/src/tileEdit";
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
    if (phase) appear.value = reduceMotionNow() ? 1 : withTiming(1, { duration: 200 });
  }, [phase, focus?.key, appear]);
  useEffect(() => {
    if (!focus) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (closeTileFocus(), true));
    return () => sub.remove();
  }, [!!focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuStyle = useAnimatedStyle(() => ({ opacity: appear.value, transform: [{ scale: 0.94 + 0.06 * appear.value }] }));
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.06 * Math.min(1, appear.value * 1.6) }] }));
  const api = focus?.api;
  // V13 (09/12, Malo : « ça suit pas mon doigt et ça grésille », puis « réduit mais toujours là ») : l'arc est placé
  // uniquement sur le fil de l'affichage. Pendant qu'on le tire, il ne dépend plus du tout de l'appli : c'est le coin du
  // départ plus le déplacement du doigt, image par image. Avant, sa place venait aussi de l'appli (le nouveau coin à
  // chaque changement de taille), qui arrivait une image après le doigt : un petit saut à chaque fois. Au lâcher, il
  // glisse jusqu'au coin de la taille choisie.
  const cx = useSharedValue(0); // le coin où l'arc est posé (en points de la couche)
  const cy = useSharedValue(0);
  const tx = useSharedValue(0); // le déplacement du doigt
  const ty = useSharedValue(0);
  const goalX = useSharedValue(0); // le coin de la taille d'aujourd'hui
  const goalY = useSharedValue(0);
  const holding = useSharedValue(0);
  const apiRef = useRef(api);
  apiRef.current = api;
  const arcMove = React.useCallback((dx: number, dy: number) => apiRef.current?.onArcMove(dx, dy), []);
  const arcEnd = React.useCallback(() => apiRef.current?.onArcEnd(), []);
  const arc = usePanGesture({
    minDistance: 0,
    onActivate: () => {
      "worklet";
      holding.value = 1;
      cx.value = cx.value + tx.value;
      cy.value = cy.value + ty.value;
      tx.value = 0;
      ty.value = 0;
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
      cx.value = cx.value + tx.value;
      cy.value = cy.value + ty.value;
      tx.value = 0;
      ty.value = 0;
      cx.value = withTiming(goalX.value, { duration: 200 });
      cy.value = withTiming(goalY.value, { duration: 200 });
      runOnJS(arcEnd)();
    },
  });
  const arcStyle = useAnimatedStyle(() => ({ transform: [{ translateX: cx.value + tx.value - 30 }, { translateY: cy.value + ty.value - 30 }] }));
  const focusId = focus ? `${focus.owner}:${focus.key}` : "";
  const shownFor = useRef("");
  // le coin de la taille d'aujourd'hui (dans la couche) ; doigt levé, l'arc y va
  const goal = focus ? { x: focus.rect.x - origin.x + focus.frame.x + focus.frame.w, y: focus.rect.y - origin.y + focus.frame.y + focus.frame.h } : null;
  React.useLayoutEffect(() => {
    if (!goal) return;
    goalX.value = goal.x;
    goalY.value = goal.y;
    if (shownFor.current !== focusId) {
      // un autre raccourci : l'arc apparaît directement à son coin
      shownFor.current = focusId;
      cx.value = goal.x;
      cy.value = goal.y;
      tx.value = 0;
      ty.value = 0;
    } else if (!holding.value) {
      cx.value = withTiming(goal.x, { duration: 200 });
      cy.value = withTiming(goal.y, { duration: 200 });
    }
  }, [goal?.x, goal?.y, focusId]); // eslint-disable-line react-hooks/exhaustive-deps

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
      {focus.phase === "size" ? (
        <View style={[st.pillRow, { top: pillTop, left: pillLeft }]} testID="tile-size">
          {focus.noRoom ? (
            <View style={st.pill} testID="tile-noroom">
              <Text style={st.pillText} numberOfLines={1}>{t("Plus de place : retirez-en un")}</Text>
            </View>
          ) : (
            <View style={st.pill}>
              <Pressable testID="tile-size-minus" hitSlop={8} disabled={!api.canStep(-1)} onPress={() => api.onStep(-1)} style={[st.step, !api.canStep(-1) && { opacity: 0.35 }]}>
                <Lucide name="minus" size={14} color="#FFFFFF" />
              </Pressable>
              <Text style={st.pillText} numberOfLines={1}>{api.sizeLabel()}</Text>
              <Pressable testID="tile-size-plus" hitSlop={8} onPress={() => api.onStep(1)} style={[st.step, !api.canStep(1) && { opacity: 0.35 }]}>
                <Lucide name="plus" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </View>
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
  step: { width: 26, height: 26, borderRadius: 13, backgroundColor: "#3A3A3C", alignItems: "center", justifyContent: "center" },
  arc: { position: "absolute", width: 40, height: 40, zIndex: 30 },
});
