// L'aperçu de l'accueil en trois pages, Transport, Horloge et Maison, qui suivent le doigt comme les pages de l'écran
// d'accueil d'un téléphone. Le défilement est natif (il ne dépend pas de l'appli : fluide même quand elle travaille),
// la page qui arrive s'avance pendant que l'autre recule. Dessous, une barre pleine largeur dont chaque onglet est
// au-dessus de sa tuile (Transport, Horloge, Maison) ; son curseur glisse avec la page.
// 10.5 (maquette « vert Guimard ») : les pages d'aperçu vivent dans le bandeau vert (avec l'en-tête, passé en `band`),
// et la pilule Transport · Horloge · Maison est à cheval sur le bas du bandeau (moitié sur le vert, moitié sur le
// gris) : fond blanc, légère ombre, onglet choisi en vert #2F5A4C avec le texte blanc. Ce qu'on passe en « between »
// (la ligne « Au mur · vu il y a … ») se place dans le bandeau, juste au-dessus de la pilule (V11).
import React, { useEffect, useRef, useState } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { Animated, Pressable, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { tourRef } from "@/src/components/HomeTour";
import { BandPalette, GUIMARD } from "@/src/guimard";
import { HomeLink, useEdgeHandoff } from "@/src/components/HomeSwipe";

const LABEL: Record<DisplayMode, string> = { transport: "Transport", clock: "Horloge", home: "Maison" };
export const PAGES: DisplayMode[] = ["transport", "clock", "home"];
// les pages débordent de la marge de l'écran (16 points de chaque côté) : l'ombre du cadre n'est pas coupée sur les bords
const BLEED = 16;
export const PILL_H = 44; // hauteur de la pilule : la moitié déborde du bandeau
const PILL_PAD = 3; // marge entre la pilule et son onglet choisi

export function ScreenPager({ mode, onChange, renderPage, between, header, topInset = 0, testID, palette }: {
  mode: DisplayMode;
  onChange: (m: DisplayMode) => void; // une page posée (glissement ou onglet)
  renderPage: (m: DisplayMode) => React.ReactNode;
  between?: React.ReactNode;
  header?: React.ReactNode; // l'en-tête (titre de l'écran, roue), posé en haut du bandeau vert
  topInset?: number; // la zone de la barre d'état, au-dessus de l'en-tête
  testID?: string;
  palette?: BandPalette; // V11 suite, point 8 : les couleurs de la ligne en tête (sinon le vert Guimard)
}) {
  const P = palette ?? GUIMARD;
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
  // V12 (bug B2) : après « Horloge choisie », l'aperçu restait coincé entre deux écrans et la pilule entre deux onglets.
  // Un défilement lancé par l'appli (onglet, choix venu d'ailleurs) peut être interrompu en route (la page se redessine
  // pendant qu'il glisse), et Android ne dit pas quand il s'arrête. On note où en est le défilement et, une fois le geste
  // fini, on pose la page pile à sa place si elle n'y est pas.
  const off = useRef(idx * pw);
  useEffect(() => {
    const id = x.addListener(({ value }) => (off.current = value));
    return () => x.removeListener(id);
  }, [x]);
  const settle = useRef<any>(null);
  const goTo = (i: number, animated: boolean) => {
    scroller.current?.scrollTo({ x: i * pw, animated });
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      if (Math.abs(off.current - page.current * pw) > 1) scroller.current?.scrollTo({ x: page.current * pw, animated: false });
    }, animated ? 520 : 60);
  };
  useEffect(() => () => clearTimeout(settle.current), []);
  // changement venu d'ailleurs (onglet, programme, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    if (page.current === idx) {
      goTo(idx, false);
      return;
    }
    page.current = idx;
    setCur(idx);
    goTo(idx, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, pw]);
  const land = (i: number) => {
    if (i === page.current) return;
    page.current = i;
    setCur(i);
    haptic("select");
    onChange(PAGES[i]);
  };
  // V11 (Q02) : au bout de l'aperçu (Maison), un glissement de plus passe à l'accueil « Mes transports »
  const edge = useEdgeHandoff(() => ({ offset: page.current * pw, content: PAGES.length * pw, view: pw }));
  const tabW = (w - 2 * PILL_PAD) / 3;
  const knob = x.interpolate({ inputRange: [0, pw, 2 * pw], outputRange: [PILL_PAD, PILL_PAD + tabW, PILL_PAD + 2 * tabW], extrapolate: "clamp" });

  return (
    <View testID={testID}>
      {/* le bandeau vert : dégradé, grand rond clair en haut à droite, coins du bas arrondis ; il sort de la marge (16) */}
      <View style={[s.band, { paddingTop: topInset }]} testID="home-band">
        <View pointerEvents="none" style={[s.bandOver, { backgroundColor: P.bandTop }]} />
        <View pointerEvents="none" style={s.bandFill}>
          <LinearGradient pointerEvents="none" colors={[P.bandTop, P.bandBottom]} style={{ flex: 1 }} />
          <View style={s.bandGlow} />
        </View>
        {header}
        <View style={{ marginHorizontal: -BLEED }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width) - 2 * BLEED)}>
          {/* V11 (Q02) : le défilement des trois écrans passe avant le glissement d'un accueil à l'autre */}
          <HomeLink kind="first">
          <Animated.ScrollView
            ref={scroller}
            {...edge}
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
            // V12 (B2) : un doigt levé sans élan (Android n'envoie alors pas de « fin d'élan ») : la page la plus proche
            onScrollEndDrag={(e: any) => {
              const i = Math.max(0, Math.min(2, Math.round(e.nativeEvent.contentOffset.x / pw)));
              clearTimeout(settle.current);
              settle.current = setTimeout(() => {
                if (Math.abs(off.current - i * pw) > 1 && Math.abs(off.current - Math.round(off.current / pw) * pw) > 1) {
                  const j = Math.max(0, Math.min(2, Math.round(off.current / pw)));
                  goTo(j, true);
                  land(j);
                }
              }, 700);
            }}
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
          </HomeLink>
        </View>
        {/* V11 (maquette « ecran-v11 ») : « Au mur · vu il y a … » dans le bandeau, sous l'aperçu, au-dessus de la pilule */}
        {between ? <View style={{ marginTop: 2, marginBottom: 8 }}>{between}</View> : null}
      </View>
      {/* la pilule, à cheval sur le bas du bandeau */}
      <View ref={tourRef("modes")} collapsable={false} style={[s.pill, { backgroundColor: dark ? "#2C2C2E" : "#FFFFFF" }]} testID="mode-switch">
        <Animated.View style={[s.knob, { width: tabW, backgroundColor: P.tab, transform: [{ translateX: knob }] }]} />
        {PAGES.map((p, i) => (
          <Pressable
            key={p}
            testID={`mode-${p}`}
            onPress={() => {
              if (i === page.current) return;
              haptic("select");
              page.current = i;
              setCur(i);
              goTo(i, true);
              onChange(p);
            }}
            style={[s.tab, { width: tabW, marginLeft: i === 0 ? PILL_PAD : 0 }]}
            hitSlop={4}
          >
            <Text style={[s.tabText, { color: i === cur ? "#FFFFFF" : colors.muted, fontFamily: i === cur ? fonts.semibold : fonts.regular }]}>{t(LABEL[p])}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  // le bandeau sort de la marge de la page (16) et remonte jusqu'en haut de l'écran
  band: { marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: PILL_H / 2 + 3, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  // le fond est rogné aux coins arrondis (le grand rond clair ne déborde pas)
  bandFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" },
  bandOver: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: GUIMARD.bandTop },
  bandGlow: { position: "absolute", top: -100, right: -120, width: 360, height: 360, borderRadius: 180, backgroundColor: "rgba(255,255,255,0.07)" },
  // la pilule : la moitié sur le vert (marge négative), la moitié sur le gris
  pill: { flexDirection: "row", height: PILL_H, borderRadius: PILL_H / 2, marginTop: -PILL_H / 2, alignItems: "center", shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  knob: { position: "absolute", left: 0, top: PILL_PAD, height: PILL_H - 2 * PILL_PAD, borderRadius: (PILL_H - 2 * PILL_PAD) / 2 },
  tab: { height: PILL_H, alignItems: "center", justifyContent: "center" },
  tabText: { fontSize: 16 },
}));
