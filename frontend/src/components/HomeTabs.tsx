// L'accueil en deux pages, comme la Galerie de Xiaomi ou Photos d'Apple : « Écran » (ce que montre l'objet au mur) et
// « Téléphone » (ce que seul le téléphone fait). On passe de l'une à l'autre d'un glissement du doigt ou avec la barre
// flottante en bas ; la page suit le doigt et se pose avec un léger ressort.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/src/components/TText";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export type HomeTab = { key: string; label: string; icon: string };

export function HomeTabs({ tabs, index, onChange, render }: { tabs: HomeTab[]; index: number; onChange: (i: number) => void; render: (i: number) => React.ReactNode }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: W } = useWindowDimensions();
  const x = useRef(new Animated.Value(-index * W)).current;
  const live = useRef({ index, W, onChange, n: tabs.length });
  live.current = { index, W, onChange, n: tabs.length };
  // les pages déjà ouvertes restent montées (le retour est instantané), les autres se dessinent à la première visite
  const [seen, setSeen] = useState<Set<number>>(() => new Set([index]));
  useEffect(() => {
    setSeen((p) => (p.has(index) ? p : new Set([...p, index])));
    Animated.spring(x, { toValue: -index * W, useNativeDriver: true, damping: 24, stiffness: 220, mass: 0.9 }).start();
  }, [index, W, x]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        // seulement un vrai geste horizontal (l'aperçu de l'écran garde ses propres glissements, il répond avant)
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.6,
        onPanResponderGrant: () => x.stopAnimation(),
        onPanResponderMove: (_e, g) => {
          const { index: i, W: w, n } = live.current;
          let v = -i * w + g.dx;
          if (v > 0) v /= 3;
          if (v < -(n - 1) * w) v = -(n - 1) * w + (v + (n - 1) * w) / 3;
          x.setValue(v);
        },
        onPanResponderRelease: (_e, g) => {
          const { index: i, W: w, n, onChange: change } = live.current;
          let to = i;
          if ((g.dx < -w * 0.2 || g.vx < -0.5) && i < n - 1) to = i + 1;
          else if ((g.dx > w * 0.2 || g.vx > 0.5) && i > 0) to = i - 1;
          Animated.spring(x, { toValue: -to * w, velocity: g.vx, useNativeDriver: true, damping: 24, stiffness: 220, mass: 0.9 }).start();
          if (to !== i) {
            Haptics.selectionAsync().catch(() => undefined);
            change(to);
          }
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: -live.current.index * live.current.W, useNativeDriver: true }).start(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const TAB_W = 112;
  const knob = x.interpolate({ inputRange: tabs.map((_, i) => -i * W).reverse(), outputRange: tabs.map((_, i) => i * TAB_W).reverse(), extrapolate: "clamp" });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, overflow: "hidden" }} {...pan.panHandlers}>
        <Animated.View style={{ flex: 1, flexDirection: "row", width: W * tabs.length, transform: [{ translateX: x }] }}>
          {tabs.map((tb, i) => {
            // pendant le geste, la page qui part recule un peu et pâlit, celle qui arrive s'avance (comme les pages d'iOS)
            const range = [-(i + 1) * W, -i * W, -(i - 1) * W];
            const scale = x.interpolate({ inputRange: range, outputRange: [0.94, 1, 0.94], extrapolate: "clamp" });
            const opacity = x.interpolate({ inputRange: range, outputRange: [0.45, 1, 0.45], extrapolate: "clamp" });
            return (
              <Animated.View key={tb.key} style={{ width: W, flex: 1, opacity, transform: [{ scale }] }} testID={`home-page-${tb.key}`}>
                {seen.has(i) ? render(i) : null}
              </Animated.View>
            );
          })}
        </Animated.View>
      </View>
      {/* barre flottante : une pastille, l'onglet actif en couleur, qui glisse avec la page */}
      <View pointerEvents="box-none" style={[s.barWrap, { bottom: insets.bottom + 14 }]}>
        <View style={[s.bar, { backgroundColor: scheme === "dark" ? "rgba(44,44,46,0.96)" : "rgba(255,255,255,0.97)", width: TAB_W * tabs.length + 8 }]} testID="home-tabs">
          <Animated.View style={[s.knob, { width: TAB_W, backgroundColor: colors.brandHalo, transform: [{ translateX: knob }] }]} />
          {tabs.map((tb, i) => {
            const on = i === index;
            return (
              <Pressable
                key={tb.key}
                testID={`home-tab-${tb.key}`}
                onPress={() => {
                  if (i === index) return;
                  Haptics.selectionAsync().catch(() => undefined);
                  onChange(i);
                }}
                style={[s.tab, { width: TAB_W }]}
                hitSlop={6}
              >
                <Lucide name={tb.icon as any} size={19} color={on ? colors.brandPrimary : colors.muted} />
                <Text style={[s.tabText, { color: on ? colors.brandPrimary : colors.muted }]}>{tb.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  barWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 30,
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  knob: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: 26 },
  tab: { height: 50, alignItems: "center", justifyContent: "center", gap: 2 },
  tabText: { fontFamily: fonts.semibold, fontSize: 12 },
}));
