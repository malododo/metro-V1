// V11 (Q02) : version web (site, appli web). Sur le web, la gestion des gestes native ne sait pas laisser défiler la page
// et glisser de côté en même temps : le web garde ce glissement-ci (fil JavaScript). Le téléphone utilise HomeTabs.tsx.
// L'accueil en deux pages, comme la Galerie de Xiaomi ou Photos d'Apple : « Écran » (ce que montre l'objet au mur) et
// « Téléphone » (ce que seul le téléphone fait). On passe de l'une à l'autre d'un glissement du doigt ou avec la barre
// flottante en bas ; la page suit le doigt et se pose avec un léger ressort.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme, radii, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { spring, SPRING } from "@/src/motion";
import { strip } from "@/src/components/HomeSwipe";
import { tileEditState } from "@/src/tileEdit";

// `tint` : couleur du texte et de l'icône quand l'onglet est choisi ; `halo` : couleur du curseur derrière lui.
// Sans l'un ni l'autre : la couleur de l'appli (bleu) — c'est le cas de l'onglet Téléphone.
export type HomeTab = { key: string; label: string; icon: string; tint?: string; halo?: string };

// V12.1 : le haut de la pilule au-dessus du bas sûr (voir HomeTabs.tsx)
export const PILL_TOP = 68;

export function HomeTabs({ tabs, index, onChange, render, locked = false }: { tabs: HomeTab[]; index: number; onChange: (i: number) => void; render: (i: number) => React.ReactNode; locked?: boolean }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: W } = useWindowDimensions();
  const x = useRef(new Animated.Value(-index * W)).current;
  const live = useRef({ index, W, onChange, n: tabs.length, locked });
  live.current = { index, W, onChange, n: tabs.length, locked };
  // les pages déjà ouvertes restent montées (le retour est instantané), les autres se dessinent à la première visite
  const [seen, setSeen] = useState<Set<number>>(() => new Set([index]));
  // V10.5 : l'autre page se dessine en coulisse juste après l'ouverture, pour qu'elle arrive déjà prête au premier
  // glissement (sinon son contenu apparaissait en fondu pendant la transition)
  useEffect(() => {
    const id = setTimeout(() => setSeen(new Set(tabs.map((_, i) => i))), 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setSeen((p) => (p.has(index) ? p : new Set([...p, index])));
    spring(x, { toValue: -index * W, useNativeDriver: true, ...SPRING }).start();
  }, [index, W, x]);

  // V11 (Q02) : la direction se décide dans les premiers millimètres et ne change plus : 8 px de côté (jusqu'à ~50° de
  // biais) avant 12 px en hauteur → on change d'accueil ; sinon la page défile jusqu'au lever du doigt. Le glissement
  // passe AVANT la page (phase de capture). Sur une bande qui défile de côté (aperçu des écrans, pastilles), la bande
  // garde le geste, sauf à son bout. Un petit coup rapide suffit.
  const lock = useRef<"h" | "v" | null>(null);
  const t0 = useRef(0);
  const decide = (g: { dx: number; dy: number }) => {
    // V11 suite n°2 : un raccourci tenu, soulevé ou en modification garde le doigt (la page ne change pas d'accueil)
    const te = tileEditState();
    if (live.current.locked || te.dragging || te.focus || te.owner) return false;
    if (lock.current) return lock.current === "h";
    const ax = Math.abs(g.dx);
    const ay = Math.abs(g.dy);
    if (ay >= 12 && ay > ax * 1.19) lock.current = "v";
    else if (ax >= 8 && ax > ay * 0.84) {
      if (strip.active && !((g.dx < 0 && strip.atEnd) || (g.dx > 0 && strip.atStart))) lock.current = "v";
      else lock.current = "h";
    }
    return lock.current === "h";
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => {
          lock.current = null;
          t0.current = Date.now();
          return false;
        },
        onMoveShouldSetPanResponderCapture: (_e, g) => decide(g),
        onMoveShouldSetPanResponder: (_e, g) => decide(g),
        onPanResponderTerminationRequest: () => false,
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
          const quick = Date.now() - t0.current < 260; // un petit coup rapide
          if ((g.dx < -w * 0.18 || g.vx < -0.3 || (quick && g.dx < -36)) && i < n - 1) to = i + 1;
          else if ((g.dx > w * 0.18 || g.vx > 0.3 || (quick && g.dx > 36)) && i > 0) to = i - 1;
          spring(x, { toValue: -to * w, velocity: g.vx, useNativeDriver: true, ...SPRING }).start();
          if (to !== i) {
            haptic("select");
            change(to);
          }
        },
        onPanResponderTerminate: () => Animated.spring(x, { toValue: -live.current.index * live.current.W, useNativeDriver: true }).start(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const TAB_W = 76; // V11 : les dessins seuls, sans les mots (le nom reste lu par le lecteur d'écran)
  const knob = x.interpolate({ inputRange: tabs.map((_, i) => -i * W).reverse(), outputRange: tabs.map((_, i) => i * TAB_W).reverse(), extrapolate: "clamp" });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, overflow: "hidden" }} {...pan.panHandlers}>
        <Animated.View style={{ flex: 1, flexDirection: "row", width: W * tabs.length, transform: [{ translateX: x }] }}>
          {tabs.map((tb, i) => {
            // V10.5 : les deux pages glissent côte à côte, en entier (en-tête compris), sans rétrécir ni pâlir : le
            // bandeau du Téléphone arrive d'un bloc, comme les pages de l'appli Photos ; celle qui part s'assombrit à peine.
            const range = [-(i + 1) * W, -i * W, -(i - 1) * W];
            const shade = x.interpolate({ inputRange: range, outputRange: [0.12, 0, 0.12], extrapolate: "clamp" });
            return (
              <Animated.View key={tb.key} style={{ width: W, flex: 1, overflow: "hidden" }} testID={`home-page-${tb.key}`}>
                {seen.has(i) ? render(i) : null}
                <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: ink.black, opacity: shade }} />
              </Animated.View>
            );
          })}
        </Animated.View>
      </View>
      {/* barre flottante : une pastille, l'onglet actif en couleur, qui glisse avec la page */}
      <View pointerEvents="box-none" style={[s.barWrap, { bottom: insets.bottom + 14 }]}>
        <View style={[s.bar, { backgroundColor: scheme === "dark" ? "rgba(44,44,46,0.96)" : "rgba(255,255,255,0.97)", width: TAB_W * tabs.length + 8 }]} testID="home-tabs">
          {/* un curseur par onglet, tous au même endroit : celui de la page affichée apparaît, les autres s'effacent
              (le fondu d'une couleur à l'autre ne peut pas passer par le moteur natif, l'opacité si) */}
          {tabs.map((tb, i) => (
            <Animated.View
              key={`knob-${tb.key}`}
              pointerEvents="none"
              style={[
                s.knob,
                {
                  width: TAB_W,
                  backgroundColor: tb.halo ?? colors.brandHalo,
                  opacity: x.interpolate({ inputRange: [-(i + 1) * W, -i * W, -(i - 1) * W], outputRange: [0, 1, 0], extrapolate: "clamp" }),
                  transform: [{ translateX: knob }],
                },
              ]}
            />
          ))}
          {tabs.map((tb, i) => {
            const on = i === index;
            return (
              <Pressable
                key={tb.key}
                testID={`home-tab-${tb.key}`}
                onPress={() => {
                  if (i === index) return;
                  haptic("select");
                  onChange(i);
                }}
                style={[s.tab, { width: TAB_W }]}
                hitSlop={6}
                accessibilityRole="tab"
                accessibilityLabel={tb.label}
                accessibilityState={{ selected: on }}
              >
                <Lucide name={tb.icon as any} size={23} color={on ? tb.tint ?? colors.brandPrimary : colors.muted} />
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
    borderRadius: radii.round, // V14 (UI-02) : ronde jusqu'au bout (54 de haut)
    shadowColor: ink.black,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  knob: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: radii.round },
  tab: { height: 46, alignItems: "center", justifyContent: "center" },
}));
