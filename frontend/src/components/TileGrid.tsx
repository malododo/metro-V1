// V11 suite n°2, points 2 à 4 (planches A à G) : la grille des raccourcis, comme l'écran d'accueil de HyperOS 3.
// Les gestes sont suivis par le téléphone lui-même (react-native-gesture-handler, déjà dans l'APK), pas par le fil
// JavaScript : la tuile colle au doigt et la page ne peut plus le voler en route.
// - appui de 0,4 s : le raccourci se soulève, l'accueil devient flou (couche TileFocusLayer) ;
// - le doigt bouge sans se lever : on le déplace, les autres se poussent (ressort), sa place reste en pointillé ;
// - le doigt se lève sans bouger : le menu en verre (Changer, Modifier l'accueil, Retirer) et l'arc blanc du coin ;
// - l'arc tiré (ou − et +) : la taille change case par case ; si ça ne tient pas, l'aperçu est rouge et rien ne bouge ;
// - « Modifier l'accueil » : un cadre et un « − » sur chaque tuile, un « + » dans les places libres (seul endroit où
//   l'on ajoute), on glisse directement ; toucher une tuile montre son arc et − / +.
// Le placement (sans trou, 8 places au plus…) vient de src/tileGrid.ts, testé à part.
import { DUR, RESIZE_SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, useExclusiveGestures, useLongPressGesture, usePanGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { Easing, runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";

import { haptic, reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { cellAt, fitsAt, freeCells, GridSpec, moveOver, moveTo, pack, place, Pos, posOf, resizeAt, sizeFromDragH, spanOf } from "@/src/tileGrid";
import { blockTilePress, Focus, FocusApi, patchTileFocus, setTileDragging, setTileFocus, startTileEdit, stopTileEdit, tileEditState, TileOwner, useTileEdit } from "@/src/tileEdit";
import { fonts, useTheme } from "@/src/theme";

export type Frame = { x: number; y: number; w: number; h: number };
type Box = Frame;
// V13 (point 11) : une animation épurée : les raccourcis glissent à leur place en 0,22 s et s'arrêtent net, sans rebond
// V13 (point 20) : la vitesse « petit changement » ; 9/12 : lue à chaque fois (Vitesse des animations), et un peu plus
// longue, comme le dossier qui change de taille dans la vidéo HyperOS 4 de Malo (environ 0,22 s, ralenti à la fin)
// 12/12 : le ressort de la vidéo (motion.RESIZE_SPRING), pour la case, ses voisins et l'arc
/** Les places des tuiles « posées à la main ». Avec une taille en aperçu : la même chose que ce que resizeAt enregistrera
 *  au lâcher (la tuile reste où elle est, les voisins se poussent), pour que rien ne saute entre l'aperçu et la fin. */
function layoutFree<K extends string>(order: K[], saved: (k: K) => number, now: (k: K) => number, g: GridSpec, pos: Pos<K>, pv: { k: K; n: number } | null) {
  if (pv && pv.n !== saved(pv.k)) {
    const at = resizeAt(order, saved, g, pos, pv.k, pv.n);
    if (at) return place([pv.k, ...order.filter((x) => x !== pv.k)], now, g, at);
  }
  return place(order, now, g, pos);
}
// V14 (vidéo de Malo du 20/12, 19 h 07, image par image) : pendant un changement de taille, les voisins qui changeaient
// de place glissaient tous en même temps, sur des chemins qui se croisent : à 4,08 s et 6,17 s, Météo passait sur
// Trafic, Carte sur la Horaires, et la Horaires elle-même n'était qu'une fine bande. Il n'y a plus de trajet : pendant
// un changement de taille (et 0,9 s après), chaque tuile est posée directement à sa nouvelle place et à sa nouvelle
// taille, et celles qui ont bougé apparaissent en fondu rapide. Rien ne peut plus se croiser ni se chevaucher.
let sizingUntil = 0;
const markSizing = () => {
  sizingUntil = Date.now() + 900;
};
const sizingNow = () => Date.now() < sizingUntil;
export const tileSizingNow = sizingNow;

const move = (v: number) => (reduceMotionNow() ? v : withSpring(v, RESIZE_SPRING));

export type TileGridProps<K extends string> = {
  owner: TileOwner;
  keys: K[];
  spec: GridSpec;
  /** la hauteur d'une rangée (tuile et nom dessous), et les écarts */
  rowH: number;
  gapX: number;
  gapY: number;
  radius: number;
  sizeOf: (k: K) => number;
  /** le raccourci dessiné dans sa place (largeur et hauteur de la place) */
  render: (k: K, size: number) => React.ReactNode;
  /** où est la tuile visible dans sa place (le cadre, l'arc et l'aperçu s'y accrochent) */
  frameOf: (size: number, w: number, h: number) => Frame;
  onOrder: (keys: K[]) => void;
  /** V13 (point 11) : les places posées à la main (cases vides comprises) ; avec `onPlace`, le glisser pose où l'on veut */
  pos?: Pos<K>;
  onPlace?: (pos: Pos<K>) => void;
  onSize: (k: K, size: number) => void;
  /** V12.0.3 : la plus grande taille permise à ce raccourci (par défaut celle de la grille ; 3 = « Tout le long ») */
  maxSizeOf?: (k: K) => number;
  /** V14 (HOR-05) : la grille selon les tailles (elle grandit avec ses grandes tuiles) ; par défaut `spec` */
  specOf?: (sizeOf: (k: K) => number) => GridSpec;
  /** V14 (HOR-05) : un raccourci qui a ses réglages (« Régler » dans son menu) */
  canSettings?: (k: K) => boolean;
  onSettings?: (k: K) => void;
  onRemove: (k: K) => void;
  onChange: (k: K) => void;
  onAdd: () => void;
  canRemove: boolean;
  /** « Large · 2 places »… */
  sizeName: (size: number) => string;
  /** « + » dans chaque place libre (Mes transports) ou une seule place « Ajouter » (Mon écran) */
  addSlots: "all" | "first";
  canAddMore: boolean;
  testID: string;
};

// les valeurs animées de chaque tuile, pour poser celle qu'on lâche exactement où elle est
type TileSV = { bx: SharedValue<number>; by: SharedValue<number>; tx: SharedValue<number>; ty: SharedValue<number> };

export function TileGrid<K extends string>(p: TileGridProps<K>) {
  const { colors, scheme } = useTheme();
  const edit = useTileEdit();
  const editing = edit.owner === p.owner;
  const focus = edit.focus?.owner === p.owner ? edit.focus : null;
  const P = useRef(p);
  P.current = p;
  const [width, setWidth] = useState(0);
  const [dragOrder, setDragOrder] = useState<K[] | null>(null);
  const [dragPos, setDragPos] = useState<Pos<K> | null>(null);
  const free_ = !!p.onPlace; // V13 (point 11) : chacun garde sa place
  const curPos = dragPos ?? p.pos;
  const holdUntil = useRef<{ pos: string | null; order: string | null } | null>(null);
  const holdT = useRef<ReturnType<typeof setTimeout> | null>(null);
  // la page a enregistré la nouvelle place (ou le nouvel ordre) : on lâche la copie locale, dans la même image
  const savedSig = `${JSON.stringify(p.pos ?? {})}#${p.keys.join("|")}`;
  useLayoutEffect(() => {
    const h = holdUntil.current;
    if (!h) return;
    if ((h.pos != null && JSON.stringify(p.pos ?? {}) === h.pos) || (h.order != null && p.keys.join("|") === h.order)) {
      holdUntil.current = null;
      if (holdT.current) clearTimeout(holdT.current);
      setDragOrder(null);
      setDragPos(null);
    }
  }, [savedSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const posRef = useRef<Pos<K> | undefined>(curPos);
  posRef.current = curPos;
  // la grille pour des tailles données (V14 : elle grandit avec « Tout le long » et « Très grand »)
  const specWith = (sz: (k: K) => number): GridSpec => (P.current.specOf ? P.current.specOf(sz) : P.current.spec);
  const withSize = (k: K, n: number) => (x: K) => (x === k ? n : P.current.sizeOf(x));
  const fits = (k: K, n: number) => (P.current.onPlace ? fitsAt(P.current.keys, P.current.sizeOf, k, n, specWith(withSize(k, n)), P.current.pos) : fitsAt(P.current.keys, P.current.sizeOf, k, n, specWith(withSize(k, n))));
  const [dragKey, setDragKey] = useState<K | null>(null);
  const [ghost, setGhost] = useState<{ k: K; size: number } | null>(null);
  // V13 (10/12, Malo : « ça grésille, résous vraiment le problème ») : pendant qu'on tire l'arc, la taille n'est PLUS
  // enregistrée à chaque case franchie (avant : tout l'accueil se redessinait et le contenu du raccourci était recréé
  // plusieurs fois par geste). Un cadre bleu montre la taille visée et les voisins se rangent ; le raccourci garde son
  // contenu. La taille n'est enregistrée qu'une fois, au lâcher, et le contenu apparaît en fondu à sa nouvelle taille.
  const [preview, setPreview] = useState<{ k: K; n: number; from: number } | null>(null);
  const previewRef = useRef(preview);
  const effOf = (x: K) => (previewRef.current && previewRef.current.k === x ? previewRef.current.n : P.current.sizeOf(x));
  const order = dragOrder ?? p.keys;
  const stable = useMemo(() => [...p.keys].sort(), [p.keys.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const orderRef = useRef<K[]>(order);
  orderRef.current = order;
  const psig = free_ && curPos ? JSON.stringify(curPos) : "";
  const sizeNow = (x: K) => (preview && preview.k === x ? preview.n : p.sizeOf(x));
  const sig = order.map((k) => `${k}:${sizeNow(k)}`).join("|") + psig;
  const specSig = p.specOf ? JSON.stringify(p.specOf(sizeNow)) : JSON.stringify(p.spec);
  const specNow: GridSpec = useMemo(() => JSON.parse(specSig), [specSig]);
  // V14 (vidéo de Malo du 20/12, 18 h 11, image par image) : pendant qu'on tire l'arc, la grille se rangeait autrement
  // qu'au lâcher. L'aperçu plaçait les tuiles dans l'ordre de la liste avec leurs anciennes places : la Horaires agrandie
  // trouvait sa place prise par Carte, Météo… et partait en bas (un trou à sa place, la tuile sous le lien et la barre),
  // puis l'enregistrement (resizeAt : elle reste où elle est, les voisins se poussent) la remettait en haut : deux sauts.
  // L'aperçu calcule maintenant exactement ce qui sera enregistré.
  const placed = useMemo(
    () => (free_ ? layoutFree(order, p.sizeOf, sizeNow, specNow, curPos ?? {}, preview) : pack(order, sizeNow, specNow)).placed,
    [sig, specNow, free_], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const { cols, rows: maxRows } = specNow;
  const cw = width ? (width - p.gapX * (cols - 1)) / cols : 0;
  // la largeur d'une colonne, toujours celle du moment (les gestes la lisent plus tard)
  const cwRef = useRef(cw);
  cwRef.current = cw;
  const boxOf = (c: number, r: number, w: number, h: number): Box => {
    const k = cwRef.current;
    const g = P.current;
    return { x: c * (k + g.gapX), y: r * (g.rowH + g.gapY), w: w * k + (w - 1) * g.gapX, h: h * g.rowH + (h - 1) * g.gapY };
  };
  const used = placed.reduce((n, x) => Math.max(n, x.r + x.h), 0);
  const free = editing ? freeCells(placed, specNow) : [];
  // V12.5.9 (Malo) : sur Mon écran, « Ajouter » n'est plus une place de la grille (elle était à gauche) : un bouton au
  // centre, sous les raccourcis, à côté de « OK » (voir plus bas)
  const slots = editing && p.canAddMore && p.addSlots === "all" ? free : [];
  const shownRows = Math.max(1, used, editing && p.addSlots === "all" ? maxRows : 0);
  const H = shownRows * p.rowH + (shownRows - 1) * p.gapY;
  const hv = useSharedValue(H);
  // V14 (vidéo de Malo du 20/12, 18 h 36, 120 i/s : l'arc « se promène ») : tant qu'une tuile est en main (menu ou arc),
  // la grille ne rapetisse pas. Sinon la page, plus courte, redescendait pendant le geste : la tuile, et donc son coin,
  // bougeait sous l'arc, qui courait après. Elle rapetisse quand on a fini.
  // (vidéo de 18 h 45 : après le lâcher, la grande carte vide restait) : seulement pendant que le doigt tire l'arc
  const keepTall = !!focus && edit.dragging;
  useEffect(() => {
    if (keepTall && H < hv.value) return;
    // la grille s'agrandit tout de suite (sinon les tuiles qui descendent passent par-dessus « Personnaliser cette
    // page ») ; elle rapetisse avec le même ressort que les tuiles, qui ne la dépassent donc jamais
    hv.value = reduceMotionNow() || H > hv.value || sizingNow() ? H : move(H);
  }, [H, hv, keepTall]);
  const heightStyle = useAnimatedStyle(() => ({ height: hv.value }));

  // la place du raccourci tenu, en coordonnées de la fenêtre (pour la couche du dessus)
  const ref = useRef<any>(null);
  const svs = useRef<Partial<Record<K, TileSV>>>({});
  const session = useRef({ dragged: false, released: false, canceled: false, lifted: false });
  const dragRef = useRef<{ k: K; start: Box; last: string; until: number; outside: boolean } | null>(null);
  const sizeRef = useRef<{ k: K; base: number } | null>(null);
  const boxOfKey = (k: K) => {
    const sp = specWith(effOf);
    const pl = (P.current.onPlace ? layoutFree(orderRef.current, P.current.sizeOf, effOf, sp, posRef.current ?? {}, previewRef.current) : pack(orderRef.current, effOf, sp)).placed.find((x) => x.k === k);
    return pl ? boxOf(pl.c, pl.r, pl.w, pl.h) : null;
  };
  const measure = (k: K, then: (rect: Box, frame: Frame) => void) => {
    const b = boxOfKey(k);
    if (!b || !ref.current) return;
    const size = effOf(k);
    ref.current.measureInWindow((ox: number, oy: number) => then({ x: ox + b.x, y: oy + b.y, w: b.w, h: b.h }, P.current.frameOf(size, b.w, b.h)));
  };

  const lastArc = useRef<{ k: K; dx: number; dy: number } | null>(null);
  const pend = useRef<{ want: number; k: K } | null>(null);
  const pendT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wantOf = (k: K, dx: number, dy: number, cur: number) =>
    sizeFromDragH(sizeRef.current?.base ?? P.current.sizeOf(k), cur, dx, dy, cwRef.current + P.current.gapX, P.current.rowH + P.current.gapY, specWith(effOf), P.current.maxSizeOf?.(k) ?? P.current.spec.maxSize);
  const applyWant = (k: K, want: number) => {
    if (want === effOf(k)) return;
    if (fits(k, want)) {
      haptic("select");
      showPreview(k, want);
      setGhost(null);
      roomIs(false);
    } else {
      setGhost((g) => {
        if (g && g.k === k && g.size === want) return g;
        haptic("warning");
        return { k, size: want };
      });
      roomIs(true);
    }
  };
  useEffect(() => () => {
    if (pendT.current) clearTimeout(pendT.current);
  }, []);
  const api = (k: K): FocusApi => ({
    render: () => P.current.render(k, P.current.sizeOf(k)),
    radius: P.current.radius,
    canRemove: P.current.canRemove,
    canSettings: !!P.current.canSettings?.(k),
    onAction: (a) => {
      setTileFocus(null);
      if (a === "settings") P.current.onSettings?.(k);
      else if (a === "change") P.current.onChange(k);
      else if (a === "edit") startTileEdit(P.current.owner);
      else if (P.current.canRemove) P.current.onRemove(k);
    },
    sizeLabel: () => P.current.sizeName(effOf(k)),
    bounds: () => {
      const g = P.current;
      const dims = (size: number) => {
        const sp = spanOf(size, specWith(withSize(k, size)));
        const w = sp.w * cwRef.current + (sp.w - 1) * g.gapX;
        const h = sp.h * g.rowH + (sp.h - 1) * g.gapY;
        const f = g.frameOf(size, w, h);
        return { w: f.w, h: f.h };
      };
      const lo = dims(0);
      const hi = dims(g.maxSizeOf?.(k) ?? g.spec.maxSize);
      return { minW: lo.w, minH: lo.h, maxW: Math.max(lo.w, hi.w), maxH: Math.max(lo.h, hi.h) };
    },
    canStep: (d) => {
      const n = P.current.sizeOf(k) + d;
      return n >= 0 && n <= (P.current.maxSizeOf?.(k) ?? P.current.spec.maxSize) && fits(k, n);
    },
    onStep: (d) => {
      const n = P.current.sizeOf(k) + d;
      if (n < 0 || n > (P.current.maxSizeOf?.(k) ?? P.current.spec.maxSize)) return;
      if (fits(k, n)) {
        haptic("select");
        markSizing();
        P.current.onSize(k, n);
        patchTileFocus({ noRoom: false });
      } else {
        haptic("warning");
        patchTileFocus({ noRoom: true });
      }
    },
    onArcMove: (dx, dy) => {
      if (!sizeRef.current) {
        sizeRef.current = { k, base: P.current.sizeOf(k) };
        setTileDragging(true);
        patchTileFocus({ phase: "size" });
      }
      lastArc.current = { k, dx, dy };
      const cur = effOf(k);
      // avec une marge, pour qu'un doigt qui tremble au bord d'une case ne fasse pas changer la taille sans arrêt
      const want = wantOf(k, dx, dy, cur);
      if (want === cur) {
        pend.current = null;
        if (pendT.current) clearTimeout(pendT.current);
        setGhost((g) => (g ? null : g));
        roomIs(false);
        return;
      }
      // V13 (10/12, Malo : « pour aller en 2×2, il passe souvent par le 2×1 ») : un doigt qui part en biais franchit
      // d'abord une colonne, puis une rangée ; la taille de passage s'affichait un instant. Une nouvelle taille n'est montrée
      // que si le doigt la vise encore 0,1 s plus tard (ou au lâcher) : on va droit à celle qu'on veut.
      if (pend.current?.want === want) return;
      pend.current = { want, k };
      if (pendT.current) clearTimeout(pendT.current);
      pendT.current = setTimeout(() => {
        pendT.current = null;
        const p = pend.current;
        const l = lastArc.current;
        if (!p || !sizeRef.current || !l || l.k !== p.k) return;
        const again = wantOf(p.k, l.dx, l.dy, effOf(p.k));
        pend.current = null;
        if (again === p.want) applyWant(p.k, p.want);
      }, 100);
    },
    onArcEnd: () => {
      // au lâcher : la taille visée à cet instant, même si le doigt n'a pas attendu 0,1 s
      if (pendT.current) clearTimeout(pendT.current);
      pendT.current = null;
      const l = lastArc.current;
      if (pend.current && l && l.k === pend.current.k && sizeRef.current) {
        const again = wantOf(l.k, l.dx, l.dy, effOf(l.k));
        if (again === pend.current.want) applyWant(l.k, again);
      }
      pend.current = null;
      lastArc.current = null;
      sizeRef.current = null;
      setGhost(null);
      setTileDragging(false);
      patchTileFocus({ noRoom: false });
      const pv = previewRef.current;
      if (!pv) return;
      if (pv.n === P.current.sizeOf(pv.k)) showPreview(pv.k, null);
      else {
        // la seule écriture du geste ; le cadre reste jusqu'à ce que la nouvelle taille soit là (voir plus bas)
        markSizing();
        P.current.onSize(pv.k, pv.n);
        setTimeout(() => {
          if (!sizeRef.current && previewRef.current === pv) showPreview(pv.k, null);
        }, 800);
      }
    },
    onClose: () => {
      if (pendT.current) clearTimeout(pendT.current);
      pendT.current = null;
      pend.current = null;
      lastArc.current = null;
      sizeRef.current = null;
      setGhost(null);
      setTileDragging(false);
      const pv = previewRef.current;
      if (pv && pv.n !== P.current.sizeOf(pv.k)) (markSizing(), P.current.onSize(pv.k, pv.n));
      else showPreview(k, null);
    },
  });
  function showPreview(k: K, n: number | null) {
    markSizing();
    const from = previewRef.current?.k === k ? previewRef.current.from : P.current.sizeOf(k);
    const v = n === null || (n === from && n === P.current.sizeOf(k)) ? null : { k, n, from };
    previewRef.current = v;
    setPreview(v);
  }
  // la taille enregistrée est arrivée (ou n'arrivera pas) : le cadre s'en va, le raccourci prend sa place
  const settled = preview && !sizeRef.current && p.sizeOf(preview.k) === preview.n;
  useEffect(() => {
    if (!preview || sizeRef.current) return;
    if (settled) {
      previewRef.current = null;
      setPreview(null);
    }
  }, [settled, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  // 9/12 : la couche n'est redessinée que si « Plus de place » change (avant : à chaque image du geste, d'où des saccades)
  function roomIs(no: boolean) {
    if (!!tileEditState().focus?.noRoom !== no) patchTileFocus({ noRoom: no });
  }
  const open = (k: K, phase: Focus["phase"]) =>
    measure(k, (rect, frame) => {
      // le doigt a pu se lever (ou glisser) avant la fin de la mesure
      if (phase === "lift" && session.current.dragged) return;
      if (phase === "lift" && session.current.released) {
        if (session.current.canceled) return;
        phase = "menu";
      }
      setTileFocus({ owner: P.current.owner, key: k, rect, frame, phase, noRoom: false, api: api(k) });
    });

  // ---- les gestes (appelés depuis le fil des gestes)
  // une pression commence : une nouvelle séance (rien n'est encore soulevé)
  const pressStart = (_k: K) => {
    session.current = { dragged: false, released: false, canceled: false, lifted: false };
  };
  const lift = (k: K) => {
    if (tileEditState().owner === P.current.owner || session.current.lifted || session.current.dragged) return;
    session.current.lifted = true;
    blockTilePress();
    haptic("medium");
    open(k, "lift");
  };
  // le doigt se lève (ou le geste est coupé) sans avoir déplacé le raccourci : le menu, une seule fois
  const release = (k: K, canceled: boolean) => {
    if (session.current.released || session.current.dragged) return;
    session.current.released = true;
    // V11 (téléphone) : une fois soulevé, le raccourci garde son menu même si le téléphone a coupé le geste en route
    session.current.canceled = canceled && !session.current.lifted;
    const toMenu = () => {
      const f = tileEditState().focus;
      if (session.current.dragged || !f || f.owner !== P.current.owner || f.key !== k || f.phase !== "lift") return;
      patchTileFocus({ phase: "menu" });
    };
    // coupé (le doigt est parti, le glissement va peut-être commencer) : on attend un instant avant le menu
    if (canceled) setTimeout(toMenu, 150);
    else toMenu();
  };
  const select = (k: K) => {
    haptic("select");
    open(k, "size");
  };
  const dragStart = (k: K) => {
    if (session.current.dragged && dragRef.current) return;
    session.current.dragged = true;
    holdUntil.current = null;
    if (holdT.current) clearTimeout(holdT.current);
    blockTilePress();
    if (tileEditState().focus) setTileFocus(null);
    const start = boxOfKey(k);
    if (!start) return;
    dragRef.current = { k, start, last: "", until: 0, outside: false };
    setDragKey(k);
    setDragOrder(P.current.keys);
    if (P.current.onPlace) {
      const now = posOf(place(P.current.keys, P.current.sizeOf, specWith(P.current.sizeOf), P.current.pos ?? {}).placed);
      posRef.current = now;
      setDragPos(now);
    }
    setTileDragging(true);
  };
  const dragMove = (k: K, dx: number, dy: number) => {
    const d = dragRef.current;
    if (!d || d.k !== k) return;
    const g = P.current;
    const x = d.start.x + d.start.w / 2 + dx;
    const y = d.start.y + Math.min(d.start.h, g.rowH) / 2 + dy;
    const gs = specWith(g.sizeOf);
    const h = gs.rows * g.rowH + (gs.rows - 1) * g.gapY;
    d.outside = y < -g.rowH * 0.8 || y > h + g.rowH * 0.8;
    if (d.outside || Date.now() < d.until) return;
    // V13 (point 11) : la place visée est celle sous le coin haut-gauche du raccourci tenu (un grand vise sa case d'en
    // haut à gauche), et il y reste
    const cell = g.onPlace
      ? cellAt(d.start.x + dx + cwRef.current / 2, d.start.y + dy + g.rowH / 2, cwRef.current, g.rowH, g.gapX, g.gapY, gs)
      : cellAt(x, y, cwRef.current, g.rowH, g.gapX, g.gapY, gs);
    const key = `${cell.c},${cell.r}`;
    if (key === d.last) return;
    d.last = key;
    if (g.onPlace) {
      const np = moveTo(g.keys, g.sizeOf, gs, posRef.current, k, cell);
      if (!np) return;
      haptic("select");
      d.until = Date.now() + 120;
      posRef.current = np;
      setDragPos(np);
      return;
    }
    const next = moveOver(orderRef.current, g.sizeOf, k, cell, gs);
    if (!next) return;
    haptic("select");
    d.until = Date.now() + 220;
    orderRef.current = next;
    setDragOrder(next);
  };
  const dragEnd = (k: K) => {
    const d = dragRef.current;
    if (!d || d.k !== k) return;
    const final = d.outside ? P.current.keys : orderRef.current;
    const finalPos = d.outside ? P.current.pos : posRef.current;
    const fs = specWith(P.current.sizeOf);
    const pl = (P.current.onPlace ? place(final, P.current.sizeOf, fs, finalPos ?? {}) : pack(final, P.current.sizeOf, fs)).placed.find((x) => x.k === k);
    const sv = svs.current[k];
    if (pl && sv) {
      const b = boxOf(pl.c, pl.r, pl.w, pl.h);
      const vx = sv.bx.value + sv.tx.value;
      const vy = sv.by.value + sv.ty.value;
      sv.bx.value = b.x;
      sv.by.value = b.y;
      sv.tx.value = vx - b.x;
      sv.ty.value = vy - b.y;
      // V13 (point 11) : au lâcher, il se pose simplement à sa place (pas de ressort ni de rebond)
      sv.tx.value = move(0);
      sv.ty.value = move(0);
    }
    haptic("light");
    dragRef.current = null;
    // V13 (11/12, Malo : « un saut d'image quand je change l'ordre ») : la place choisie reste affichée jusqu'à ce que la
    // page l'ait enregistrée (avant, pendant une image, le raccourci revenait à son ancienne place puis sautait à la nouvelle)
    let held = false;
    if (P.current.onPlace) {
      if (!d.outside && finalPos && JSON.stringify(finalPos) !== JSON.stringify(P.current.pos ?? {})) {
        holdUntil.current = { pos: JSON.stringify(finalPos), order: null };
        P.current.onPlace(finalPos);
        held = true;
      }
    } else if (final.join("|") !== P.current.keys.join("|")) {
      holdUntil.current = { pos: null, order: final.join("|") };
      P.current.onOrder(final);
      held = true;
    }
    if (held) {
      if (holdT.current) clearTimeout(holdT.current);
      holdT.current = setTimeout(() => {
        holdUntil.current = null;
        setDragOrder(null);
        setDragPos(null);
      }, 700);
    } else {
      setDragOrder(null);
      setDragPos(null);
    }
    setDragKey(null);
    setTileDragging(false);
  };

  // la place du raccourci en main bouge (il a changé de taille, les autres se sont rangés) : la couche suit
  const fb = focus ? placed.find((x) => x.k === focus.key) : undefined;
  const fsig = fb ? `${fb.c},${fb.r},${fb.w},${fb.h},${width}` : "";
  useEffect(() => {
    if (!focus || !fb) return;
    // V13 (09/12) : pendant qu'on tire le coin, tout de suite (la place se calcule, elle n'attend pas l'animation) : le
    // coin suit la nouvelle taille sans à-coup
    // V14 (captures de Malo du 20/12, 18 h 22 : l'arc flottait au-dessus de la tuile, d'une à trois rangées trop haut) : en
    // réduisant une grande tuile, la grille rapetisse en 0,3 s et la page, plus courte, redescend d'autant ; la tuile
    // bouge donc encore APRÈS la première mesure. Elle est relue jusqu'à ce que tout soit posé.
    const ids = (focus.phase === "size" ? [0, 120, 320, 650, 1000] : [260, 650]).map((ms) =>
      setTimeout(() => {
        const f = tileEditState().focus;
        if (f && f.owner === P.current.owner && f.key === focus.key) measure(focus.key as K, (rect, frame) => patchTileFocus({ rect, frame }));
      }, ms),
    );
    return () => ids.forEach(clearTimeout);
  }, [fsig]); // eslint-disable-line react-hooks/exhaustive-deps
  // V14 : au lâcher de l'arc, la grille rapetisse et la page peut redescendre : la place de la tuile est relue
  useEffect(() => {
    if (!focus || keepTall) return;
    const ids = [60, 200, 400, 700].map((ms) =>
      setTimeout(() => {
        const f = tileEditState().focus;
        if (f && f.owner === P.current.owner && f.key === focus.key) measure(focus.key as K, (rect, frame) => patchTileFocus({ rect, frame }));
      }, ms),
    );
    return () => ids.forEach(clearTimeout);
  }, [keepTall]); // eslint-disable-line react-hooks/exhaustive-deps
  // V13 (09/12, capture de Malo : l'arc flottait à côté de la case, la bulle sortait de l'écran) : la place du raccourci
  // était mesurée une seule fois, à l'ouverture ; si la page défilait juste après (l'accueil remonte les raccourcis pour
  // les montrer), tout restait à l'ancienne place. Elle est relue un peu après l'ouverture, le temps que la page s'arrête.
  const fid = focus ? `${focus.owner}:${focus.key}` : "";
  useEffect(() => {
    if (!focus || focus.owner !== P.current.owner) return;
    const ids = [150, 450, 900].map((ms) => setTimeout(() => {
      const f = tileEditState().focus;
      if (f && f.owner === P.current.owner && f.key === focus.key) measure(focus.key as K, (rect, frame) => patchTileFocus({ rect, frame }));
    }, ms));
    return () => ids.forEach(clearTimeout);
  }, [fid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setTileDragging(false), []);

  const hole = dragKey ? placed.find((x) => x.k === dragKey) : undefined;
  const ghostPl = ghost ? placed.find((x) => x.k === ghost.k) : undefined;
  return (
    <>
    <Animated.View ref={ref as any} collapsable={false} testID={p.testID} style={[{ width: "100%" }, heightStyle]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width
        ? slots.map(({ c, r }) => {
            const b = boxOf(c, r, 1, 1);
            const f = p.frameOf(0, b.w, b.h);
            return (
              <Pressable key={`add-${c}-${r}`} testID={`${p.testID}-add`} onPress={() => (haptic("select"), p.onAdd())} accessibilityRole="button" accessibilityLabel={t("Ajouter un raccourci")} style={[st.abs, { left: b.x + f.x, top: b.y + f.y, width: f.w, height: f.h, borderRadius: p.radius, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.border, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }]}>
                <Lucide name="plus" size={20} color={colors.muted} />
                {p.addSlots === "first" ? <Text style={[st.addText, { color: colors.muted }]}>{t("Ajouter")}</Text> : null}
              </Pressable>
            );
          })
        : null}
      {/* les tuiles restent dans le même ordre dans l'arbre de l'affichage (seule leur place change) : déplacer la vue
          sous le doigt pendant le geste le coupait net */}
      {width
        ? stable.map((k) => {
            const pl = placed.find((x) => x.k === k);
            if (!pl) return null;
            // 12/12 (vidéo HyperOS de Malo) : la case prend la taille visée tout de suite (après 0,1 s sur la même taille,
            // ou au lâcher) et s'y étire en douceur, avec son contenu ; plus de cadre bleu. La taille n'est enregistrée
            // qu'au lâcher (rien d'autre de l'accueil n'est redessiné pendant le geste).
            const size = sizeNow(k);
            const b = boxOf(pl.c, pl.r, pl.w, pl.h);
            return (
              <GridTile
                key={k}
                k={k}
                box={b}
                frame={p.frameOf(size, b.w, b.h)}
                radius={p.radius}
                editing={editing}
                dragging={dragKey === k}
                lifted={focus?.key === k && focus.phase === "lift"}
                resizing={!!preview && preview.k === k}
                front={focus?.key === k}
                hidden={focus?.key === k && (focus.phase === "lift" || focus.phase === "menu")}
                svs={svs.current}
                testID={p.testID}
                canRemove={p.canRemove}
                onRemove={() => (haptic("select"), p.onRemove(k))}
                onPressStart={pressStart}
                onLift={lift}
                onRelease={release}
                onSelect={select}
                onDragStart={dragStart}
                onDragMove={dragMove}
                onDragEnd={dragEnd}
                badge={scheme === "dark" ? "#636366" : "#8E8E93"}
              >
                {p.render(k, size)}
              </GridTile>
            );
          })
        : null}
      {width
        ? hole
          ? (() => {
              const b = boxOf(hole.c, hole.r, hole.w, hole.h);
              const f = p.frameOf(p.sizeOf(hole.k), b.w, b.h);
              return <View pointerEvents="none" testID={`${p.testID}-hole`} style={[st.abs, { left: b.x + f.x, top: b.y + f.y, width: f.w, height: f.h, borderRadius: p.radius, borderWidth: 2, borderStyle: "dashed", borderColor: colors.muted, zIndex: 0 }]} />;
            })()
          : null
        : null}
      {width && ghost && ghostPl
        ? (() => {
            const g = pack(order, (x) => (x === ghost.k ? ghost.size : p.sizeOf(x)), { ...specNow, rows: specNow.rows + 4 }).placed.find((x) => x.k === ghost.k);
            const b = boxOf(ghostPl.c, ghostPl.r, g?.w ?? ghostPl.w, g?.h ?? ghostPl.h);
            const f = p.frameOf(ghost.size, Math.min(b.w, width - b.x), b.h);
            return <View pointerEvents="none" testID={`${p.testID}-noroom`} style={[st.abs, { left: b.x + f.x, top: b.y + f.y, width: f.w, height: f.h, borderRadius: p.radius, borderWidth: 2.5, borderStyle: "dashed", borderColor: "#FF3B30", backgroundColor: "rgba(255,59,48,0.08)", zIndex: 40 }]} />;
          })()
        : null}
    </Animated.View>
    {/* V12.5.9 (Malo : « OK » était en haut, loin des raccourcis) : en modification, sous les raccourcis et au centre,
        « Ajouter » (Mon écran) et « OK » */}
    {editing ? (
      <View style={st.editBar} testID={`${p.testID}-editbar`}>
        {p.addSlots === "first" && p.canAddMore ? (
          <Pressable testID={`${p.testID}-add`} onPress={() => (haptic("select"), p.onAdd())} accessibilityRole="button" accessibilityLabel={t("Ajouter un raccourci")} style={[st.editBtn, { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.border }]}>
            <Lucide name="plus" size={18} color={colors.muted} />
            <Text style={[st.addText, { color: colors.muted }]}>{t("Ajouter")}</Text>
          </Pressable>
        ) : null}
        <Pressable testID="tiles-done" onPress={() => (haptic("select"), stopTileEdit())} accessibilityRole="button" style={[st.editBtn, { backgroundColor: "#0A84FF", minWidth: 96 }]}>
          <Text style={[st.addText, { color: "#FFFFFF" }]}>{t("OK")}</Text>
        </Pressable>
      </View>
    ) : null}
    </>
  );
}

function GridTile<K extends string>(p: {
  k: K;
  box: Box;
  frame: Frame;
  radius: number;
  editing: boolean;
  dragging: boolean;
  lifted: boolean;
  resizing: boolean;
  /** V14 : la tuile en main passe devant ses voisins (ils glissent dessous en changeant de place) */
  front: boolean;
  hidden: boolean;
  svs: Partial<Record<K, TileSV>>;
  testID: string;
  canRemove: boolean;
  badge: string;
  onRemove: () => void;
  onPressStart: (k: K) => void;
  onLift: (k: K) => void;
  onRelease: (k: K, canceled: boolean) => void;
  onSelect: (k: K) => void;
  onDragStart: (k: K) => void;
  onDragMove: (k: K, dx: number, dy: number) => void;
  onDragEnd: (k: K) => void;
  children: React.ReactNode;
}) {
  const { k } = p;
  const bx = useSharedValue(p.box.x);
  const by = useSharedValue(p.box.y);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const lift = useSharedValue(0);
  const held = useSharedValue(0);
  const front = useSharedValue(p.front ? 1 : 0);
  const appear = useSharedValue(1);
  // (vidéo de Malo du 20/12, 18 h 55 : en passant de Grand à Moyen, Carte et Météo remontaient en passant par-dessus la
  // Horaires) : la tuile en main reste devant, encore 0,6 s après, le temps que les voisins se posent
  useEffect(() => {
    if (p.front) front.value = 1;
    else {
      const id = setTimeout(() => (front.value = 0), 600);
      return () => clearTimeout(id);
    }
  }, [p.front, front]);
  p.svs[k] = { bx, by, tx, ty };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (p.dragging) return; // celle qu'on tient reste sous le doigt ; elle se pose au lâcher
    if (sizingNow() && !reduceMotionNow()) {
      const moved = Math.abs(bx.value - p.box.x) > 0.5 || Math.abs(by.value - p.box.y) > 0.5;
      bx.value = p.box.x;
      by.value = p.box.y;
      if (moved) {
        appear.value = 0.25;
        appear.value = withTiming(1, { duration: 180 });
      }
      return;
    }
    bx.value = move(p.box.x);
    by.value = move(p.box.y);
  }, [p.box.x, p.box.y, p.box.w, p.box.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    lift.value = reduceMotionNow() ? (p.lifted || p.dragging ? 1 : 0) : withTiming(p.lifted || p.dragging ? 1 : 0, { duration: DUR.small });
  }, [p.lifted, p.dragging, lift]);
  // V12.5.8 (Malo : « une vraiment petite animation » quand il se pose) : au lâcher, le raccourci s'enfonce à peine
  // (3 %) puis revient à sa taille, en 0,26 s, sans ressort
  const settle = useSharedValue(0);
  // V14 (BUG-20C, vidéo de Malo du 20/12, 120 i/s) : avant, l'ancien et le nouveau dessin étaient étirés et fondus
  // l'un dans l'autre : on voyait deux tuiles floues superposées, et une image sans tuile du tout (le nouveau dessin
  // repartait à opacité 0 avant que l'ancien soit là). Maintenant le nouveau dessin est tout de suite à sa vraie taille,
  // jamais transparent ni étiré ; seule la découpe arrondie autour de lui passe de l'ancienne taille à la nouvelle,
  // avec le ressort des voisins. En rapetissant, l'ancien dessin reste dessous, découpé, jusqu'à la fin du mouvement.
  const aw = useSharedValue(p.box.w);
  const ah = useSharedValue(p.box.h);
  const [seen, setSeen] = useState({ w: p.box.w, h: p.box.h });
  const [old, setOld] = useState<{ node: React.ReactNode; w: number; h: number; id: number } | null>(null);
  const lastKids = useRef<React.ReactNode>(p.children);
  const oldId = useRef(0);
  const changed = Math.round(seen.w) !== Math.round(p.box.w) || Math.round(seen.h) !== Math.round(p.box.h);
  if (changed) {
    // pendant le rendu (pas dans un effet) : aucune image ne part sans l'ancien dessin
    setSeen({ w: p.box.w, h: p.box.h });
    // V14 (même vidéo) : en rapetissant, l'ancien dessin, découpé mais encore grand, passait sous les voisins qui
    // arrivaient : tout se chevauchait. La tuile prend maintenant sa petite taille tout de suite ; seuls les voisins
    // glissent dans la place libérée. En grandissant, la découpe s'ouvre sur le nouveau dessin, comme avant.
    if (old) setOld(null);
  }
  const dropOld = (id: number) => setOld((o) => (o && o.id === id ? null : o));
  useEffect(() => {
    const id = oldId.current;
    const grows = p.box.w > aw.value + 0.5 || p.box.h > ah.value + 0.5;
    if (reduceMotionNow() || !grows || sizingNow()) {
      aw.value = p.box.w;
      ah.value = p.box.h;
      return;
    }
    aw.value = withSpring(p.box.w, RESIZE_SPRING);
    ah.value = withSpring(p.box.h, RESIZE_SPRING, (done) => {
      if (done) runOnJS(dropOld)(id);
    });
  }, [p.box.w, p.box.h]); // eslint-disable-line react-hooks/exhaustive-deps
  // (après le rendu : le dessin d'AVANT le prochain changement de taille)
  useEffect(() => {
    lastKids.current = p.children;
  });
  const clipStyle = useAnimatedStyle(() => ({ width: aw.value, height: ah.value }));
  const appearStyle = useAnimatedStyle(() => ({ opacity: appear.value }));
  const wasDragging = useRef(false);
  useEffect(() => {
    if (wasDragging.current && !p.dragging && !reduceMotionNow())
      settle.value = withSequence(withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 150, easing: Easing.inOut(Easing.quad) }));
    wasDragging.current = p.dragging;
  }, [p.dragging, settle]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: bx.value + tx.value }, { translateY: by.value + ty.value }, { scale: 1 + 0.06 * lift.value - 0.03 * settle.value }],
    zIndex: held.value ? 50 : front.value ? 5 : 1,
  }));

  // V11 suite n°2 : l'appui (0,4 s) soulève ; le doigt bouge de plus de 8 points : on déplace ; il se lève sans bouger :
  // le menu. Les deux gestes appellent les mêmes fonctions (sans effet la deuxième fois) : selon le téléphone, c'est l'un
  // ou l'autre qui voit l'appui long en premier.
  const moving = useSharedValue(0);
  // V11 (téléphone) : seul l'appui long « arme » la tuile ; avant lui, le glissement ne peut rien bouger (un simple toucher
  // ne déplace jamais un raccourci, quel que soit l'ordre dans lequel le téléphone réveille les gestes)
  const armed = useSharedValue(0);
  const longPress = useLongPressGesture({
    enabled: !p.editing,
    minDuration: 400,
    maxDistance: 10,
    runOnJS: true,
    onBegin: () => {
      armed.value = 0;
      p.onPressStart(k);
    },
    onActivate: () => {
      armed.value = 1;
      p.onLift(k);
    },
    // l'appui long se termine dès que le doigt part (plus de 10 points) : la tuile reste armée pour le glissement, qui
    // la désarme lui-même quand il finit
    onFinalize: (e) => p.onRelease(k, e.canceled),
  });
  const pan = usePanGesture({
    // V12.5.9 (bug du 8/12 : un glissement parti d'un raccourci « gelait » l'écran) : le glissement de l'accueil
    // n'attend plus que ce geste échoue. Un geste « après appui long » n'échoue pas toujours avant que le doigt se lève :
    // l'accueil restait donc bloqué. Maintenant le premier qui part gagne : le doigt qui glisse tout de suite change
    // d'accueil ; tenu 0,4 s sur place, le raccourci se soulève et l'accueil est verrouillé (locked, dans HomeTabs).
    activateAfterLongPress: p.editing ? 0 : 400,
    // V13 (09/12, la vraie cause du glissement qui ne part pas depuis un raccourci) : pas de « minDistance: 0 » hors
    // modification. Avec 0, le moindre mouvement du doigt (1 point, avant même les 8 du glissement de l'accueil)
    // ACTIVAIT ce geste tout de suite, sans attendre l'appui long (lu dans le code Android de la gestion des gestes :
    // shouldActivate() passe dès que distance ≥ minDist) — il prenait le doigt, et l'accueil ne glissait plus. Sans
    // valeur, seul l'appui long tenu 0,4 s l'active ; un doigt qui part avant échoue et laisse glisser l'accueil.
    minDistance: p.editing ? 6 : undefined,
    // V12.1 (point 9) : le doigt part (plus de 10 points) avant les 0,4 s de l'appui long : le raccourci lâche tout de
    // suite (le geste échoue) et c'est la page qui glisse ou défile. Seul un appui long tenu garde le raccourci.
    // (pas de « ...objet » ici : le greffon des worklets ne le permet pas ; en modification, des bornes très larges)
    failOffsetX: p.editing ? [-9999, 9999] : [-10, 10],
    failOffsetY: p.editing ? [-9999, 9999] : [-10, 10],
    onActivate: () => {
      "worklet";
      moving.value = 0;
    },
    onUpdate: (e) => {
      "worklet";
      if (!p.editing && !armed.value) return; // pas encore soulevé : rien ne bouge
      if (!moving.value) {
        // V14 (vidéo de Malo du 20/12, 18 h 55 : un appui long un peu long fermait le menu) : une fois soulevé, le doigt qui
        // tremble en restant appuyé ne déplace plus le raccourci ; il faut glisser franchement (20 points, 8 avant)
        const d2 = e.translationX * e.translationX + e.translationY * e.translationY;
        if (d2 < (p.editing ? 64 : 400)) return;
        moving.value = 1;
        held.value = 1;
        runOnJS(p.onDragStart)(k);
      }
      tx.value = e.translationX;
      ty.value = e.translationY;
      runOnJS(p.onDragMove)(k, e.translationX, e.translationY);
    },
    onDeactivate: (e) => {
      "worklet";
      held.value = 0;
      armed.value = 0;
      if (moving.value) {
        moving.value = 0;
        runOnJS(p.onDragEnd)(k);
      } else if (!p.editing) runOnJS(p.onRelease)(k, e.canceled);
    },
  });
  const tap = useTapGesture({ enabled: p.editing, runOnJS: true, onActivate: () => p.onSelect(k) });
  const gesture = useExclusiveGestures(useSimultaneousGestures(longPress, pan), tap);
  const f = p.frame;
  return (
    <Animated.View style={[st.abs, { left: 0, top: 0, width: p.box.w, height: p.box.h }, style, p.hidden && { opacity: 0 }]} testID={p.editing ? `${p.testID}-edit-${k}` : undefined}>
      <GestureDetector gesture={gesture}>
        <Animated.View collapsable={false} style={[{ width: "100%", height: "100%" }, appearStyle]} pointerEvents={p.editing ? "box-only" : "auto"}>
          <Animated.View style={[st.abs, { left: 0, top: 0, overflow: "hidden", borderRadius: p.radius }, clipStyle]}>
            {old ? (
              <View pointerEvents="none" style={[st.abs, { left: 0, top: 0, width: old.w, height: old.h }]}>
                {old.node}
              </View>
            ) : null}
            <View style={{ width: p.box.w, height: p.box.h }}>{p.children}</View>
          </Animated.View>
        </Animated.View>
      </GestureDetector>
      {p.editing && !p.dragging && !p.resizing ? (
        <>
          <View pointerEvents="none" style={[st.abs, { left: f.x - 4, top: f.y - 4, width: f.w + 8, height: f.h + 8, borderRadius: p.radius + 4, borderWidth: 2, borderColor: "#0A84FF" }]} />
          <Pressable
            testID={`${p.testID}-remove-${k}`}
            onPress={() => (p.canRemove ? p.onRemove() : undefined)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t("Retirer")}
            style={[st.minus, { left: f.x - 10, top: f.y - 10, backgroundColor: p.badge, opacity: p.canRemove ? 1 : 0.4 }]}
          >
            <View style={st.minusBar} />
          </Pressable>
        </>
      ) : null}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  abs: { position: "absolute" },
  minus: { position: "absolute", width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", zIndex: 3, borderWidth: 1.5, borderColor: "#FFFFFF" },
  minusBar: { width: 10, height: 2.2, borderRadius: 1.1, backgroundColor: "#FFFFFF" },
  addText: { fontFamily: fonts.semibold, fontSize: 16 },
  editBar: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 12, marginTop: 16 },
  editBtn: { height: 44, borderRadius: 22, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
});
