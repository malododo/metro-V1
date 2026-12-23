// Feuille qui monte du bas (style iOS), un calendrier mensuel compact, et le cercle d'initiales des contacts.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Animated, Dimensions, Easing, Keyboard, Modal, PanResponder, Platform, Pressable, ScrollView, StatusBar, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { GestureDetector, GestureHandlerRootView, useNativeGesture, usePanGesture } from "react-native-gesture-handler";
import { Text } from "@/src/components/TText";
import { ScrollLock, ScrollNudge } from "@/src/components/ScrollLock";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { reduceMotionNow } from "@/src/a11y";
import { DUR, EASE, SPRING, stillFrame } from "@/src/motion";
import { MONTHS } from "@/src/birthdays";
import { useWide } from "@/src/web";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

// Hauteur dont une feuille doit monter pour rester au-dessus du clavier (0 quand le système fait déjà la place :
// la fenêtre rétrécit, on le mesure). À poser sur toute feuille qui contient un champ de texte.
export function useKeyboardLift(visible: boolean) {
  const [kb, setKb] = useState(0);
  const area = useRef({ base: 0, now: 0, open: false });
  useEffect(() => {
    if (!visible) return;
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      const h = e.endCoordinates?.height ?? 0;
      area.current.open = true;
      setTimeout(() => {
        const a = area.current;
        // V13 (09/12, capture de Malo : Réglages descendait beaucoup trop bas, une hauteur de clavier vide sous
        // « À propos ») : le clavier refermé entre-temps (moins de 0,08 s, ou un « affiché » en retard d'Android)
        // laissait sa place pour de bon. On ne la garde que si le clavier est vraiment ouvert à cet instant.
        if (!a.open || !Keyboard.isVisible()) return setKb(0);
        setKb(a.base && a.now < a.base - 40 ? 0 : h);
      }, 80);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      area.current.open = false;
      setKb(0);
    });
    return () => {
      show.remove();
      hide.remove();
      setKb(0);
    };
  }, [visible]);
  // filet de sécurité : certains téléphones (HyperOS) ne disent pas toujours que le clavier s'est refermé
  useEffect(() => {
    if (!kb) return;
    const id = setInterval(() => {
      if (!Keyboard.isVisible()) {
        area.current.open = false;
        setKb(0);
      }
    }, 600);
    return () => clearInterval(id);
  }, [kb]);
  const onLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    if (!area.current.open) area.current.base = h;
    area.current.now = h;
  };
  return { kb, onLayout };
}

// 7.0 : le geste « glisser vers le bas pour fermer », partagé par toutes les feuilles de l'appli (réveil, options,
// ville, icônes…). Il prend la main dès que le doigt descend franchement, même par-dessus une liste qui défile, tant
// que celle-ci est en haut (sinon elle défile normalement). Poser `panHandlers` et `style` sur la feuille, et
// `onScroll` + `scrollEventThrottle` sur sa liste si elle en a une.
// 10.0 (planche 14 « La feuille rebondit ») : la feuille monte un peu trop haut, puis se pose. Pour que ce petit
// dépassement ne laisse pas voir le fond sous elle, chaque feuille descend de SHEET_APRON sous le bord de l'écran
// (marginBottom négatif, autant de marge intérieure en plus) : on ne voit ce tablier qu'au rebond.
export const SHEET_APRON = 48;
const ABOVE_TUCK = 30; // un peu plus que les arrondis du haut de la feuille (28)
export function useSheetDrag(onClose: () => void, visible: boolean) {
  const drag = useRef(new Animated.Value(stillFrame("sheetY") ?? 0)).current;
  // V12.1 (point 10) : le fond assombri a sa propre valeur (il s'éclaircit pendant que la feuille redescend), et la
  // fenêtre reste ouverte (`shown`) le temps que la feuille soit sortie de l'écran
  const fade = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [shown, setShown] = useState(visible);
  const [lockedNow, setLockedNow] = useState(false);
  const live = useRef({ onClose, top: true, startTop: true, handle: false, head: false, headMoved: false, listY: 0, locked: false, shown: visible, h: 0, base: null as number | null });
  live.current.onClose = onClose;
  // 8.0 : la feuille monte d'en bas avec un ressort (le fond, lui, s'assombrit en fondu) — au lieu de glisser d'un bloc
  // avec son fond gris
  useLayoutEffect(() => {
    const still = (globalThis as any).__STATIC || reduceMotionNow();
    if (visible) {
      live.current.top = true;
      live.current.shown = true;
      setShown(true);
      fade.stopAnimation();
      // « Réduire les animations » : la feuille est là, le fond s'assombrit en fondu
      if (still) {
        drag.setValue(stillFrame("sheetY") ?? 0);
        if ((globalThis as any).__STATIC) return fade.setValue(1);
        return Animated.timing(fade, { toValue: 1, duration: DUR.small, useNativeDriver: true }).start();
      }
      drag.setValue(Math.min(700, Dimensions.get("window").height * 0.7));
      Animated.timing(fade, { toValue: 1, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start();
      // amortissement ≈ 0,69 : environ 5 % de dépassement (une trentaine de points), puis la feuille se pose
      Animated.spring(drag, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
      return;
    }
    if (!live.current.shown) return;
    // V12.1 (point 10) : fermée de n'importe quelle façon (toucher à côté, OK, retour) : la feuille redescend en 0,25 s
    // pendant que le fond s'éclaircit, comme quand on la tire au doigt. Animations réduites : un simple fondu.
    const done = () => {
      live.current.shown = false;
      setShown(false);
    };
    if ((globalThis as any).__STATIC) return done();
    const out = still
      ? Animated.timing(fade, { toValue: 0, duration: DUR.small, useNativeDriver: true })
      : Animated.parallel([
          Animated.timing(drag, { toValue: Dimensions.get("window").height, duration: DUR.close, easing: EASE.in, useNativeDriver: true }),
          Animated.timing(fade, { toValue: 0, duration: DUR.close, useNativeDriver: true }),
        ]);
    out.start(done);
  }, [visible, drag, fade]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => {
          live.current.startTop = live.current.top;
          return false;
        },
        onMoveShouldSetPanResponder: (_e, g) => !live.current.locked && live.current.top && live.current.startTop && g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
        onMoveShouldSetPanResponderCapture: (_e, g) => !live.current.locked && live.current.top && live.current.startTop && g.dy > 14 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
        onPanResponderTerminationRequest: () => false,
        // V12 (point 31) : la feuille suit le doigt, et le fond s'éclaircit à mesure qu'elle descend
        onPanResponderMove: (_e, g) => {
          drag.setValue(g.dy > 0 ? g.dy : g.dy / 8);
          fade.setValue(1 - Math.min(1, Math.max(0, g.dy) / sheetH()));
        },
        // lâchée au-delà du tiers de sa hauteur (ou lancée vers le bas) : elle se ferme ; sinon elle revient en place
        onPanResponderRelease: (_e, g) => release(g.dy, g.vy),
        onPanResponderTerminate: () => back(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drag, fade],
  );
  function move(dy: number) {
    drag.setValue(dy > 0 ? dy : dy / 8);
    fade.setValue(1 - Math.min(1, Math.max(0, dy) / sheetH()));
  }
  // vy : en points par milliseconde
  function release(dy: number, vy: number) {
    if (dy > sheetH() / 3 || (vy > 1.1 && dy > 10)) {
      Keyboard.dismiss();
      const rest = Math.max(120, Math.min(260, ((sheetH() - dy) / Math.max(0.6, vy)) | 0));
      Animated.parallel([
        Animated.timing(drag, { toValue: Math.max(sheetH(), dy) + SHEET_APRON, duration: rest, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: rest, useNativeDriver: true }),
      ]).start(() => live.current.onClose());
    } else back();
  }
  // V12.0.2 : la feuille se tire vers le bas de n'importe où, y compris depuis sa liste (avant, sur Android, la liste
  // prenait le doigt : seule la barre du haut marchait). Le défilement et ce geste vont ensemble : tant que la liste
  // n'est pas en haut, elle défile ; arrivée en haut, c'est la feuille qui descend, depuis ce point-là.
  // V14 (Malo, 13/12, vidéo : la feuille « Sur la carte » ne suit pas le doigt posé sur sa barre) : la barre et le titre
  // ont leur PROPRE geste, qui tire toujours la feuille, quelle que soit la position de la liste (avant, ce cas passait
  // par le geste de toute la feuille, qui se décidait d'après des coordonnées et la position de la liste : il ratait).
  const headGesture = usePanGesture({
    runOnJS: true,
    enabled: !lockedNow,
    activeOffsetY: 6,
    failOffsetX: [-24, 24],
    onBegin: () => {
      live.current.head = true;
      live.current.headMoved = false;
    },
    onUpdate: (e: { translationY: number }) => {
      live.current.headMoved = true;
      move(e.translationY);
    },
    onDeactivate: (e: { translationY: number; velocityY: number }) => {
      if (!live.current.headMoved) return;
      live.current.headMoved = false;
      release(e.translationY, e.velocityY / 1000);
    },
    onFinalize: () => {
      live.current.head = false;
      if (live.current.headMoved) {
        live.current.headMoved = false;
        back();
      }
    },
  });
  const scrollGesture = useNativeGesture({});
  const gesture = usePanGesture({
    runOnJS: true,
    enabled: !lockedNow,
    activeOffsetY: 10,
    failOffsetX: [-24, 24],
    simultaneousWith: scrollGesture,
    // V12.5.6 (V13, point 2 « un geste à la fois ») : le doigt posé alors que la liste n'est pas tout en haut ne fermera
    // pas la feuille dans ce même geste. On remonte la liste, elle s'arrête en haut ; c'est un NOUVEAU geste vers le
    // bas qui tire la feuille (avant, la suite du même geste l'emportait et la fermait par surprise).
    // (pris par sa barre ou son titre, au-dessus de la liste, la feuille se tire toujours)
    onBegin: (e: { y: number }) => {
      // V14 (Malo, 13/12 : « Sur la carte » — la pilule du haut ne fait descendre la feuille qu'une fois sur deux) : prise
      // par sa barre ou son titre, la feuille suit le doigt même si sa liste n'est pas tout en haut. Avant, une liste
      // défilée d'un cran bloquait ce geste (onUpdate s'arrêtait sur « pas en haut ») ; les feuilles courtes, qui ne
      // défilent pas, n'avaient jamais le souci — d'où la sensation différente sur cette grande feuille.
      live.current.handle = live.current.listY > 0 && e.y < live.current.listY;
      live.current.startTop = live.current.top || live.current.handle;
    },
    onActivate: () => {
      live.current.base = null;
    },
    onUpdate: (e: { translationY: number }) => {
      if (live.current.head || live.current.locked || !live.current.startTop) return;
      if (!live.current.top && !live.current.handle) {
        if (live.current.base != null) {
          live.current.base = null;
          move(0);
        }
        return;
      }
      if (live.current.base == null) live.current.base = e.translationY;
      move(e.translationY - live.current.base);
    },
    onDeactivate: (e: { translationY: number; velocityY: number }) => {
      if (live.current.head || live.current.base == null) return;
      const dy = e.translationY - live.current.base;
      live.current.base = null;
      release(dy, e.velocityY / 1000);
    },
    // 9/12 (photo de Malo : une copie pâle de l'aperçu sous la feuille de l'écran Maison) : un geste repris en route
    // (la liste, ou un geste dans l'aperçu au-dessus) ne passait pas par onDeactivate : la feuille restait un peu
    // descendue et le fond à moitié transparent, laissant voir la page dessous. Elle revient toujours en place.
    onFinalize: () => {
      if (live.current.base == null) return;
      live.current.base = null;
      back();
    },
  });
  function sheetH() {
    return live.current.h > 80 ? live.current.h : Dimensions.get("window").height * 0.6;
  }
  function back() {
    Animated.parallel([
      Animated.spring(drag, { toValue: 0, useNativeDriver: true, ...SPRING }),
      Animated.timing(fade, { toValue: 1, duration: DUR.small, useNativeDriver: true }),
    ]).start();
  }
  return {
    /** la fenêtre de la feuille (Modal visible) : reste ouverte pendant la descente */
    shown: visible || shown,
    /** l'opacité du fond assombri (à donner à SheetDim) */
    fade,
    // V10.5 : pendant qu'on réordonne une liste au doigt dans la feuille, elle ne se ferme pas en glissant vers le bas
    lock: (on: boolean) => {
      live.current.locked = on;
      setLockedNow(on);
    },
    panHandlers: pan.panHandlers,
    /** V12.0.2 : le geste de la feuille (à donner à SheetBody) et celui de sa liste (à SheetScroll) */
    gesture,
    scrollGesture,
    headGesture,
    style: { transform: [{ translateY: drag }] },
    /** la hauteur de la feuille (le tiers au-delà duquel elle se ferme) : à poser sur la vue qui porte `style` */
    onLayout: (e: { nativeEvent: { layout: { height: number } } }) => {
      live.current.h = e.nativeEvent.layout.height - SHEET_APRON;
    },
    onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      live.current.top = e.nativeEvent.contentOffset.y <= 2;
    },
    /** V12.5.6 : où commence la liste dans la feuille (au-dessus : la barre et le titre) */
    onListLayout: (e: { nativeEvent: { layout: { y: number } } }) => {
      live.current.listY = e.nativeEvent.layout.y;
    },
    scrollEventThrottle: 16,
  };
}

type Drag = ReturnType<typeof useSheetDrag>;

/** V12.0.2 : la fenêtre d'une feuille, avec ce qu'il faut pour les gestes (une fenêtre Modal d'Android en a besoin) */
export function SheetModal({ drag, onRequestClose, children, statusBarTranslucent }: { drag: Drag; onRequestClose: () => void; children: React.ReactNode; statusBarTranslucent?: boolean }) {
  return (
    <Modal visible={drag.shown} transparent animationType="none" onRequestClose={onRequestClose} statusBarTranslucent={statusBarTranslucent}>
      <GestureHandlerRootView style={{ flex: 1 }}>{children}</GestureHandlerRootView>
    </Modal>
  );
}

/** V12.0.2 : le corps d'une feuille, qu'on tire vers le bas de n'importe où */
export function SheetBody({ drag, children }: { drag: Drag; children: React.ReactNode }) {
  return (
    <GestureDetector gesture={drag.gesture}>
      <Animated.View style={drag.style} onLayout={drag.onLayout} collapsable={false}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/** V14 : la barre (et le titre) d'une feuille : la prendre tire toujours la feuille, même quand sa liste n'est pas en
 *  haut — la même chose dans toutes les feuilles de l'appli */
export function SheetHead({ drag, children }: { drag: Drag; children: React.ReactNode }) {
  return (
    <GestureDetector gesture={drag.headGesture}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}

/** V12.0.2 : la liste d'une feuille : elle défile, et tirée vers le bas une fois en haut, c'est la feuille qui descend.
 *  V14 (BUG-20B et NAV-04, retours de Malo du 20/12) : elle ne défile que si son contenu dépasse (avant, une feuille
 *  courte bougeait quand même sous le doigt, et Android étirait son bord) ; et le contenu caché s'efface en douceur en
 *  haut et en bas, dans la couleur de la feuille (maquette D1), au lieu d'être coupé net. */
export const SheetScroll = React.forwardRef<any, React.ComponentProps<typeof ScrollView> & { drag: Drag; fade?: string }>(function SheetScroll(
  { drag, onScroll, onLayout, onContentSizeChange, scrollEnabled, fade, style, ...props },
  ref,
) {
  const { colors } = useTheme();
  const box = useRef({ view: 0, content: 0, y: 0 });
  const [fits, setFits] = useState(true);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const update = () => {
    const b = box.current;
    const f = b.content <= b.view + 1;
    setFits((x) => (x === f ? x : f));
    const top = !f && b.y > 2;
    const bottom = !f && b.y < b.content - b.view - 2;
    setEdges((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }));
  };
  const bg = fade ?? colors.surface;
  const clear = /^#[0-9a-f]{6}$/i.test(bg) ? `${bg}00` : "rgba(255,255,255,0)";
  return (
    <View style={{ flexShrink: 1, minHeight: 0 }} onLayout={drag.onListLayout}>
      <GestureDetector gesture={drag.scrollGesture}>
        <ScrollView
          ref={ref as any}
          {...props}
          style={style}
          scrollEnabled={scrollEnabled !== false && !fits}
          overScrollMode={fits ? "never" : "auto"}
          bounces={!fits}
          onLayout={(e) => {
            box.current.view = e.nativeEvent.layout.height;
            update();
            onLayout?.(e);
          }}
          onContentSizeChange={(w, h) => {
            box.current.content = h;
            update();
            onContentSizeChange?.(w, h);
          }}
          onScroll={(e) => {
            drag.onScroll(e);
            box.current.y = e.nativeEvent.contentOffset.y;
            update();
            onScroll?.(e);
          }}
          scrollEventThrottle={16}
        />
      </GestureDetector>
      {edges.top ? <LinearGradient pointerEvents="none" colors={[bg, clear]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: FADE_TOP }} /> : null}
      {edges.bottom ? <LinearGradient pointerEvents="none" colors={[clear, bg]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: FADE_BOTTOM }} /> : null}
    </View>
  );
});
const FADE_TOP = 24;
const FADE_BOTTOM = 30;

/** V12.1 : le fond assombri des feuilles, qui s'éclaircit pendant que la feuille redescend (le fond touché pour fermer
 *  reste à chaque feuille, transparent, par-dessus) */
export function SheetDim({ fade }: { fade: Animated.Value }) {
  const { colors } = useTheme();
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop, opacity: fade }]} />;
}

// Feuille du bas : on la ferme d'un glissement vers le bas (par sa poignée, ou partout quand son contenu ne défile pas),
// en touchant le fond, ou avec le bouton retour. Le clavier ne la cache jamais : elle remonte au-dessus de lui (quand le
// système ne fait pas déjà la place, ce qu'on mesure).
export function Sheet({
  visible,
  title,
  onClose,
  children,
  right,
  header,
  grouped,
  half,
  above,
  testID,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  right?: React.ReactNode;
  /** V12 (point 30) : un en-tête à soi à la place du titre (la fiche de ligne : pastille, nom, ligne, croix) */
  header?: React.ReactNode;
  /** fond gris des pages groupées d'iPhone, les cartes blanches dessus */
  grouped?: boolean;
  /** V13 (point 14) : la demi-feuille : elle ne monte qu'à moitié de l'écran */
  half?: boolean;
  /** V13 (point 14) : ce qui reste visible au-dessus de la demi-feuille (l'écran Maison dans son cadre) ; il remplace le
   *  fond assombri et s'efface avec la feuille */
  above?: React.ReactNode;
  testID?: string;
}) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { kb, onLayout } = useKeyboardLift(visible);
  const drag = useSheetDrag(onClose, visible);
  const [locked, setLocked] = useState(false);
  // V11 (bug « Personnaliser cette page ») : dans une fenêtre Modal d'Android, la barre de navigation du système n'est
  // pas toujours comptée (insets.bottom = 0) et la feuille faisait 560 points quoi qu'il arrive : sur un téléphone plus
  // petit, le bas de la liste restait sous l'écran et on ne pouvait plus l'atteindre. La hauteur suit maintenant l'écran.
  const win = useWindowDimensions();
  const wide = useWide(); // V14 (SITE-02) : une feuille de 520 points au milieu, pas toute la largeur d'un ordinateur
  const navBar = Platform.OS === "android" && insets.bottom === 0 ? Math.max(0, Dimensions.get("screen").height - win.height - (StatusBar.currentHeight ?? 0)) : 0;
  const fullMax = Math.max(220, Math.min(560, win.height - insets.top - navBar - 200));
  const listMax = half ? Math.max(200, Math.min(fullMax, win.height * 0.5 - 96)) : fullMax;
  // V11 suite, point 11 : la feuille défile d'elle-même quand on tient une ligne près de son bord
  const scrollRef = useRef<any>(null);
  const scrollAt = useRef({ y: 0, view: 0, content: 0 });
  const nudge = useCallback((dy: number) => {
    const a = scrollAt.current;
    const to = Math.max(0, Math.min(Math.max(0, a.content - a.view), a.y + dy));
    const d = to - a.y;
    if (!d) return 0;
    a.y = to;
    scrollRef.current?.scrollTo({ y: to, animated: false });
    return d;
  }, []);
  const lockScroll = (on: boolean) => {
    drag.lock(on);
    setLocked(on);
  };
  // V11 (BUG 3) : un geste interrompu (la feuille fermée pendant qu'on tenait une ligne) ne laisse jamais la liste figée
  useEffect(() => {
    drag.lock(false);
    setLocked(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  return (
    <SheetModal drag={drag} onRequestClose={onClose} statusBarTranslucent>
      {above ? null : <SheetDim fade={drag.fade} />}
      <View style={{ flex: 1 }} onLayout={onLayout}>
        {/* V11 (BUG 3) : le fond qu'on touche pour fermer est posé DERRIÈRE la feuille, et non plus autour d'elle. Avant, la
            liste était dans deux « Pressable » imbriqués (le fond, puis la feuille pour ne pas fermer) : sur Android, ils
            prenaient le doigt avant la liste, qui ne défilait plus (« Personnaliser cette page » restait coupée). */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID={testID ? `${testID}-backdrop` : undefined} />
        <View style={s.backdrop} pointerEvents="box-none">
          {above ? (
            // 10/12 (photo de Malo : le bas du vrai cadre dépassait aux deux coins arrondis du haut de la feuille) : la zone
            // du dessus descend sous la feuille de la hauteur de ses arrondis, pour que ces coins montrent son fond et
            // jamais la page dessous
            <Animated.View pointerEvents="box-none" style={{ flex: 1, marginBottom: -ABOVE_TUCK, opacity: drag.fade.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }) }}>
              {above}
            </Animated.View>
          ) : null}
          <SheetBody drag={drag}>
            <View style={[s.sheet, wide && { width: 520, alignSelf: "center" }, grouped && { backgroundColor: scheme === "dark" ? colors.surface : colors.surfaceSecondary }, { marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + navBar + 16 + kb }]} testID={testID}>
              <GestureDetector gesture={drag.headGesture}>
                <View collapsable={false}>
                  <View style={s.grabZone}>
                    <View style={s.grabber} />
                  </View>
                  {header ?? (
                    <View style={s.head}>
                      <Text style={s.title}>{title}</Text>
                      {right}
                    </View>
                  )}
                </View>
              </GestureDetector>
              <SheetScroll
                drag={drag}
                ref={scrollRef}
                fade={grouped ? (scheme === "dark" ? colors.surface : colors.surfaceSecondary) : colors.surface}
                style={{ maxHeight: kb ? 300 : listMax, flexGrow: 0 }}
                nestedScrollEnabled
                scrollEnabled={!locked}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                onScroll={(e: any) => {
                  scrollAt.current.y = e.nativeEvent.contentOffset.y;
                }}
                onLayout={(e: any) => (scrollAt.current.view = e.nativeEvent.layout.height)}
                onContentSizeChange={(_w: number, h: number) => {
                  scrollAt.current.content = h;
                }}
              >
                <ScrollNudge.Provider value={nudge}>
                  <ScrollLock.Provider value={lockScroll}>{children}</ScrollLock.Provider>
                </ScrollNudge.Provider>
              </SheetScroll>
            </View>
          </SheetBody>
        </View>
      </View>
    </SheetModal>
  );
}

const WEEK = ["L", "M", "M", "J", "V", "S", "D"];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Calendrier d'un mois, comme le sélecteur de date d'iPhone : jours passés grisés, jour choisi dans un rond plein
export function MonthGrid({ value, onChange, min, testID }: { value: string | null; onChange: (ymd: string) => void; min?: Date; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const today = new Date();
  const start = value ? new Date(`${value}T12:00:00`) : today;
  const [cursor, setCursor] = useState(new Date(start.getFullYear(), start.getMonth(), 1));
  const first = (cursor.getDay() + 6) % 7;
  const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const floor = min ? new Date(min.getFullYear(), min.getMonth(), min.getDate()) : null;
  const move = (n: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const canBack = !floor || new Date(cursor.getFullYear(), cursor.getMonth(), 1) > floor;
  return (
    <View testID={testID}>
      <View style={s.monthHead}>
        <Text style={s.monthTitle}>
          {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
        <View style={{ flexDirection: "row", gap: 18 }}>
          <Pressable onPress={() => canBack && move(-1)} hitSlop={10} testID={`${testID}-prev`}>
            <Lucide name="chevron-left" size={22} color={canBack ? colors.brandPrimary : colors.border} />
          </Pressable>
          <Pressable onPress={() => move(1)} hitSlop={10} testID={`${testID}-next`}>
            <Lucide name="chevron-right" size={22} color={colors.brandPrimary} />
          </Pressable>
        </View>
      </View>
      <View style={s.weekRow}>
        {WEEK.map((w, i) => (
          <Text key={i} style={s.weekDay}>
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={s.weekRow}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={s.cell} />;
            const date = new Date(cursor.getFullYear(), cursor.getMonth(), d);
            const key = ymd(date);
            const past = !!floor && date < floor;
            const sel = key === value;
            const isToday = key === ymd(today);
            return (
              <Pressable key={i} style={s.cell} disabled={past} onPress={() => onChange(key)} testID={`${testID}-${key}`}>
                <View collapsable={false} style={[s.dayDot, { backgroundColor: sel ? colors.brandPrimary : "transparent" }]}>
                  <Text style={[s.dayText, past && { color: colors.border }, isToday && !sel && { color: colors.brandPrimary, fontFamily: fonts.semibold }, sel && { color: colors.onBrandPrimary, fontFamily: fonts.semibold }]}>
                    {d}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function Initials({ name, size = 32, tint }: { name: string; size?: number; tint?: string }) {
  const s = useStyles();
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <View style={[s.initials, { width: size, height: size, borderRadius: size / 2 }, tint ? { backgroundColor: tint } : null]}>
      <Text style={[s.initialsText, { fontSize: size * 0.4 }, tint ? { color: ink.white } : null]}>{letters || "?"}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 20, paddingTop: 12, gap: 14 },
  grabZone: { alignSelf: "stretch", alignItems: "center", paddingBottom: 2, marginTop: -4, paddingTop: 4 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round, backgroundColor: c.chevron },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 32 },
  title: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.5, color: c.onSurface },
  monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 8 },
  monthTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, textTransform: "capitalize" },
  weekRow: { flexDirection: "row" },
  weekDay: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.small, color: c.muted, paddingVertical: 4 },
  cell: { flex: 1, height: 44, alignItems: "center", justifyContent: "center" },
  dayDot: { width: 38, height: 38, borderRadius: radii.round, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  initials: { backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  initialsText: { fontFamily: fonts.semibold, color: c.onSurfaceTertiary },
}));
