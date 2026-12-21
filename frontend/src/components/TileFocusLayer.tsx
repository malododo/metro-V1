// V11 suite n°2, point 3 (planches A, C, E, F, HyperOS 3) : ce qui s'affiche par-dessus l'accueil flou pendant l'appui
// long sur un raccourci — le raccourci soulevé, net ; une fois le doigt levé sans bouger, le menu en verre au-dessus
// (Changer, Modifier l'accueil, Retirer) et l'arc blanc du coin. Tirer l'arc (ou toucher − et +) change la taille :
// le flou part, une pastille « Large · 2 places » reste au-dessus du raccourci, « Plus de place : retirez-en un » si ça
// ne tient pas. Toucher à côté (ou retour) ferme tout.
import { DUR, RESIZE_SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { closeTileFocus, TileAction, useTileEdit } from "@/src/tileEdit";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";

const MENU: { key: TileAction; label: string; icon: string; danger?: boolean }[] = [
  { key: "settings", label: "Régler", icon: "sliders-horizontal" },
  { key: "change", label: "Changer", icon: "repeat" },
  { key: "edit", label: "Modifier l’accueil", icon: "square-pen" },
  { key: "remove", label: "Retirer", icon: "trash-2", danger: true },
];
const MENU_W = 236;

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
  // 12/12 (vidéo HyperOS de Malo) : pendant qu'on tire l'arc, la case elle-même prend la taille visée et s'étire, les
  // voisins se rangent ; l'arc reste accroché au coin de la case et bouge AVEC elle, au même rythme (pas sous le doigt).
  const gx = useSharedValue(0); // le cadre de la case (dans la couche) : l'arc est à son coin bas-droit
  const gy = useSharedValue(0);
  const gw = useSharedValue(1);
  const gh = useSharedValue(1);
  const apiRef = useRef(api);
  const backdropDown = useRef(false);
  apiRef.current = api;
  const arcMove = React.useCallback((dx: number, dy: number) => apiRef.current?.onArcMove(dx, dy), []);
  const arcEnd = React.useCallback(() => apiRef.current?.onArcEnd(), []);
  const arc = usePanGesture({
    minDistance: 0,
    onUpdate: (e) => {
      "worklet";
      runOnJS(arcMove)(e.translationX, e.translationY);
    },
    onDeactivate: () => {
      "worklet";
      runOnJS(arcEnd)();
    },
  });
  const arcStyle = useAnimatedStyle(() => ({ transform: [{ translateX: gx.value + gw.value - 30 }, { translateY: gy.value + gh.value - 30 }] }));
  const focusId = focus ? `${focus.owner}:${focus.key}` : "";
  // une nouvelle tuile en main : aucun doigt n'est encore « posé dans la couche »
  React.useEffect(() => {
    backdropDown.current = false;
  }, [focusId]);
  const shownFor = useRef("");
  // le cadre de la taille d'aujourd'hui (dans la couche) ; doigt levé, tout y va
  const goal = focus ? { x: focus.rect.x - origin.x + focus.frame.x, y: focus.rect.y - origin.y + focus.frame.y, w: focus.frame.w, h: focus.frame.h } : null;
  React.useLayoutEffect(() => {
    if (!goal) return;
    if (shownFor.current !== focusId || reduceMotionNow()) {
      shownFor.current = focusId;
      gx.value = goal.x;
      gy.value = goal.y;
      gw.value = goal.w;
      gh.value = goal.h;
    } else {
      // 12/12 : le ressort de la vidéo, comme la case (TileGrid) : l'arc reste sur son coin pendant qu'elle s'étire
      gx.value = withSpring(goal.x, RESIZE_SPRING);
      gy.value = withSpring(goal.y, RESIZE_SPRING);
      // V14 (20/12) : la tuile qui rapetisse prend sa taille tout de suite (TileGrid) ; l'arc aussi, pour rester sur son coin
      gw.value = goal.w < gw.value - 0.5 ? goal.w : withSpring(goal.w, RESIZE_SPRING);
      gh.value = goal.h < gh.value - 0.5 ? goal.h : withSpring(goal.h, RESIZE_SPRING);
    }
  }, [goal?.x, goal?.y, goal?.w, goal?.h, focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!focus || !api) return <View ref={ref} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={() => ref.current?.measureInWindow((x: number, y: number) => setOrigin({ x, y }))} />;
  const r = { x: focus.rect.x - origin.x, y: focus.rect.y - origin.y, w: focus.rect.w, h: focus.rect.h };
  const f = focus.frame;
  const dark = scheme === "dark";
  const glass = dark ? "rgba(44,44,46,0.94)" : "rgba(248,248,251,0.95)";
  const menu = MENU.filter((o) => o.key !== "settings" || !!api.canSettings);
  const menuH = menu.length * 52 + 12;
  const above = r.y + f.y - 14 - menuH > 40;
  const menuTop = above ? r.y + f.y - 14 - menuH : r.y + f.y + f.h + 14;
  const menuLeft = Math.max(12, Math.min(r.x + f.x - 10, win.width - MENU_W - 12));
  const pillTop = r.y + f.y - 50 > 30 ? r.y + f.y - 50 : r.y + f.y + f.h + 12;
  const pillLeft = Math.max(12, Math.min(r.x + f.x + f.w / 2 - 95, win.width - 190 - 12));
  const showCopy = focus.phase === "lift" || focus.phase === "menu";
  const interactive = focus.phase !== "lift";
  return (
    <View
      ref={ref}
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      onLayout={() => ref.current?.measureInWindow((x: number, y: number) => setOrigin({ x, y }))}
      // un doigt qui se POSE dans la couche (et pas celui, déjà posé, de l'appui long)
      onTouchStart={() => (backdropDown.current = true)}
      testID="tile-focus"
    >
      {/* Le fond qui ferme le menu.
          - V14 (vidéo de Malo du 20/12, 19 h 24) : il apparaît SOUS le doigt de l'appui long ; il ne ferme que sur un
            toucher commencé après l'ouverture du menu.
          - V14 (vidéo de 19 h 58 : « quand je rappuie longtemps ça marche plus ») : il ne couvre plus la tuile. Il entoure
            sa place (quatre bandes) : un nouveau toucher sur la tuile va à la tuile elle-même ; un appui long rouvre son
            menu, un toucher bref le ferme (src/components/PhoneShortcuts.tsx). Partout ailleurs, il ferme. */}
      {interactive
        ? (() => {
            const tx = r.x + f.x;
            const ty = r.y + f.y;
            const close = () => {
              const fresh = backdropDown.current;
              backdropDown.current = false;
              if (fresh) closeTileFocus();
            };
            const bands = [
              { key: "top", left: 0, top: 0, right: 0, height: Math.max(0, ty) },
              { key: "bottom", left: 0, top: ty + f.h, right: 0, bottom: 0 },
              { key: "left", left: 0, top: ty, width: Math.max(0, tx), height: f.h },
              { key: "right", left: tx + f.w, top: ty, right: 0, height: f.h },
            ];
            return bands.map(({ key, ...b }) => (
              <Pressable key={key} style={[{ position: "absolute" }, b]} onPress={close} testID={key === "top" ? "tile-focus-backdrop" : `tile-focus-backdrop-${key}`} accessibilityLabel={t("Fermer")} />
            ));
          })()
        : null}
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
          {menu.map((o) => {
            const off = o.key === "remove" && !api.canRemove;
            const c = o.danger ? ink.red : colors.onSurface;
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
      {interactive ? (
        <GestureDetector gesture={arc}>
          <Animated.View collapsable={false} hitSlop={14} style={[st.arc, { left: 0, top: 0 }, arcStyle]} testID="tile-arc" accessibilityRole="adjustable" accessibilityLabel={t("Changer la taille")}>
            <Svg width={40} height={40} viewBox="0 0 40 40">
              <Path d="M34 10 A24 24 0 0 1 10 34" stroke="rgba(0,0,0,0.25)" strokeWidth={8} fill="none" strokeLinecap="round" />
              <Path d="M34 10 A24 24 0 0 1 10 34" stroke={ink.white} strokeWidth={5.5} fill="none" strokeLinecap="round" />
            </Svg>
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  copy: { position: "absolute" },
  menu: { position: "absolute", borderRadius: radii.card, borderWidth: 1, paddingVertical: 6, overflow: "hidden", shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 26, shadowOffset: { width: 0, height: 12 }, elevation: 16 },
  item: { height: 52, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18 },
  label: { fontFamily: fonts.medium, fontSize: fs.body },
  pillRow: { position: "absolute", width: 190, alignItems: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: ink.night, borderRadius: radii.round, paddingHorizontal: 6, paddingVertical: 5, shadowColor: ink.black, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 10 },
  pillText: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.white, paddingHorizontal: 4 },
  arc: { position: "absolute", width: 40, height: 40, zIndex: 30 },
});
