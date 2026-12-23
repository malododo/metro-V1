// L'aperçu de l'accueil en trois pages, Transport, Horloge et Maison, qui suivent le doigt comme les pages de l'écran
// d'accueil d'un téléphone. La page suit le doigt sur le fil de l'affichage et va
// toujours à la plus proche quand il se lève (V14, PagerPan.tsx) ; la page qui arrive s'avance pendant que l'autre recule. Dessous, une barre pleine largeur dont chaque onglet est
// au-dessus de sa tuile (Transport, Horloge, Maison) ; son curseur glisse avec la page.
// 10.5 (maquette « vert Guimard ») : les pages d'aperçu vivent dans le bandeau vert (avec l'en-tête, passé en `band`),
// et la pilule Transport · Horloge · Maison est à cheval sur le bas du bandeau (moitié sur le vert, moitié sur le
// gris) : fond blanc, légère ombre, onglet choisi en vert #2F5A4C avec le texte blanc. Ce qu'on passe en « between »
// (la ligne « Au mur · vu il y a … ») se place dans le bandeau, juste au-dessus de la pilule (V11).
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArcBand } from "@/src/components/ArcBand";
import { Pressable, useWindowDimensions, View } from "react-native";
import Animated, { runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";
import { haptic, reduceMotionNow } from "@/src/a11y";
import { motionK } from "@/src/motion";
import { PagerPan, pagerSpring } from "@/src/components/PagerPan";
import { tourRef } from "@/src/components/HomeTour";
import { BandPalette, GUIMARD } from "@/src/guimard";
import type { PullGate } from "@/src/components/PullScroll";

const LABEL: Record<DisplayMode, string> = { transport: "Transport", clock: "Horloge", home: "Maison" };
export const PAGES: DisplayMode[] = ["transport", "clock", "home"];
// les pages débordent de la marge de l'écran (16 points de chaque côté) : l'ombre du cadre n'est pas coupée sur les bords
const BLEED = 16;
export const PILL_H = 44; // hauteur de la pilule : la moitié déborde du bandeau
const PILL_PAD = 3; // marge entre la pilule et son onglet choisi

export function ScreenPager({ mode, onChange, renderPage, between, header, topInset = 0, testID, palette, pullGate, onBandLayout }: {
  mode: DisplayMode;
  onChange: (m: DisplayMode) => void; // une page posée (glissement ou onglet)
  renderPage: (m: DisplayMode) => React.ReactNode;
  between?: React.ReactNode;
  header?: React.ReactNode; // l'en-tête (titre de l'écran, roue), posé en haut du bandeau vert
  topInset?: number; // la zone de la barre d'état, au-dessus de l'en-tête
  testID?: string;
  palette?: BandPalette; // V11 suite, point 8 : les couleurs de la ligne en tête (sinon le vert Guimard)
  onBandLayout?: (bottom: number) => void; // V13 : le bas du bandeau, pour la bande sous l'heure
  pullGate?: PullGate; // V12.5.6 : le doigt sur l'aperçu retient « tirer pour mettre à jour » (sauf geste vertical)
}) {
  const P = palette ?? GUIMARD;
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  const { width: screenW } = useWindowDimensions();
  const [w, setW] = useState(screenW - 32);
  const [box, setBox] = useState({ w: 0, h: 0 }); // V14 : la taille du bandeau, pour dessiner ses coins en arc
  const idx = Math.max(0, PAGES.indexOf(mode));
  const pw = w + 2 * BLEED; // largeur d'une page, marges comprises
  // V14 (UI-03) : la position est tenue par l'appli (et non plus par le défilement d'Android) : voir PagerPan.tsx
  const x = useSharedValue(-idx * pw);
  const page = useRef(idx); // la page posée, ou celle où l'on va
  const [cur, setCur] = useState(idx);
  // les aperçus gardent le même dessin tant que la page glisse (rien n'est redessiné sous le doigt) ; l'accueil n'est
  // prévenu qu'une fois la page posée
  const moving = useRef(false);
  const frozen = useRef<React.ReactNode[]>([]);
  const notify = useRef(false);
  const timer = useRef<any>(null);
  const [, redraw] = useState(0);
  const live = useRef({ onChange });
  live.current = { onChange };
  const rest = useCallback(() => {
    clearTimeout(timer.current);
    if (moving.current) {
      moving.current = false;
      redraw((n) => n + 1); // les aperçus reprennent leur vie
    }
    if (notify.current) {
      notify.current = false;
      live.current.onChange(PAGES[page.current]);
    }
  }, []);
  // filet : si l'animation n'annonce pas sa fin, la page est posée quand même
  const arm = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      x.value = withTiming(-page.current * lastPw.current, { duration: 0 });
      rest();
    }, 900 * motionK());
  };
  const lastPw = useRef(pw);
  const onStart = () => {
    clearTimeout(timer.current);
    moving.current = true;
  };
  const onLand = (i: number) => {
    if (i !== page.current) {
      page.current = i;
      setCur(i);
      notify.current = true;
      haptic("select");
    }
    arm();
  };
  // le glissement lancé par l'appli (onglet de la pilule, écran changé ailleurs)
  const animateTo = (i: number, tell: boolean) => {
    page.current = i;
    setCur(i);
    moving.current = true;
    notify.current = tell;
    if (reduceMotionNow()) {
      x.value = withTiming(-i * pw, { duration: 0 });
      rest();
      return;
    }
    x.value = withSpring(-i * pw, pagerSpring(), (done) => {
      "worklet";
      if (done) runOnJS(rest)();
    });
    arm();
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // changement venu d'ailleurs (onglet, programme, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    const resized = lastPw.current !== pw;
    lastPw.current = pw;
    if (resized) x.value = withTiming(-page.current * pw, { duration: 0 });
    if (page.current !== idx) animateTo(idx, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, pw]);
  // V12.5.6 : le doigt posé sur l'aperçu retient le tirage de la page ; s'il part franchement vers le bas (pas de côté),
  // on le rend : « tirer pour mettre à jour » marche aussi depuis l'aperçu
  const t0 = useRef<{ x: number; y: number; decided: boolean; vertical: boolean } | null>(null);
  const touchStart = (e: any) => {
    t0.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, decided: false, vertical: false };
    pullGate?.set(true);
  };
  const touchMove = (e: any) => {
    const a = t0.current;
    if (!a || a.decided) return;
    const dx = Math.abs(e.nativeEvent.pageX - a.x), dy = e.nativeEvent.pageY - a.y;
    if (dx > 10) a.decided = true; // de côté : l'aperçu glisse, la page ne bouge pas
    else if (dy > 12 && dy > dx * 2) {
      a.decided = true;
      a.vertical = true;
      pullGate?.set(false);
    }
  };
  const touchDone = () => {
    // V12.5.8 : le doigt levé juste avant que le tirage ne demande sa mise à jour : un geste qui n'était pas franchement
    // vertical ne met toujours rien à jour
    if (pullGate && t0.current && !t0.current.vertical) pullGate.quietUntil = Date.now() + 400;
    t0.current = null;
    pullGate?.set(false);
  };
  const tabW = (w - 2 * PILL_PAD) / 3;
  const knobSt = useAnimatedStyle(() => ({ transform: [{ translateX: PILL_PAD + Math.max(0, Math.min(2, -x.value / pw)) * tabW }] }), [pw, tabW]);
  const unknobSt = useAnimatedStyle(() => ({ transform: [{ translateX: -(PILL_PAD + Math.max(0, Math.min(2, -x.value / pw)) * tabW) }] }), [pw, tabW]);
  const rowSt = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }), []);

  return (
    <View testID={testID}>
      {/* le bandeau vert : dégradé, grand rond clair en haut à droite, coins du bas arrondis ; il sort de la marge (16) */}
      <View
        style={[s.band, { paddingTop: topInset }]}
        testID="home-band"
        onLayout={(e) => {
          onBandLayout?.(e.nativeEvent.layout.y + e.nativeEvent.layout.height);
          const { width: bw, height: bh } = e.nativeEvent.layout;
          if (Math.round(bw) !== box.w || Math.round(bh) !== box.h) setBox({ w: Math.round(bw), h: Math.round(bh) });
        }}
      >
        <View pointerEvents="none" style={[s.bandOver, { backgroundColor: P.bandTop }]} />
        {/* V14 (point 2, maquette validée le 13/12) : le bas reste plat jusqu'à la pilule ; les deux coins, là où la couleur
            part du bord de l'écran, prennent le même arc que le bleu de Mes transports (avant : un petit arrondi de 32) */}
        <ArcBand id="qh-band-screen" flat width={box.w} height={box.h} top={P.bandTop} bottom={P.bandBottom} glow={{ cx: box.w - 60, cy: 80, r: 180, color: "rgba(255,255,255,0.07)" }} />
        {header}
        <View style={{ marginHorizontal: -BLEED }} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width) - 2 * BLEED)}>
          {/* le glissement des trois écrans passe avant celui d'un accueil à l'autre (PagerPan) */}
          <PagerPan x={x} pw={pw} n={PAGES.length} onStart={onStart} onLand={onLand} onRest={rest}>
            <View style={s.window} testID="screen-pager" onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchDone} onTouchCancel={touchDone}>
              <Animated.View style={[{ flexDirection: "row", width: pw * PAGES.length }, rowSt]}>
                {PAGES.map((p, i) => {
                  // V13 : pendant le glissement, l'aperçu garde le même dessin ; il se remet à jour dès que la page est posée
                  const node = moving.current && frozen.current[i] !== undefined ? frozen.current[i] : (frozen.current[i] = renderPage(p));
                  return (
                    <Page key={p} x={x} i={i} pw={pw} w={w} testID={`pager-${p}`}>
                      {node}
                    </Page>
                  );
                })}
              </Animated.View>
            </View>
          </PagerPan>
        </View>
        {/* V11 (maquette « ecran-v11 ») : « Au mur · vu il y a … » dans le bandeau, sous l'aperçu, au-dessus de la pilule */}
        {between ? <View style={{ marginTop: 2, marginBottom: 8 }}>{between}</View> : null}
      </View>
      {/* la pilule, à cheval sur le bas du bandeau */}
      <View ref={tourRef("modes")} collapsable={false} style={[s.pill, { backgroundColor: dark ? "#2C2C2E" : "#FFFFFF" }]} testID="mode-switch">
        {PAGES.map((p, i) => (
          <Pressable
            key={p}
            testID={`mode-${p}`}
            onPress={() => {
              if (i === page.current) return;
              haptic("select");
              animateTo(i, true);
            }}
            style={[s.tab, { width: tabW, marginLeft: i === 0 ? PILL_PAD : 0 }]}
            hitSlop={4}
            accessibilityState={{ selected: i === cur }}
          >
            <Text style={[s.tabText, { color: colors.muted, fontFamily: fonts.regular }]}>{t(LABEL[p])}</Text>
          </Pressable>
        ))}
        {/* V13 (bug de l'accueil) : le curseur glisse avec la page et porte ses propres libellés blancs, découpés à sa
            forme : le libellé blanc suit le curseur au pixel près. Avant, le texte passait au blanc d'un coup à l'arrivée
            et restait blanc sur fond blanc pendant le glissement (le « grésillement » de la barre). */}
        <Animated.View pointerEvents="none" style={[s.knob, { width: tabW, backgroundColor: P.tab, overflow: "hidden" }, knobSt]}>
          <Animated.View style={[{ position: "absolute", top: -PILL_PAD, left: 0, flexDirection: "row" }, unknobSt]}>
            {PAGES.map((p, i) => (
              <View key={p} style={[s.tab, { width: tabW, marginLeft: i === 0 ? PILL_PAD : 0 }]}>
                <Text style={[s.tabText, { color: "#FFFFFF", fontFamily: fonts.semibold }]}>{t(LABEL[p])}</Text>
              </View>
            ))}
          </Animated.View>
        </Animated.View>
      </View>
    </View>
  );
}

// une page de l'aperçu : la voisine pâlit et glisse un peu plus vite que l'autre
function Page({ x, i, pw, w, children, testID }: { x: SharedValue<number>; i: number; pw: number; w: number; children: React.ReactNode; testID: string }) {
  const st = useAnimatedStyle(() => {
    const d = Math.max(-1, Math.min(1, -x.value / pw - i)); // −1 : la page de gauche est affichée ; 0 : celle-ci
    return { opacity: 1 - 0.65 * Math.abs(d), transform: [{ translateX: -d * w * 0.06 }] };
  }, [pw, w, i]);
  return (
    // V13 : la page entière devient une image le temps du glissement (la transparence s'applique d'un coup)
    <Animated.View style={[{ width: pw, paddingHorizontal: BLEED }, st]} renderToHardwareTextureAndroid testID={testID}>
      {children}
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  // la fenêtre de l'aperçu : 12 points de plus dessous pour que l'ombre du cadre y tienne
  window: { overflow: "hidden", paddingBottom: 12, marginBottom: -12 },
  // le bandeau sort de la marge de la page (16) et remonte jusqu'en haut de l'écran
  band: { marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: PILL_H / 2 + 3 },
  bandOver: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: GUIMARD.bandTop },
  // la pilule : la moitié sur le vert (marge négative), la moitié sur le gris
  pill: { flexDirection: "row", height: PILL_H, borderRadius: PILL_H / 2, marginTop: -PILL_H / 2, alignItems: "center", shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  knob: { position: "absolute", left: 0, top: PILL_PAD, height: PILL_H - 2 * PILL_PAD, borderRadius: (PILL_H - 2 * PILL_PAD) / 2 },
  tab: { height: PILL_H, alignItems: "center", justifyContent: "center" },
  tabText: { fontSize: fs.body },
}));
