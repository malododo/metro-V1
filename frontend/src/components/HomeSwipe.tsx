// V11 (Q02) : le glissement d'un accueil à l'autre et les zones qui défilent dans la page, sans se disputer le doigt.
// - La page (défilement vertical) attend que le geste de côté ait échoué : en biais mais plutôt de côté, on change
//   d'accueil ; plutôt vertical, la page défile (12 px de hauteur avant 8 px de côté).
// - Une bande qui défile de côté (l'aperçu des trois écrans, les pastilles « Où allez-vous ? ») garde la priorité ; arrivé à
//   son bout, un glissement de plus passe à l'accueil voisin.
// Les défilements restent ceux du téléphone (natifs) ; la gestion des gestes les relie au glissement de l'accueil
// (useNativeGesture, le défilement étant l'enfant direct de son GestureDetector).
import React, { createContext, useContext, useRef } from "react";
import { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";
import { GestureDetector, GestureStateManager, useNativeGesture } from "react-native-gesture-handler";
import { makeMutable } from "react-native-reanimated";

export type HomeSwipe = { pan: any; go: (dir: 1 | -1) => void };
/** Version web (HomeTabs.web.tsx) : un doigt posé sur une bande qui défile de côté, et si elle est à un de ses bouts. */
export const strip = { active: false, atStart: true, atEnd: true };
/** V12.5.10 (capture du 8/12 : l'aperçu glissait ET la page partait vers « Mes transports ») : un doigt posé sur une bande
 *  qui défile de côté (l'aperçu des trois écrans, les pastilles) bloque le glissement de l'accueil, lu sur le fil des
 *  gestes. Seul le bout de la bande passe la main (onTouchEnd, plus bas). */
export const stripHold = makeMutable(0);
let holdTimer: any = null;
const hold = (on: boolean) => {
  clearTimeout(holdTimer);
  stripHold.value = on ? 1 : 0;
  if (on) holdTimer = setTimeout(() => (stripHold.value = 0), 4000); // jamais bloqué pour de bon
};
export const HomeSwipeContext = createContext<HomeSwipe | null>(null);
export const useHomeSwipe = () => useContext(HomeSwipeContext);

/** Relie un défilement au glissement de l'accueil : `wait` (vertical) — il attend que le glissement échoue ;
 *  `first` (horizontal) — il passe avant, le glissement attend qu'il échoue. Sans accueil autour : tel quel. */
export function HomeLink({ kind, children }: { kind: "wait" | "first"; children: React.ReactElement }) {
  const home = useHomeSwipe();
  // V12.5.8 : le même réglage d'un affichage à l'autre (la page redessinée pendant un appui ne doit jamais le refaire)
  // V12.5.12 (le bug revenait encore le 9/12 : l'aperçu glissait ET la page partait vers « Mes transports ») : la 12.5.10
  // bloquait le glissement de l'accueil depuis le code de l'appli (onTouchStart), qui arrive trop tard quand l'appli est
  // occupée ; et un glissement de l'accueil qui démarre, même ignoré, coupe le défilement de l'aperçu (la page restait
  // au milieu). Maintenant, dès que le doigt se pose sur une bande qui défile de côté, le glissement de l'accueil est mis
  // en échec sur le fil des gestes lui-même (onBegin, avant tout mouvement) : il ne peut plus démarrer pendant ce geste.
  // Seul le bout de la bande passe la main (useEdgeHandoff, plus bas).
  const tag: number | undefined = home?.pan?.handlerTag;
  const cfg = React.useMemo(
    () =>
      home
        ? kind === "wait"
          ? { requireToFail: home.pan }
          : {
              block: home.pan,
              // V13 (11/12, Malo : les pastilles sous « Où allez-vous ? » n'avaient plus d'élan et la page montait et
              // descendait pendant le glissement) : une fois la bande partie de côté, rien ne lui prend plus le doigt —
              // ni le défilement vertical de la page (qui la coupait en plein élan)
              disallowInterruption: true,
              onBegin: () => {
                "worklet";
                if (tag != null) GestureStateManager.fail(tag);
              },
            }
        : {},
    [home, kind, tag],
  );
  const native = useNativeGesture(cfg);
  if (!home) return children;
  return <GestureDetector gesture={native}>{children}</GestureDetector>;
}

/** Le défilement vertical d'un accueil. */
// V11 suite (point 14) : avec sa ref, la présentation fait défiler la page jusqu'à ce qu'elle montre
export type Scroller = { scrollTo: (o: { y: number; animated?: boolean }) => void; scrollToEnd: (o?: { animated?: boolean }) => void };
export const HomeVScroll = React.forwardRef<Scroller, React.ComponentProps<typeof ScrollView>>(function HomeVScroll(props, ref) {
  return (
    <HomeLink kind="wait">
      <ScrollView ref={ref as any} {...props} />
    </HomeLink>
  );
});

/** Au bout d'une bande horizontale, un glissement de plus (48 px) passe à l'accueil voisin. */
export function useEdgeHandoff(size: () => { offset: number; content: number; view: number }) {
  const home = useHomeSwipe();
  const t0 = useRef<{ x: number; off: number } | null>(null);
  return {
    onTouchStart: (e: any) => {
      const z = size();
      t0.current = { x: e.nativeEvent.pageX, off: z.offset };
      hold(true);
      // filet de sécurité, au cas où le fil des gestes n'aurait pas vu le doigt (voir HomeLink)
      try {
        if (home?.pan?.handlerTag != null) GestureStateManager.fail(home.pan.handlerTag);
      } catch {
        /* rien */
      }
      strip.active = true;
      strip.atStart = z.offset <= 2;
      strip.atEnd = z.offset >= z.content - z.view - 2;
    },
    onTouchCancel: () => {
      hold(false);
      strip.active = false;
      t0.current = null;
    },
    onTouchEnd: (e: any) => {
      hold(false);
      strip.active = false;
      const s0 = t0.current;
      t0.current = null;
      if (!s0 || !home) return;
      const { offset, content, view } = size();
      if (Math.abs(offset - s0.off) > 2) return; // la bande a bougé : le geste était pour elle
      const dx = e.nativeEvent.pageX - s0.x;
      if (offset >= content - view - 2 && dx < -48) home.go(1);
      else if (offset <= 2 && dx > 48) home.go(-1);
    },
  };
}

/** Une bande horizontale (les pastilles) qui garde la priorité et passe la main à son bout. */
export function HomeHScroll(props: React.ComponentProps<typeof ScrollView>) {
  const m = useRef({ offset: 0, content: 0, view: 0 });
  const edge = useEdgeHandoff(() => m.current);
  return (
    <HomeLink kind="first">
      <ScrollView
        {...props}
        horizontal
        {...edge}
        scrollEventThrottle={32}
        onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
          m.current.offset = e.nativeEvent.contentOffset.x;
          props.onScroll?.(e);
        }}
        onContentSizeChange={(w: number, h: number) => {
          m.current.content = w;
          props.onContentSizeChange?.(w, h);
        }}
        onLayout={(e) => {
          m.current.view = e.nativeEvent.layout.width;
          props.onLayout?.(e);
        }}
      />
    </HomeLink>
  );
}
