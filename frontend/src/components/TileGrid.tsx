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
import { DUR } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, useExclusiveGestures, useLongPressGesture, usePanGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { Easing, runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";

import { haptic, reduceMotionNow } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { cellAt, fitsAt, freeCells, GridSpec, moveOver, moveTo, pack, place, Pos, posOf, sizeFromDragH, spanOf } from "@/src/tileGrid";
import { blockTilePress, Focus, FocusApi, patchTileFocus, setTileDragging, setTileFocus, startTileEdit, stopTileEdit, tileEditState, TileOwner, useTileEdit } from "@/src/tileEdit";
import { fonts, useTheme } from "@/src/theme";

export type Frame = { x: number; y: number; w: number; h: number };
type Box = Frame;
// V13 (point 11) : une animation épurée : les raccourcis glissent à leur place en 0,22 s et s'arrêtent net, sans rebond
// V13 (point 20) : la vitesse « petit changement » ; 9/12 : lue à chaque fois (Vitesse des animations), et un peu plus
// longue, comme le dossier qui change de taille dans la vidéo HyperOS 4 de Malo (environ 0,22 s, ralenti à la fin)
const SETTLE_EASE = Easing.out(Easing.cubic);
const settleCfg = () => ({ duration: Math.round(DUR.small * 1.15), easing: SETTLE_EASE });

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
  const posRef = useRef<Pos<K> | undefined>(curPos);
  posRef.current = curPos;
  const fits = (k: K, n: number) => (P.current.onPlace ? fitsAt(P.current.keys, P.current.sizeOf, k, n, P.current.spec, P.current.pos) : fitsAt(P.current.keys, P.current.sizeOf, k, n, P.current.spec));
  const [dragKey, setDragKey] = useState<K | null>(null);
  const [ghost, setGhost] = useState<{ k: K; size: number } | null>(null);
  const order = dragOrder ?? p.keys;
  const stable = useMemo(() => [...p.keys].sort(), [p.keys.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const orderRef = useRef<K[]>(order);
  orderRef.current = order;
  const psig = free_ && curPos ? JSON.stringify(curPos) : "";
  const sig = order.map((k) => `${k}:${p.sizeOf(k)}`).join("|") + psig;
  const placed = useMemo(() => (free_ ? place(order, p.sizeOf, p.spec, curPos ?? {}) : pack(order, p.sizeOf, p.spec)).placed, [sig, p.spec, free_]); // eslint-disable-line react-hooks/exhaustive-deps
  const { cols, rows: maxRows } = p.spec;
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
  const free = editing ? freeCells(placed, p.spec) : [];
  // V12.5.9 (Malo) : sur Mon écran, « Ajouter » n'est plus une place de la grille (elle était à gauche) : un bouton au
  // centre, sous les raccourcis, à côté de « OK » (voir plus bas)
  const slots = editing && p.canAddMore && p.addSlots === "all" ? free : [];
  const shownRows = Math.max(1, used, editing && p.addSlots === "all" ? maxRows : 0);
  const H = shownRows * p.rowH + (shownRows - 1) * p.gapY;
  const hv = useSharedValue(H);
  useEffect(() => {
    hv.value = reduceMotionNow() ? H : withTiming(H, { duration: 240 });
  }, [H, hv]);
  const heightStyle = useAnimatedStyle(() => ({ height: hv.value }));

  // la place du raccourci tenu, en coordonnées de la fenêtre (pour la couche du dessus)
  const ref = useRef<any>(null);
  const svs = useRef<Partial<Record<K, TileSV>>>({});
  const session = useRef({ dragged: false, released: false, canceled: false, lifted: false });
  const dragRef = useRef<{ k: K; start: Box; last: string; until: number; outside: boolean } | null>(null);
  const sizeRef = useRef<{ k: K; base: number } | null>(null);
  const boxOfKey = (k: K) => {
    const pl = (P.current.onPlace ? place(orderRef.current, P.current.sizeOf, P.current.spec, posRef.current ?? {}) : pack(orderRef.current, P.current.sizeOf, P.current.spec)).placed.find((x) => x.k === k);
    return pl ? boxOf(pl.c, pl.r, pl.w, pl.h) : null;
  };
  const measure = (k: K, then: (rect: Box, frame: Frame) => void) => {
    const b = boxOfKey(k);
    if (!b || !ref.current) return;
    const size = P.current.sizeOf(k);
    ref.current.measureInWindow((ox: number, oy: number) => then({ x: ox + b.x, y: oy + b.y, w: b.w, h: b.h }, P.current.frameOf(size, b.w, b.h)));
  };

  const api = (k: K): FocusApi => ({
    render: () => P.current.render(k, P.current.sizeOf(k)),
    radius: P.current.radius,
    canRemove: P.current.canRemove,
    onAction: (a) => {
      setTileFocus(null);
      if (a === "change") P.current.onChange(k);
      else if (a === "edit") startTileEdit(P.current.owner);
      else if (P.current.canRemove) P.current.onRemove(k);
    },
    sizeLabel: () => P.current.sizeName(P.current.sizeOf(k)),
    bounds: () => {
      const g = P.current;
      const dims = (size: number) => {
        const sp = spanOf(size, g.spec);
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
      const cur = P.current.sizeOf(k);
      // V13 (09/12) : avec une marge, pour qu'un doigt qui tremble au bord d'une case ne fasse pas grésiller la taille
      const want = sizeFromDragH(sizeRef.current.base, cur, dx, dy, cwRef.current + P.current.gapX, P.current.rowH + P.current.gapY, P.current.spec, P.current.maxSizeOf?.(k) ?? P.current.spec.maxSize);
      if (want === cur) {
        setGhost((g) => (g ? null : g));
        roomIs(false);
        return;
      }
      if (fits(k, want)) {
        haptic("select");
        P.current.onSize(k, want);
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
    },
    onArcEnd: () => {
      sizeRef.current = null;
      setGhost(null);
      setTileDragging(false);
      patchTileFocus({ noRoom: false });
    },
    onClose: () => {
      sizeRef.current = null;
      setGhost(null);
      setTileDragging(false);
    },
  });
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
    blockTilePress();
    if (tileEditState().focus) setTileFocus(null);
    const start = boxOfKey(k);
    if (!start) return;
    dragRef.current = { k, start, last: "", until: 0, outside: false };
    setDragKey(k);
    setDragOrder(P.current.keys);
    if (P.current.onPlace) {
      const now = posOf(place(P.current.keys, P.current.sizeOf, P.current.spec, P.current.pos ?? {}).placed);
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
    const h = g.spec.rows * g.rowH + (g.spec.rows - 1) * g.gapY;
    d.outside = y < -g.rowH * 0.8 || y > h + g.rowH * 0.8;
    if (d.outside || Date.now() < d.until) return;
    // V13 (point 11) : la place visée est celle sous le coin haut-gauche du raccourci tenu (un grand vise sa case d'en
    // haut à gauche), et il y reste
    const cell = g.onPlace
      ? cellAt(d.start.x + dx + cwRef.current / 2, d.start.y + dy + g.rowH / 2, cwRef.current, g.rowH, g.gapX, g.gapY, g.spec)
      : cellAt(x, y, cwRef.current, g.rowH, g.gapX, g.gapY, g.spec);
    const key = `${cell.c},${cell.r}`;
    if (key === d.last) return;
    d.last = key;
    if (g.onPlace) {
      const np = moveTo(g.keys, g.sizeOf, g.spec, posRef.current, k, cell);
      if (!np) return;
      haptic("select");
      d.until = Date.now() + 120;
      posRef.current = np;
      setDragPos(np);
      return;
    }
    const next = moveOver(orderRef.current, g.sizeOf, k, cell, g.spec);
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
    const pl = (P.current.onPlace ? place(final, P.current.sizeOf, P.current.spec, finalPos ?? {}) : pack(final, P.current.sizeOf, P.current.spec)).placed.find((x) => x.k === k);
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
      sv.tx.value = reduceMotionNow() ? 0 : withTiming(0, settleCfg());
      sv.ty.value = reduceMotionNow() ? 0 : withTiming(0, settleCfg());
    }
    haptic("light");
    dragRef.current = null;
    if (P.current.onPlace) {
      if (!d.outside && finalPos && JSON.stringify(finalPos) !== JSON.stringify(P.current.pos ?? {})) P.current.onPlace(finalPos);
    } else if (final.join("|") !== P.current.keys.join("|")) P.current.onOrder(final);
    setDragOrder(null);
    setDragPos(null);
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
    const id = setTimeout(() => measure(focus.key as K, (rect, frame) => patchTileFocus({ rect, frame })), focus.phase === "size" ? 0 : 260);
    return () => clearTimeout(id);
  }, [fsig]); // eslint-disable-line react-hooks/exhaustive-deps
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
            const b = boxOf(pl.c, pl.r, pl.w, pl.h);
            const size = p.sizeOf(k);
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
            const g = pack(order, (x) => (x === ghost.k ? ghost.size : p.sizeOf(x)), { ...p.spec, rows: p.spec.rows + 2 }).placed.find((x) => x.k === ghost.k);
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
  p.svs[k] = { bx, by, tx, ty };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (p.dragging) return; // celle qu'on tient reste sous le doigt ; elle se pose au lâcher
    const now = reduceMotionNow();
    const cfg = settleCfg();
    bx.value = now ? p.box.x : withTiming(p.box.x, cfg);
    by.value = now ? p.box.y : withTiming(p.box.y, cfg);
  }, [p.box.x, p.box.y, p.box.w, p.box.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    lift.value = reduceMotionNow() ? (p.lifted || p.dragging ? 1 : 0) : withTiming(p.lifted || p.dragging ? 1 : 0, { duration: 180 });
  }, [p.lifted, p.dragging, lift]);
  // V12.5.8 (Malo : « une vraiment petite animation » quand il se pose) : au lâcher, le raccourci s'enfonce à peine
  // (3 %) puis revient à sa taille, en 0,26 s, sans ressort
  const settle = useSharedValue(0);
  // 9/12, 2e passe (Malo : « ça grésille en augmentant la taille », et la carte aussi) : la case ne change plus de
  // largeur et de hauteur à chaque image (tout son contenu se remettait en page 60 fois par seconde : textes, carte…).
  // Elle prend tout de suite sa nouvelle taille, mais on la DESSINE étirée depuis l'ancienne (une simple mise à
  // l'échelle, faite par la carte graphique) qui revient à 1 en 0,22 s ; l'ancien dessin, à son ancienne taille, suit la
  // même mise à l'échelle et s'efface. Rien ne se remet en page pendant l'animation : plus de grésillement.
  const pr = useSharedValue(1);
  const fromW = useSharedValue(p.box.w);
  const fromH = useSharedValue(p.box.h);
  const toW = useSharedValue(p.box.w);
  const toH = useSharedValue(p.box.h);
  const prevW = useSharedValue(p.box.w); // la taille de l'ancien dessin, qui s'efface
  const prevH = useSharedValue(p.box.h);
  const lastBox = useRef({ w: p.box.w, h: p.box.h });
  const lastChildren = useRef<React.ReactNode>(p.children);
  const [prev, setPrev] = useState<{ node: React.ReactNode; w: number; h: number } | null>(null);
  useEffect(() => {
    const before = lastChildren.current;
    lastChildren.current = p.children;
    const old = lastBox.current;
    if (Math.round(old.w) === Math.round(p.box.w) && Math.round(old.h) === Math.round(p.box.h)) return;
    lastBox.current = { w: p.box.w, h: p.box.h };
    toW.value = p.box.w;
    toH.value = p.box.h;
    if (reduceMotionNow()) {
      pr.value = 1;
      return;
    }
    // reprise en plein vol : on part de la taille dessinée à cet instant
    const k = pr.value;
    fromW.value = fromW.value + (old.w - fromW.value) * k;
    fromH.value = fromH.value + (old.h - fromH.value) * k;
    prevW.value = old.w;
    prevH.value = old.h;
    setPrev({ node: before, w: old.w, h: old.h });
    pr.value = 0;
    pr.value = withTiming(1, settleCfg(), (done) => {
      if (done) runOnJS(setPrev)(null);
    });
  }, [p.box.w, p.box.h, p.children]); // eslint-disable-line react-hooks/exhaustive-deps
  const curW = () => {
    "worklet";
    return fromW.value + (toW.value - fromW.value) * pr.value;
  };
  const curH = () => {
    "worklet";
    return fromH.value + (toH.value - fromH.value) * pr.value;
  };
  const newStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.25 + pr.value * 1.2),
    transform: [{ scaleX: curW() / Math.max(1, toW.value) }, { scaleY: curH() / Math.max(1, toH.value) }],
  }));
  const prevStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - pr.value * 1.5),
    transform: [{ scaleX: curW() / Math.max(1, prevW.value) }, { scaleY: curH() / Math.max(1, prevH.value) }],
  }));
  const wasDragging = useRef(false);
  useEffect(() => {
    if (wasDragging.current && !p.dragging && !reduceMotionNow())
      settle.value = withSequence(withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 150, easing: Easing.inOut(Easing.quad) }));
    wasDragging.current = p.dragging;
  }, [p.dragging, settle]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: bx.value + tx.value }, { translateY: by.value + ty.value }, { scale: 1 + 0.06 * lift.value - 0.03 * settle.value }],
    zIndex: held.value ? 50 : 1,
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
        if (e.translationX * e.translationX + e.translationY * e.translationY < 64) return;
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
        <Animated.View collapsable={false} style={{ width: "100%", height: "100%" }} pointerEvents={p.editing ? "box-only" : "auto"}>
          {prev ? (
            <Animated.View pointerEvents="none" style={[st.abs, { left: 0, top: 0, width: prev.w, height: prev.h, transformOrigin: "left top" }, prevStyle]}>
              {prev.node}
            </Animated.View>
          ) : null}
          <Animated.View style={[{ width: "100%", height: "100%", transformOrigin: "left top" }, newStyle]}>{p.children}</Animated.View>
        </Animated.View>
      </GestureDetector>
      {p.editing && !p.dragging ? (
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
