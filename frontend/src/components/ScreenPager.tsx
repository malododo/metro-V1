// L'aperçu de l'accueil en deux pages, Transport et Horloge, qui suivent le doigt (comme les pages de l'écran d'accueil
// d'un téléphone) : on voit l'autre écran arriver pendant le geste, puis il se pose avec un léger ressort.
// Sous l'aperçu, une petite capsule « Transport · Horloge » dont le curseur glisse avec la page.
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const PAGES: DisplayMode[] = ["transport", "clock"];

export function ScreenPager({ mode, onChange, renderPage, left, right, testID }: {
  mode: DisplayMode;
  onChange: (m: DisplayMode) => void;
  renderPage: (m: DisplayMode) => React.ReactNode;
  left?: React.ReactNode; // à gauche de la capsule (« Données démo »)
  right?: React.ReactNode; // à droite de la capsule (bouton partager)
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const [w, setW] = useState(screenW - 32);
  const idx = mode === "clock" ? 1 : 0;
  const x = useRef(new Animated.Value(-idx * w)).current;
  const live = useRef({ idx, w, onChange });
  live.current = { idx, w, onChange };
  const settle = (to: number, velocity = 0) => {
    Animated.spring(x, { toValue: -to * live.current.w, velocity, useNativeDriver: true, damping: 22, stiffness: 210, mass: 0.9 }).start();
  };
  // changement venu d'ailleurs (capsule, planning, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    settle(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, w]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.4,
        onPanResponderGrant: () => x.stopAnimation(),
        onPanResponderMove: (_e, g) => {
          const { idx: i, w: W } = live.current;
          let v = -i * W + g.dx;
          if (v > 0) v = v / 3; // au bord : ça résiste un peu
          if (v < -W) v = -W + (v + W) / 3;
          x.setValue(v);
        },
        onPanResponderRelease: (_e, g) => {
          const { idx: i, w: W, onChange: change } = live.current;
          let to = i;
          if ((g.dx < -W * 0.22 || g.vx < -0.45) && i === 0) to = 1;
          else if ((g.dx > W * 0.22 || g.vx > 0.45) && i === 1) to = 0;
          settle(to, g.vx * W);
          if (to !== i) {
            Haptics.selectionAsync().catch(() => undefined);
            change(PAGES[to]);
          }
        },
        onPanResponderTerminate: () => settle(live.current.idx),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const knob = x.interpolate({ inputRange: [-w, 0], outputRange: [104, 0], extrapolate: "clamp" });

  return (
    <View testID={testID}>
      <View style={{ overflow: "hidden", borderRadius: 4 }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} {...pan.panHandlers}>
        <Animated.View style={{ flexDirection: "row", width: w * 2, transform: [{ translateX: x }] }}>
          {PAGES.map((p) => (
            <View key={p} style={{ width: w }} testID={`pager-${p}`}>
              {renderPage(p)}
            </View>
          ))}
        </Animated.View>
      </View>
      <View style={s.bar}>
        <View style={{ flex: 1, alignItems: "flex-start" }}>{left}</View>
        <View style={[s.tabs, { backgroundColor: colors.surfaceTertiary }]} testID="mode-switch">
          <Animated.View style={[s.knob, { backgroundColor: colors.surface, transform: [{ translateX: knob }] }]} />
          {PAGES.map((p, i) => (
            <Pressable
              key={p}
              testID={`mode-${p}`}
              onPress={() => {
                if (i === live.current.idx) return;
                Haptics.selectionAsync().catch(() => undefined);
                onChange(p);
              }}
              style={s.tab}
              hitSlop={6}
            >
              <Text style={[s.tabText, { color: i === idx ? colors.onSurface : colors.muted }]}>{t(p === "clock" ? "Horloge" : "Transport")}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flex: 1, alignItems: "flex-end" }}>{right}</View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  bar: { flexDirection: "row", alignItems: "center", marginTop: 12 },
  tabs: { flexDirection: "row", borderRadius: 18, padding: 3, width: 214 },
  knob: { position: "absolute", left: 3, top: 3, width: 104, height: 30, borderRadius: 15, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  tab: { width: 104, height: 30, alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: fonts.semibold, fontSize: 14 },
}));
