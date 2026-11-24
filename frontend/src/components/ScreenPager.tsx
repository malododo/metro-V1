// L'aperçu de l'accueil en trois pages, Transport, Horloge et Maison, qui suivent le doigt comme les pages de l'écran
// d'accueil d'un téléphone. Le défilement est natif (il ne dépend pas de l'appli : fluide même quand elle travaille),
// la page qui arrive s'avance pendant que l'autre recule. Dessous, une barre pleine largeur dont chaque onglet est
// au-dessus de sa tuile (Transport, Horloge, Maison) ; son curseur glisse avec la page. V10, point 9 : la barre a le
// dessin d'un « segmented control » d'iPhone (piste grise translucide, curseur blanc, ou gris en sombre), et ce qu'on
// passe en « between » (la ligne « Au mur · vu il y a … ») se place entre l'aperçu et la barre.
import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { tourRef } from "@/src/components/HomeTour";

const LABEL: Record<DisplayMode, string> = { transport: "Transport", clock: "Horloge", home: "Maison" };
export const PAGES: DisplayMode[] = ["transport", "clock", "home"];
// les pages débordent de la marge de l'écran (16 points de chaque côté) : l'ombre du cadre n'est pas coupée sur les bords
const BLEED = 16;
export const TILE_GAP = 10; // même écart que les tuiles dessous : chaque onglet tombe pile au-dessus de la sienne

export function ScreenPager({ mode, onChange, renderPage, between, testID }: {
  mode: DisplayMode;
  onChange: (m: DisplayMode) => void; // une page posée (glissement ou onglet)
  renderPage: (m: DisplayMode) => React.ReactNode;
  between?: React.ReactNode;
  testID?: string;
}) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  const { width: screenW } = useWindowDimensions();
  const [w, setW] = useState(screenW - 32);
  const idx = Math.max(0, PAGES.indexOf(mode));
  const pw = w + 2 * BLEED; // largeur d'une page, marges comprises
  const x = useRef(new Animated.Value(idx * pw)).current;
  const scroller = useRef<any>(null);
  const page = useRef(idx); // la page posée (pour ne pas relancer un défilement déjà fait)
  const [cur, setCur] = useState(idx); // onglet en gras : la page posée
  // changement venu d'ailleurs (onglet, programme, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    if (page.current === idx) {
      scroller.current?.scrollTo({ x: idx * pw, animated: false });
      return;
    }
    page.current = idx;
    setCur(idx);
    scroller.current?.scrollTo({ x: idx * pw, animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, pw]);
  const land = (i: number) => {
    if (i === page.current) return;
    page.current = i;
    setCur(i);
    haptic("select");
    onChange(PAGES[i]);
  };
  const tileW = (w - 2 * TILE_GAP) / 3;
  const knob = x.interpolate({ inputRange: [0, pw, 2 * pw], outputRange: [3, tileW + TILE_GAP + 3, 2 * (tileW + TILE_GAP) + 3], extrapolate: "clamp" });

  return (
    <View testID={testID}>
      <View style={{ marginHorizontal: -BLEED }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width) - 2 * BLEED)}>
        <Animated.ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          decelerationRate="fast"
          disableIntervalMomentum
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          contentOffset={{ x: idx * pw, y: 0 }}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
          onMomentumScrollEnd={(e: any) => land(Math.max(0, Math.min(2, Math.round(e.nativeEvent.contentOffset.x / pw))))}
          testID="screen-pager"
        >
          {PAGES.map((p, i) => {
            const range = [(i - 1) * pw, i * pw, (i + 1) * pw];
            return (
              <Animated.View
                key={p}
                style={{
                  width: pw,
                  paddingHorizontal: BLEED,
                  opacity: x.interpolate({ inputRange: range, outputRange: [0.35, 1, 0.35], extrapolate: "clamp" }),
                  transform: [
                    { scale: x.interpolate({ inputRange: range, outputRange: [0.9, 1, 0.9], extrapolate: "clamp" }) },
                    { translateX: x.interpolate({ inputRange: range, outputRange: [w * 0.06, 0, -w * 0.06], extrapolate: "clamp" }) },
                  ],
                }}
                testID={`pager-${p}`}
              >
                {renderPage(p)}
              </Animated.View>
            );
          })}
        </Animated.ScrollView>
      </View>
      {between}
      <View ref={tourRef("modes")} collapsable={false} style={[s.tabs, { backgroundColor: dark ? "rgba(118,118,128,0.28)" : "rgba(118,118,128,0.15)" }]} testID="mode-switch">
        <Animated.View style={[s.knob, { width: tileW - 6, backgroundColor: dark ? "#636366" : "#FFFFFF", transform: [{ translateX: knob }] }]} />
        {PAGES.map((p, i) => (
          <Pressable
            key={p}
            testID={`mode-${p}`}
            onPress={() => {
              if (i === page.current) return;
              haptic("select");
              page.current = i;
              setCur(i);
              scroller.current?.scrollTo({ x: i * pw, animated: true });
              onChange(p);
            }}
            style={[s.tab, { width: tileW, marginLeft: i ? TILE_GAP : 0 }]}
            hitSlop={4}
          >
            <Text style={[s.tabText, { color: colors.onSurface, fontFamily: i === cur ? fonts.semibold : fonts.regular }]}>{t(LABEL[p])}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  tabs: { flexDirection: "row", borderRadius: 18, marginTop: 12, height: 36, alignItems: "center" },
  knob: { position: "absolute", left: 0, top: 3, height: 30, borderRadius: 15, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  tab: { height: 36, alignItems: "center", justifyContent: "center" },
  tabText: { fontSize: 14.5 },
}));
