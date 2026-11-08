// L'aperçu de l'accueil en trois pages, Transport, Horloge et Maison, qui suivent le doigt comme les pages de l'écran
// d'accueil d'un téléphone. Le défilement est natif (il ne dépend pas de l'appli : fluide même quand elle travaille),
// la page qui arrive s'avance pendant que l'autre recule. Dessous, une barre pleine largeur dont chaque onglet est
// au-dessus de sa tuile (Transport, Horloge, Maison) ; son curseur glisse avec la page.
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const LABEL: Record<DisplayMode, string> = { transport: "Transport", clock: "Horloge", home: "Maison" };
export const PAGES: DisplayMode[] = ["transport", "clock", "home"];
export const TILE_GAP = 10; // même écart que les tuiles dessous : chaque onglet tombe pile au-dessus de la sienne

export function ScreenPager({ mode, onChange, renderPage, testID }: {
  mode: DisplayMode;
  onChange: (m: DisplayMode) => void; // une page posée (glissement ou onglet)
  renderPage: (m: DisplayMode) => React.ReactNode;
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const [w, setW] = useState(screenW - 32);
  const idx = Math.max(0, PAGES.indexOf(mode));
  const x = useRef(new Animated.Value(idx * w)).current;
  const scroller = useRef<any>(null);
  const page = useRef(idx); // la page posée (pour ne pas relancer un défilement déjà fait)
  const [cur, setCur] = useState(idx); // onglet en gras : la page posée
  // changement venu d'ailleurs (onglet, programme, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    if (page.current === idx) {
      scroller.current?.scrollTo({ x: idx * w, animated: false });
      return;
    }
    page.current = idx;
    setCur(idx);
    scroller.current?.scrollTo({ x: idx * w, animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, w]);
  const land = (i: number) => {
    if (i === page.current) return;
    page.current = i;
    setCur(i);
    Haptics.selectionAsync().catch(() => undefined);
    onChange(PAGES[i]);
  };
  const tileW = (w - 2 * TILE_GAP) / 3;
  const knob = x.interpolate({ inputRange: [0, w, 2 * w], outputRange: [3, tileW + TILE_GAP + 3, 2 * (tileW + TILE_GAP) + 3], extrapolate: "clamp" });

  return (
    <View testID={testID}>
      <View style={{ borderRadius: 4 }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
        <Animated.ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          decelerationRate="fast"
          disableIntervalMomentum
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          contentOffset={{ x: idx * w, y: 0 }}
          scrollEventThrottle={16}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
          onMomentumScrollEnd={(e: any) => land(Math.max(0, Math.min(2, Math.round(e.nativeEvent.contentOffset.x / w))))}
          testID="screen-pager"
        >
          {PAGES.map((p, i) => {
            const range = [(i - 1) * w, i * w, (i + 1) * w];
            return (
              <Animated.View
                key={p}
                style={{
                  width: w,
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
      <View style={[s.tabs, { backgroundColor: colors.surfaceTertiary }]} testID="mode-switch">
        <Animated.View style={[s.knob, { width: tileW - 6, backgroundColor: colors.surface, transform: [{ translateX: knob }] }]} />
        {PAGES.map((p, i) => (
          <Pressable
            key={p}
            testID={`mode-${p}`}
            onPress={() => {
              if (i === page.current) return;
              Haptics.selectionAsync().catch(() => undefined);
              page.current = i;
              setCur(i);
              scroller.current?.scrollTo({ x: i * w, animated: true });
              onChange(p);
            }}
            style={[s.tab, { width: tileW, marginLeft: i ? TILE_GAP : 0 }]}
            hitSlop={4}
          >
            <Text style={[s.tabText, { color: i === cur ? colors.onSurface : colors.muted }]}>{t(LABEL[p])}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  tabs: { flexDirection: "row", borderRadius: 19, marginTop: 14, height: 38, alignItems: "center" },
  knob: { position: "absolute", left: 0, top: 3, height: 32, borderRadius: 16, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  tab: { height: 38, alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: fonts.semibold, fontSize: 14.5 },
}));
