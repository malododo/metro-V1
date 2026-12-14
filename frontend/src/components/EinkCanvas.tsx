// L'écran Transport et les cases « Sur mesure », dessinés dans l'espace de l'écran (800 × 480 px)
// avec exactement les mêmes positions que l'objet (esp32/metro_display/widgets_minimal.h).
// L'aperçu de l'appli est donc fidèle au pixel près ; seules les polices diffèrent (Inter au lieu de Helvetica / Logisoso).
import { SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Animated, Text, View } from "react-native";

import { Alert, InfoBarItem, MODE_WORD, ResolvedWidget, TransitEntry, TransitMode } from "@/src/api";
import { inkFonts, useTheme } from "@/src/theme";

export const SCREEN_W = 800;
export const SCREEN_H = 480;
const PX = 40;
const PY = 30;
const GAP = 40;
const VG = 12;
const BANNER_H = 48;
// Grille 4 × 4 (deux colonnes = une colonne de l'ancienne grille 2 × 4)
export const COLS = 4;
const CW = (SCREEN_W - 2 * PX - (COLS - 1) * GAP) / COLS;
export const cellX = (gx: number) => PX + gx * (CW + GAP);
export const cellW = (gw: number) => gw * CW + (gw - 1) * GAP;

// ------------------------------------------------------------------ primitives (police, texte à la ligne de base, pastille)
export type FontKey = "R14" | "B14" | "R18" | "B18" | "R24" | "B24" | "N42" | "N58" | "N84" | "N92" | "N116" | "N150" | "N184";
// N84 : la police de 42 px dessinée deux fois plus grande (cadran Affiche, 10.0)
const CAP: Record<FontKey, number> = { R14: 14, B14: 14, R18: 18, B18: 18, R24: 24, B24: 24, N42: 42, N58: 58, N84: 84, N92: 92, N116: 116, N150: 150, N184: 184 };
// Taille du texte (10.0 : page Police, 6 crans) : les trois textes (14, 18, 24 px) prennent chacun l'une de ces trois
// tailles selon le cran (textStepRoles de l'objet) ; 3 = d'origine, 5 = l'ancien « Grand ». BIG : petit texte agrandi.
const STEP_ROLES = [[0, 0, 1], [0, 1, 1], [0, 1, 2], [1, 1, 2], [1, 2, 2], [2, 2, 2]];
const ROLE_PX = [14, 18, 24];
let ROLES = STEP_ROLES[2];
let BIG = false;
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
let CARDS_BLACK = false;
// 6.0 : chaque case dans un cadre arrondi (gCardsFrame de l'objet) : l'écran Maison par défaut
let CARDS_FRAME = false;
// 8.0 : relief (cadre et ombre portée), pointillés, étiquettes (le nom dans un cadre arrondi), aéré (ni trait ni cadre)
let CARDS_DASH = false, CARDS_SHADOW = false, CARDS_TAG = false, CARDS_AIR = false;
// 10.0 : filets fins (un trait d'un pixel entre deux cases voisines, drawFilets de l'objet)
let CARDS_LINES = false;
export function setInkCards(style?: string | null) {
  CARDS_LINES = style === "filets";
  CARDS_BLACK = style === "noir";
  CARDS_FRAME = style === "cadre" || style === "pointille" || style === "relief";
  CARDS_DASH = style === "pointille";
  CARDS_SHADOW = style === "relief";
  CARDS_TAG = style === "etiquette";
  CARDS_AIR = style === "aere";
}
const FRAME_X = 14, FRAME_Y = 6, FRAME_R = 14;
const capOf = (f: FontKey) => (f[0] === "N" ? CAP[f] : ROLE_PX[ROLES[CAP[f] === 14 ? 0 : CAP[f] === 18 ? 1 : 2]]);
const fontSize = (f: FontKey) => capOf(f) / 0.727; // taille Inter dont les capitales mesurent CAP px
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
let K = 0;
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

function badgeW(r: number, code: string, mode: TransitMode) {
  const bw = 2 * r;
  const tw = textW(code, r > 20 ? "B18" : "B14");
  const pad = r > 20 ? 24 : 18;
  return mode === "bus" || mode === "tram" ? (tw + pad > bw ? tw + pad : bw + r / 2) : bw;
}
// Pastille de ligne : ronde (métro), carré arrondi (RER), allongée (bus) ; (x, cy) = bord gauche, centre vertical
function Badge(c: Ctx, x: number, cy: number, r: number, code: string, mode: TransitMode) {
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
const leaveText = (m: number | null | undefined) => (m == null ? "" : m <= 0 ? "Partez maintenant" : `Partir dans ${m} min`);
const ok = (e: Partial<TransitEntry>) => (e.state ?? "ok") === "ok" && e.minutes != null;
// 5.0 (comme l'objet) : un passage à plus de 99 min s'affiche à son heure, « Partir à … » au lieu de « Partir dans 724 min »
const far = (e: Partial<TransitEntry>) => ok(e) && (e.minutes ?? 0) >= 100;
const minNum = (e: Partial<TransitEntry>) => (!ok(e) ? "-" : far(e) ? (e.time ?? "--:--") : String(e.minutes));
const minUnit = (e: Partial<TransitEntry>) => (ok(e) && !far(e) ? "min" : "");
const minWithUnit = (e: Partial<TransitEntry>) => (minUnit(e) ? `${minNum(e)} min` : minNum(e));
const leaveTextE = (e: Partial<TransitEntry>) =>
  far(e) ? ((e as any).leave_at ? `Partir à ${(e as any).leave_at}` : `Prochain à ${e.time ?? ""}`) : leaveText(e.leave);
// « Puis 6:15 · 6:18 » : les deux passages suivants, ou rien
function thenText(e: Partial<TransitEntry>) {
  if (CASE_STYLE === 1) return ""; // 10.0 : case « Compacte » : la minute seule
  const f = (e.following ?? []).slice(0, 2);
  return f.length ? `Puis ${f.join("  ·  ")}` : "";
}
// 10.0 : style d'une case de transport (comme gCaseStyle de l'objet) : 0 normale, 1 compacte, 2 détaillée
let CASE_STYLE = 0;
const leaveShown = (e: Partial<TransitEntry>) => CASE_STYLE !== 1 && e.leave != null;
const walkText = (e: Partial<TransitEntry>) => {
  const m = Number((e as any).walk ?? 0);
  return CASE_STYLE === 2 && (e as any).use_walk && m > 0 ? `À ${m} min à pied` : "";
};
const mode = (e: any): TransitMode => e?.line?.mode ?? e?.mode ?? "metro";
// « → La Défense » ; rien quand on suit les deux directions
const dir = (c: Ctx, x: number, y: number, w: number, e: Partial<TransitEntry>, f: FontKey) =>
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
let TILE_W = 0;
const NUM_STEPS: FontKey[] = ["N92", "N58", "N42"];
function shrink(num: string, f: FontKey, unit: string | undefined, fUnit: FontKey): [FontKey, string | undefined] {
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
function tileOf(f: Fmt, h = 999): Tile {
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
const stripBase = (y: number, h: number) => y + h - 8;

function TransitW(c: Ctx, es: Partial<TransitEntry>[], f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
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

function NextW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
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

type WxItem = { label: string; icon: string; t: string };
function wxItems(d: any, max: number): WxItem[] {
  const wx = d.weather;
  if (!wx) return [];
  if (d.mode === "day" && wx.day) return [{ label: "", icon: wx.day.icon, t: `${wx.day.min}° / ${wx.day.max}°` }];
  if (d.mode === "halves") return (wx.halves ?? []).slice(0, 2).map((h: any, i: number) => ({ label: i === 0 ? "Matin" : "Ap.-midi", icon: h.icon, t: `${h.temperature}°` }));
  if (d.mode === "hourly") return (wx.hourly ?? []).slice(0, max).map((h: any) => ({ label: h.label, icon: h.icon, t: `${h.temperature}°` }));
  return [{ label: "", icon: wx.icon, t: `${wx.temperature}°` }];
}
function WeatherLine(c: Ctx, d: any, max: number, x: number, base: number, w: number, right: boolean, fT: FontKey, fL: FontKey) {
  return weatherLine(c, d, max, x, base, w, right, fT, fL).nodes;
}
function weatherLine(c: Ctx, d: any, max: number, x: number, base: number, w: number, right: boolean, fT: FontKey, fL: FontKey) {
  let items = wxItems(d, max);
  const itemW = (it: WxItem) => (it.label ? textW(it.label, fL) + 8 : 0) + 36 + textW(it.t, fT);
  let total = 0;
  while (items.length) {
    total = items.reduce((a, it, i) => a + itemW(it) + (i ? 26 : 0), 0);
    if (total <= w || items.length === 1) break;
    items = items.slice(0, -1);
  }
  let cx = right ? x + w - total : x;
  const nodes = items.flatMap((it) => {
    const out: React.ReactNode[] = [];
    if (it.label) { out.push(T(c, cx, base, it.label, fL, { w: 120 })); cx += textW(it.label, fL) + 8; }
    out.push(Icon(c, it.icon, cx, base - (fT === "B24" ? 27 : 24)));
    cx += 36;
    out.push(T(c, cx, base, it.t, fT, { w: 160 }));
    cx += textW(it.t, fT) + 26;
    return out;
  });
  return { nodes, total: items.length ? total : 0 };
}

// ------------------------------------------------------------------ les cases : une seule anatomie (comme cardHead de l'objet)
// En-tête : pictogramme + NOM en capitales grasses (précision à droite), un trait fin dans les cases hautes,
// puis une valeur en grand ou une liste. Mêmes positions que esp32/metro_display/widgets_minimal.h.
const HEAD_B = 18;
const HEAD_RULE = 28;
const TALL_H = 150;
const rowStep = () => (BIG ? 38 : 30);
const GLYPH: Record<string, any> = { c: "calendar", b: "cake", s: "sun", h: "clock", a: "triangle-alert", v: "bike", g: "hourglass", m: "moon", q: "quote", w: "wind", t: "square-check", e: "mail", k: "house", n: "message-circle" };
// texte sur une ligne (comme line() de l'objet) : une taille en dessous s'il ne tient pas, sinon coupé à la fin
// d'un mot, sans points de suspension ; right : aligné à droite dans [x, x + w]
const SMALLER: Partial<Record<FontKey, FontKey>> = { B24: "B18", B18: "B14", R24: "R18", R18: "R14" };
export function fitText(s: string, f: FontKey, w: number): [string, FontKey] {
  if (textW(s, f) <= w) return [s, f];
  const sm = SMALLER[f];
  if (sm && textW(s, sm) <= w) return [s, sm];
  let t = s;
  while (t.length > 1 && textW(t, f) > w) t = t.slice(0, -1);
  const sp = t.lastIndexOf(" ");
  if (sp > s.length / 3) t = t.slice(0, sp);
  t = t.replace(/[\s,;:·-]+$/, "");
  while (/ (et|de|du|des|la|le|les|à|au|entre|pour|sur|en|par)$/i.test(t)) t = t.replace(/ \S+$/, "").replace(/[\s,;:·-]+$/, "");
  return [t, f];
}
const L = (c: Ctx, x: number, y: number, w: number, s: React.ReactNode, f: FontKey, right = false) => {
  let ff = f;
  if (typeof s === "string") [s, ff] = fitText(s, f, w);
  return right ? T(c, x + w, y, s, ff, { w, align: "right" }) : T(c, x, y, s, ff, { w });
};
// texte libre aligné à droite sur x (comme text(…, true))
const R = (c: Ctx, x: number, y: number, s: string, f: FontKey) => T(c, x, y, s, f, { w: Math.max(60, textW(s, f) + 40), align: "right" });
function cardHead(c0: Ctx, out: React.ReactNode[], x: number, y: number, w: number, h: number, g: string, label: string, right = "") {
  let rw = right ? textW(right, "R14") : 0;
  if (rw > w / 2) rw = w / 2;
  let lx = x;
  const black = CARDS_BLACK;
  const c = black ? { ink: c0.paper, paper: c0.ink } : c0;
  if (black) out.push(<View key={key()} style={{ position: "absolute", left: x - 6, top: y - 1, width: w + 12, height: 26, borderRadius: 4, backgroundColor: c0.ink }} />);
  if (g) {
    out.push(
      <View key={key()} style={{ position: "absolute", left: x, top: y + HEAD_B - 16 }}>
        <Lucide name={GLYPH[g]} size={16} color={c.ink} />
      </View>,
    );
    lx += 22;
  }
  if (CARDS_TAG) {
    // étiquette : un cadre arrondi autour du nom (cardHead de l'objet)
    const tw = Math.min(w - (lx - x) - (rw ? rw + 12 : 0), textW(label.toUpperCase(), "B14") + 4);
    out.push(<View key={key()} style={{ position: "absolute", left: x - 8, top: y - 2, width: tw + (lx - x) + 16, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.ink }} />);
  }
  out.push(L(c, lx, y + HEAD_B, w - (lx - x) - (rw ? rw + 12 : 0), label.toUpperCase(), "B14"));
  if (rw) out.push(L(c, x + w - rw, y + HEAD_B, rw, right, "R14", true));
  if (!black && h >= TALL_H && !CARDS_FRAME && !CARDS_TAG && !CARDS_AIR && !CARDS_LINES) out.push(<View key={key()} style={{ position: "absolute", left: x, top: y + HEAD_RULE, width: w, height: 1, backgroundColor: c.ink }} />);
  return y + (h >= TALL_H ? HEAD_RULE : HEAD_B + (black ? 6 : 0));
}
const cardEmpty = (c: Ctx, x: number, y: number, w: number, h: number, top: number, s: string) =>
  L(c, x, h >= TALL_H ? top + 34 : y + 50, w, s, h >= TALL_H ? "R18" : "B18");
// grands chiffres : 92 → 58 → 42 px selon la largeur de la case
function bigFont(s: string, f: FontKey): FontKey {
  return shrink(s, f, undefined, "B18")[0];
}
const big = (c: Ctx, x: number, base: number, s: string, f: FontKey) => T(c, x - 2, base, s, f);
const capPx = (f: FontKey) => CAP[f];

// ------------------------------------------------------------------ Heure
function ClockW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number, right: boolean): React.ReactNode[] {
  const t: string = d.time ?? "";
  const city: string = d.city ?? "";
  const date: string = d.date ?? "";
  const away = !!city && city !== "Paris";
  if (f === "strip") {
    const label = away ? city : d.show_date ? date : "";
    const base = stripBase(y, h);
    if (right) return [T(c, x + w, base, <>{label ? S(c, `${label}   `, "R18") : null}{t}</>, "B24", { w, align: "right" })];
    return [T(c, x, base, <>{t}{label ? S(c, `   ${label}`, "R18") : null}</>, "B24", { w })];
  }
  const out: React.ReactNode[] = [];
  const narrow = w < 300;
  if (h < TALL_H) {
    cardHead(c, out, x, y, w, h, "h", away ? city : d.show_date ? date : "Heure");
    out.push(big(c, x, y + 72, t, bigFont(t, "N42")));
    if (away && d.show_date && !narrow) out.push(L(c, x + w / 2, y + 72, w / 2, date, "R18", true));
    return out;
  }
  const wide = w >= 450;
  const top = cardHead(c, out, x, y, w, h, "h", away ? city : "Heure", narrow || wide ? "" : date);
  const fn = bigFont(t, h >= 200 && !narrow ? "N92" : "N58");
  const cap = capPx(fn);
  const base = top + 16 + cap;
  out.push(big(c, x, base, t, fn));
  if (narrow && base + 30 <= y + h) out.push(L(c, x, base + 30, w, date, "R14"));
  if (wide) {
    const dl: string = d.date_long || date;
    const sp = dl.indexOf(" ");
    const day = sp > 0 ? dl.slice(0, sp) : dl;
    const rest = sp > 0 ? dl.slice(sp + 1) : "";
    out.push(L(c, x + w / 2, base - cap / 2, w / 2, day.charAt(0).toUpperCase() + day.slice(1), "B24", true));
    out.push(L(c, x + w / 2, base - cap / 2 + 32, w / 2, rest, "R18", true));
  }
  return out;
}

// ------------------------------------------------------------------ Météo
const deg = (v: any) => `${Math.round(Number(v))}°`;
function WeatherW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number, right: boolean): React.ReactNode[] {
  const wx = d.weather;
  const precip: string = d.precip ?? ""; // « Pluie vers 17h »
  if (f === "strip") {
    const base = stripBase(y, h);
    const pw = precip ? textW(precip, "R18") + 24 : 0;
    const { nodes, total } = weatherLine(c, d, 6, right ? x + pw : x, base, w - pw, right, "B24", "R18");
    if (!pw || !total) return nodes;
    return [...nodes, right ? T(c, x + w - total - 24, base, precip, "R18", { w: 300, align: "right" }) : T(c, x + total + 24, base, precip, "R18", { w: 300 })];
  }
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const wide = w >= 450;
  const mode: string = d.mode ?? "now";
  const city: string = d.city ?? "";
  const top = cardHead(c, out, x, y, w, h, "s", d.here ? "Météo" : city, d.here && tall && !narrow ? city : "");
  if (!wx) return [...out, cardEmpty(c, x, y, w, h, top, "Météo indisponible")];
  const range = wx.day ? `${deg(wx.day.min)} / ${deg(wx.day.max)}` : "";
  const temp = deg(wx.temperature);
  if (!tall) {
    out.push(Icon(c, wx.icon ?? "sun", x, y + 36), big(c, x + 40, y + 72, temp, "N42"));
    if (narrow) return out;
    if (mode === "hourly" && wide) return [...out, ...WeatherLine(c, d, 4, x + w / 2, y + 72, w / 2, true, "B18", "R14")];
    if (range) out.push(L(c, x + w / 2, y + 50, w / 2, range, "R18", true));
    if (precip) out.push(L(c, x + w / 2, y + 72, w / 2, precip, "R14", true));
    return out;
  }
  let heroB: number;
  if (narrow) {
    heroB = top + 56;
    out.push(Icon(c, wx.icon ?? "sun", x, heroB - 36), big(c, x + 40, heroB, temp, "N42"));
    if (range) { heroB += 28; out.push(L(c, x, heroB, w, range, "R18")); }
    if (precip && heroB + 22 <= y + h) { heroB += 22; out.push(L(c, x, heroB, w, precip, "R14")); }
  } else {
    heroB = top + 72;
    out.push(Icon(c, wx.icon ?? "sun", x, top + 14, 2), big(c, x + 72, heroB, temp, "N58"));
    if (range) out.push(L(c, x + w / 2, top + 36, w / 2, range, "R18", true));
    if (precip) out.push(L(c, x + w / 2, top + 62, w / 2, precip, "R14", true));
  }
  const hours: any[] = (mode === "halves" ? wx.halves : wx.hourly) ?? [];
  const skip = mode === "halves" ? 0 : 1;
  const n = hours.length - skip;
  if (n <= 0) return out;
  const label = (it: any, i: number) => (mode === "halves" ? (i === 0 ? "Matin" : "Ap.-midi") : (it.label ?? ""));
  if (wide) {
    const by = heroB + 32;
    if (by + 60 > y + h + 4) return out;
    const cols = Math.min(Math.floor(w / 80), n, 8);
    const cw = Math.floor(w / cols);
    for (let i = 0; i < cols; i++) {
      const it = hours[i + skip];
      const cx = x + i * cw + Math.floor(cw / 2);
      out.push(T(c, cx, by, label(it, i), "R14", { w: cw, align: "center" }), Icon(c, it.icon ?? "sun", cx - 15, by + 6), T(c, cx, by + 60, deg(it.temperature), "B18", { w: cw, align: "center" }));
    }
    return out;
  }
  const lc = textW(mode === "halves" ? "Ap.-midi" : "00h", "R18") + 10;
  for (let i = 0, b = heroB + (narrow ? 38 : 44); i < n && b <= y + h; i++, b += BIG ? 38 : 34) {
    const it = hours[i + skip];
    out.push(L(c, x, b, lc, label(it, i), "R18"), Icon(c, it.icon ?? "sun", x + (narrow ? lc : w / 2 - 15), b - 24), R(c, x + w, b, deg(it.temperature), "B18"));
  }
  return out;
}

// ------------------------------------------------------------------ Info trafic
function AlertsW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const items: any[] = d.items ?? [];
  const n = items.length;
  const head = (a: any) => `${a.kind === "travaux" ? "Travaux" : "Perturbation"}${a.line_labels?.length ? ` · ${a.line_labels[0]}` : ""}`;
  if (f === "strip") {
    const base = stripBase(y, h);
    if (!n) return []; // trafic normal : rien à dire
    return [
      <View key={key()} style={{ position: "absolute", left: x, top: base - 24 }}>
        <Lucide name="triangle-alert" size={24} color={c.ink} />
      </View>,
      L(c, x + 32, base, w - 32, `${head(items[0])} · ${items[0].short || items[0].text}`, "B18"),
    ];
  }
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "a", "Info trafic", tall && n ? `${n} en cours` : "");
  if (!n) {
    out.push(L(c, x, tall ? top + 34 : y + 50, w, "Trafic normal", "B18"));
    if (tall) out.push(L(c, x, top + 60, w, "sur vos lignes", "R14"));
    return out;
  }
  if (!tall) return [...out, L(c, x, y + 50, w, head(items[0]), "B18"), L(c, x, y + 74, w, items[0].short || items[0].text || "", "R14")];
  const ft: FontKey = narrow ? "R14" : "R18";
  const lh = narrow ? 22 : 26;
  let b = top + 30;
  for (let i = 0; i < n && b <= y + h; i++) {
    out.push(L(c, x, b, w, head(items[i]), "B18"));
    const lines = Math.min(3, Math.floor((y + h - b) / lh));
    if (lines <= 0) break;
    const txt: string = items[i].short || items[i].text || "";
    const need = Math.min(lines, Math.ceil(textW(txt, ft) / w));
    out.push(T(c, x, b + lh, txt, ft, { w, lines, lh }));
    b = b + lh + need * lh + 12;
  }
  return out;
}

// ------------------------------------------------------------------ Vélib'
function VelibW(c: Ctx, st: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  if (!st) return [T(c, x, y + 30, "Vélib’ : choisissez une station", "R14", { w })];
  const mech = st.mechanical ?? 0;
  const eb = st.ebike ?? 0;
  const n = mech + eb;
  if (f === "strip") return [T(c, x, stripBase(y, h), <>{`${n} ${n > 1 ? "vélos" : "vélo"}`}{S(c, `   dont ${eb} élec.`, "R18")}</>, "B24", { w })];
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "v", "Vélib’", tall && !narrow ? (st.name ?? "") : "");
  if (st.ok === false) return [...out, cardEmpty(c, x, y, w, h, top, "Station fermée")];
  const unit = n > 1 ? "vélos" : "vélo";
  const base = tall ? top + 72 : y + 72;
  const [fn, u] = shrink(String(n), tall ? "N58" : "N42", unit, "B18");
  out.push(T(c, x - 2, base, u ? <>{n}{S(c, ` ${u}`, "B18")}</> : String(n), fn));
  if (!tall) {
    if (!narrow) out.push(L(c, x + w / 2, y + 72, w / 2, `dont ${eb} élec.`, "R18", true));
    return out;
  }
  const rows: [string, number][] = [
    [narrow ? "Méca." : "Mécaniques", mech],
    [narrow ? "Élec." : "Électriques", eb],
    [narrow ? "Places" : "Places libres", st.docks ?? 0],
  ];
  rows.forEach(([lb, v], i) => {
    const b = base + 40 + i * rowStep();
    if (b <= y + h) out.push(L(c, x, b, w - 50, lb, narrow ? "R14" : "R18"), R(c, x + w, b, String(v), "B18"));
  });
  return out;
}

// ------------------------------------------------------------------ Agenda : une liste, jour par jour
const agendaWhen = (e: any) => (e.time ? (e.day ? `${e.day} ${e.time}` : e.time) : e.day || "Aujourd’hui");
function AgendaW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const ev: any[] = d.events ?? [];
  if (f === "strip") {
    if (!ev.length) return [];
    const when = agendaWhen(ev[0]);
    const ww = textW(when, "B24") + 14;
    return [T(c, x, stripBase(y, h), when, "B24"), T(c, x + ww, stripBase(y, h), ev[0].title, "R18", { w: w - ww })];
  }
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "c", "Agenda", tall && !narrow ? (d.today ?? "") : "");
  if (!ev.length) return [...out, cardEmpty(c, x, y, w, h, top, "Rien de prévu")];
  if (!tall) {
    const e = ev[0];
    const when = agendaWhen(e);
    if (narrow) return [...out, L(c, x, y + 50, w, when, "B24"), L(c, x, y + 74, w, e.title, "R14")];
    const ww = Math.min(textW(when, "B24") + 12, w / 2);
    out.push(L(c, x, y + 50, ww - 12, when, "B24"), L(c, x + ww, y + 50, w - ww, e.title, "R18"));
    if (ev.length > 1) out.push(L(c, x, y + 76, w, `${agendaWhen(ev[1])}  ·  ${ev[1].title}`, "R14"));
    return out;
  }
  let b = top + rowStep();
  const colT = textW("00:00", "B18") + 14;
  let cur = "";
  let started = false;
  for (const e of ev) {
    const dd: string = e.day ?? "";
    if (!started && dd) { out.push(L(c, x, b, w, "Rien aujourd’hui", "R14")); b += 26; }
    started = true;
    if (dd !== cur) {
      b += 4;
      if (b + 26 + (narrow ? 22 : 0) > y + h) break;
      out.push(L(c, x, b, w, dd.toUpperCase(), "B14"));
      b += 26;
      cur = dd;
    }
    if (narrow) {
      if (b + 22 > y + h) break;
      out.push(L(c, x, b, w, e.time || "Journée", "B18"), L(c, x, b + 22, w, e.title, "R14"));
      b += 50;
    } else {
      if (b > y + h) break;
      if (e.time) out.push(L(c, x, b, colT - 8, e.time, "B18"));
      else out.push(<View key={key()} style={{ position: "absolute", left: x + 1, top: b - 11, width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink }} />);
      const tx = e.time ? colT : 20;
      out.push(L(c, x + tx, b, w - tx, e.title, "R18"));
      b += rowStep();
    }
  }
  return out;
}

// ------------------------------------------------------------------ Anniversaires : le jour J en grand, puis la liste
const MO = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
function bdayWhen(b: any) {
  if (b.days === 0) return "aujourd’hui";
  if (b.days === 1) return "demain";
  if (b.days < 7) return `dans ${b.days} j`;
  return `${b.day} ${MO[(b.month ?? 1) - 1] ?? ""}`;
}
function BirthdayW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const nx: any[] = d.next ?? [];
  if (f === "strip") {
    if (!nx.length) return [];
    const b = nx[0];
    const s = `${b.days === 0 ? `Anniversaire de ${b.name}` : `${b.name} · ${bdayWhen(b)}`}${b.age ? ` · ${b.age} ans` : ""}`;
    return [T(c, x, stripBase(y, h), s, "B24", { w })];
  }
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "b", "Anniversaires");
  if (!nx.length) return [...out, cardEmpty(c, x, y, w, h, top, "Aucun à venir")];
  const b0 = nx[0];
  if (!tall) {
    const when = bdayWhen(b0);
    const age = b0.age ? `${b0.age} ans` : "";
    if (narrow) return [...out, L(c, x, y + 50, w, b0.name, "B24"), L(c, x, y + 74, w, age ? `${when} · ${age}` : when, "R14")];
    const ww = Math.min(textW(when, "R18"), w / 2);
    out.push(L(c, x, y + 50, w - ww - 14, b0.name, "B24"), L(c, x + w - ww, y + 50, ww, when, "R18", true));
    const sub = `${age}${nx[1] ? `${age ? "   ·   " : ""}Puis ${nx[1].name}, ${bdayWhen(nx[1])}` : ""}`;
    out.push(L(c, x, y + 76, w, sub, "R14"));
    return out;
  }
  let b = top + rowStep();
  let i = 0;
  if (b0.days === 0) {
    out.push(L(c, x, top + 40, w, b0.name, "B24"), L(c, x, top + 68, w, b0.age ? `${b0.age} ans aujourd’hui` : "C’est aujourd’hui !", narrow ? "R14" : "R18"));
    b = top + 108;
    i = 1;
  }
  for (; i < nx.length; i++) {
    const o = nx[i];
    const when = bdayWhen(o);
    if (narrow) {
      if (b + 22 > y + h) break;
      out.push(L(c, x, b, w, o.name, "B18"), L(c, x, b + 22, w, `${when}${o.age ? ` · ${o.age} ans` : ""}`, "R14"));
      b += 50;
    } else {
      if (b > y + h) break;
      const nw = w - textW(when, "R18") - 14;
      const used = textW(o.name, "B18");
      // l'âge suit le prénom dans le même texte (jamais l'un sur l'autre, quelle que soit la police)
      if (o.age && used + 10 + textW(`${o.age} ans`, "R14") <= nw)
        out.push(T(c, x, b, <>{o.name}{S(c, `  ${o.age} ans`, "R14")}</>, "B18", { w: nw }));
      else out.push(L(c, x, b, nw, o.name, "B18"));
      out.push(R(c, x + w, b, when, "R18"));
      b += rowStep();
    }
  }
  return out;
}


// ------------------------------------------------------------------ Compte à rebours (comme drawCountdownW de l'objet)
function CountdownW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const title: string = d.title || "Compte à rebours";
  const date: string = d.date ?? "";
  const days: number | null = d.days ?? null;
  if (f === "strip") {
    if (days == null) return [];
    const s = days === 0 ? `${title} : aujourd’hui !` : days > 0 ? `${title}${days === 1 ? " demain" : ` dans ${days} jours`}` : `${title} : passé`;
    return [L(c, x, stripBase(y, h), w, s, "B24")];
  }
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "g", title, narrow ? "" : date);
  if (days == null) return [...out, cardEmpty(c, x, y, w, h, top, "Choisissez une date")];
  if (days <= 0) {
    out.push(L(c, x, tall ? top + 44 : y + 52, w, days === 0 ? "C’est aujourd’hui !" : "C’est passé", "B24"));
    if (tall && date) out.push(L(c, x, top + 74, w, date, "R18"));
    return out;
  }
  const big = h >= 200 && !narrow;
  const base = tall ? top + 16 + (big ? 92 : 58) : y + 72;
  const [fn, u] = shrink(String(days), tall ? (big ? "N92" : "N58") : "N42", days > 1 ? "jours" : "jour", "B24");
  out.push(T(c, x - 2, base, u ? <>{days}{S(c, ` ${u}`, tall ? "B24" : "B18")}</> : String(days), fn));
  if (tall && narrow && date && base + 30 <= y + h) out.push(L(c, x, base + 30, w, date, "R14"));
  if (tall && !narrow && days >= 7 && base + 36 <= y + h) {
    const wk = Math.floor(days / 7);
    const dd = days % 7;
    out.push(L(c, x, base + 36, w, `soit ${wk} semaine${wk > 1 ? "s" : ""}${dd ? ` et ${dd} jour${dd > 1 ? "s" : ""}` : ""}`, "R18"));
  }
  return out;
}

// ------------------------------------------------------------------ Mois (comme drawMonthW de l'objet)
const centerIn = (c: Ctx, cx: number, base: number, s: string, f: FontKey, x0: number, x1: number) => {
  const tw = textW(s, f);
  const tx = Math.min(Math.max(cx - tw / 2, x0), x1 - tw);
  return T(c, tx, base, s, f, { w: tw + 8 });
};
function MonthW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const today: number = d.today ?? 1;
  const first: number = d.first_weekday ?? 0;
  const n: number = d.days ?? 30;
  const marks = new Set<number>([...(d.marks ?? []), ...(d.birthdays ?? [])]);
  const LET = ["L", "M", "M", "J", "V", "S", "D"];
  if (f === "strip") return [L(c, x, stripBase(y, h), w, d.label ?? "", "B24")];
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const top = cardHead(c, out, x, y, w, h, "c", d.label ?? "");
  const cw = w / 7;
  const fd: FontKey = cw >= 40 ? "R18" : "R14";
  const dot = (cx: number, cy: number, r: number, fill: string) => (
    <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: fill }} />
  );
  const inv = { ink: c.paper, paper: c.ink };
  if (!tall) {
    const col = (first + today - 1) % 7;
    const base = y + 66;
    for (let i = 0; i < 7; i++) {
      const day = today - col + i;
      const cx = x + i * cw + cw / 2;
      out.push(centerIn(c, cx, y + 40, LET[i], "R14", x, x + w));
      if (day < 1 || day > n) continue;
      if (day === today) out.push(dot(cx, base - 7, 14, c.ink), centerIn(inv, cx, base, String(day), "B18", x, x + w));
      else {
        out.push(centerIn(c, cx, base, String(day), "B18", x, x + w));
        if (marks.has(day)) out.push(dot(cx, base + 6, 2, c.ink));
      }
    }
    return out;
  }
  const rows = Math.floor((first + n + 6) / 7);
  const lettersB = top + 22;
  const rh = Math.min(40, Math.floor((y + h - lettersB - 6) / rows));
  LET.forEach((l, i) => out.push(centerIn(c, x + i * cw + cw / 2, lettersB, l, "B14", x, x + w)));
  for (let day = 1; day <= n; day++) {
    const pos = first + day - 1;
    const cx = x + (pos % 7) * cw + cw / 2;
    const base = lettersB + (Math.floor(pos / 7) + 1) * rh;
    if (day === today) out.push(dot(cx, base - 7, Math.min(16, Math.floor(Math.min(rh, cw) / 2) - 1), c.ink), centerIn(inv, cx, base, String(day), fd, x, x + w));
    else {
      out.push(centerIn(c, cx, base, String(day), fd, x, x + w));
      if (marks.has(day)) out.push(dot(cx, base + 5, 2, c.ink));
    }
  }
  return out;
}

// ------------------------------------------------------------------ Ciel (comme drawSkyW de l'objet)
function SkyW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const sun = d.sun;
  const moon = d.moon;
  const len: string = d.day_length ?? "";
  const delta: number = d.delta ?? 0;
  if (f === "strip") return sun ? [L(c, x, stripBase(y, h), w, `Soleil ${sun.rise} - ${sun.set}${len ? ` · ${len}` : ""}`, "B24")] : [];
  const out: React.ReactNode[] = [];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const top = cardHead(c, out, x, y, w, h, "m", "Ciel", tall && !narrow ? (moon?.name ?? "") : "");
  if (!sun) return [...out, cardEmpty(c, x, y, w, h, top, "Choisissez une adresse")];
  if (!tall) {
    out.push(L(c, x, y + 50, w, narrow ? `${sun.rise} - ${sun.set}` : `Lever ${sun.rise}   Coucher ${sun.set}`, "B18"));
    if (len) out.push(L(c, x, y + 74, w, `Jour : ${len}`, "R14"));
    return out;
  }
  let base: number;
  if (w >= 450) {
    base = top + 70;
    out.push(L(c, x, top + 24, w / 2 - 10, "Lever", "R14"), big(c, x, base, sun.rise, "N42"), L(c, x + w / 2, top + 24, w / 2 - 10, "Coucher", "R14"), big(c, x + w / 2, base, sun.set, "N42"));
  } else if (narrow) {
    base = top + 22;
    out.push(L(c, x, base, w, "Lever", "R14"), L(c, x, base + 28, w, sun.rise, "B24"), L(c, x, base + 54, w, "Coucher", "R14"), L(c, x, base + 82, w, sun.set, "B24"));
    base += 82;
  } else {
    base = top + 34;
    const lw = textW("Coucher ", "R18") + 6;
    out.push(L(c, x, base, lw, "Lever", "R18"), L(c, x + lw, base, w - lw, sun.rise, "B24"), L(c, x, base + 34, lw, "Coucher", "R18"), L(c, x + lw, base + 34, w - lw, sun.set, "B24"));
    base += 34;
  }
  const b = base + 34;
  if (len && b <= y + h) out.push(L(c, x, b, w - 60, `Jour : ${len}${delta ? ` (${delta > 0 ? "+" : ""}${delta} min)` : ""}`, "R18"));
  if (moon) {
    const r = narrow ? 14 : 20;
    const cx = narrow ? x + r : x + w - r;
    const cy = narrow ? b + 14 + r : top + 10 + r;
    if (cy + r <= y + h)
      out.push(
        <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r }}>
          <Lucide name={moon.index === 4 ? "circle" : "moon"} size={2 * r} color={c.ink} />
        </View>,
      );
  }
  return out;
}

// Cases « liste » préparées par le serveur : pensée du jour, qualité de l'air, fériés et vacances, choses à faire
function ListW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  if (f === "strip") return [L(c, x, stripBase(y, h), w, d.strip ?? "", "B24")];
  const tall = h >= TALL_H;
  const narrow = w < 300;
  const out: React.ReactNode[] = [];
  const top = cardHead(c, out, x, y, w, h, d.g ?? "c", d.label ?? "", narrow ? "" : (d.right ?? ""));
  const rows: { l: string; r?: string; c?: number; s?: string }[] = d.rows ?? [];
  if (!d.para && !d.hero && !rows.length) return [...out, cardEmpty(c, x, y, w, h, top, d.empty ?? "Rien pour le moment")];
  if (d.para) {
    const font: FontKey = narrow ? "R14" : tall ? "B24" : "B18";
    const lh = narrow ? 22 : tall ? 36 : 27;
    const first = tall ? top + (narrow ? 30 : 38) : y + 50;
    const lines = Math.max(1, Math.floor((y + h - first) / lh) + 1);
    // un mot plus large que la case : coupé avec un trait d'union (comme sur l'objet)
    const para = String(d.para)
      .split(" ")
      .map((wd: string) => {
        let rest = wd;
        let outW = "";
        while (rest.length > 5 && textW(rest, font) > w) {
          let k = rest.length - 3;
          while (k > 2 && textW(`${rest.slice(0, k)}-`, font) > w) k--;
          outW += `${rest.slice(0, k)}- `;
          rest = rest.slice(k);
        }
        return outW + rest;
      })
      .join(" ");
    return [...out, T(c, x, first, para, font, { w, lines, lh })];
  }
  let b: number;
  if (d.hero) {
    if (!tall) return [...out, L(c, x, y + 50, w, d.hero, "B24"), ...(d.heroSub ? [L(c, x, y + 74, w, d.heroSub, "R14")] : [])];
    out.push(L(c, x, top + 40, w, d.hero, "B24"));
    b = top + 40;
    if (d.heroSub) { out.push(L(c, x, top + 68, w, d.heroSub, narrow ? "R14" : "R18")); b = top + 68; }
    b += rowStep() + 6;
  } else b = tall ? top + rowStep() + 4 : y + 50;
  const fr: FontKey = narrow || !tall ? "R14" : "R18";
  for (const r of rows) {
    if (b > y + h) break;
    let lx = x;
    if (r.c != null) {
      out.push(
        <View key={key()} style={{ position: "absolute", left: x, top: b - 15, width: 16, height: 16, borderWidth: 1, borderColor: c.ink, alignItems: "center", justifyContent: "center" }}>
          {r.c === 1 ? <Lucide name="check" size={14} color={c.ink} /> : null}
        </View>,
      );
      lx += 26;
    }
    const rt = r.r ?? "";
    const rw = rt ? Math.min(textW(rt, fr), (w - (lx - x)) / 2) : 0;
    const done = r.c === 1;
    out.push(T(c, lx, b, r.l, done ? "R14" : tall ? "B18" : "B14", { w: w - (lx - x) - (rw ? rw + 12 : 0) }));
    if (done) out.push(<View key={key()} style={{ position: "absolute", left: lx, top: b - 6, width: Math.min(textW(r.l, "R14"), w - (lx - x)), height: 1, backgroundColor: c.ink }} />);
    if (rw) out.push(L(c, x + w - rw, b, rw, rt, fr, true));
    if (r.s && tall) {
      // mails : l'objet sous l'expéditeur
      b += 24;
      if (b <= y + h) out.push(L(c, lx, b, w - (lx - x), r.s, "R14"));
      b += 4;
    } else if (r.s) {
      const used = textW(r.l, tall ? "B18" : "B14") + 12;
      const room = w - (lx - x) - (rw ? rw + 12 : 0);
      if (used < room - 40) out.push(L(c, lx + used, b, room - used, r.s, fr));
    }
    b += tall ? rowStep() : 24;
  }
  return out;
}

function TextW(c: Ctx, d: any, f: Fmt, x: number, y: number, w: number, h: number): React.ReactNode[] {
  const s = d.text ?? "";
  if (f === "strip") return [T(c, x, stripBase(y, h), s, "B24", { w })];
  const big = f === "large" || f === "tall";
  const font: FontKey = big ? "B24" : "B18";
  const lh = big ? 38 : 30;
  const cap = big ? 24 : 18;
  const lines = Math.max(1, Math.floor((h - 6) / lh));
  const need = Math.min(lines, Math.floor(textW(s, font) / (w - 30)) + 1);
  const t = tileOf(f, h);
  const vc = y + t.value - t.cap / 2;
  const top = Math.max(y, vc - (need * lh) / 2);
  return [T(c, x, top + cap + (lh - cap) / 2, s, font, { w, lines, lh })];
}

let FRAMES_OFF = false; // éditeur : ses propres cadres suffisent
// 10.0 · filets fins : un trait d'un pixel entre deux cases voisines (drawFilets de l'objet)
function Filets(c: Ctx, ws: ResolvedWidget[], footer: boolean, rowTop: (y: number) => number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const line = (left: number, top: number, width: number, height: number) => out.push(<View key={key()} style={{ position: "absolute", left, top, width, height, backgroundColor: c.ink }} />);
  for (const a of ws) {
    if (footer && a.y === 3) continue;
    for (const b of ws) {
      if (footer && b.y === 3) continue;
      if (b.x === a.x + a.w) {
        const y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h);
        if (y1 > y0) {
          const top = rowTop(y0) + (y0 > 0 ? VG : 0), bot = rowTop(y1) - (y1 < 4 ? VG : 0);
          line(cellX(b.x) - GAP / 2, top, 1, bot - top);
        }
      }
      if (b.y === a.y + a.h) {
        const x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w);
        if (x1 > x0) line(cellX(x0), rowTop(b.y), cellX(x1) - GAP - cellX(x0), 1);
      }
    }
  }
  return out;
}
function Widget(c: Ctx, wd: ResolvedWidget, footer: boolean, rowTop: (y: number) => number, rowsH: (y: number, h: number) => number): React.ReactNode[] {
  TILE_W = cellW(wd.w);
  const st = (wd as any).style ?? (wd.type === "transit" || wd.type === "next" ? (wd as any).settings?.style : null);
  CASE_STYLE = st === "compact" ? 1 : st === "detail" ? 2 : 0;
  try {
    const out = WidgetIn(c, wd, footer, rowTop, rowsH);
    if (!CARDS_FRAME || FRAMES_OFF) return out;
    // le cadre de la case (comme drawWidgetIn de l'objet) : 2 px, coins arrondis, 12 px d'air entre deux cadres
    let y = rowTop(wd.y), h = rowsH(wd.y, wd.h);
    if (wd.y > 0) { y += VG; h -= VG; }
    if (wd.y + wd.h < 4) h -= VG;
    const x = cellX(wd.x), w = cellW(wd.w);
    const box = { position: "absolute" as const, left: x - FRAME_X, top: y - FRAME_Y, width: w + 2 * FRAME_X, height: h + 2 * FRAME_Y, borderRadius: FRAME_R };
    return [
      ...(CARDS_SHADOW ? [<View key={key()} style={{ ...box, left: box.left + 5, top: box.top + 5, backgroundColor: c.ink }} />, <View key={key()} style={{ ...box, backgroundColor: c.paper }} />] : []),
      <View key={key()} style={{ ...box, borderWidth: CARDS_DASH ? 2 : 2, borderStyle: CARDS_DASH ? "dashed" : "solid", borderColor: c.ink }} />,
      ...out,
    ];
  } finally {
    TILE_W = 0;
    CASE_STYLE = 0;
  }
}
function WidgetIn(c: Ctx, wd: ResolvedWidget, footer: boolean, rowTop: (y: number) => number, rowsH: (y: number, h: number) => number): React.ReactNode[] {
  const x = cellX(wd.x);
  let y = rowTop(wd.y);
  const w = cellW(wd.w);
  let h = rowsH(wd.y, wd.h);
  if (wd.y > 0) { y += VG; h -= VG; }
  if (wd.y + wd.h < 4) h -= VG;
  const f = fmtOf(wd.y, wd.w, wd.h, footer);
  const right = wd.x > 0 && wd.x + wd.w === COLS && wd.w <= 2; // case collée au bord droit : contenu aligné à droite
  // case tout juste ajoutée dans l'éditeur : pas encore de données (l'éditeur dessine son icône par-dessus)
  if ((wd as any).pending) return [];
  const d = wd.data ?? {};
  switch (wd.type) {
    case "transit": return TransitW(c, d.entries ?? [], f, x, y, w, h);
    case "next": return NextW(c, d, f, x, y, w, h);
    case "clock": return ClockW(c, d, f, x, y, w, h, right);
    case "weather": return WeatherW(c, d, f, x, y, w, h, right);
    case "alerts": return AlertsW(c, d, f, x, y, w, h);
    case "velib": return VelibW(c, d.station, f, x, y, w, h);
    case "text": return TextW(c, d, f, x, y, w, h);
    case "agenda": return AgendaW(c, d, f, x, y, w, h);
    case "birthday": return BirthdayW(c, d, f, x, y, w, h);
    case "countdown": return CountdownW(c, d, f, x, y, w, h);
    case "month": return MonthW(c, d, f, x, y, w, h);
    case "sky": return SkyW(c, d, f, x, y, w, h);
    case "quote":
    case "air":
    case "holiday":
    case "todo":
    case "mail":
    case "messages":
    case "chores": return ListW(c, d, f, x, y, w, h);
    case "station":
      return [Badge(c, x, y + 20, f === "strip" ? 14 : 20, d.line?.code ?? "?", mode(d)), T(c, x + 52, y + 29, d.station ?? "", "B24", { w: w - 52 }), ...(f !== "strip" ? [dir(c, x, y + 70, w, d, "R18")] : [])];
    default: {
      const s = wd.type === "leave" ? leaveText(d.minutes) : `Puis ${(d.times ?? []).join("  ·  ")}`;
      return [T(c, right ? x + w : x, f === "strip" ? stripBase(y, h) : y + 30, s, "B24", { w, align: right ? "right" : "left" })];
    }
  }
}

// 10.0 · la barre d'info (comme drawAlertBand / drawEventBar de l'objet) : l'info du moment choisie par priorité —
// perturbation grave en bandeau noir, sinon le prochain rendez-vous dans l'heure en bandeau cerclé ; deux infos :
// repère « • 1/2 » à droite (elles alternent toutes les 5 min). Sans barre d'info (ancien serveur) : alert_banner.
export type BarItem = (Alert | InfoBarItem) & { _i?: number; _n?: number };
function BarMarker(c: Ctx, a: BarItem, color: string) {
  if (!a._n || a._n < 2) return null;
  return (
    <View key={key()} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={[fontStyle("B14", color), { lineHeight: undefined }]}>{`${(a._i ?? 0) + 1}/${a._n}`}</Text>
    </View>
  );
}
function EventBar(c: Ctx, y: number, a: Extract<InfoBarItem, { kind: "event" }> & { _i?: number; _n?: number }) {
  const late = a.leave_ts != null && Date.now() / 1000 >= a.leave_ts;
  const leave = a.leave ? (late ? "partez maintenant" : `partir à ${a.leave}`) : "";
  const s = [a.time, a.title, leave].filter(Boolean).join("  ·  ");
  return (
    <View key={key()} style={{ position: "absolute", left: PX, top: y - 20, width: SCREEN_W - 2 * PX, height: 32, borderWidth: 2, borderColor: c.ink, borderRadius: 8, backgroundColor: c.paper, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12 }}>
      <Lucide name="calendar" size={18} color={c.ink} />
      <Text numberOfLines={1} ellipsizeMode="clip" style={[fontStyle("B14", c.ink), { flex: 1, lineHeight: undefined }]}>
        {s}
      </Text>
      {BarMarker(c, a, c.ink)}
    </View>
  );
}
// Perturbation : le trait du pied de page devient un bandeau noir pleine largeur, texte blanc (texte court du serveur,
// sur deux lignes quand il y a la place, comme drawAlertBand de l'objet)
function AlertBand(c: Ctx, y: number, a: BarItem, canGrow: boolean) {
  if (a.kind === "event") return EventBar(c, y, a);
  const works = a.kind === "travaux" || (a.kind === "alert" && a.cause === "travaux");
  const head = works ? "Travaux · " : "";
  let s = `${head}${a.short || a.text}`;
  const tw = SCREEN_W - 2 * PX - 58 - ((a._n ?? 0) > 1 ? 50 : 0);
  const two = canGrow && textW(s, "B14") > tw;
  let f1: FontKey = "B14";
  if (!two && textW(s, "B14") > tw) {
    const t = a.tiny || a.short || a.text;
    const cands: [string, FontKey][] = [[s, "R14"], [head + t, "B14"], [head + t, "R14"], [t, "B14"], [t, "R14"]];
    [s, f1] = cands.find(([x, f]) => textW(x, f) <= tw) ?? [t, "R14"];
  }
  const top = two ? y - 30 : y - 20;
  return (
    <View key={key()} style={{ position: "absolute", left: PX, top, width: SCREEN_W - 2 * PX, height: two ? 44 : 32, backgroundColor: c.ink, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 }}>
      <Lucide name="triangle-alert" size={20} color={c.paper} />
      <Text numberOfLines={two ? 2 : 1} ellipsizeMode="clip" style={[fontStyle(f1, c.paper), { flex: 1, lineHeight: two ? 18 : undefined }]}>
        {s}
      </Text>
      {BarMarker(c, a, c.paper)}
    </View>
  );
}
// Message du téléphone : posé au milieu du trait, en gras, sans cadre
function MessageOnRule(c: Ctx, y: number, msg: string) {
  return (
    <View key={key()} style={{ position: "absolute", left: 0, width: SCREEN_W, top: y - 14, height: 28, alignItems: "center" }}>
      <Text numberOfLines={1} style={[fontStyle("B18", c.ink), { maxWidth: SCREEN_W - 2 * PX - 120, backgroundColor: c.paper, paddingHorizontal: 16 }]}>
        {msg}
      </Text>
    </View>
  );
}

// Bas des styles Tableau, Londres et Gare : la perturbation en bandeau noir tout en bas, le message sur un trait
// juste au-dessus (drawBands de l'objet). Renvoie la hauteur réservée.
type Bands = { banner?: BarItem | null; message?: string | null };
const bandsReserve = (b: Bands) => (b.banner ? 44 : 0) + (b.message ? 38 : 0);
function BandsNodes(c: Ctx, b: Bands): React.ReactNode[] {
  const bottom = SCREEN_H - 14;
  const out: React.ReactNode[] = [];
  if (b.banner) out.push(AlertBand(c, bottom - 12, b.banner, false));
  if (b.message) {
    const ry = b.banner ? bottom - 52 : bottom - 16;
    out.push(Rule(c, ry), MessageOnRule(c, ry, b.message));
  }
  return out;
}

// ------------------------------------------------------------------ styles de l'écran Transport (comme drawBoard / drawLondon de l'objet)
export type BoardStyle = "epure" | "tableau" | "londres" | "gare" | "quai" | "magazine";
const box = (c: Ctx, x: number, y: number, w: number, h: number) => (
  <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, backgroundColor: c.ink }} />
);
function boardData(widgets: ResolvedWidget[]) {
  const es: Partial<TransitEntry>[] = widgets.find((w) => w.type === "transit")?.data?.entries ?? [];
  const clk: string = widgets.find((w) => w.type === "clock")?.data?.time ?? "";
  const clockData = widgets.find((w) => w.type === "clock")?.data;
  const t = widgets.find((w) => w.type === "weather")?.data?.weather?.temperature;
  return { es, clk, tmp: t != null ? `${Math.round(t)}°` : "", date: (clockData?.date as string) ?? "", dateLong: (clockData?.date_long as string) ?? "" };
}
const destOf = (e: Partial<TransitEntry>) => e.direction ?? e.station ?? "";
const subOf = (e: Partial<TransitEntry>, good: boolean) => `${e.station ?? ""}${good && e.leave != null ? `  ·  ${leaveTextE(e)}` : ""}`;
const thenOf = (e: Partial<TransitEntry>, n: number) => ((e.following ?? []).length ? `Puis ${(e.following ?? []).slice(0, n).join("  ·  ")}` : "");
const hline = (c: Ctx, x: number, y: number, w: number, h = 1) => <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, backgroundColor: c.ink }} />;
// ------------------------------------------------------------------ 10.0 · thèmes (comme drawQuai, drawMagazine)
// Quai : bandeau noir (l'heure, le jour, la météo), puis une rangée par ligne : pastille, DESTINATION, la minute, la suivante
function Quai(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
  const { es, clk, tmp, date } = boardData(widgets);
  const W = SCREEN_W, BAND = 96;
  const inv: Ctx = { ink: c.paper, paper: c.ink };
  const n = Math.min(es.length, 4);
  const reserve = bandsReserve(bands);
  const day = date.replace(/\./g, "").toUpperCase() + (tmp ? ` · ${tmp}` : "");
  const out: React.ReactNode[] = [
    ...BandsNodes(c, bands),
    box(c, 0, 0, W, BAND),
    T(inv, PX, 72, clk, "N42", { w: 300 }),
    T(inv, W - PX, 62, day, "B24", { w: 420, align: "right" }),
  ];
  if (!n) return [...out, T(c, PX, BAND + 70, "Aucun transport choisi", "R18", { w: 600 })];
  const avail = SCREEN_H - BAND - 10 - (reserve ? reserve - 6 : 0);
  // V13 : les rangées se partagent toute la hauteur ; grandes, les minutes plus grandes et la station sous le terminus
  const rh = Math.floor(avail / n);
  const tall = rh >= 150, huge = rh >= 300;
  es.slice(0, n).forEach((e, i) => {
    const good = ok(e);
    const y = BAND + i * rh, cy = y + Math.floor(rh / 2) - (tall ? 12 : 0);
    const code = e.line?.code ?? "?";
    const br = tall ? 24 : 20;
    out.push(Badge(c, PX, cy, br, code, mode(e)));
    const bw = badgeW(br, code, mode(e)) + 18;
    const NEXT_W = 96, MIN_W = tall ? (huge ? 220 : 160) : 120;
    out.push(T(c, PX + bw, cy + 9, destOf(e).toUpperCase(), "B24", { w: W - 2 * PX - bw - NEXT_W - MIN_W }));
    out.push(T(c, W - PX - NEXT_W, cy + (huge ? 46 : tall ? 29 : 21), good ? minNum(e) : "-", huge ? "N92" : tall ? "N58" : "N42", { w: 260, align: "right" }));
    const nxt = good && (e.following ?? []).length ? (e.following ?? [])[0] : "";
    if (nxt) out.push(T(c, W - PX, cy + 9, nxt, "B18", { w: NEXT_W - 16, align: "right" }));
    if (tall) {
      const st = e.station ?? "";
      const then = thenOf(e, 2);
      const sub = st + (st && then ? "  ·  " : "") + then;
      if (sub) out.push(T(c, PX + bw, cy + 46, sub, "R18", { w: W - 2 * PX - bw - NEXT_W - MIN_W }));
    }
    if (i < n - 1 || !tall) out.push(box(c, PX, y + rh - 2, W - 2 * PX, 3));
  });
  return out;
}

// Magazine : la date et la météo sur un filet, « 8 h 42 » en grand, puis une phrase par ligne (la minute en gras), en serif
// (capitales des polices Times de l'objet : timR18 ≈ 16 px, timR24 ≈ 22 px, timB24 deux fois plus grand ≈ 44 px)
const lineArticle = (e: Partial<TransitEntry>) => {
  const code = e.line?.code ?? "?", m = mode(e);
  return m === "metro" ? `La ${code}` : m === "rer" ? `Le RER ${code}` : m === "train" ? `Le train ${code}` : m === "tram" ? `Le ${code}` : `Le bus ${code}`;
};
const serif = (cap: number, bold: boolean, ink: string) => ({ fontFamily: "serif", fontWeight: bold ? ("700" as const) : ("400" as const), fontSize: cap / 0.66, color: ink, includeFontPadding: false });
// V10 · Magazine (version B, comme drawMagazine de l'objet) : « Départs » et l'heure en grand, la station et la date en
// italique, une ligne par transport (pastille, terminus, pointillés, minutes ; les suivants en italique), et en bas une
// phrase et le prochain rendez-vous. Une perturbation garde son bandeau noir.
const hFr = (t: string) => {
  const i = t.indexOf(":");
  return i > 0 ? `${t.slice(0, i)} h ${t.slice(i + 1)}` : t;
};
function Magazine(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
  const { es, clk, tmp, dateLong } = boardData(widgets);
  const W = SCREEN_W, H = SCREEN_H;
  const sText = (x: number, y: number, cap: number, bold: boolean, s: React.ReactNode, opts: { w?: number; align?: "left" | "right"; italic?: boolean } = {}) => {
    const st = serif(cap, bold, c.ink);
    const w = opts.w ?? W;
    return (
      <Text key={key()} numberOfLines={1} style={[st, opts.italic ? { fontStyle: "italic" as const } : null, { position: "absolute", left: opts.align === "right" ? x - w : x, top: y - st.fontSize * 0.89, width: w, lineHeight: st.fontSize * 1.2, textAlign: opts.align ?? "left" }]}>
        {s}
      </Text>
    );
  };
  const event = bands.banner && (bands.banner as any).kind === "event" ? (bands.banner as any) : null;
  const alert = bands.banner && !event ? bands.banner : null;
  const reserve = alert ? bandsReserve({ banner: alert }) : 0;
  const sub = [es[0]?.station, dateLong, tmp].filter(Boolean).join(" · ");
  const out: React.ReactNode[] = [
    ...(alert ? BandsNodes(c, { banner: alert }) : []),
    sText(PX, PY + 42, 28, true, "Départs", { w: 400 }),
    clk ? sText(W - PX, PY + 42, 28, true, hFr(clk), { w: 300, align: "right" }) : null,
    sText(PX, PY + 72, 10, false, sub, { w: W - 2 * PX, italic: true }),
    hline(c, PX, PY + 84, W - 2 * PX, 3),
  ];
  const footTop = alert ? H - reserve - 6 : H - 62;
  let top = PY + 98;
  if (!es.length) out.push(sText(PX, top + 40, 17, true, "Aucun transport choisi.", { w: 600 }));
  const n = Math.min(es.length, 3);
  const rowH = n ? Math.min(100, Math.floor((footTop - top) / n)) : 0;
  for (const e of es.slice(0, 3)) {
    const more = (e.following ?? []).length > 0 && rowH >= 70;
    const base = top + (more ? 36 : Math.floor(rowH / 2) + 12);
    const code = e.line?.code ?? "?";
    out.push(Badge(c, PX, base - 10, 17, code, mode(e)));
    const dx = PX + badgeW(17, code, mode(e)) + 14;
    const mn = ok(e) ? `${minNum(e)}${minUnit(e) ? " min" : ""}` : "—";
    const mw = Math.round(textW(mn, "B24") * 1.5);
    out.push(sText(W - PX, base + 6, 28, true, mn, { w: 260, align: "right" }));
    const destW = W - PX - mw - 48 - dx;
    out.push(sText(dx, base, 17, true, destOf(e), { w: destW }));
    const dEnd = dx + Math.min(destW, Math.round(textW(destOf(e), "B24") * 0.85)) + 12;
    out.push(
      <View key={key()} style={{ position: "absolute", left: dEnd, top: base - 2, width: Math.max(0, W - PX - mw - 14 - dEnd), height: 2, borderBottomWidth: 2, borderColor: c.ink, borderStyle: "dotted" }} />,
    );
    if (more) out.push(sText(dx, base + 28, 10, false, `puis ${(e.following ?? []).slice(0, 3).map(hFr).join(" · ")}`, { w: 500, italic: true }));
    top += rowH;
  }
  if (alert) return out;
  out.push(hline(c, PX, H - 62, W - 2 * PX));
  const right = event ? `${event.title ?? ""}${event.time ? ` ${hFr(event.time)}` : ""}` : "";
  if (right) out.push(sText(W - PX, H - 30, 10, true, right, { w: 320, align: "right" }));
  let left = bands.message ?? "";
  const e0 = es[0];
  if (!left && e0 && ok(e0) && e0.leave != null) {
    const art = lineArticle(e0);
    left = `${e0.leave <= 0 ? "Partez maintenant pour " : `Partez dans ${e0.leave} min pour `}${art[0].toLowerCase()}${art.slice(1)}.`;
  }
  if (left) out.push(sText(PX, H - 30, 10, false, `« ${left} »`, { w: right ? 420 : W - 2 * PX, italic: true }));
  return out;
}

// Tableau des départs : 1 à 4 transports (1 : tout l'écran ; 2 : deux grandes rangées ; 3-4 : une rangée par ligne)
function Board(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
  const { es, clk, tmp } = boardData(widgets);
  const W = SCREEN_W;
  const n = Math.min(es.length, 4);
  const reserve = bandsReserve(bands);
  const out: React.ReactNode[] = [
    ...BandsNodes(c, bands),
    T(c, PX, PY + 22, "Prochains départs", "B18", { w: 400 }),
    T(c, W - PX, PY + 22, `${clk}${tmp ? `   ${tmp}` : ""}`, "B18", { w: 300, align: "right" }),
    box(c, PX, PY + 36, W - 2 * PX, 3),
  ];
  if (!n) return [...out, T(c, PX, PY + 110, "Aucun transport choisi", "R18", { w: 600 })];
  const top = PY + 39;
  const avail = SCREEN_H - PY - top - (reserve ? reserve - 16 : 0);
  if (n === 1) {
    const e = es[0];
    const good = ok(e);
    const code = e.line?.code ?? "?";
    out.push(Badge(c, PX, top + 50, 26, code, mode(e)));
    const bw = badgeW(26, code, mode(e)) + 18;
    out.push(T(c, PX + bw, top + 60, destOf(e), "B24", { w: W - 2 * PX - bw }));
    out.push(T(c, PX, top + 104, subOf(e, good), "R18", { w: W - 2 * PX }));
    out.push(hline(c, PX, top + 124, W - 2 * PX));
    out.push(T(c, PX, top + 262, good ? (minUnit(e) ? <>{e.minutes}{S(c, " min", "B24")}</> : minNum(e)) : "-", "N92", { w: 400 }));
    if (good && e.time) {
      out.push(T(c, W - PX, top + 196, "Départ", "R18", { w: 200, align: "right" }));
      out.push(T(c, W - PX, top + 262, e.time, "N58", { w: 260, align: "right" }));
    }
    const then = thenOf(e, 3);
    if (then && top + 336 <= SCREEN_H - 14 - reserve) out.push(T(c, PX, top + 330, then, "R24", { w: W - 2 * PX }));
    return out;
  }
  if (n === 2) {
    const rh = Math.floor(avail / 2);
    // V13 : le bloc de chaque rangée centré dans sa hauteur (comme l'objet)
    const off = rh > 150 ? Math.floor((rh - 120) / 2) - 22 : 0;
    es.slice(0, 2).forEach((e, i) => {
      const y = top + i * rh + off;
      const good = ok(e);
      const RIGHT = 230;
      const code = e.line?.code ?? "?";
      out.push(Badge(c, PX, y + 44, 22, code, mode(e)));
      const bw = badgeW(22, code, mode(e)) + 16;
      out.push(T(c, PX + bw, y + 53, destOf(e), "B24", { w: W - 2 * PX - bw - RIGHT }));
      out.push(T(c, PX, y + 92, subOf(e, good), "R18", { w: W - 2 * PX - RIGHT }));
      const then = thenOf(e, 3);
      if (then) out.push(T(c, PX, y + 132, then, "R18", { w: W - 2 * PX - RIGHT }));
      out.push(T(c, W - PX, y + 100, good ? (minUnit(e) ? <>{e.minutes}{S(c, " min", "B24")}</> : minNum(e)) : "-", "N58", { w: RIGHT, align: "right" }));
      if (good && e.time) out.push(T(c, W - PX, y + 136, `à ${e.time}`, "R18", { w: RIGHT, align: "right" }));
      if (i === 0) out.push(hline(c, PX, top + rh - 1, W - 2 * PX));
    });
    return out;
  }
  const rh = Math.floor(avail / n);
  es.slice(0, n).forEach((e, i) => {
    const y = top + i * rh;
    const cy = y + rh / 2;
    const good = ok(e);
    const code = e.line?.code ?? "?";
    out.push(Badge(c, PX, cy - 14, 20, code, mode(e)));
    const bw = badgeW(20, code, mode(e)) + 16;
    const tw = W - 2 * PX - bw - 92 - 150;
    out.push(T(c, PX + bw, cy - 4, destOf(e), "B24", { w: tw }));
    out.push(T(c, PX + bw, cy + 24, subOf(e, good), "R14", { w: tw }));
    const unitW = minUnit(e) ? textW("min", "B18") + 6 : 0;
    out.push(T(c, W - PX - 92 - unitW - 6, cy + 18, minNum(e), "N42", { w: 150, align: "right" }));
    if (minUnit(e)) out.push(T(c, W - PX - 92 - 6, cy + 18, "min", "B18", { w: 60, align: "right" }));
    if (good && e.time) out.push(T(c, W - PX, cy + 18, e.time, "R18", { w: 90, align: "right" }));
    if (i < n - 1) out.push(hline(c, PX, y + rh - 1, W - 2 * PX));
  });
  return out;
}
// Matrice de points (métro de Londres) : chasse fixe, 1 à 4 transports, l'heure au centre en bas ; fond noir ou blanc
function London(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
  const { es, clk } = boardData(widgets);
  const n = Math.min(es.length, 4);
  const reserve = bandsReserve(bands);
  const top = (n <= 2 ? 130 : n === 3 ? 98 : 84) - Math.floor(reserve / 3);
  const lh = n >= 4 ? (reserve > 50 ? 54 : 62) : 64;
  const out: React.ReactNode[] = [<View key={key()} style={{ position: "absolute", left: 0, top: 0, width: SCREEN_W, height: SCREEN_H, backgroundColor: c.paper }} />, ...BandsNodes(c, bands)];
  if (!n) out.push(T(c, PX, top, "Aucun transport choisi", "B24", { w: 700, mono: true }));
  es.slice(0, n).forEach((e, i) => {
    const y = top + i * lh;
    const m = mode(e);
    const tag = m === "rer" ? `RER ${e.line?.code}` : m === "train" ? `Train ${e.line?.code}` : m === "bus" ? `Bus ${e.line?.code}` : m === "tram" ? `${e.line?.code}` : `M${e.line?.code}`;
    const right = ok(e) ? (e.minutes === 0 ? "À quai" : minWithUnit(e)) : "--";
    out.push(T(c, PX, y, `${tag}  ${destOf(e)}`, "B24", { w: SCREEN_W - 2 * PX - 170, mono: true }));
    out.push(T(c, SCREEN_W - PX, y, right, "B24", { w: 160, align: "right", mono: true }));
  });
  if (clk) out.push(T(c, SCREEN_W / 2, SCREEN_H - 70 - reserve, clk, "N42", { w: 400, align: "center", mono: true }));
  return out;
}
// Grande gare : trains au départ (heure, train, destination, voie, état)
export type GareView = { name: string; rows: { time: string; type: string; number: string; dest: string; platform: string; hint?: string; delay: number; cancelled: boolean }[]; demo?: boolean; board?: "departs" | "arrivees" } | null;
function Gare(c: Ctx, widgets: ResolvedWidget[], g: GareView | undefined, bands: Bands = {}) {
  const W = SCREEN_W;
  const inv: Ctx = { ink: c.paper, paper: c.ink };
  const { clk } = boardData(widgets);
  // V11 (D17) : l'onglet choisi dans l'appli — les départs, ou les arrivées (la gare d'origine à la place de la destination)
  const arr = g?.board === "arrivees";
  const head = arr ? "Arrivées" : "Départs";
  const out: React.ReactNode[] = [hline(c, 0, 0, W, 66), T(inv, PX, 44, head, "B24", { w: 200 })];
  const hx = PX + textW(head, "B24") + 16;
  const CLK_R = W - PX - 56;
  out.push(L(inv, hx, 43, CLK_R - hx - 90, `${g?.name ?? "Choisissez une gare"}${g?.demo ? " · démo" : ""}`, "R18"));
  if (clk) out.push(T(inv, CLK_R, 44, clk, "B24", { w: 100, align: "right" }));
  const rows = g?.rows ?? [];
  // V12 (B4, maquette page 5) : plus de bande d'alerte sur l'écran Gare (elle ne servait à rien, et coupée) ; 6 trains au
  // lieu de 7, des rangées plus hautes : le nom du train tient en entier sur sa ligne et son numéro passe dessous
  const msgOnly: Bands = { message: bands.message }; // le message choisi reste, l'alerte part
  const reserve = bandsReserve(msgOnly);
  out.push(...BandsNodes(c, msgOnly));
  if (!rows.length) return [...out, T(c, PX, 160, g ? (arr ? "Aucune arrivée pour le moment" : "Aucun départ pour le moment") : "Choisissez une gare dans l’appli (Transport › Style)", "R18", { w: W - 2 * PX })];
  // V13 (09/12, Malo) : les colonnes se calent sur ce qu'elles contiennent et sur la taille du texte choisie (Aspect de
  // l'écran › Taille du texte) — avant, des places fixes faisaient chevaucher le nom du train et son numéro, et le hall
  // touchait l'état, dès que le petit texte était agrandi. Les rangées se partagent toute la hauteur de l'écran.
  const shown = rows.slice(0, 6);
  const stOf = (r: (typeof rows)[number]) => (r.cancelled ? "Supprimé" : r.delay > 0 ? `+${r.delay} min` : "À l’heure");
  const stW = Math.max(textW("À l’heure", "R14"), ...shown.map((r) => (r.cancelled || r.delay > 0 ? textW(stOf(r), "B14") + 14 : textW(stOf(r), "R14"))));
  const voieOf = (r: (typeof rows)[number]) => (r.platform ? { t: r.platform, f: "B18" as FontKey } : r.hint === "—" ? null : { t: r.hint || "?", f: (r.hint ? "R14" : "R18") as FontKey });
  const voieW = Math.max(textW("Voie", "R14"), 40, ...shown.map((r) => {
    const v = voieOf(r);
    return v ? textW(v.t, v.f) + 16 : 40;
  }));
  const X_TRAIN = PX + Math.round(textW("00:00", "B24")) + 14;
  const trainW = Math.min(170, Math.max(textW("Train", "R14"), ...shown.map((r) => Math.max(textW(r.type, "B14"), textW(r.number, "R14")))));
  const X_DEST = X_TRAIN + Math.round(trainW) + 16;
  const X_VOIE = Math.round(W - PX - stW - 18 - voieW);
  const area = SCREEN_H - 12 - reserve - 104;
  const cs = capOf("B14");
  const gap = Math.max(5, Math.round(cs * 0.45));
  // une rangée doit tenir les deux lignes du train : avec le plus grand texte, 5 trains au lieu de 6
  const minRow = Math.max(52, 2 * cs + gap + 14);
  const nRows = Math.max(1, Math.min(shown.length, Math.floor(area / minRow)));
  const H_ROW = Math.min(96, area / nRows); // toute la hauteur (au plus 96 px quand il y a peu de trains)
  out.push(T(c, PX, 92, "Heure", "R14", { w: X_TRAIN - PX }), T(c, X_TRAIN, 92, "Train", "R14", { w: trainW }), T(c, X_DEST, 92, arr ? "Provenance" : "Destination", "R14", { w: X_VOIE - X_DEST }), T(c, X_VOIE, 92, "Voie", "R14", { w: voieW }), T(c, W - PX, 92, "État", "R14", { w: stW, align: "right" }));
  shown.slice(0, nRows).forEach((r, i) => {
    const y = 104 + i * H_ROW;
    const mid = y + H_ROW / 2;
    const base = Math.round(mid + capOf("B24") / 2);
    out.push(T(c, PX, base, r.time, "B24", { w: X_TRAIN - PX }));
    // le train sur deux lignes, centrées dans la rangée : son nom, puis son numéro
    const b1 = Math.round(mid - (2 * cs + gap) / 2 + cs);
    out.push(L(c, X_TRAIN, b1, trainW, r.type, "B14"), L(c, X_TRAIN, b1 + cs + gap, trainW, r.number, "R14"));
    out.push(L(c, X_DEST, base, X_VOIE - X_DEST - 14, r.dest, "B24"));
    // V11 (C05) : la voie pas encore affichée → « ? » en pointillés ; V13 : avant la voie, le hall (« Hall 1 ») ; les
    // RER et Transilien, qui n'ont jamais de voie dans la source : un simple « — »
    const v = voieOf(r);
    const bh = Math.max(32, capOf("B18") + 14);
    if (!v) out.push(T(c, X_VOIE + 20, Math.round(mid + capOf("R18") / 2), "—", "R18", { w: 40, align: "center" }));
    else {
      const vw = Math.max(40, textW(v.t, v.f) + 16);
      out.push(<View key={key()} style={{ position: "absolute", left: X_VOIE, top: mid - bh / 2, width: vw, height: bh, borderRadius: 5, borderWidth: 1, borderColor: c.ink, borderStyle: r.platform ? "solid" : "dashed" }} />);
      out.push(T(c, X_VOIE + vw / 2, Math.round(mid + capOf(v.f) / 2), v.t, v.f, { w: vw, align: "center" }));
    }
    const st = stOf(r);
    if (r.cancelled || r.delay > 0) {
      const sw = textW(st, "B14") + 14;
      const ph = cs + 12;
      out.push(<View key={key()} style={{ position: "absolute", left: W - PX - sw, top: mid - ph / 2, width: sw, height: ph, borderRadius: ph / 2, backgroundColor: c.ink }} />);
      out.push(T(inv, W - PX - 7, Math.round(mid + cs / 2), st, "B14", { w: sw, align: "right" }));
    } else out.push(T(c, W - PX, Math.round(mid + cs / 2), st, "R14", { w: stW + 10, align: "right" }));
    if (i < nRows - 1) out.push(hline(c, PX, Math.round(y + H_ROW), W - 2 * PX));
  });
  return out;
}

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
  FRAMES_OFF = true; // pas de cadre autour d'un aperçu seul
  const nodes = Widget(c, one, false, rowTop, rowsH);
  FRAMES_OFF = saved;
  return (
    <View style={{ width, height: bh * k, overflow: "hidden" }}>
      <View style={{ position: "absolute", left: (width - bw) / 2, top: (bh * k - bh) / 2, width: bw, height: bh, overflow: "hidden", backgroundColor: c.paper, transform: [{ scale: k }] }}>
        <View style={{ position: "absolute", left: -(PX - pad), top: -(PY - pad), width: SCREEN_W, height: SCREEN_H }}>{nodes}</View>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ 10.0 · « En route » (comme drawTrip de l'objet)
export type TripView = {
  phase: "before" | "ride" | "arrived";
  arr: string;
  to: string;
  line?: { code: string; mode: TransitMode } | null;
  board?: string;
  alight?: string | null;
  car?: string | null;
  mins: number;
  progress: number;
  steps: { t: string; label: string }[];
};
function Trip(c: Ctx, tp: TripView, bands: Bands = {}) {
  const W = SCREEN_W;
  const reserve = bandsReserve(bands);
  let head = tp.phase === "before" ? "PARTEZ" : tp.phase === "arrived" ? "ARRIVÉ" : "EN ROUTE";
  if (tp.phase === "arrived") head += tp.to ? ` · ${tp.to}` : "";
  else if (tp.arr) head += ` · arrivée ${tp.arr}`;
  const out: React.ReactNode[] = [...BandsNodes(c, bands), T(c, PX, PY + 26, head, "B18", { w: W - 2 * PX })];
  const y = PY + 118;
  const num = String(tp.mins);
  const right = W - PX - textW(num, "N58") - 10 - textW("min", "B24");
  if (tp.phase !== "arrived") out.push(T(c, right, y + 20, <>{num}{S(c, " min", "B24")}</>, "N58", { w: W - right }));
  let x = PX;
  if (tp.line) {
    out.push(Badge(c, PX, y, 22, tp.line.code, tp.line.mode));
    x += badgeW(22, tp.line.code, tp.line.mode) + 14;
  }
  const room = right - 20 - x;
  if (tp.board) {
    const bw = Math.min(room, textW(tp.board, "B24"));
    out.push(T(c, x, y + 9, tp.board, "B24", { w: room }));
    if (tp.alight && x + bw + 60 < x + room) {
      out.push(box(c, x + bw + 12, y + 9 - 10, 18, 3), <View key={key()} style={{ position: "absolute", left: x + bw + 26, top: y + 9 - 16, width: 0, height: 0, borderTopWidth: 7, borderBottomWidth: 7, borderLeftWidth: 8, borderTopColor: "transparent", borderBottomColor: "transparent", borderLeftColor: c.ink }} />);
      out.push(T(c, x + bw + 44, y + 9, tp.alight, "R24", { w: room - bw - 44 }));
    }
  } else if (tp.alight) out.push(T(c, x, y + 9, `jusqu'à ${tp.alight}`, "B24", { w: room }));
  const by = y + 70, bh = 12;
  out.push(<View key={key()} style={{ position: "absolute", left: PX, top: by, width: W - 2 * PX, height: bh, borderRadius: bh / 2, borderWidth: 1, borderColor: c.ink }} />);
  const fw = (W - 2 * PX) * Math.max(0, Math.min(1, tp.progress));
  if (fw > bh) out.push(<View key={key()} style={{ position: "absolute", left: PX, top: by, width: fw, height: bh, borderRadius: bh / 2, backgroundColor: c.ink }} />);
  const n = tp.steps.length, lw = (W - 2 * PX) / Math.max(1, n);
  tp.steps.forEach((st, i) => {
    const lab = `${st.t}${st.t ? "  " : ""}${st.label}`;
    const sy = by + bh + 34;
    if (i === 0) out.push(T(c, PX, sy, lab, "R18", { w: lw }));
    else if (i === n - 1) out.push(T(c, W - PX, sy, lab, "R18", { w: lw, align: "right" }));
    else out.push(T(c, PX + ((W - 2 * PX) * i) / (n - 1), sy, lab, "R18", { w: (W - 2 * PX) / (n - 1), align: "center" }));
  });
  if (tp.car && by + bh + 96 <= SCREEN_H - 16 - reserve) out.push(T(c, PX, by + bh + 96, tp.car, "R18", { w: W - 2 * PX }));
  return out;
}

export function TransportScreen({ widgets, banner, message, overlay, empty, board = "epure", londonLight = false, gare, uniform = false, lift, cards, trip }: {
  trip?: TripView | null; // 10.0 : le trajet en cours remplace l'écran (drawTrip)
  lift?: { id: string; pan: Animated.ValueXY } | null; // éditeur : la case qu'on fait glisser suit le doigt
  cards?: string | null; // style des cases de cet écran (« cadre » : l'écran Maison), sinon celui de l'appareil
  widgets: ResolvedWidget[];
  banner?: BarItem | null;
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
  K = 0;
  const bands = { banner, message };
  if (trip) return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Trip(c, trip, { banner: banner && (banner as any).kind !== "event" ? banner : null })}</View>;
  if (board === "tableau") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Board(c, widgets, bands)}</View>;
  if (board === "londres") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{London(londonLight ? c : { ink: colors.einkBg, paper: colors.einkInk }, widgets, bands)}</View>;
  if (board === "gare") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Gare(c, widgets, gare, bands)}</View>;
  if (board === "quai") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Quai(c, widgets, bands)}</View>;
  if (board === "magazine") return <View style={{ width: SCREEN_W, height: SCREEN_H }}>{Magazine(c, widgets, bands)}</View>;
  if (cards) setInkCards(cards);
  FRAMES_OFF = !!overlay;
  const strip = widgets.some((w) => w.y === 3 && w.h === 1);
  const other = widgets.some((w) => !(w.y === 3 && w.h === 1) && w.y + w.h > 3);
  const footer = strip && !other && !uniform && !CARDS_FRAME; // en cadres : toutes les rangées pareilles
  // 4.0 : la perturbation ET le message (le message au-dessus, sur son trait ; le bandeau noir dessous)
  const both = !!banner && !!message;
  const reserve = footer ? (both ? 48 : 0) : (banner || message ? BANNER_H : 0) + (both ? 44 : 0);
  const footShift = footer && both ? 48 : 0;
  const gridH = SCREEN_H - 2 * PY - reserve;
  const rowsF = footer ? [0.28, 0.28, 0.29, 0.15] : [0.25, 0.25, 0.25, 0.25];
  const sumF = (a: number, b: number) => rowsF.slice(a, b).reduce((p, q) => p + q, 0);
  const rowTop = (y: number) => PY + Math.floor(sumF(0, y) * gridH);
  const rowsH = (y: number, h: number) => Math.floor(sumF(y, y + h) * gridH);
  const ruleY = footer ? rowTop(3) + 1 + footShift : SCREEN_H - PY - BANNER_H / 2 + 6;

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
  const nodes: React.ReactNode[] = widgets.flatMap((wd) => Widget(c, wd, footer, (y) => rowTop(y) + shift + (footer && y === 3 ? footShift : 0), rowsH));
  if (CARDS_LINES) nodes.push(...Filets(c, widgets, footer, (y) => rowTop(y) + shift));
  if (banner) nodes.push(AlertBand(c, ruleY, banner, !footer && !both));
  else if (((footer && !footEmpty) || message) && !CARDS_AIR) nodes.push(Rule(c, ruleY)); // « espace seul » : pas de trait
  if (message && banner) {
    const my = footer ? rowTop(3) + 16 : ruleY - 44;
    nodes.push(Rule(c, my), MessageOnRule(c, my, message));
  } else if (message) nodes.push(MessageOnRule(c, ruleY, message));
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
