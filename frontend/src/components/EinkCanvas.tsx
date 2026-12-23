// L'écran Transport et les cases « Sur mesure », dessinés dans l'espace de l'écran (800 × 480 px)
// avec exactement les mêmes positions que l'objet (esp32/metro_display/widgets_minimal.h).
// L'aperçu de l'appli est donc fidèle au pixel près ; seules les polices diffèrent (Inter au lieu de Helvetica / Logisoso).
import { SPRING } from "@/src/motion";
import React from "react";
import { Animated, View } from "react-native";
import { ResolvedWidget } from "@/src/api";
import { useTheme } from "@/src/theme";
import { BANNER_H, CARDS_AIR, CARDS_FRAME, CARDS_LINES, COLS, CW, GAP, PX, PY, Rule, SCREEN_H, SCREEN_W, VG, cellW, cellX, setInkCards, type Ctx, resetKeys } from "@/src/components/EinkCore";
import { AlertBand, eventText, FRAMES_OFF, Filets, MessageOnRule, Widget, type BarItem, setFramesOff } from "@/src/components/EinkWidgets";
import { Magazine, Trip, type BoardStyle, type TripView } from "@/src/components/EinkBoards";
import { Board, EpureFoot, Gare, London, Quai, type GareView } from "@/src/components/EinkInfo";

// les autres fichiers prennent tout ici, comme avant le découpage
export * from "@/src/components/EinkCore";
export * from "@/src/components/EinkWidgets";
export * from "@/src/components/EinkBoards";
export * from "@/src/components/EinkInfo";

// ------------------------------------------------------------------ éditeur : chaque case glisse vers sa nouvelle place
// Place d'une case dans l'éditeur (4 rangées égales, sans bandeau) : la même que celle que l'écran lui donne
const EDIT_ROW = (SCREEN_H - 2 * PY) / 4;
export const EDIT_STEP = { col: CW + GAP, row: EDIT_ROW };
export function editorRect(b: { x: number; y: number; w: number; h: number }) {
  const gridH = SCREEN_H - 2 * PY;
  let top = PY + Math.floor(0.25 * b.y * gridH);
  let height = Math.floor(0.25 * b.h * gridH);
  if (b.y > 0) { top += VG; height -= VG; }
  if (b.y + b.h < 4) height -= VG;
  return { left: cellX(b.x), top, width: cellW(b.w), height };
}
// Décalage de départ d'une case qu'on vient de lâcher (là où était le doigt) : elle glisse de là à sa place
export const SETTLE = new Map<string, { x: number; y: number }>();
function Slide({ id, left, top, lift, children }: { id: string; left: number; top: number; lift?: Animated.ValueXY | null; children: React.ReactNode }) {
  const prev = React.useRef({ left, top });
  const a = React.useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  React.useLayoutEffect(() => {
    const p = prev.current;
    const from = SETTLE.get(id);
    if (from) SETTLE.delete(id);
    if (p.left !== left || p.top !== top || from) {
      a.setValue(from ?? { x: p.left - left, y: p.top - top });
      Animated.spring(a, { toValue: { x: 0, y: 0 }, useNativeDriver: true, ...SPRING }).start();
    }
    prev.current = { left, top };
  }, [left, top, id, a]);
  const tx = React.useMemo(() => (lift ? Animated.add(a.x, lift.x) : a.x), [lift, a]);
  const ty = React.useMemo(() => (lift ? Animated.add(a.y, lift.y) : a.y), [lift, a]);
  return (
    <Animated.View pointerEvents="box-none" style={{ position: "absolute", left: 0, top: 0, width: SCREEN_W, height: SCREEN_H, zIndex: lift ? 5 : 0, elevation: lift ? 8 : 0, transform: [{ translateX: tx }, { translateY: ty }] }}>
      {children}
    </Animated.View>
  );
}

// ------------------------------------------------------------------ l'écran entier (sans la batterie, dessinée par l'aperçu)
// 10.0 : une case seule, dessinée comme sur l'objet (mêmes fonctions que l'aperçu), avec un style imposé — les trois
// aperçus « Compacte / Normale / Détaillée » de la fiche d'une case. Rangées de l'éditeur (4 rangées égales).
export function EinkCase({ wd, style, width, cropW }: { wd: ResolvedWidget; style: "compact" | "normal" | "detail"; width: number; cropW?: number }) {
  const { colors } = useTheme();
  const c: Ctx = { ink: colors.einkInk, paper: colors.einkBg };
  const gridH = SCREEN_H - 2 * PY;
  const rowTop = (y: number) => PY + Math.floor(0.25 * y * gridH);
  const rowsH = (y: number, h: number) => Math.floor(0.25 * h * gridH);
  const one = { ...wd, x: 0, y: 0, style, hidden: false, pending: false } as ResolvedWidget;
  const pad = 26;
  const bw = Math.min(cropW ?? 9999, cellW(wd.w)) + 2 * pad; // cropW : seulement le début de la case (aperçus étroits)
  const bh = rowsH(0, wd.h) - (wd.h < 4 ? VG : 0) + 2 * pad;
  const k = width / bw;
  const saved = FRAMES_OFF;
  setFramesOff(true); // pas de cadre autour d'un aperçu seul
  const nodes = Widget(c, one, false, rowTop, rowsH);
  setFramesOff(saved);
  return (
    <View style={{ width, height: bh * k, overflow: "hidden" }}>
      <View style={{ position: "absolute", left: (width - bw) / 2, top: (bh * k - bh) / 2, width: bw, height: bh, overflow: "hidden", backgroundColor: c.paper, transform: [{ scale: k }] }}>
        <View style={{ position: "absolute", left: -(PX - pad), top: -(PY - pad), width: SCREEN_W, height: SCREEN_H }}>{nodes}</View>
      </View>
    </View>
  );
}

export function TransportScreen({ widgets, banner, also, message, overlay, empty, board = "epure", londonLight = false, gare, uniform = false, lift, cards, trip }: {
  trip?: TripView | null; // 10.0 : le trajet en cours remplace l'écran (drawTrip)
  lift?: { id: string; pan: Animated.ValueXY } | null; // éditeur : la case qu'on fait glisser suit le doigt
  cards?: string | null; // style des cases de cet écran (« cadre » : l'écran Maison), sinon celui de l'appareil
  widgets: ResolvedWidget[];
  banner?: BarItem | null;
  also?: BarItem | null; // V14 (OBJ-03) : l’autre info, pour Tableau à une ligne
  message?: string | null;
  overlay?: (rect: { id: string; left: number; top: number; width: number; height: number }) => React.ReactNode;
  empty?: (cell: { x: number; y: number; left: number; top: number; width: number; height: number }) => React.ReactNode; // éditeur : les places libres
  board?: BoardStyle; // style choisi (écran par défaut seulement, pas « Sur mesure »)
  londonLight?: boolean; // style Londres sur fond blanc
  gare?: GareView; // style « Gare »
  uniform?: boolean; // éditeur : 4 rangées égales (les gestes tombent pile sur les cases)
}) {
  const { colors } = useTheme();
  const c: Ctx = { ink: colors.einkInk, paper: colors.einkBg };
  resetKeys();
  const bands = { banner, message, also };
  if (trip) return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Trip(c, trip, { banner: banner && (banner as any).kind !== "event" ? banner : null })}</View>;
  if (board === "tableau") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Board(c, widgets, bands)}</View>;
  if (board === "londres") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{London(londonLight ? c : { ink: colors.einkBg, paper: colors.einkInk }, widgets, bands)}</View>;
  if (board === "gare") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Gare(c, widgets, gare, bands)}</View>;
  if (board === "quai") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Quai(c, widgets, bands)}</View>;
  if (board === "magazine") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Magazine(c, widgets, bands)}</View>;
  if (cards) setInkCards(cards);
  setFramesOff(!!overlay);
  const strip = widgets.some((w) => w.y === 3 && w.h === 1);
  const other = widgets.some((w) => !(w.y === 3 && w.h === 1) && w.y + w.h > 3);
  const footer = strip && !other && !uniform && !CARDS_FRAME; // en cadres : toutes les rangées pareilles
  // V14 (OBJ-02) : la perturbation ou le message, jamais les deux (choisi par infoBarNow et ruleText)
  const reserve = !footer && (banner || message) ? BANNER_H : 0;
  const gridH = SCREEN_H - 2 * PY - reserve;
  const rowsF = footer ? [0.28, 0.28, 0.29, 0.15] : [0.25, 0.25, 0.25, 0.25];
  const sumF = (a: number, b: number) => rowsF.slice(a, b).reduce((p, q) => p + q, 0);
  const rowTop = (y: number) => PY + Math.floor(sumF(0, y) * gridH);
  const rowsH = (y: number, h: number) => Math.floor(sumF(y, y + h) * gridH);
  const ruleY = footer ? rowTop(3) + 1 : SCREEN_H - PY - BANNER_H / 2 + 6;

  // pied de page vide (seulement « Info trafic » et tout va bien) : pas de trait seul, le contenu se centre en hauteur
  const footEmpty = footer && widgets.filter((w) => w.y === 3).every((w) => w.type === "alerts" && !(w.data?.items ?? []).length);
  const shift = footEmpty && !banner ? rowsH(3, 1) / 2 : 0;
  // éditeur : chaque case (son dessin et son cadre) dans un calque qui glisse quand elle change de place ;
  // les places libres dessous, la case qu'on tient au-dessus de tout
  if (overlay && uniform) {
    const nodes: React.ReactNode[] = [];
    if (empty) {
      const taken = new Set(widgets.flatMap((wd) => Array.from({ length: wd.w * wd.h }, (_, i) => `${wd.x + (i % wd.w)},${wd.y + Math.floor(i / wd.w)}`)));
      for (let gy = 0; gy < 4; gy++)
        for (let gx = 0; gx < COLS; gx++) {
          if (taken.has(`${gx},${gy}`)) continue;
          const r = editorRect({ x: gx, y: gy, w: 1, h: 1 });
          nodes.push(<React.Fragment key={`e-${gx}-${gy}`}>{empty({ x: gx, y: gy, ...r })}</React.Fragment>);
        }
    }
    const order = [...widgets].sort((a, b) => (a.id === lift?.id ? 1 : 0) - (b.id === lift?.id ? 1 : 0));
    for (const wd of order) {
      const r = editorRect(wd);
      const held = wd.id === lift?.id;
      nodes.push(
        <Slide key={`g-${wd.id}`} id={wd.id} left={r.left} top={r.top} lift={held ? lift!.pan : null}>
          {held ? <View style={{ position: "absolute", left: r.left - 12, top: r.top - 9, width: r.width + 24, height: r.height + 18, borderRadius: 14, backgroundColor: c.paper }} /> : null}
          {Widget(c, wd, false, (y) => PY + Math.floor(0.25 * y * (SCREEN_H - 2 * PY)), (y, h) => Math.floor(0.25 * h * (SCREEN_H - 2 * PY)))}
          {overlay({ id: wd.id, ...r })}
        </Slide>,
      );
    }
    return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{nodes}</View>;
  }
  // V14 (OBJ-03) : Épuré avec trois lignes ou plus : pas de bandeau posé sur la dernière ligne ; l'info descend à gauche de
  // l'heure et de la météo, sur la même ligne
  const tr = widgets.find((w) => w.type === "transit" && w.x === 0 && w.y === 0 && w.w === COLS && w.h === 3);
  if (footer && !overlay && (banner || message) && (tr?.data?.entries ?? []).length >= 3 && widgets.every((w) => w === tr || (w.y === 3 && (w.type === "clock" || w.type === "weather"))))
    return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{[...Widget(c, tr!, true, () => 14, () => 372), ...EpureFoot(c, widgets, bands)]}</View>;
  const nodes: React.ReactNode[] = widgets.flatMap((wd) => Widget(c, wd, footer, (y) => rowTop(y) + shift, rowsH));
  if (CARDS_LINES) nodes.push(...Filets(c, widgets, footer, (y) => rowTop(y) + shift));
  const line = banner ? eventText(banner) : message; // OBJ-03 : le bandeau noir pour les perturbations ; le reste sur le trait
  if (banner && !line) nodes.push(AlertBand(c, ruleY, banner));
  else if (((footer && !footEmpty) || line) && !CARDS_AIR) nodes.push(Rule(c, ruleY)); // « espace seul » : pas de trait
  if (line) nodes.push(MessageOnRule(c, ruleY, line));
  // cases numérotées (éditeur « Sur mesure »)
  if (overlay)
    for (const wd of widgets) {
      let y = rowTop(wd.y) + shift;
      let h = rowsH(wd.y, wd.h);
      if (wd.y > 0) { y += VG; h -= VG; }
      if (wd.y + wd.h < 4) h -= VG;
      nodes.push(<React.Fragment key={`o-${wd.id}`}>{overlay({ id: wd.id, left: cellX(wd.x), top: y, width: cellW(wd.w), height: h })}</React.Fragment>);
    }
  // éditeur : chaque place libre de la grille 4 × 4, pour y poser une case d'un toucher
  if (empty) {
    const taken = new Set(widgets.flatMap((wd) => Array.from({ length: wd.w * wd.h }, (_, i) => `${wd.x + (i % wd.w)},${wd.y + Math.floor(i / wd.w)}`)));
    for (let gy = 0; gy < 4; gy++)
      for (let gx = 0; gx < COLS; gx++) {
        if (taken.has(`${gx},${gy}`)) continue;
        let y = rowTop(gy) + shift;
        let h = rowsH(gy, 1);
        if (gy > 0) { y += VG; h -= VG; }
        if (gy < 3) h -= VG;
        nodes.push(<React.Fragment key={`e-${gx}-${gy}`}>{empty({ x: gx, y: gy, left: cellX(gx), top: y, width: cellW(1), height: h })}</React.Fragment>);
      }
  }
  return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{nodes}</View>;
}
