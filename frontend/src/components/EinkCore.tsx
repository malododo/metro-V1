// V14 (ARCH-02) : les briques du dessin de l'objet (mesures, polices, textes, lignes, passages), les mêmes que dans
// esp32/metro_display/widgets_minimal.h. Les cases sont dans EinkWidgets.tsx, les tableaux entiers dans EinkBoards.tsx.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";
import { MODE_WORD, TransitEntry, TransitMode } from "@/src/api";
import { inkFonts } from "@/src/theme";

export const SCREEN_W = 800;
export const SCREEN_H = 480;
export const PX = 40;
export const PY = 30;
export const GAP = 40;
export const VG = 12;
export const BANNER_H = 48;
// Grille 4 × 4 (deux colonnes = une colonne de l'ancienne grille 2 × 4)
export const COLS = 4;
export const CW = (SCREEN_W - 2 * PX - (COLS - 1) * GAP) / COLS;
export const cellX = (gx: number) => PX + gx * (CW + GAP);
export const cellW = (gw: number) => gw * CW + (gw - 1) * GAP;

// ------------------------------------------------------------------ primitives (police, texte à la ligne de base, pastille)
export type FontKey = "R14" | "B14" | "R18" | "B18" | "R24" | "B24" | "N42" | "N58" | "N84" | "N92" | "N116" | "N150" | "N184";
// N84 : la police de 42 px dessinée deux fois plus grande (cadran Affiche, 10.0)
export const CAP: Record<FontKey, number> = { R14: 14, B14: 14, R18: 18, B18: 18, R24: 24, B24: 24, N42: 42, N58: 58, N84: 84, N92: 92, N116: 116, N150: 150, N184: 184 };
// Taille du texte (10.0 : page Police, 6 crans) : les trois textes (14, 18, 24 px) prennent chacun l'une de ces trois
// tailles selon le cran (textStepRoles de l'objet) ; 3 = d'origine, 5 = l'ancien « Grand ». BIG : petit texte agrandi.
const STEP_ROLES = [[0, 0, 1], [0, 1, 1], [0, 1, 2], [1, 1, 2], [1, 2, 2], [2, 2, 2]];
const ROLE_PX = [14, 18, 24];
let ROLES = STEP_ROLES[2];
export let BIG = false;
export function setInkTextSize(size?: string | null, step?: number | null) {
  const k = step && step >= 1 && step <= 6 ? step : size === "grand" ? 5 : 3;
  ROLES = STEP_ROLES[k - 1];
  BIG = k >= 4;
}
// 10.0 : « chiffres plus gras » (drawDigits de l'objet : les grands chiffres dessinés deux fois, décalés d'un pixel)
let BOLD_DIGITS = false;
export function setInkBoldDigits(on?: boolean | null) {
  BOLD_DIGITS = !!on;
}
// En-têtes des cases en bandeau noir (Affichage › Cases), comme gCardsBlack de l'objet
export let CARDS_BLACK = false;
// 6.0 : chaque case dans un cadre arrondi (gCardsFrame de l'objet) : l'écran Maison par défaut
export let CARDS_FRAME = false;
// 8.0 : relief (cadre et ombre portée), pointillés, étiquettes (le nom dans un cadre arrondi), aéré (ni trait ni cadre)
export let CARDS_DASH = false, CARDS_SHADOW = false, CARDS_TAG = false, CARDS_AIR = false;
// 10.0 : filets fins (un trait d'un pixel entre deux cases voisines, drawFilets de l'objet)
export let CARDS_LINES = false;
export function setInkCards(style?: string | null) {
  CARDS_LINES = style === "filets";
  CARDS_BLACK = style === "noir";
  CARDS_FRAME = style === "cadre" || style === "pointille" || style === "relief";
  CARDS_DASH = style === "pointille";
  CARDS_SHADOW = style === "relief";
  CARDS_TAG = style === "etiquette";
  CARDS_AIR = style === "aere";
}
export const FRAME_X = 14, FRAME_Y = 6, FRAME_R = 14;
export const capOf = (f: FontKey) => (f[0] === "N" ? CAP[f] : ROLE_PX[ROLES[CAP[f] === 14 ? 0 : CAP[f] === 18 ? 1 : 2]]);
export const fontSize = (f: FontKey) => capOf(f) / 0.727; // taille Inter dont les capitales mesurent CAP px
const GENERIC = new Set(["serif", "monospace", "sans-serif"]);
export const fontStyle = (f: FontKey, ink: string) => ({
  fontFamily: f[0] === "N" ? "Inter-Bold" : f[0] === "R" ? inkFonts.regular : inkFonts.bold, // grands chiffres : toujours la même police
  ...(GENERIC.has(inkFonts.bold) && f[0] === "B" ? { fontWeight: "700" as const } : null),
  fontSize: fontSize(f),
  lineHeight: fontSize(f) * 1.21,
  letterSpacing: f[0] === "N" ? -fontSize(f) * 0.05 : 0, // chiffres resserrés, comme la police Logisoso de l'objet
  ...(BOLD_DIGITS && f[0] === "N" ? { textShadowColor: ink, textShadowOffset: { width: f === "N92" ? 2 : 1, height: 0 }, textShadowRadius: 0.01 } : null),
  color: ink,
  includeFontPadding: false,
});
// largeur approximative d'un texte (pour placer « min » ou une pastille), en px de l'écran
export const textW = (s: string, f: FontKey) => s.length * fontSize(f) * (f[0] === "N" ? 0.5 : f[0] === "B" ? 0.6 : 0.55);

export type Ctx = { ink: string; paper: string };
export let K = 0;
export const key = () => `k${K++}`;
export const resetKeys = () => {
  K = 0;
};

// Texte : (x, y) = début de la ligne de base, comme u8g2.drawUTF8 ; align droite/centre dans [x - w, x] / [x - w/2, x + w/2]
export function T(c: Ctx, x: number, y: number, s: React.ReactNode, f: FontKey, opts: { w?: number; align?: "left" | "right" | "center"; lines?: number; lh?: number; mono?: boolean; serif?: boolean } = {}) {
  const fs = fontSize(f);
  const w = opts.w ?? SCREEN_W;
  const align = opts.align ?? "left";
  const left = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
  const lh = opts.lh ?? fs * 1.21;
  return (
    <Text
      key={key()}
      numberOfLines={opts.lines ?? 1}
      ellipsizeMode={(opts.lines ?? 1) === 1 ? "clip" : "tail"}
      style={[fontStyle(f, c.ink), opts.mono ? { fontFamily: "monospace", fontWeight: "700" as const, letterSpacing: 0 } : null, opts.serif ? { fontFamily: "serif", fontWeight: "700" as const, letterSpacing: 0 } : null, { position: "absolute", left, top: y - fs * 0.969 - (lh - fs * 1.21) / 2, width: w, textAlign: align, lineHeight: lh }]}
    >
      {s}
    </Text>
  );
}
// Un texte dans un autre (même ligne de base) : « 6 » + « min »
export function S(c: Ctx, s: React.ReactNode, f: FontKey) {
  return <Text style={fontStyle(f, c.ink)}>{s}</Text>;
}

export function badgeW(r: number, code: string, mode: TransitMode) {
  const bw = 2 * r;
  const tw = textW(code, r > 20 ? "B18" : "B14");
  const pad = r > 20 ? 24 : 18;
  if (mode === "metro" && tw + 10 > bw) return tw + pad + 2; // V14 (VILLE-02) : « TWL » : une pastille large, comme sur l'objet
  return mode === "bus" || mode === "tram" ? (tw + pad > bw ? tw + pad : bw + r / 2) : bw;
}
// Pastille de ligne : ronde (métro), carré arrondi (RER), allongée (bus) ; (x, cy) = bord gauche, centre vertical
export function Badge(c: Ctx, x: number, cy: number, r: number, code: string, mode: TransitMode) {
  const w = badgeW(r, code, mode);
  if (mode === "tram")  // tramway : le numéro entre deux barres
    return (
      <View key={key()} style={{ position: "absolute", left: x, top: cy - r, width: w, height: 2 * r, borderTopWidth: 4, borderBottomWidth: 4, borderColor: c.ink, alignItems: "center", justifyContent: "center" }}>
        <Text style={[fontStyle(r > 20 ? "B18" : "B14", c.ink), { lineHeight: undefined }]} numberOfLines={1}>
          {code}
        </Text>
      </View>
    );
  return (
    <View
      key={key()}
      style={{
        position: "absolute", left: x, top: cy - r, width: w, height: 2 * r, backgroundColor: c.ink,
        borderRadius: mode === "metro" ? r : mode === "rer" ? 7 : mode === "train" ? 10 : 4, alignItems: "center", justifyContent: "center",
      }}
    >
      <Text style={[fontStyle(r > 20 ? "B18" : "B14", c.paper), { lineHeight: undefined }]} numberOfLines={1}>
        {code}
      </Text>
    </View>
  );
}
export const Rule = (c: Ctx, y: number) => <View key={key()} style={{ position: "absolute", left: PX, top: y, width: SCREEN_W - 2 * PX, height: 2, backgroundColor: c.ink }} />;

const ICON: Record<string, any> = { sun: "sun", "cloud-sun": "cloud-sun", cloud: "cloud", fog: "cloud-fog", rain: "cloud-rain", snow: "cloud-snow", storm: "cloud-lightning" };
export const Icon = (c: Ctx, name: string, x: number, y: number, k = 1) => (
  <View key={key()} style={{ position: "absolute", left: x, top: y }}>
    <Lucide name={ICON[name] ?? "sun"} size={30 * k} color={c.ink} />
  </View>
);

// ------------------------------------------------------------------ textes communs
export const leaveText = (m: number | null | undefined) => (m == null ? "" : m <= 0 ? "Partez maintenant" : `Partir dans ${m} min`);
export const ok = (e: Partial<TransitEntry>) => (e.state ?? "ok") === "ok" && e.minutes != null;
// 5.0 (comme l'objet) : un passage à plus de 99 min s'affiche à son heure, « Partir à … » au lieu de « Partir dans 724 min »
const far = (e: Partial<TransitEntry>) => ok(e) && (e.minutes ?? 0) >= 100;
export const minNum = (e: Partial<TransitEntry>) => (!ok(e) ? "-" : far(e) ? (e.time ?? "--:--") : String(e.minutes));
export const minUnit = (e: Partial<TransitEntry>) => (ok(e) && !far(e) ? "min" : "");
export const minWithUnit = (e: Partial<TransitEntry>) => (minUnit(e) ? `${minNum(e)} min` : minNum(e));
export const leaveTextE = (e: Partial<TransitEntry>) =>
  far(e) ? ((e as any).leave_at ? `Partir à ${(e as any).leave_at}` : `Prochain à ${e.time ?? ""}`) : leaveText(e.leave);
// « Puis 6:15 · 6:18 » : les deux passages suivants, ou rien
function thenText(e: Partial<TransitEntry>) {
  if (CASE_STYLE === 1) return ""; // 10.0 : case « Compacte » : la minute seule
  const f = (e.following ?? []).slice(0, 2);
  return f.length ? `Puis ${f.join("  ·  ")}` : "";
}
// 10.0 : style d'une case de transport (comme gCaseStyle de l'objet) : 0 normale, 1 compacte, 2 détaillée
export let CASE_STYLE = 0;
export const setCaseStyle = (n: number) => void (CASE_STYLE = n);
const leaveShown = (e: Partial<TransitEntry>) => CASE_STYLE !== 1 && e.leave != null;
const walkText = (e: Partial<TransitEntry>) => {
  const m = Number((e as any).walk ?? 0);
  return CASE_STYLE === 2 && (e as any).use_walk && m > 0 ? `À ${m} min à pied` : "";
};
export const mode = (e: any): TransitMode => e?.line?.mode ?? e?.mode ?? "metro";
// « → La Défense » ; rien quand on suit les deux directions
export const dir = (c: Ctx, x: number, y: number, w: number, e: Partial<TransitEntry>, f: FontKey) =>
  e.direction ? T(c, x, y, `→ ${e.direction}`, f, { w }) : null;
// 10.0 : ligne perturbée (« warn ») : un petit triangle noir avec « ! » blanc, juste après le nom de l'arrêt (warnMark)
const WARN_W = 26;
function Warn(c: Ctx, x: number, base: number, s = 18) {
  return (
    <View key={key()} style={{ position: "absolute", left: x, top: base - s, width: s, height: s }}>
      <View style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, borderLeftWidth: s / 2, borderRightWidth: s / 2, borderBottomWidth: s, borderLeftColor: "transparent", borderRightColor: "transparent", borderBottomColor: c.ink }} />
      <View style={{ position: "absolute", left: s / 2 - 1, top: Math.floor(s / 3) + 1, width: 2, height: Math.floor(s / 3) + 1, backgroundColor: c.paper }} />
      <View style={{ position: "absolute", left: s / 2 - 1, top: s - 3, width: 2, height: 2, backgroundColor: c.paper }} />
    </View>
  );
}
// Le nom de l'arrêt (coupé s'il le faut), puis le ⚠ si sa ligne est perturbée (stationLine de l'objet)
function stationT(c: Ctx, x: number, base: number, w: number, e: Partial<TransitEntry>, f: FontKey): React.ReactNode[] {
  const name = e.station ?? "";
  if (!e.warn) return [T(c, x, base, name, f, { w })];
  const tw = Math.min(textW(name, f), w - WARN_W);
  return [T(c, x, base, name, f, { w: w - WARN_W }), Warn(c, x + tw + 8, base, f === "B14" || f === "R14" ? 14 : 18)];
}
// Largeur de la case en cours de dessin : les grands chiffres passent de 92 à 58 puis 42 px, et sans l'unité s'il le faut
export let TILE_W = 0;
export const setTileW = (w: number) => void (TILE_W = w);
const NUM_STEPS: FontKey[] = ["N92", "N58", "N42"];
export function shrink(num: string, f: FontKey, unit: string | undefined, fUnit: FontKey): [FontKey, string | undefined] {
  let i = NUM_STEPS.indexOf(f);
  if (!TILE_W || i < 0) return [f, unit];
  const need = (ff: FontKey) => textW(num, ff) + (unit ? 10 + textW(unit, fUnit) : 0);
  while (i < 2 && need(NUM_STEPS[i]) > TILE_W) i++;
  return [NUM_STEPS[i], need(NUM_STEPS[i]) > TILE_W ? undefined : unit];
}
// 10.0 : d'où vient la minute, après « min » (liveMark de l'objet) : ((•)) en direct, « prévu » sinon ; rien si on ne
// sait pas ou si « Direct ou prévu » est éteint
let LIVE_ON = true;
export function setInkLive(on?: boolean | null) {
  LIVE_ON = on !== false;
}
const liveMarkW = (e: Partial<TransitEntry>) => (!LIVE_ON || e.realtime == null || !ok(e) || !minUnit(e) ? 0 : e.realtime ? 26 : textW("prévu", "R14"));
function liveMark(c: Ctx, e: Partial<TransitEntry>) {
  if (!liveMarkW(e)) return null;
  return e.realtime ? (
    <Text key="live">{"  "}<Lucide name="radio" size={22} color={c.ink} /></Text>
  ) : (
    S(c, "  prévu", "R14")
  );
}
function minutes(c: Ctx, x: number, y: number, e: Partial<TransitEntry>, f: FontKey, unit: FontKey, maxX = 0) {
  if (!ok(e)) return T(c, x - 2, y, "-", f);
  const num = minNum(e);
  const [ff, u] = shrink(num, f, minUnit(e) || undefined, unit);
  const tw = textW(num, ff) + (u ? 10 + textW(u, unit) : 0);
  const mark = u && maxX && liveMarkW(e) && x + tw + 10 + liveMarkW(e) <= maxX ? liveMark(c, e) : null;
  return T(c, x - 2, y, u ? <>{num}{S(c, ` ${u}`, unit)}{mark}</> : num, ff, { w: SCREEN_W });
}

// ------------------------------------------------------------------ 1 transport : la maquette Figma
// V13 (Séparation, « certaines ne marchent pas ») : une case de transport n'a pas de titre (cardHead) : « Titres inversés »,
// « Traits » et « Étiquettes » n'y changeaient rien, et l'écran Transport n'a souvent que ces cases. Le nom de la station
// joue maintenant le rôle du titre : blanc sur un bandeau noir, souligné d'un trait fin, ou dans une étiquette (comme
// drawTransitOne de l'objet). sx : où commence le nom (après la pastille) ; base : sa ligne ; big : grande case.
function transitHead(c: Ctx, out: React.ReactNode[], x: number, sx: number, base: number, w: number, name: string, f: FontKey): Ctx {
  const up = f === "B24" ? 29 : f === "B18" ? 23 : 19, hh = f === "B24" ? 38 : f === "B18" ? 30 : 26, dn = f === "B24" ? 19 : f === "B18" ? 12 : 9;
  const tw = Math.min(x + w - sx, textW(name, f) + 4);
  const top = base - up;
  if (CARDS_BLACK) {
    out.push(<View key={key()} style={{ position: "absolute", left: sx - 8, top, width: tw + 16, height: hh, borderRadius: 4, backgroundColor: c.ink }} />);
    return { ink: c.paper, paper: c.ink };
  }
  if (CARDS_TAG) out.push(<View key={key()} style={{ position: "absolute", left: sx - 9, top: top - 1, width: tw + 18, height: hh + 2, borderRadius: (hh + 2) / 2, borderWidth: 2, borderColor: c.ink }} />);
  else if (!CARDS_FRAME && !CARDS_AIR && !CARDS_LINES) out.push(<View key={key()} style={{ position: "absolute", left: x, top: base + dn, width: w, height: 1, backgroundColor: c.ink }} />);
  return c;
}
function TransitOne(c: Ctx, e: Partial<TransitEntry>, x: number, y: number, w: number, h: number) {
  const m = mode(e);
  const out: React.ReactNode[] = [];
  const good = ok(e);
  if (h >= 300) {
    if (h > 370) { y += (h - 345) / 2; h = 345; }
    const bw = badgeW(22, e.line?.code ?? "?", m);
    const hc = transitHead(c, out, x, x + bw + 14, y + 31, w - 50, e.station ?? "", "B24");
    out.push(Badge(c, x, y + 22, 22, e.line?.code ?? "?", m), ...stationT(hc, x + bw + 14, y + 31, w - bw - 64, e, "B24"), dir(c, x, y + 74, w, e, "R18"));
    const yb = y + 206;
    const rw = e.time ? Math.max(textW(`Prochain ${MODE_WORD[m]}`, "R18"), textW(e.time, "N42")) + 20 : 0;
    out.push(minutes(c, x, yb, e, "N92", "B24", x + w - rw));
    if (!good) return [...out, T(c, x, yb + 64, "Aucun départ pour le moment", "B24", { w })];
    if (e.time) out.push(T(c, x + w, yb - 60, `Prochain ${MODE_WORD[m]}`, "R18", { w: 300, align: "right" }), T(c, x + w, yb, e.time, "N42", { w: 300, align: "right" }));
    let ly = yb + 64;
    if (leaveShown(e)) { out.push(T(c, x, ly, leaveTextE(e), "B24", { w })); ly += 42; }
    const then = thenText(e);
    if (then && ly <= y + h) { out.push(T(c, x, ly, then, "R18", { w })); ly += 30; }
    const wk = walkText(e);
    if (wk && ly <= y + h) out.push(T(c, x, ly, wk, "R18", { w }));
    return out;
  }
  const bw = badgeW(17, e.line?.code ?? "?", m);
  const hc = transitHead(c, out, x, x + bw + 12, y + 24, w, e.station ?? "", "B18");
  out.push(Badge(c, x, y + 17, 17, e.line?.code ?? "?", m), ...stationT(hc, x + bw + 12, y + 24, w - bw - 12, e, "B18"));
  const yb = y + 104;
  const rw = e.time ? Math.max(textW(`Prochain ${MODE_WORD[m]}`, "R14"), textW(e.time, "B24")) + 16 : 0;
  out.push(minutes(c, x, yb, e, "N58", "B18", x + w - rw));
  if (!good) return [...out, T(c, x, yb + 36, "Aucun départ", "B18", { w })];
  if (e.time) out.push(T(c, x + w, yb - 34, `Prochain ${MODE_WORD[m]}`, "R14", { w: 300, align: "right" }), T(c, x + w, yb, e.time, "B24", { w: 200, align: "right" }));
  let ly = yb + 38;
  if (leaveShown(e)) { out.push(T(c, x, ly, leaveTextE(e), "B18", { w })); ly += 28; }
  const then = thenText(e);
  if (then && ly <= y + h) { out.push(T(c, x, ly, then, "R14", { w })); ly += 24; }
  const wk = walkText(e);
  if (wk && ly <= y + h) out.push(T(c, x, ly, wk, "R14", { w }));
  return out;
}

// Un arrêt en colonne (moitié de largeur)
function StopColumn(c: Ctx, e: Partial<TransitEntry>, cx: number, y: number, cw: number, h: number, reserveRight = 0) {
  const roomy = h >= 300;
  const r = roomy ? 18 : 15;
  const m = mode(e);
  const bw = badgeW(r, e.line?.code ?? "?", m);
  const pre: React.ReactNode[] = [];
  const hc = transitHead(c, pre, cx, cx + bw + 12, y + r + 7, cw - reserveRight, e.station ?? "", "B18");
  const out: React.ReactNode[] = [...pre, Badge(c, cx, y + r, r, e.line?.code ?? "?", m), ...stationT(hc, cx + bw + 12, y + r + 7, cw - bw - 12 - reserveRight, e, "B18")];
  if (roomy) out.push(dir(c, cx, y + 66, cw, e, "R14"));
  const yb = roomy ? y + 206 : y + 100;
  out.push(minutes(c, cx, yb, e, roomy ? "N92" : "N58", roomy ? "B24" : "B18", cx + cw));
  if (!ok(e)) return [...out, T(c, cx, yb + 40, "Aucun départ", "B18", { w: cw })];
  let ly = yb + (roomy ? 64 : 36);
  if (leaveShown(e)) {
    const l = leaveTextE(e);
    out.push(T(c, cx, ly, l, roomy && textW(l, "B24") <= cw ? "B24" : "B18", { w: cw }));
    ly += roomy ? 40 : 28;
  }
  const then = thenText(e);
  if (then && ly <= y + h) { out.push(T(c, cx, ly, then, roomy ? "R18" : "R14", { w: cw })); ly += roomy ? 30 : 24; }
  const wk = walkText(e);
  if (wk && ly <= y + h) out.push(T(c, cx, ly, wk, roomy ? "R18" : "R14", { w: cw }));
  return out;
}

// 3 transports : à gauche la pastille, la station et « Partir dans … » ; à droite les minutes, seules
function TransitRows(c: Ctx, es: Partial<TransitEntry>[], x: number, y: number, w: number, h: number) {
  const rows = Math.min(es.length, 4);
  const tight = rows >= 4;
  const rh = Math.min(130, Math.floor(h / rows));
  const top = y + (h - rh * rows) / 2;
  const r = 22;
  const colW = Math.max(2 * r, ...es.slice(0, rows).map((e) => badgeW(r, e.line?.code ?? "?", mode(e))));
  const RIGHT_W = 200;
  return es.slice(0, rows).flatMap((e, i) => {
    const cy = top + i * rh + rh / 2;
    const tx = x + colW + 18;
    const tw = w - RIGHT_W - colW - 18;
    const good = ok(e);
    const cap = !good ? "Aucun départ" : leaveShown(e) ? leaveTextE(e) : "";
    return [
      Badge(c, x, cy - 12, r, e.line?.code ?? "?", mode(e)),
      ...stationT(c, tx, cy - 3, tw, e, "B24"),
      cap ? T(c, tx, cy + (tight ? 24 : 29), cap, tight ? "R14" : "R18", { w: tw }) : null,
      T(c, x + w, cy + (tight ? 16 : 22), good ? (minUnit(e) ? <>{e.minutes}{S(c, " min", "B18")}</> : minNum(e)) : "-", tight ? "N42" : "N58", { w: RIGHT_W, align: "right" }),
    ];
  });
}

function Transit(c: Ctx, es: Partial<TransitEntry>[], x: number, y: number, w: number, h: number) {
  if (!es.length) return [T(c, x, y + 60, "Aucun transport choisi", "R18", { w })];
  if (es.length === 1) return TransitOne(c, es[0], x, y, w, h);
  if (es.length === 2) {
    const cw = (w - GAP) / 2;
    return [...StopColumn(c, es[0], x, y, cw, h), ...StopColumn(c, es[1], x + cw + GAP, y, cw, h, 50)];
  }
  return TransitRows(c, es, x, y, w, h);
}

// ------------------------------------------------------------------ cases « Sur mesure » : légende, valeur, détail
export type Fmt = "strip" | "small" | "wide" | "tall" | "large";
export function fmtOf(gy: number, gw: number, gh: number, footer: boolean): Fmt {
  if (footer && gy === 3) return "strip";
  if (gh === 1) return gw >= 3 ? "wide" : "small";
  return gw >= 3 ? "large" : "tall";
}
type Tile = { label: number; value: number; detail: number; step: number; fLabel: FontKey; fValue: FontKey; fUnit: FontKey; fDetail: FontKey; r: number; cap: number };
export function tileOf(f: Fmt, h = 999): Tile {
  if (f === "tall" && h < 160) return { label: 20, value: 88, detail: 116, step: 24, fLabel: "B18", fValue: "N58", fUnit: "B18", fDetail: "R14", r: 15, cap: 58 };
  if (f === "small" || f === "wide") return { label: 18, value: 72, detail: 98, step: 24, fLabel: "B14", fValue: "N42", fUnit: "B18", fDetail: "R14", r: 12, cap: 42 };
  if (f === "tall") return { label: 22, value: 104, detail: 140, step: 32, fLabel: "B18", fValue: "N58", fUnit: "B18", fDetail: "R18", r: 15, cap: 58 };
  return { label: 22, value: 140, detail: 182, step: 34, fLabel: "B18", fValue: "N92", fUnit: "B24", fDetail: "R18", r: 15, cap: 92 };
}
function tileLabel(c: Ctx, t: Tile, x: number, y: number, w: number, s: string, line?: { code: string; mode: TransitMode }, warn = false) {
  const out: React.ReactNode[] = [];
  let dx = 0;
  if (line) { out.push(Badge(c, x, y + t.label - (t.r > 12 ? 6 : 5), t.r, line.code, line.mode)); dx = badgeW(t.r, line.code, line.mode) + 10; }
  // V13 : le nom de la station sert de titre (bandeau noir, trait, étiquette), comme tileLabel de l'objet
  const hc = line ? transitHead(c, out, x, x + dx, y + t.label, w, s, t.fLabel) : c;
  out.push(T(hc, x + dx, y + t.label, s, t.fLabel, { w: w - dx - (warn ? WARN_W : 0) }));
  if (warn) out.push(Warn(hc, x + dx + Math.min(textW(s, t.fLabel), w - dx - WARN_W) + 8, y + t.label, t.fLabel === "B14" ? 14 : 18));
  return out;
}
const tileValue = (c: Ctx, t: Tile, x: number, y: number, v: string, unit?: string, mark?: { e: Partial<TransitEntry>; w: number }) => {
  const [f, u] = shrink(v, t.fValue, unit, t.fUnit);
  // 10.0 : la marque « direct / prévu » à la suite de « min », si elle tient dans la case (tileStop de l'objet)
  const vw = textW(v, f) + (u ? 10 + textW(u, t.fUnit) : 0);
  const m = mark && u && liveMarkW(mark.e) && vw + 10 + liveMarkW(mark.e) <= mark.w ? liveMark(c, mark.e) : null;
  return T(c, x - 2, y + t.value, u ? <>{v}{S(c, ` ${u}`, t.fUnit)}{m}</> : v, f);
};
function tileDetail(c: Ctx, t: Tile, f: Fmt, x: number, y: number, w: number, h: number, s: string, k = 0) {
  if (!s) return null;
  if (f === "wide" && k === 0) return T(c, x + w, y + t.value, s, "R18", { w: w / 2, align: "right" });
  const by = y + t.detail + k * t.step;
  return by > y + h ? null : T(c, x, by, s, t.fDetail, { w });
}
function tileStop(c: Ctx, f: Fmt, x: number, y: number, w: number, h: number, e: Partial<TransitEntry>, withThen: boolean) {
  const t = tileOf(f, h);
  const good = ok(e);
  const cap = !good ? "Aucun départ" : leaveShown(e) ? leaveTextE(e) : thenText(e);
  const out = [
    ...tileLabel(c, t, x, y, w, e.station ?? "", { code: e.line?.code ?? "?", mode: mode(e) }, !!e.warn),
    tileValue(c, t, x, y, minNum(e), minUnit(e) || undefined, f !== "wide" ? { e, w } : undefined),
    tileDetail(c, t, f, x, y, w, h, cap),
  ];
  if (!good) return out;
  let k = 1;
  const th = (withThen || CASE_STYLE === 2) && f !== "wide" && leaveShown(e) ? thenText(e) : "";
  if (th) out.push(tileDetail(c, t, f, x, y, w, h, th, k++));
  if (f !== "wide") out.push(tileDetail(c, t, f, x, y, w, h, walkText(e), k));
  return out;
}
export const stripBase = (y: number, h: number) => y + h - 8;

export function TransitW(c: Ctx, es: Partial<TransitEntry>[], f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  if (!es.length) return [T(c, x, y + 40, "Aucun transport choisi", "R18", { w })];
  if (f === "strip") {
    const base = stripBase(y, h);
    let cx = x;
    const out: React.ReactNode[] = [];
    for (const e of es) {
      if (cx > x + w - 140) break;
      out.push(Badge(c, cx, base - 9, 14, e.line?.code ?? "?", mode(e)));
      cx += badgeW(14, e.line?.code ?? "?", mode(e)) + 10;
      const s = minWithUnit(e);
      out.push(T(c, cx, base, s, "B24", { w: 200 }));
      cx += textW(s, "B24") + 36;
    }
    return out;
  }
  if (f === "large") return Transit(c, es, x, y, w, h);
  if (f === "small") return tileStop(c, f, x, y, w, h, es[0], false);
  if (f === "wide") {
    const k = Math.min(es.length, 2);
    const cw = (w - GAP) / k;
    return es.slice(0, k).flatMap((e, i) => tileStop(c, k === 1 ? "wide" : "small", x + i * (cw + GAP), y, cw, h, e, false));
  }
  const k = Math.min(es.length, 3);
  if (k === 1) return h >= 300 ? StopColumn(c, es[0], x, y, w, h, x > PX ? 50 : 0) : tileStop(c, "tall", x, y, w, h, es[0], true);
  const sh = Math.floor(h / k);
  return es.slice(0, k).flatMap((e, i) => tileStop(c, sh >= 136 ? "tall" : "small", x, y + i * sh, w, sh, e, false));
}

export function NextW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  if (f === "large") return TransitOne(c, d, x, y, w, h);
  if (f === "strip") {
    const base = stripBase(y, h);
    const bw = badgeW(14, d.line?.code ?? "?", mode(d)) + 12;
    const out: React.ReactNode[] = [Badge(c, x, base - 9, 14, d.line?.code ?? "?", mode(d))];
    if (!ok(d)) return [...out, T(c, x + bw, base, "Aucun départ", "R18", { w: w - bw })];
    const m = minWithUnit(d);
    out.push(T(c, x + bw, base, m, "B24", { w: 200 }));
    if (d.leave != null) out.push(T(c, x + bw + textW(m, "B24") + 16, base, leaveTextE(d), "R18", { w: w - bw - textW(m, "B24") - 16 }));
    return out;
  }
  if (f === "tall" && h >= 300) return StopColumn(c, d, x, y, w, h, x > PX ? 50 : 0);
  return tileStop(c, f, x, y, w, h, d, true);
}
