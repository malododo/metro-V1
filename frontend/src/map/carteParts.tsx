// V14 (ARCH-02) : les morceaux de la carte : Me prévenir pour un passage, glisser une fiche, les ronds et les repères.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, View } from "react-native";
import { Line, MODE_LABEL, TransitMode } from "@/src/api";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { Sheet } from "@/src/components/Sheet";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { t } from "@/src/i18n";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { DUR, EASE, move, SPRING } from "@/src/motion";
import { useStyles } from "@/src/map/carteStyles";

// V13 : une feuille qu'on tire au doigt, vers le haut (onUp : elle s'agrandit) comme vers le bas (onDown : elle se réduit,
// ou se ferme si closeOnDown). Elle suit le doigt, puis revient en place ou part, sans rebond.
export function useSheetDrag(o: { onUp?: (dy: number) => void; onDown?: (dy: number) => void; closeOnDown: () => boolean; shown: string | null }) {
  const y = useRef(new Animated.Value(0)).current;
  const h = useRef(320);
  const cb = useRef(o);
  cb.current = o;
  const panHandlers = useMemo(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
    // le déplacement affiché : vers le haut, freiné (et borné)
    const seen = (dy: number) => (dy > 0 ? dy : Math.max(-140, dy * (cb.current.onUp ? 0.45 : 0.12)));
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dy) > 14 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(seen(g.dy)),
      onPanResponderRelease: (_e, g) => {
        const up = g.dy < -40 || (g.vy < -0.7 && g.dy < -12);
        const down = g.dy > Math.min(120, h.current / 3) || (g.vy > 0.8 && g.dy > 20);
        if (up && cb.current.onUp) {
          haptic("select");
          cb.current.onUp(seen(g.dy));
          back();
        } else if (down && cb.current.onDown) {
          if (cb.current.closeOnDown()) {
            move(y, { toValue: h.current + 60, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start(() => cb.current.onDown?.(g.dy));
          } else {
            haptic("select");
            cb.current.onDown(seen(g.dy));
            back();
          }
        } else back();
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [y]);
  useEffect(() => {
    if (o.shown) y.setValue(0);
  }, [o.shown, y]);
  return { y, panHandlers, onLayout: (e: any) => (h.current = e.nativeEvent.layout.height) };
}

// V12 suite : une fiche du bas qu'on tire vers le bas (par la barre ou n'importe où) suit le doigt ; au-delà d'un tiers de
// sa hauteur, ou d'un geste vif, elle se ferme, sinon elle revient en douceur
export function useDragToClose(onClose: () => void, shown: string | null) {
  const y = useRef(new Animated.Value(0)).current;
  const h = useRef(320);
  const close = useRef(onClose);
  close.current = onClose;
  const panHandlers = useMemo(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(g.dy > 0 ? g.dy : g.dy / 8),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > h.current / 3 || (g.vy > 0.9 && g.dy > 20)) {
          move(y, { toValue: h.current + 60, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start(() => close.current());
        } else back();
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [y]);
  useEffect(() => {
    if (shown) y.setValue(0);
  }, [shown, y]);
  return { y, panHandlers, onLayout: (e: any) => (h.current = e.nativeEvent.layout.height) };
}

// ------------------------------------------------------------ dessins des repères
export function StopDot({ big, color, on, name, showName, dark }: { big: boolean; color: string; on: boolean; name: string; showName: boolean; dark: boolean }) {
  const size = on ? 22 : big ? 15 : 10;
  return (
    <View style={{ width: 30, height: 30, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: big || on ? color : ink.white,
          borderWidth: big || on ? (on ? 4 : 2.5) : 2,
          borderColor: big || on ? ink.white : "#7A7A80",
          shadowColor: ink.black,
          shadowOpacity: 0.25,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 1 },
          elevation: 3,
        }}
      />
      {showName ? (
        <Text
          numberOfLines={1}
          style={{
            position: "absolute",
            left: 24,
            top: 7,
            width: 150,
            fontFamily: fonts.semibold,
            fontSize: on ? fs.small : fs.micro,
            color: dark ? ink.white : ink.night,
            textShadowColor: dark ? "rgba(0,0,0,0.9)" : "rgba(255,255,255,0.95)",
            textShadowRadius: 3,
          }}
        >
          {name}
        </Text>
      ) : null}
    </View>
  );
}

export function MeDot() {
  const acc = useTheme().colors.brandPrimary; // V11 (Q04) : la couleur de l'appli
  return (
    <View style={{ width: 26, height: 26, borderRadius: radii.round, backgroundColor: acc + "2E", alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 14, height: 14, borderRadius: radii.round, backgroundColor: acc, borderWidth: 2.5, borderColor: ink.white }} />
    </View>
  );
}

export function Pin({ color }: { color: string }) {
  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: 30, height: 30, borderRadius: radii.round, backgroundColor: color, borderWidth: 3, borderColor: ink.white, alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: ink.black, shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }}>
        <View style={{ width: 8, height: 8, borderRadius: radii.round, backgroundColor: ink.white }} />
      </View>
      <View style={{ width: 3, height: 12, backgroundColor: color, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
    </View>
  );
}

export function MiniBadge({ line }: { line: Line }) {
  return (
    <View style={{ minWidth: 20, height: 18, paddingHorizontal: 4, borderRadius: line.mode === "metro" ? 9 : line.mode === "bus" ? 3 : 5, backgroundColor: line.color || "#888", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: fs.micro, color: line.text_color || ink.white }} numberOfLines={1}>
        {line.code}
      </Text>
    </View>
  );
}
