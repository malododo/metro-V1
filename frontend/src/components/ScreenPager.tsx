// L'aperçu de l'accueil en trois pages, Transport, Horloge et Maison, qui suivent le doigt comme les pages de l'écran
// d'accueil d'un téléphone. Le défilement est natif (il ne dépend pas de l'appli : fluide même quand elle travaille),
// la page qui arrive s'avance pendant que l'autre recule. Dessous, une barre pleine largeur dont chaque onglet est
// au-dessus de sa tuile (Transport, Horloge, Maison) ; son curseur glisse avec la page.
// 10.5 (maquette « vert Guimard ») : les pages d'aperçu vivent dans le bandeau vert (avec l'en-tête, passé en `band`),
// et la pilule Transport · Horloge · Maison est à cheval sur le bas du bandeau (moitié sur le vert, moitié sur le
// gris) : fond blanc, légère ombre, onglet choisi en vert #2F5A4C avec le texte blanc. Ce qu'on passe en « between »
// (la ligne « Au mur · vu il y a … ») se place dans le bandeau, juste au-dessus de la pilule (V11).
import React, { useEffect, useRef, useState } from "react";
import { ArcBand } from "@/src/components/ArcBand";
import { Animated, Pressable, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { DisplayMode } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { tourRef } from "@/src/components/HomeTour";
import { BandPalette, GUIMARD } from "@/src/guimard";
import { HomeLink, useEdgeHandoff } from "@/src/components/HomeSwipe";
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
  const x = useRef(new Animated.Value(idx * pw)).current;
  const scroller = useRef<any>(null);
  const page = useRef(idx); // la page posée (pour ne pas relancer un défilement déjà fait)
  const [cur, setCur] = useState(idx); // onglet en gras : la page posée
  // V12 (bug B2) : après « Horloge choisie », l'aperçu restait coincé entre deux écrans et la pilule entre deux onglets.
  // Un défilement lancé par l'appli (onglet, choix venu d'ailleurs) peut être interrompu en route (la page se redessine
  // pendant qu'il glisse), et Android ne dit pas quand il s'arrête. On note où en est le défilement et, une fois le geste
  // fini, on pose la page pile à sa place si elle n'y est pas.
  const off = useRef(idx * pw);
  const settle = useRef<any>(null);
  // V13 (bug de l'accueil, capture du 7/12) : l'aperçu restait encore coincé entre Horloge et Maison. La V12 lisait la
  // position par un écouteur posé sur la valeur animée (pilotée par le natif) : sous la nouvelle architecture, il ne
  // reçoit pas toujours les valeurs, et la page « coincée » semblait bien posée. La position vient maintenant des
  // événements de défilement eux-mêmes, et dès que le défilement s'arrête (doigt levé, geste repris par l'accueil,
  // défilement lancé par l'appli puis interrompu), la page la plus proche est posée pile à sa place.
  const touching = useRef(false);
  const idle = useRef<any>(null);
  const moving = useRef(false);
  const frozen = useRef<React.ReactNode[]>([]);
  const [, redraw] = useState(0);
  // V12.5.5 (bug de la pilule, 8/12) : un onglet touché lançait le défilement, puis prévenait l'accueil tout de suite.
  // L'accueil redessinait les trois aperçus pendant qu'ils glissaient (le grésillement), et sa réponse (le nouvel écran)
  // relançait un placement SANS animation qui coupait le glissement en route (la page bloquée au milieu). Maintenant le
  // glissement d'un onglet va jusqu'au bout, aperçus figés, et l'accueil n'est prévenu qu'une fois la page posée.
  const animating = useRef(false);
  const lastPw = useRef(pw);
  const snapNearest = () => {
    if (touching.current || animating.current) return;
    const j = Math.max(0, Math.min(PAGES.length - 1, Math.round(off.current / pw)));
    // 9/12 (capture de Malo : encore coincé entre Horloge et Maison) : la position lue peut être en retard sur le vrai
    // défilement (les événements n'arrivent pas toujours quand le geste est repris par l'accueil) ; on pose donc la page
    // à chaque fois, même si elle semble déjà à sa place (sans effet si elle y est vraiment)
    scroller.current?.scrollTo({ x: j * pw, animated: Math.abs(off.current - j * pw) > 1 });
    if (moving.current) {
      moving.current = false;
      redraw((n) => n + 1); // les aperçus, figés pendant le glissement, reprennent leur vie
    }
    land(j);
  };
  const watchdog = useRef<any>(null);
  const onMove = (e: any) => {
    off.current = e.nativeEvent.contentOffset.x;
    clearTimeout(idle.current);
    idle.current = setTimeout(snapNearest, 180);
    // V12.5.9 (capture du 8/12 : l'aperçu encore coincé entre Horloge et Maison) : si la fin du geste n'arrive jamais
    // (repris par l'accueil, coupé par le téléphone), on la décrète après 0,7 s sans mouvement, et la page se pose
    armWatchdog();
  };
  // si plus rien ne bouge 0,7 s après le dernier mouvement ou le doigt levé, la page se pose, quoi qu'il arrive
  const armWatchdog = () => {
    clearTimeout(watchdog.current);
    watchdog.current = setTimeout(() => {
      touching.current = false;
      animating.current = false;
      snapNearest();
    }, 700);
  };
  const goTo = (i: number, animated: boolean) => {
    scroller.current?.scrollTo({ x: i * pw, animated });
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      if (Math.abs(off.current - page.current * pw) > 1) scroller.current?.scrollTo({ x: page.current * pw, animated: false });
    }, animated ? 520 : 60);
  };
  // le glissement lancé par l'appli (onglet de la pilule, écran changé ailleurs) : aperçus figés jusqu'au bout, puis la
  // page posée pile, les aperçus remis à jour, et seulement alors l'accueil prévenu (notify)
  const animateTo = (i: number, notify: boolean) => {
    page.current = i;
    setCur(i);
    moving.current = true;
    animating.current = true;
    clearTimeout(idle.current);
    clearTimeout(settle.current);
    scroller.current?.scrollTo({ x: i * pw, animated: true });
    settle.current = setTimeout(() => {
      animating.current = false;
      scroller.current?.scrollTo({ x: i * pw, animated: false }); // pile à sa place, même si le glissement a été coupé
      off.current = i * pw;
      moving.current = false;
      redraw((n) => n + 1);
      if (notify) onChange(PAGES[i]);
    }, 430);
  };
  useEffect(() => () => {
    clearTimeout(settle.current);
    clearTimeout(idle.current);
    clearTimeout(watchdog.current);
  }, []);
  // changement venu d'ailleurs (onglet, programme, autre téléphone) : la page glisse jusqu'à sa place
  useEffect(() => {
    const resized = lastPw.current !== pw;
    lastPw.current = pw;
    if (page.current === idx) {
      // déjà là (c'est souvent la réponse à notre propre onglet) : on ne touche à rien, sauf si la largeur a changé
      if (resized && !animating.current) goTo(idx, false);
      return;
    }
    animateTo(idx, false);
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
  // V12.5.9 (bug du 8/12 : en glissant d'un écran à l'autre, on partait parfois dans « Mes transports ») : le bout de
  // l'aperçu se lit à la vraie position du défilement, et non à la page « posée ». Avant, une page restée entre deux
  // écrans comptait déjà pour Maison : un glissement qui la finissait passait aussi à l'accueil voisin.
  const edge = useEdgeHandoff(() => ({ offset: off.current, content: PAGES.length * pw, view: pw }));
  // V12.5.6 : le doigt posé sur l'aperçu retient le tirage de la page ; s'il part franchement vers le bas (pas de côté),
  // on le rend : « tirer pour mettre à jour » marche aussi depuis l'aperçu
  const t0 = useRef<{ x: number; y: number; decided: boolean; vertical: boolean } | null>(null);
  const touchStart = (e: any) => {
    edge.onTouchStart(e);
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
  const knob = x.interpolate({ inputRange: [0, pw, 2 * pw], outputRange: [PILL_PAD, PILL_PAD + tabW, PILL_PAD + 2 * tabW], extrapolate: "clamp" });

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
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true, listener: onMove })}
            onScrollBeginDrag={() => {
              touching.current = true;
              moving.current = true;
              // le doigt reprend la main pendant un glissement d'onglet : c'est lui qui décide
              if (animating.current) {
                animating.current = false;
                clearTimeout(settle.current);
              }
            }}
            // V12.5.5 : doigt levé, même si Android n'envoie pas la fin du glissement (la page restait au milieu)
            onTouchEnd={(e: any) => {
              // V12.5.6 : la 12.5.5 remplaçait le bout de geste de l'accueil (au bout de Maison, vers « Mes transports »)
              edge.onTouchEnd(e);
              touchDone();
              if (!touching.current) return;
              touching.current = false;
              clearTimeout(idle.current);
              idle.current = setTimeout(snapNearest, 220);
              armWatchdog();
            }}
            onMomentumScrollEnd={(e: any) => {
              off.current = e.nativeEvent.contentOffset.x;
              touching.current = false;
              snapNearest();
            }}
            // doigt levé (avec ou sans élan) : la suite se règle quand le défilement s'arrête (onMove → snapNearest)
            onScrollEndDrag={(e: any) => {
              off.current = e.nativeEvent.contentOffset.x;
              touching.current = false;
              clearTimeout(idle.current);
              idle.current = setTimeout(snapNearest, 180);
            }}
            onTouchStart={touchStart}
            onTouchMove={touchMove}
            onTouchCancel={() => {
              // le geste a été repris (glissement vers « Mes transports ») : la page se pose quand même
              touchDone();
              edge.onTouchCancel();
              touching.current = false;
              clearTimeout(idle.current);
              idle.current = setTimeout(snapNearest, 120);
              armWatchdog();
            }}
            testID="screen-pager"
          >
            {PAGES.map((p, i) => {
              const range = [(i - 1) * pw, i * pw, (i + 1) * pw];
              // V13 : pendant le glissement, l'aperçu garde le même dessin (rien n'est redessiné sous le doigt : c'était
              // les à-coups) ; il se remet à jour dès que la page est posée
              const node = moving.current && frozen.current[i] !== undefined ? frozen.current[i] : (frozen.current[i] = renderPage(p));
              return (
                <Animated.View
                  key={p}
                  style={{
                    width: pw,
                    paddingHorizontal: BLEED,
                    // la page devient une image en glissant : 12 points de plus dessous pour que l'ombre du cadre y tienne
                    paddingBottom: 12,
                    marginBottom: -12,
                    opacity: x.interpolate({ inputRange: range, outputRange: [0.35, 1, 0.35], extrapolate: "clamp" }),
                    // V13 : plus de zoom (les traits fins de l'aperçu e-ink scintillaient en changeant de taille à chaque
                    // image) ; la page qui arrive glisse un peu plus vite que l'autre, comme avant
                    transform: [{ translateX: x.interpolate({ inputRange: range, outputRange: [w * 0.06, 0, -w * 0.06], extrapolate: "clamp" }) }],
                  }}
                  // V13 : la page entière devient une image le temps du glissement : la transparence s'applique d'un coup
                  // (avant, Android l'appliquait à chaque morceau de l'aperçu, d'où le grésillement)
                  renderToHardwareTextureAndroid
                  testID={`pager-${p}`}
                >
                  {node}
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
        <Animated.View pointerEvents="none" style={[s.knob, { width: tabW, backgroundColor: P.tab, overflow: "hidden", transform: [{ translateX: knob }] }]}>
          <Animated.View style={{ position: "absolute", top: -PILL_PAD, left: 0, flexDirection: "row", transform: [{ translateX: Animated.multiply(knob, -1) }] }}>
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

const useStyles = makeStyles((c) => ({
  // le bandeau sort de la marge de la page (16) et remonte jusqu'en haut de l'écran
  band: { marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: PILL_H / 2 + 3 },
  bandOver: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: GUIMARD.bandTop },
  // la pilule : la moitié sur le vert (marge négative), la moitié sur le gris
  pill: { flexDirection: "row", height: PILL_H, borderRadius: PILL_H / 2, marginTop: -PILL_H / 2, alignItems: "center", shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  knob: { position: "absolute", left: 0, top: PILL_PAD, height: PILL_H - 2 * PILL_PAD, borderRadius: (PILL_H - 2 * PILL_PAD) / 2 },
  tab: { height: PILL_H, alignItems: "center", justifyContent: "center" },
  tabText: { fontSize: fs.body },
}));
