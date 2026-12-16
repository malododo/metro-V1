// Les horloges de l'objet, dessinées dans l'espace de l'écran (800 × 480 px) avec les mêmes positions que
// clock_alarm.h : l'aperçu montre exactement ce que l'objet affiche (le message en bas, les lignes qui tiennent).
import React from "react";
import { Image, Text, View } from "react-native";
import Svg, { Circle, Line, Polygon } from "react-native-svg";

import { ClockOptions, ClockStyle, faceOptions } from "@/src/api";
import { Ctx, fitText, FontKey, fontStyle, Icon, key, resetKeys, SCREEN_H, SCREEN_W, T, textW } from "@/src/components/EinkCanvas";
import { AnalogDial, ClockData, EpureDial, gridWords, GRID_ROWS, SevenSegTime, StationDial } from "@/src/components/EinkClock";
import { DIG1900, DIG1900_L, LAYOUT1900 } from "@/src/clock1900";
import { dateText, metroCorner, tempTxt, v14Face } from "@/src/components/EinkClockV14";
import { timeWords } from "@/src/clockWords";
import { useTheme } from "@/src/theme";

// V13 : la famille « 1900 » — les mêmes images que l'objet (esp32/tools/gen_1900b.py), teintées à l'encre de l'écran
const ART_1900 = {
  nouveau: require("../../assets/images/clock1900-nouveau.png"),
  cartouche: require("../../assets/images/clock1900-cartouche.png"),
  muguet: require("../../assets/images/clock1900-muguet.png"),
  plaque: require("../../assets/images/clock1900-plaque.png"),
  plaque_uni: require("../../assets/images/clock1900-plaque_uni.png"), // V13 (10/12) : « Fond uni »
  indicateur: require("../../assets/images/clock1900-indicateur.png"),
} as const;
const DIGITS_1900 = [
  require("../../assets/images/digit1900-0.png"), require("../../assets/images/digit1900-1.png"), require("../../assets/images/digit1900-2.png"),
  require("../../assets/images/digit1900-3.png"), require("../../assets/images/digit1900-4.png"), require("../../assets/images/digit1900-5.png"),
  require("../../assets/images/digit1900-6.png"), require("../../assets/images/digit1900-7.png"), require("../../assets/images/digit1900-8.png"),
  require("../../assets/images/digit1900-9.png"), require("../../assets/images/digit1900-colon.png"),
];

const W = SCREEN_W;
const H = SCREEN_H;
const M = 40;
const MSG_H = 66;
const DAYS_LONG = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS_LONG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const pad = (n: number) => String(n).padStart(2, "0");
const hm = (h: number, m: number) => `${h}:${pad(m)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// 10.0 : les petits secrets de l'objet (logic.h) : « Midi » / « Minuit » à la place des chiffres, une étoile à 11:11
const noonWord = (h: number, m: number) => (m !== 0 ? null : h === 12 ? "Midi" : h === 0 ? "Minuit" : null);
const elevenEleven = (h: number, m: number) => h === 11 && m === 11;
function Star(c: Ctx, cx: number, cy: number, r: number) {
  return (
    <Text key={key()} style={{ position: "absolute", left: cx - r * 2, top: cy - r * 1.32, width: r * 4, textAlign: "center", fontSize: r * 2.3, lineHeight: r * 2.6, color: c.ink, includeFontPadding: false }}>
      ★
    </Text>
  );
}
// V13 · les chiffres « 1900 » (digitsNV de l'objet) : chaque chiffre est une image, centrée sur (cx, cy)
function Digits1900(c: Ctx, cx: number, cy: number, s: string, large: boolean) {
  const set = large ? DIG1900_L : DIG1900;
  const gs = s.split("").map((ch) => (ch === ":" ? 10 : Number(ch))).filter((g) => g >= 0 && g <= 10);
  const w = gs.reduce((a, g) => a + set.w[g] - 2, 0);
  let x = cx - w / 2;
  const top = cy - Math.floor(set.h / 2);
  return gs.map((g) => {
    const el = <Image key={key()} source={DIGITS_1900[g]} style={{ position: "absolute", left: x - 1, top, width: set.w[g], height: set.h, tintColor: c.ink }} />;
    x += set.w[g] - 2;
    return el;
  });
}
// la date en capitales espacées (spacedCaps de l'objet, police New Century Schoolbook 14), ou le message à sa place
function Line1900(c: Ctx, cx: number, base: number, maxW: number, d: ClockData, o: ClockOptions, short: boolean, message?: string | null) {
  // V14 (réglages de la famille 1900) : le message seulement si on le veut ; sinon ta station, la date, le prochain métro
  if (o.msg_1900 === false) message = null;
  if (message) {
    return (
      <Text key={key()} numberOfLines={1} style={{ position: "absolute", left: cx - maxW / 2, top: base - 17, width: maxW, textAlign: "center", fontFamily: "serif", fontWeight: "700", fontSize: 17, lineHeight: 21, color: c.ink, includeFontPadding: false }}>
        {message}
      </Text>
    );
  }
  const parts: string[] = [];
  if (o.station_1900 && d.station) parts.push(d.station);
  if (o.show_date) parts.push(short ? `${DAYS_LONG[d.weekday]} ${d.day}` : dateText(d, o as any, false));
  if (o.show_metro && d.metro && d.metro.minutes >= 0 && d.metro.minutes < 100) parts.push(`${d.metro.code} dans ${d.metro.minutes} min`);
  if (!parts.length) return null;
  const s = parts.join(" · ").toUpperCase();
  return (
    <Text key={key()} numberOfLines={1} adjustsFontSizeToFit style={{ position: "absolute", left: cx - maxW / 2, top: base - 15, width: maxW, textAlign: "center", fontFamily: "serif", fontSize: 15.5, lineHeight: 19, letterSpacing: short ? 4 : 3, color: c.ink, includeFontPadding: false }}>
      {s}
    </Text>
  );
}
/** L'ampoule de la minute en cours (0 à 11) ; celles d'avant sont allumées (indicatorLit de logic.h) */
export const indicatorLit = (minute: number) => Math.max(0, Math.min(11, Math.floor(minute / 5)));
// les aiguilles effilées du cadran « À aiguilles » (hand() de l'objet : de la base, largeur w, à la pointe, w/3)
function hand1900(cx: number, cy: number, a: number, len: number, tail: number, w: number) {
  const s = Math.sin(a), co = -Math.cos(a), px = -co, py = s;
  const bx = cx - s * tail, by = cy - co * tail, tx = cx + s * len, ty = cy + co * len;
  const hw = w / 2, tw = w / 6;
  return `${bx + px * hw},${by + py * hw} ${bx - px * hw},${by - py * hw} ${tx - px * tw},${ty - py * tw} ${tx + px * tw},${ty + py * tw}`;
}
// V14 (À aiguilles · Chiffres romains) : un texte serif gras centré sur (cx, base), comme centerText(ncenB24) de l'objet
function SerifAt(c: Ctx, cx: number, base: number, s: string) {
  return (
    <Text key={key()} style={{ position: "absolute", left: cx - 50, top: base - 26, width: 100, textAlign: "center", fontFamily: "serif", fontWeight: "700", fontSize: 30, lineHeight: 34, color: c.ink, includeFontPadding: false }}>
      {s}
    </Text>
  );
}
// le texte des cadrans d'époque (polices New Century Schoolbook de l'objet : ncen 24 ≈ 22 px de capitale, ncen 18 ≈ 16 px)
function SerifC(c: Ctx, y: number, s: string, capPx: number, bold: boolean, maxW: number) {
  const fs = capPx / 0.66;
  return (
    <Text key={key()} numberOfLines={1} style={{ position: "absolute", left: W / 2 - maxW / 2, top: y - fs * 0.89, width: maxW, textAlign: "center", fontFamily: "serif", fontWeight: bold ? "700" : "400", fontSize: fs, lineHeight: fs * 1.2, color: c.ink, includeFontPadding: false }}>
      {s}
    </Text>
  );
}

// Texte centré qui tient dans la largeur (centerFit de l'objet)
function C(c: Ctx, y: number, s: string, f: FontKey, maxW = W - 2 * M) {
  const [t, ff] = fitText(s, f, maxW);
  return T(c, W / 2, y, t, ff, { w: maxW + 40, align: "center" });
}

// « Réveil 6:45 » / « Réveil 6:30 · avancé (trafic) »
function alarmText(d: ClockData) {
  const a = d.alarm;
  if (!a?.enabled || !a.days.length) return "";
  const t = a.adjusted?.time ?? a.time;
  const [h, m] = t.split(":").map(Number);
  return `Réveil ${hm(h, m)}${a.adjusted ? " · avancé (trafic)" : ""}`;
}

function infoLines(d: ClockData, o: ClockOptions, en = false): [string, string] {
  // V14 : la date courte ou en entier, en anglais pour la famille Journée si demandé ; °C ou °F
  const date = dateText(d, o as any, en);
  let l1 = o.show_date ? date : "";
  if (o.show_weather && d.weather?.now != null) l1 += `${l1 ? "  ·  " : ""}${tempTxt(o, d.weather.now)}`;
  let l2 = o.show_alarm ? alarmText(d) : "";
  if (o.show_sun && d.sun) l2 += `${l2 ? "  ·  " : ""}Soleil ${d.sun.rise} · ${d.sun.set}`;
  return [l1, l2];
}

// Le message, posé sur un trait, en gras (drawClockMessage)
function MessageRule(c: Ctx, y: number, msg: string) {
  const [t, f] = fitText(msg, "B24", W - 2 * M - 120);
  return [
    <View key={key()} style={{ position: "absolute", left: M, top: y, width: W - 2 * M, height: 2, backgroundColor: c.ink }} />,
    <View key={key()} style={{ position: "absolute", left: 0, width: W, top: y - 20, height: 40, alignItems: "center", justifyContent: "center" }}>
      <Text numberOfLines={1} style={[fontStyle(f, c.ink), { backgroundColor: c.paper, paddingHorizontal: 18 }]}>
        {t}
      </Text>
    </View>,
  ];
}

// Grands chiffres « sept segments », centrés (drawBigTime)
function BigTime(top: number, dw: number, dh: number, t: number, d: ClockData, zero: boolean, sep: "colon" | "dot" | "none" = "colon") {
  return (
    <View key={key()} style={{ position: "absolute", left: 0, width: W, top, alignItems: "center" }}>
      <SevenSegTime hour={d.hour} minute={d.minute} w={dw} h={dh} t={t} zero={zero} sep={sep} />
    </View>
  );
}
const MONTHS_SHORT = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
// 10.0 : texte repassé quelques pixels plus loin (« grasse » : comme l'objet, qui redessine le texte décalé)
function bolder(nodes: (dx: number) => React.ReactNode[], on: boolean, dx: number) {
  return on ? [...nodes(0), ...nodes(dx)] : nodes(0);
}

// Largeur exacte des grands chiffres (Inter Bold, chiffres proportionnels, resserrés de 5 % comme sur l'écran) :
// 9.0, pour l'Empilé — les chiffres gardent leur dessin, et le trait est posé juste après le plus large
const DIGIT_EM: Record<string, number> = { "0": 0.6743, "1": 0.4312, "2": 0.6299, "3": 0.6455, "4": 0.6763, "5": 0.6221, "6": 0.6494, "7": 0.5815, "8": 0.6509, "9": 0.6494 };
function digitsW(s: string, cap: number) {
  const fs = cap / 0.7275;
  return Math.ceil([...s].reduce((w, ch) => w + (DIGIT_EM[ch] ?? 0.62) * fs, 0) - fs * 0.05 * (s.length - 1));
}

// Le message en bloc dans une colonne (aiguilles, gare, empilé : columnMessageH / drawColumnMessage de l'objet)
function columnLines(msg: string, w: number): number {
  let n = 1, lw = 0;
  for (const word of msg.split(" ")) {
    const ww = textW(` ${word}`, "B18");
    if (lw && lw + ww > w) { n++; lw = ww; } else lw += ww;
  }
  return Math.min(3, n);
}
function columnMessageH(msg: string | null | undefined, w: number) {
  return msg ? 22 + columnLines(msg, w) * 28 : 0;
}
function ColumnMessage(c: Ctx, x: number, y: number, w: number, msg: string) {
  return [
    <View key={key()} style={{ position: "absolute", left: x, top: y, width: 36, height: 3, backgroundColor: c.ink }} />,
    T(c, x, y + 40, msg, "B18", { w, lines: 3, lh: 28 }),
  ];
}

// Matrice de points 5 × 7 (cadran « Points », DOT_FONT de l'objet)
const DOT_FONT = [
  [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e], [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e], [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08], [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
];
const dot = (c: Ctx, cx: number, cy: number, r: number) => (
  <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r, width: 2 * r + 1, height: 2 * r + 1, borderRadius: r + 1, backgroundColor: c.ink }} />
);
const hmMin = (s?: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};

// V14 (Calendrier) : le numéro de la semaine (ISO 8601), comme isoWeek de l'objet
function isoWeek(d: ClockData) {
  const t = Date.UTC(d.year ?? new Date().getFullYear(), d.month, d.day);
  const wd = (d.weekday + 6) % 7;
  const thu = new Date(t + (3 - wd) * 86400000);
  const y0 = Date.UTC(thu.getUTCFullYear(), 0, 1);
  return Math.floor((thu.getTime() - y0) / 86400000 / 7) + 1;
}
const plate = (c: Ctx, x: number, y: number, w: number, h: number, r: number) => (
  <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: r, backgroundColor: c.ink }} />
);

export function ClockCanvas({ style, data, options, message }: { style: ClockStyle; data: ClockData; options?: ClockOptions; message?: string | null }) {
  const { colors } = useTheme();
  const c: Ctx = { ink: colors.einkInk, paper: colors.einkBg };
  resetKeys();
  // 10.0 : les options de ce cadran (les siennes, sinon celles de tous les cadrans), comme drawClockScreen de l'objet
  const o = faceOptions(options, style);
  const k = o.weight === "fin" ? 0.6 : o.weight === "gras" ? 1.5 : 1;
  const dayFamily = style === "sun" || style === "calendar" || style === "alarm";
  const [l1, l2] = infoLines(data, o, dayFamily && o.days_lang === "en");
  // 5.0 : le message en bas sur un trait, sauf chevet (sur son trait), aiguilles / gare / empilé (dans la colonne),
  // soleil (sous la courbe) et grille de lettres (jamais)
  const inColumn = style === "analog" || style === "station" || style === "stack";
  const is1900 = style === "nouveau" || style === "cartouche" || style === "muguet" || style === "plaque" || style === "indicateur";
  const msgH = message && !inColumn && !is1900 && style !== "alarm" && style !== "grid" && style !== "sun" ? MSG_H : 0;
  const area = H - msgH;
  const out: React.ReactNode[] = [];
  const zero = o.leading_zero !== false;
  const X = [0, 1, 2, 3, 4].map((i) => (o as any).x?.[i] ?? 0); // V14 : les 5 réglages du cadran (FACE_SETTINGS)
  const v14 = v14Face(style, c, data, o as any, area); // V14 : les 6 nouveaux cadrans (EinkClockV14.tsx)

  if (v14) {
    out.push(...v14);
  } else if (style === "alarm") {
    // Chevet : la grande heure, la date ; sous le trait le réveil, le soleil, la météo ; le message sur le trait
    // V14 · Heure du réveil (x0) · Chiffres gras la nuit (x1) · Pluie dans l'heure (x2) · Températures du jour (x3) ·
    // Premier départ (x4)
    const night = data.hour >= 22 || data.hour < 7;
    out.push(BigTime(44, 108, 208, X[1] === 0 && night ? 24 : 15, data, zero, o.sep));
    if (o.show_date) out.push(C(c, 302, dateText(data, o as any, o.days_lang === "en"), "R24"));
    if (X[2] === 0 && data.rainHour) out.push(C(c, 338, data.rainHour, "B18"));
    const ruleY = 356, base = 424;
    out.push(<View key={key()} style={{ position: "absolute", left: M, top: ruleY, width: W - 2 * M, height: 2, backgroundColor: c.ink }} />);
    const al = data.alarm?.enabled && data.alarm.days.length ? (data.alarm.adjusted?.time ?? data.alarm.time) : "";
    const lab = al ? (data.alarm?.adjusted ? "Réveil avancé" : "Réveil") : "Pas de réveil";
    const FA: FontKey = X[0] === 0 ? "B24" : "R18";
    out.push(T(c, M, base, al ? <>{lab}<Text style={fontStyle(FA, c.ink)}>{`  ${hm(...(al.split(":").map(Number) as [number, number]))}`}</Text></> : lab, "R18", { w: 360 }));
    let right = W - M;
    const left = M + textW(lab, "R18") + 12 + (al ? textW(al, FA) : 0);
    if (data.weather && X[3] === 0) {
      const t = `${tempTxt(o, data.weather.min)} / ${tempTxt(o, data.weather.max)}`;
      const tw = textW(t, "B24");
      out.push(T(c, W - M, base, t, "B24", { w: 220, align: "right" }));
      out.push(Icon(c, data.weather.icon, W - M - tw - 40, base - 27));
      right = W - M - tw - 48;
    }
    if (X[4] === 1 && data.metro && data.metro.minutes >= 0) {
      const t = (data.hour * 60 + data.minute + data.metro.minutes) % 1440;
      const s = `${data.metro.code}  ${hm(Math.floor(t / 60), t % 60)}`;
      const dw = textW(s, "B18");
      if (right - left > dw + 40) out.push(T(c, (left + right - dw) / 2, base, s, "B18", { w: dw + 20 }));
    } else if (o.show_sun && data.sun) {
      const sun = `${data.sun.rise} · ${data.sun.set}`;
      const sw = textW(sun, "R18") + 36;
      if (right - left > sw + 40) {
        const sx = (left + right - sw) / 2;
        out.push(Icon(c, "sun", sx, base - 25));
        out.push(T(c, sx + 36, base, sun, "R18", { w: sw }));
      }
    }
    if (message) out.push(...MessageRule(c, ruleY, message));
  } else if (style === "classic") {
    // V14 · Police (x0 : moderne, 1900) · Taille (x1 : très grande, grande) · Alignement (x2 : centré, à gauche)
    const nv = X[0] === 1, mid = X[1] === 1, leftA = X[2] === 1;
    const capH = nv ? (mid ? DIG1900.h : DIG1900_L.h) : mid ? 116 : 184;
    const F: FontKey = mid ? "N116" : "N184";
    const info = (l1 ? 54 : 0) + (l2 ? 40 : 0);
    const base = (area - capH - info) / 2 + capH;
    // 10.0 : les heures et les minutes à part, le séparateur entre elles (« : », un point, ou rien) ; « grasse » : repassé 3 px plus loin
    const hh = `${zero ? pad(data.hour) : data.hour}`, mm = pad(data.minute);
    const bold = o.weight === "gras";
    const nw = noonWord(data.hour, data.minute);
    if (nw) out.push(T(c, W / 2, base - 20, nw, "N116", { w: W, align: "center" }));
    else if (elevenEleven(data.hour, data.minute)) out.push(Star(c, W / 2, base - capH - 32, 16));
    if (nw) {
      // « Midi » à la place des chiffres
    } else if (nv) {
      const t = hh + (o.sep === "colon" ? ":" : "") + mm;
      const set = mid ? DIG1900 : DIG1900_L;
      const tw = t.split("").reduce((a, ch) => a + set.w[ch === ":" ? 10 : Number(ch)] - 2, 0);
      const cx = leftA ? M + 10 + tw / 2 : W / 2;
      out.push(...Digits1900(c, cx, base - capH / 2, t, !mid));
      if (bold) out.push(...Digits1900(c, cx + 3, base - capH / 2, t, !mid));
    } else {
      // largeurs exactes des chiffres (digitsW) : les heures, la place du séparateur, les minutes, ensemble
      const sw = Math.round((capH / 0.7275) * 0.34);
      const wh = digitsW(hh, capH), wm = digitsW(mm, capH);
      const x = leftA ? M + 10 : (W - (wh + sw + wm)) / 2;
      if (o.sep === "colon") out.push(...bolder((dx) => [T(c, (leftA ? M + 10 : W / 2) + dx, base, `${hh}:${mm}`, F, { w: W, align: leftA ? "left" : "center" })], bold, 3));
      else out.push(...bolder((dx) => [T(c, x + dx, base, hh, F, { w: wh + 40 }), T(c, x + wh + sw + dx, base, mm, F, { w: wm + 40 })], bold, 3));
      if (o.sep === "dot") out.push(dot(c, x + wh + sw / 2, base - capH / 2, (mid ? 9 : 13) + (bold ? 3 : 0)));
    }
    let y = base + 54;
    if (l1) { out.push(leftA ? T(c, M, y, l1, "R24", { w: W - 2 * M }) : C(c, y, l1, "R24")); y += 40; }
    if (l2) out.push(leftA ? T(c, M, y, l2, "R18", { w: W - 2 * M }) : C(c, y, l2, "R18"));
  } else if (style === "flip") {
    // V14 · Trait au milieu (x0) · Coins arrondis (x1) · Ombre (x2) · Séparateur (x3 : aucun, deux points, un point) ·
    // Palettes (x4 : une par chiffre, une pour les heures et une pour les minutes)
    const cw = 160, gap = 12, mid = 44;
    const info = (l1 ? 50 : 0) + (l2 ? 38 : 0);
    let ch = 228;
    if (ch + info + 30 > area - 20) ch = Math.max(200, area - 50 - info);
    const total = 4 * cw + 2 * gap + mid;
    // sans le zéro devant l'heure (réglage de la famille) : pas de palette pour la dizaine des heures avant 10 h
    const skip = !zero && data.hour < 10;
    const x0 = (W - total) / 2 - (skip ? (cw + gap) / 2 : 0), y0 = (area - ch - info) / 2 + 2;
    const rad = X[1] === 0 ? 16 : 0, slit = X[0] === 0, pair = X[4] === 1;
    const dg = [Math.floor(data.hour / 10), data.hour % 10, Math.floor(data.minute / 10), data.minute % 10];
    const inv: Ctx = { ink: c.paper, paper: c.ink };
    for (let p = 0; p < (pair ? 2 : 4); p++) {
      if (skip && !pair && p === 0) continue;
      let x = pair ? x0 + p * (2 * cw + gap + mid) : x0 + p * (cw + gap) + (p >= 2 ? mid - gap : 0);
      let w = pair ? 2 * cw + gap : cw;
      if (skip && pair && p === 0) { x += cw + gap; w = cw; }
      if (X[2] === 1) out.push(<View key={key()} style={{ position: "absolute", left: x + 8, top: y0 + 8, width: w, height: ch, borderRadius: rad, borderWidth: 2, borderColor: c.ink }} />);
      out.push(plate(c, x, y0, w, ch, rad));
      out.push(<View key={key()} style={{ position: "absolute", left: x - 3, top: y0 + ch / 2 - 9, width: 6, height: 18, backgroundColor: c.paper }} />);
      out.push(<View key={key()} style={{ position: "absolute", left: x + w - 3, top: y0 + ch / 2 - 9, width: 6, height: 18, backgroundColor: c.paper }} />);
    }
    dg.forEach((n, i) => {
      if (skip && i === 0) return;
      const x = x0 + i * (cw + gap) + (i >= 2 ? mid - gap : 0);
      out.push(T(inv, x + cw / 2, y0 + (ch + 150) / 2, String(n), "N150", { w: cw + 40, align: "center" }));
    });
    if (slit) out.push(<View key={key()} style={{ position: "absolute", left: x0 + (skip ? cw + gap : 0), top: y0 + ch / 2 - 2, width: total - (skip ? cw + gap : 0), height: 4, backgroundColor: c.paper }} />);
    const cx = x0 + 2 * cw + gap + mid / 2;
    const dots = X[3] === 1 ? [-36, 36] : X[3] === 2 ? [0] : [];
    for (const dy of dots) out.push(<View key={key()} style={{ position: "absolute", left: cx - 7, top: y0 + ch / 2 + dy - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: c.ink }} />);
    let y = y0 + ch + 44;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 38; }
    if (l2) out.push(C(c, y, l2, "R18"));
  } else if (style === "words") {
    // V14 · Précision (x0 : 5 minutes, au quart d'heure) · Majuscules (x1) · Taille (x2 : grande, moyenne) ·
    // En gras (x3 : l'heure, rien, tout) · Alignement (x4 : à gauche, centré)
    let wh = data.hour, wm = data.minute;
    if (X[0] === 1) {
      let q = Math.floor((wm + 7) / 15) * 15;
      if (q === 60) { q = 0; wh = (wh + 1) % 24; }
      wm = q;
    }
    let [w2, w3] = timeWords(wh, wm, o.words_lang === "en");
    let il = o.words_lang === "en" ? "it’s" : "il est";
    if (X[1] === 1) { w2 = w2.toUpperCase(); w3 = w3.toUpperCase(); il = il.toUpperCase(); }
    const F: FontKey = X[2] === 1 ? "N42" : "N58", lh = X[2] === 1 ? 64 : 84;
    const leftA = X[4] === 0;
    const put = (yy: number, t: string, f: FontKey, dx = 0) => (leftA ? T(c, M + dx, yy, t, f, { w: W - 2 * M }) : <View key={key()} style={{ position: "absolute", left: dx, top: 0 }}>{C(c, yy, t, f)}</View>);
    const info = (l1 ? 52 : 0) + (l2 ? 36 : 0);
    const y = (area - (24 + 2 * lh + info)) / 2 + 24;
    out.push(put(y, il, "R24"));
    out.push(...bolder((dx) => [put(y + lh + 2, w2, F, dx)], X[3] !== 1, 2));
    out.push(...bolder((dx) => [put(y + 2 * lh + 2, w3, F, dx)], X[3] === 2, 2));
    let b = y + 2 * lh + 54;
    if (l1) { out.push(put(b, l1, "R18")); b += 36; }
    if (l2) out.push(put(b, l2, "R18"));
  } else if (style === "analog" || style === "station") {
    const al = o.show_alarm ? alarmText(data) : "";
    const wx = o.show_weather && data.weather?.now != null;
    const sun = o.show_sun && !!data.sun;
    const colW = W - M - 500;
    const mH = columnMessageH(message, colW);
    let infoH = (o.show_date ? 96 : 0) + (wx ? 44 : 0) + (al ? 34 : 0) + (sun ? 34 : 0);
    const before = infoH;
    if (mH) infoH += (infoH ? 18 : 0) + mH;
    const r = Math.min(196, area / 2 - 14), cy = area / 2;
    const cx = infoH ? 250 : W / 2;
    out.push(
      <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r }}>
        {style === "station" ? (
          <StationDial hour={data.hour} minute={data.minute} r={r} k={o.weight === "fin" ? 0.6 : o.weight === "gras" ? 1.4 : 1} x={X} station={data.station} />
        ) : (
          <AnalogDial hour={data.hour} minute={data.minute} r={r} ticks={o.ticks} numerals={o.numerals} k={k} batons={X[0] === 0} ring={X[1]} day={X[2] === 0 ? data.day : null} />
        )}
      </View>,
    );
    if (infoH) {
      const tx = 500;
      let y = cy - infoH / 2 + 26;
      if (o.show_date) {
        out.push(T(c, tx, y, cap(DAYS_LONG[data.weekday]), "B24", { w: 260 }), T(c, tx, y + 38, `${data.day} ${(o.date_long === false ? MONTHS_SHORT : MONTHS_LONG)[data.month]}`, "R24", { w: 260 }));
        y += 96;
      }
      if (wx) {
        out.push(Icon(c, data.weather!.icon, tx, y - 22), T(c, tx + 40, y, tempTxt(o, data.weather!.now!), "R18", { w: 200 }));
        y += 44;
      }
      if (al) { const [t, f] = fitText(al, "R18", W - M - tx); out.push(T(c, tx, y, t, f, { w: W - M - tx })); y += 34; }
      if (sun) { const [t, f] = fitText(`Soleil ${data.sun!.rise} · ${data.sun!.set}`, "R18", W - M - tx); out.push(T(c, tx, y, t, f, { w: W - M - tx })); y += 34; }
      if (mH && message) out.push(...ColumnMessage(c, tx, y - 18 + (before ? 10 : -8), colW, message));
    }
  } else if (style === "stack") {
    // Empilé : « 06 » sur « 05 » ; à droite le jour, la date, la météo, le réveil, le message
    // V14 · Police (x0 : Helvetica, 1900) · Épaisseur · Trait entre les deux (x1) · À côté (x2 : la journée, rien) ·
    // Alignement (x3 : à gauche, centré)
    // le zéro devant l'heure suit le réglage de la famille ; « 6 » sans zéro est calé à droite
    const hh = zero ? pad(data.hour) : String(data.hour), mm = pad(data.minute);
    const nv = X[0] === 1, side = X[2] === 0, bold = o.weight === "gras";
    const nvW = (s: string) => s.split("").reduce((a, ch) => a + DIG1900_L.w[Number(ch)] - 2, 0);
    const tw = nv ? Math.max(nvW(hh), nvW(mm)) : digitsW("40", 184);
    let x = M + 16;
    if (X[3] === 1) x = Math.max(M, side ? (W * 0.55 - tw) / 2 : (W - tw) / 2);
    const b1 = 26 + 184, b2 = b1 + 18 + 184;
    if (nv) {
      for (const dx of bold ? [0, 3] : [0]) out.push(...Digits1900(c, x + tw / 2 + dx, H / 2 - 82, hh, true), ...Digits1900(c, x + tw / 2 + dx, H / 2 + 82, mm, true));
    } else out.push(...bolder((dx) => [T(c, x + tw + dx, b1, hh, "N184", { w: tw + 24, align: "right" }), T(c, x + dx, b2, mm, "N184", { w: tw + 24 })], bold, 3));
    if (!side) {
      if (message) out.push(...MessageRule(c, H - 44, message));
    } else {
    const cx = x + tw + 60, cw = W - M - cx;
    if (X[1] === 0) out.push(<View key={key()} style={{ position: "absolute", left: cx - 28, top: 46, width: 3, height: H - 92, backgroundColor: c.ink }} />);
    let y = 92;
    if (o.show_date) {
      out.push(T(c, cx, y, cap(DAYS_LONG[data.weekday]), "B24", { w: cw }), T(c, cx, y + 38, `${data.day} ${(o.date_long === false ? MONTHS_SHORT : MONTHS_LONG)[data.month]}`, "R24", { w: cw }));
      y += 92;
    }
    if (o.show_weather && data.weather?.now != null) {
      out.push(Icon(c, data.weather.icon, cx, y - 22), T(c, cx + 40, y, `${tempTxt(o, data.weather.now)}  ${tempTxt(o, data.weather.min)} / ${tempTxt(o, data.weather.max)}`, "R18", { w: cw - 40 }));
      y += 44;
    }
    const al = o.show_alarm ? alarmText(data) : "";
    if (al) { out.push(T(c, cx, y, fitText(al, "R18", cw)[0], "R18", { w: cw })); y += 34; }
    if (o.show_sun && data.sun) { out.push(T(c, cx, y, fitText(`Soleil ${data.sun.rise} · ${data.sun.set}`, "R18", cw)[0], "R18", { w: cw })); y += 34; }
    const mh = columnMessageH(message, cw);
    if (mh && message) out.push(...ColumnMessage(c, cx, y > H - 40 - mh ? y : H - 40 - mh, cw, message));
    }
  } else if (style === "dots") {
    // Points : chiffres en matrice de 5 × 7 points
    // V14 · Forme (x0 : ronds, carrés) · Taille (x1 : moyens, petits, gros) · Espacement (x2 : serré, large) ·
    // Séparateur · Points éteints (x3 : cachés, en petits repères)
    const info = (l1 ? 50 : 0) + (l2 ? 40 : 0);
    const skip = !zero && data.hour < 10;
    const wide = X[2] === 1;
    const totalW = (st: number) => { const g = wide ? Math.floor((st * 8) / 5) : st; return (skip ? 3 : 4) * 5 * st + (skip ? 2 : 3) * g + 2 * st; };
    let step = X[1] === 1 ? 22 : X[1] === 2 ? 34 : 28;
    while (step > 8 && totalW(step) > W - 40) step--;
    if (7 * step + info + 40 > area) step = Math.floor((area - info - 40) / 7);
    const r = Math.floor((step * 2) / 5);
    const dw = 5 * step, gap = wide ? Math.floor((step * 8) / 5) : step, colon = 2 * step;
    const d = [Math.floor(data.hour / 10), data.hour % 10, Math.floor(data.minute / 10), data.minute % 10];
    let x = (W - totalW(step)) / 2;
    const y = (area - 7 * step - info) / 2;
    const sq = (cx: number, cy: number) => <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r, width: 2 * r + 1, height: 2 * r + 1, backgroundColor: c.ink }} />;
    for (let i = skip ? 1 : 0; i < 4; i++) {
      if (i === 2) {
        if (o.sep === "colon") out.push(dot(c, x + colon / 2 - gap / 2, y + 2 * step + step / 2, r), dot(c, x + colon / 2 - gap / 2, y + 4 * step + step / 2, r));
        else if (o.sep === "dot") out.push(dot(c, x + colon / 2 - gap / 2, y + 3 * step + step / 2, r));
        x += colon;
      }
      for (let row = 0; row < 7; row++)
        for (let col = 0; col < 5; col++) {
          const on = DOT_FONT[d[i]][row] & (0x10 >> col);
          const px = x + col * step + step / 2, py = y + row * step + step / 2;
          if (on) out.push(X[0] === 1 ? sq(px, py) : dot(c, px, py, r));
          else if (X[3] === 1) out.push(dot(c, px, py, 1));
        }
      x += dw + gap;
    }
    let b = y + 7 * step + 46;
    if (l1) { out.push(C(c, b, l1, "R24")); b += 40; }
    if (l2) out.push(C(c, b, l2, "R18"));
  } else if (style === "sun") {
    // Soleil : une demi-ellipse du lever au coucher ; le soleil y avance (la lune la nuit), l'heure sous l'horizon
    // V14 · Horizon (x0 : une ligne, pointillés) · Heure (x1 : en grand, petite) · Graduations (x2) · Heures du soleil
    // (x3) · La lune la nuit (x4)
    const cx = W / 2, hy = 236, rx = 300, ry = 190;
    let rise = data.sun ? hmMin(data.sun.rise) : 420, set = data.sun ? hmMin(data.sun.set) : 1140;
    if (rise < 0 || set <= rise) { rise = 420; set = 1140; }
    const nowM = data.hour * 60 + data.minute;
    const day = nowM >= rise && nowM < set;
    const f = day ? (nowM - rise) / (set - rise) : 0;
    for (let k = 0; k <= 90; k++) {
      const a = (Math.PI * k) / 90;
      const px = cx - rx * Math.cos(a), py = hy - ry * Math.sin(a);
      if (day && k <= f * 90) out.push(dot(c, px, py, 3));
      else if (k % 3 === 0) out.push(dot(c, px, py, 2));
    }
    if (X[2] === 0)
      for (let h = Math.floor(rise / 60) + 1; h * 60 < set; h++) {
        const a = (Math.PI * (h * 60 - rise)) / (set - rise);
        out.push(dot(c, cx - rx * Math.cos(a), hy - ry * Math.sin(a), 5));
      }
    if (X[0] === 0) out.push(<View key={key()} style={{ position: "absolute", left: M, top: hy, width: W - 2 * M, height: 2, backgroundColor: c.ink }} />);
    else for (let x = M; x < W - M; x += 16) out.push(<View key={key()} style={{ position: "absolute", left: x, top: hy, width: 8, height: 2, backgroundColor: c.ink }} />);
    if (day) {
      const a = Math.PI * f;
      const sx = cx - rx * Math.cos(a), sy = hy - ry * Math.sin(a);
      out.push(<View key={key()} style={{ position: "absolute", left: sx - 22, top: sy - 22, width: 44, height: 44, borderRadius: 22, backgroundColor: c.paper }} />);
      out.push(dot(c, sx, sy, 15));
      for (let k = 0; k < 8; k++) {
        const b = (k * Math.PI) / 4;
        out.push(<View key={key()} style={{ position: "absolute", left: sx + 22 * Math.cos(b) - 4, top: sy + 22 * Math.sin(b) - 1, width: 7, height: 2, backgroundColor: c.ink, transform: [{ rotate: `${b}rad` }] }} />);
      }
    } else {
      const ill = data.moon ? (data.moon.index === 0 ? 1 : data.moon.index === 4 ? 0 : 1 - data.moon.illumination) : 0.5;
      if (X[4] === 0) out.push(
        <View key={key()} style={{ position: "absolute", left: cx - 26, top: hy - ry / 2 - 6 - 26, width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: c.ink, overflow: "hidden" }}>
          <View style={{ position: "absolute", top: 0, bottom: 0, [data.moon && data.moon.index < 4 ? "left" : "right"]: 0, width: `${Math.round(ill * 100)}%`, backgroundColor: c.ink }} />
        </View>,
      );
      const toRise = nowM < rise ? rise - nowM : 1440 - nowM + rise;
      out.push(C(c, hy - 26, `Lever dans ${toRise >= 60 ? `${Math.floor(toRise / 60)} h ${pad(toRise % 60)}` : `${toRise} min`}`, "R18"));
    }
    if (data.sun && X[3] === 0) out.push(T(c, cx - rx - 30, hy + 30, data.sun.rise, "B18", { w: 120 }), T(c, cx + rx + 30, hy + 30, data.sun.set, "B18", { w: 120, align: "right" }));
    if (X[1] === 0) out.push(BigTime(hy + 24, 66, 124, 11, data, zero, o.sep));
    else out.push(T(c, cx, hy + 92, hm(data.hour, data.minute), "N42", { w: 300, align: "center" }));
    if (message) out.push(...MessageRule(c, H - 34, message));
    else if (o.show_date) out.push(C(c, H - 26, `${dateText(data, o as any, o.days_lang === "en")}${o.show_weather && data.weather?.now != null ? `  ·  ${tempTxt(o, data.weather.now)}` : ""}`, "R18"));
  } else if (style === "calendar") {
    // V14 · Phase de la lune · Numéro de la semaine (x0) · Fête du jour (x1) · Prochain rendez-vous (x2) · Les 7 jours (x3)
    const en = o.days_lang === "en";
    const k = msgH ? 26 : 0;
    out.push(C(c, 112 - k, cap(DAYS_LONG[data.weekday]), "R24"));
    out.push(T(c, W / 2, 250 - k, String(data.day), "N92", { w: 400, align: "center" }));
    out.push(C(c, 298 - k, MONTHS_LONG[data.month], "R24"));
    out.push(T(c, W / 2, 384 - 2 * k, hm(data.hour, data.minute), "N42", { w: 300, align: "center" }));
    const low: string[] = [];
    if (l2) low.push(l2);
    if (X[1] === 1 && data.fete) low.push(`${en ? "Name day: " : "Fête : "}${data.fete}`);
    if (X[2] === 1) {
      const nowM = data.hour * 60 + data.minute;
      const e = (data.events ?? []).find((ev) => ev.m >= nowM);
      if (e) low.push(`${hm(Math.floor(e.m / 60), e.m % 60)}  ${e.t}`);
    }
    let ly = 430 - 2 * k - (msgH ? 4 : 0) - (low.length - 1) * 14;
    for (const s of low) { out.push(C(c, ly, s, "R18")); ly += 28; }
    let ty = 52;
    if (X[0] === 0) {
      out.push(T(c, M + 4, ty + 10, `${en ? "Week" : "Semaine"} ${isoWeek(data)}`, "R18", { w: 200 }));
      ty += 38;
    }
    if (o.show_weather && data.weather?.now != null) out.push(Icon(c, data.weather.icon, M + 4, ty), T(c, M + 44, ty + 24, tempTxt(o, data.weather.now), "R18", { w: 100 }));
    if (X[3] === 1) {
      const L = en ? "MTWTFSS" : "LMMJVSD";
      const today = (data.weekday + 6) % 7;
      const inv: Ctx = { ink: c.paper, paper: c.ink };
      for (let i = 0; i < 7; i++) {
        const dx = W / 2 + (i - 3) * 34;
        if (i === today) out.push(dot(c, dx, 54, 15));
        out.push(T(i === today ? inv : c, dx, 60, L[i], "B14", { w: 30, align: "center" }));
      }
    }
  } else if (style === "grid") {
    // V14 · Lettres éteintes (x0 : grises, cachées) · Police (x1 : machine, Helvetica) · Espacement (x2 : normal, serré) ·
    // Cadre (x3) · Minutes dans les coins (x4)
    const words = gridWords(data.hour, data.minute);
    const lit = new Set(words.flatMap(([r, cc, n]) => Array.from({ length: n }, (_, i) => `${r}:${cc + i}`)));
    const dx = X[2] === 1 ? 52 : 60, dy = X[2] === 1 ? 34 : 39;
    const x0 = (W - 10 * dx) / 2, y0 = (H - 9 * dy) / 2;
    const mono = X[1] === 0;
    words.forEach(([r, cc, n]) => {
      const left = x0 + cc * dx - 25, right = x0 + (cc + n - 1) * dx + 25;
      out.push(plate(c, left, y0 + r * dy - 16, right - left, 33, 16));
    });
    const inv: Ctx = { ink: c.paper, paper: c.ink };
    GRID_ROWS.forEach((row, r) =>
      row.split("").forEach((ch, cc) => {
        const on = lit.has(`${r}:${cc}`);
        if (!on && X[0] === 1) return;
        out.push(T(on ? inv : c, x0 + cc * dx, y0 + r * dy + (on ? 9 : 7), ch, on ? "B18" : mono ? "R18" : "R14", { w: 40, align: "center", mono }));
      }),
    );
    if (X[3] === 1) out.push(<View key={key()} style={{ position: "absolute", left: x0 - 44, top: y0 - 34, width: 10 * dx + 88, height: 9 * dy + 68, borderRadius: 18, borderWidth: 3, borderColor: c.ink }} />);
    if (X[4] === 1) {
      const px = [M - 6, W - M + 6, W - M + 6, M - 6], py = [M - 6, M - 6, H - M + 6, H - M + 6];
      for (let i = 0; i < data.minute % 5; i++) out.push(dot(c, px[i], py[i], 7));
    }
  } else if (is1900) {
    // V13 · la famille « 1900 » (drawNouveauClock, drawCartoucheClock, drawMuguetClock de l'objet)
    // V14 : les 5 réglages de chaque cadran : des parties du dessin effacées (rectangles couleur papier, aux mêmes
    // endroits que l'objet), des rayons autour des lampes, des chiffres romains, ta station…
    const art = style === "plaque" && o.bg === "plain" ? "plaque_uni" : (style as keyof typeof ART_1900);
    const paperR = (x: number, y: number, w: number, h: number, col = c.paper) => <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, backgroundColor: col }} />;
    const rays = (cx: number, cy: number, r0: number, r1: number, from: number, to: number, n: number) => (
      <Svg key={key()} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        {Array.from({ length: n }, (_, i) => {
          const a = from + ((to - from) * i) / (n - 1);
          return <Line key={i} x1={cx + Math.sin(a) * r0} y1={cy - Math.cos(a) * r0} x2={cx + Math.sin(a) * r1} y2={cy - Math.cos(a) * r1} stroke={c.ink} strokeWidth={3} />;
        })}
      </Svg>
    );
    const spaced = (cx: number, base: number, t: string, maxW: number, ctx: Ctx = c) => (
      <Text key={key()} numberOfLines={1} adjustsFontSizeToFit style={{ position: "absolute", left: cx - maxW / 2, top: base - 15, width: maxW, textAlign: "center", fontFamily: "serif", fontSize: 15.5, lineHeight: 19, letterSpacing: 4, color: ctx.ink, includeFontPadding: false }}>
        {t.toUpperCase()}
      </Text>
    );
    // « Sous l'heure » : 0 la date, 1 ta station, 2 rien
    const under = (what: number, cx: number, base: number, maxW: number, ctx: Ctx, short = false) =>
      what === 0 || (message && o.msg_1900 !== false) ? Line1900(ctx, cx, base, maxW, data, o, short, message) : what === 1 && data.station ? spaced(cx, base, data.station, maxW, ctx) : null;
    if (!(style === "cartouche" && X[2] === 1)) out.push(<Image key={key()} source={ART_1900[art]} style={{ position: "absolute", left: 0, top: 0, width: W, height: H, tintColor: c.ink }} />);
    const t = `${data.hour}:${pad(data.minute)}`;
    if (style === "nouveau") {
      // Enseigne (x0) · Globes allumés (x1) · Grille du bas (x2) · Cadre (x3 : orné, simple) · Date sous l'heure
      if (X[3] === 1) {
        // cadre simple : sans les candélabres ni les volutes ; l'enseigne et le cartouche de la date redessinés d'un trait
        // net (nouveauSimpleFrame de l'objet), la grille du bas gardée
        const frame = (x: number, y: number, w: number, h: number, r: number, b: number) => <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: r, borderWidth: b, borderColor: c.ink }} />;
        out.push(paperR(0, 0, W, 350), paperR(0, 350, 158, H - 350), paperR(642, 350, W - 642, H - 350));
        out.push(frame(244, 296, 312, 52, 22, 4), paperR(250, 290, 300, 10), frame(168, 138, 464, 164, 40, 5), frame(182, 152, 436, 136, 28, 3));
        out.push(paperR(252, 296, 296, 5, c.ink));
        out.push(
          <Svg key={key()} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
            <Polygon points="400,122 408,134 400,146 392,134" fill={c.ink} />
          </Svg>,
        );
      } else if (X[1] === 0) out.push(rays(257, 92, 30, 42, 1.3, 4.2, 6), rays(543, 92, 30, 42, 2.1, 5.0, 6));
      if (X[2] === 1) out.push(paperR(150, 350, 500, H - 350));
      out.push(...Digits1900(c, W / 2, LAYOUT1900.nouveau.timeCy + (X[0] < 2 ? 6 : 0), t, false));
      // 16/12 (photo de Malo : « pas centrés dans le cadre ») : l'enseigne entre le filet du cadre (y 154) et le haut des
      // chiffres (y 176), la date au milieu de son cartouche (y 302 à 343) — ils étaient trop haut et trop bas
      if (X[0] === 0) out.push(spaced(W / 2, 172, "Métropolitain", 380));
      else if (X[0] === 1 && data.station) out.push(spaced(W / 2, 172, data.station, 380));
      out.push(Line1900(c, W / 2, LAYOUT1900.nouveau.dateY + 1, LAYOUT1900.nouveau.dateW, data, o, false, message));
    } else if (style === "cartouche") {
      // Ornements (x0) · Chiffres (x1 : Didot, moderne) · Cadre (x2) · Taille (x3) · Sous l'heure (x4)
      if (X[2] === 1) out.push(<View key={key()} style={{ position: "absolute", left: 110, top: 80, width: 580, height: 320, borderRadius: 46, borderWidth: 4, borderColor: c.ink }} />);
      else if (X[0] === 1) out.push(paperR(78, 70, 40, 74), paperR(78, 336, 40, 74), paperR(682, 70, 40, 74), paperR(682, 336, 40, 74));
      const large = X[3] === 0;
      if (X[1] === 1) out.push(T(c, W / 2, LAYOUT1900.cartouche.timeCy + (large ? 42 : 29), t, large ? "N84" : "N58", { w: 600, align: "center" }));
      else out.push(...Digits1900(c, W / 2, LAYOUT1900.cartouche.timeCy, t, large));
      out.push(under(X[4], W / 2, LAYOUT1900.cartouche.dateY + 6, LAYOUT1900.cartouche.dateW, c));
    } else if (style === "plaque") {
      // 9/12 · La plaque (drawPlaqueClock) : l'heure et la date en blanc sur l'émail
      // Fond · Bordure (x0) · Vis aux coins (x1) · Taille (x2) · Sous l'heure (x3)
      const inv: Ctx = { ink: c.paper, paper: c.ink };
      if (X[0] === 1) out.push(paperR(104, 122, 592, 14, c.ink), paperR(104, 344, 592, 14, c.ink), paperR(104, 122, 14, 236, c.ink), paperR(682, 122, 14, 236, c.ink));
      const vx = [126, 674, 126, 674], vy = [144, 144, 336, 336];
      vx.forEach((x, i) => {
        if (X[1] === 1) out.push(dot(c, x, vy[i], 7));
        else if (X[0] === 1) out.push(dot(inv, x, vy[i], 6), dot(c, x, vy[i], 3));
      });
      out.push(...Digits1900(inv, W / 2, LAYOUT1900.plaque.timeCy, t, X[2] === 0));
      out.push(under(X[3], W / 2, LAYOUT1900.plaque.dateY + 3, LAYOUT1900.plaque.dateW, inv)); // 16/12 : au milieu du bas de l'émail (y 293 à 345)
    } else if (style === "indicateur") {
      // 9/12 · L'indicateur (drawIndicateurClock) : 12 ampoules, celles des minutes passées pleines, celle de la minute
      // en cours cerclée avec un point (indicatorLit de logic.h) ; Ampoules · Cadre (x0) · Ta ligne en titre (x1) ·
      // Noms des stations (x2) · Date
      const L = LAYOUT1900.indicateur;
      if (X[0] === 1) out.push(<View key={key()} style={{ position: "absolute", left: 24, top: 22, width: 752, height: 436, borderRadius: 14, borderWidth: 4, borderColor: c.paper }} />);
      if (X[1] === 1 && data.metro?.code) {
        out.push(paperR(40, 28, 720, 46, c.ink));
        out.push(spaced(W / 2, 58, `${o.days_lang === "en" ? "Line" : "Ligne"} ${data.metro.code}${data.station ? ` · ${data.station}` : ""}`, 680, { ink: c.paper, paper: c.ink }));
      }
      if (X[2] === 1) out.push(paperR(60, 396, 680, 22));
      out.push(...Digits1900(c, W / 2, L.timeCy, t, true));
      out.push(Line1900(c, W / 2, L.dateY, L.dateW, data, o, false, message));
      const lit = indicatorLit(data.minute);
      const one = o.bulbs === "one";
      out.push(
        <Svg key={key()} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
          {Array.from({ length: lit + 1 }, (_, i) => {
            // V13 (10/12) : « Une seule » : seulement l'ampoule en cours, pleine
            if (one && i !== lit) return null;
            const x = L.x0 + ((L.x1 - L.x0) * i) / 11;
            return (
              <React.Fragment key={i}>
                <Circle cx={x} cy={L.lineY} r={15} fill={c.ink} />
                {i === lit && !one ? <Circle cx={x} cy={L.lineY} r={10} fill={c.paper} /> : null}
                {i === lit && !one ? <Circle cx={x} cy={L.lineY} r={5} fill={c.ink} /> : null}
              </React.Fragment>
            );
          })}
        </Svg>,
      );
    } else {
      // À aiguilles · Chiffres (x0 : arabes, romains, aucun) · Lampe allumée (x1) · Tige (x2) · Graduations (x3) · Date
      const { cx, cy } = LAYOUT1900.muguet;
      if (X[0] !== 0) {
        out.push(paperR(374, 121, 53, 55), paperR(493, 236, 35, 50), paperR(269, 236, 35, 50), paperR(381, 348, 35, 50));
        if (X[0] === 1) out.push(SerifAt(c, 400, 160, "XII"), SerifAt(c, 510, 272, "III"), SerifAt(c, 288, 272, "IX"), SerifAt(c, 398, 384, "VI"));
      }
      if (X[3] === 1) for (let h = 1; h < 12; h++) if (h % 3) out.push(dot({ ink: c.paper, paper: c.ink }, cx + Math.sin((h * Math.PI) / 6) * 140, cy - Math.cos((h * Math.PI) / 6) * 140, 7));
      if (X[2] === 1) out.push(paperR(384, 0, 120, 86), paperR(345, 441, 75, H - 441));
      else if (X[1] === 0) out.push(rays(458, 50, 32, 44, 1.0, 4.0, 6));
      out.push(Line1900(c, cx, LAYOUT1900.muguet.dateY, 190, data, o, true, message));
      const ma = (data.minute * Math.PI) / 30, ha = ((data.hour % 12) + data.minute / 60) * (Math.PI / 6);
      out.push(
        <Svg key={key()} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
          <Polygon points={hand1900(cx, cy, ma, 140, 22, 9)} fill={c.ink} />
          <Polygon points={hand1900(cx, cy, ha, 86, 18, 14)} fill={c.ink} />
          <Circle cx={cx + Math.sin(ha) * 92} cy={cy - Math.cos(ha) * 92} r={7} fill={c.ink} />
          <Circle cx={cx} cy={cy} r={10} fill={c.ink} />
          <Circle cx={cx} cy={cy} r={3} fill={c.paper} />
        </Svg>,
      );
    }
  } else if (style === "poster") {
    // 10.0 · Affiche : « Il est » en petit, puis chaque mot de l'heure sur sa ligne, en très grand (drawPosterClock)
    // V14 · Police (x0 : Helvetica, classique) · Majuscules (x1) · Taille (x2 : remplit l'écran, grande) ·
    // Trait sous l'heure (x3) · Alignement (x4 : à gauche, centré)
    const [w2, w3] = timeWords(data.hour, data.minute, o.words_lang === "en");
    const words = w2.split(" ");
    let lines = words.length > 3 ? [...words.slice(0, 2), words.slice(2).join(" ")] : [...words];
    if (w3) lines.push(w3);
    if (X[1] === 1) lines = lines.map((l) => l.toUpperCase());
    const serif = X[0] === 1, centered = X[4] === 1;
    const p1 = (o.show_date ? dateText(data, o as any, false) : "") + (o.show_weather && data.weather?.now != null ? `${o.show_date ? "  ·  " : ""}${tempTxt(o, data.weather.now)}` : "");
    const p2 = o.show_alarm ? alarmText(data) : "";
    const info = (p1 ? 46 : 0) + (p2 ? 34 : 0);
    let f: FontKey = serif ? "N58" : "N84", lh = serif ? 64 : 96;
    const wmax = Math.max(...lines.map((l) => textW(l, f)));
    if (X[2] === 1 || wmax > W - 2 * M || 34 + lines.length * lh + info + 30 > area) { f = serif ? "N42" : "N58"; lh = serif ? 50 : 70; }
    let y = (area - (34 + lines.length * lh + (info ? 16 + info : 0))) / 2 + 28;
    const al = centered ? "center" : "left";
    const ax = centered ? W / 2 : M;
    const il = o.words_lang === "en" ? "It’s" : "Il est";
    out.push(T(c, ax, y, X[1] === 1 ? il.toUpperCase() : il, "R24", { w: centered ? W - 2 * M : 300, align: al }));
    let lastW = 0;
    for (const l of lines) {
      y += lh;
      const yy = y;
      out.push(...bolder((dx) => [T(c, ax + dx, yy, l, f, { w: W - 2 * M, align: al, serif })], o.weight === "gras", 3));
      lastW = Math.min(W - 2 * M, textW(l, f));
    }
    if (X[3] === 1) out.push(<View key={key()} style={{ position: "absolute", left: centered ? (W - lastW) / 2 : M, top: y + 12, width: lastW, height: 4, backgroundColor: c.ink }} />);
    y += 16;
    if (p1) { y += 38; out.push(T(c, ax, y, p1, "R24", { w: W - 2 * M, align: al })); }
    if (p2) { y += 34; out.push(T(c, ax, y, p2, "R18", { w: W - 2 * M, align: al })); }
  } else if (style === "epure") {
    // 10.0 · Épuré : un cercle, deux aiguilles ; la date et la météo, courtes, dans le bas du cadran (en haut si une
    // aiguille y passe), comme drawEpureClock ; V14 : Cercle, Repère de midi, Aiguilles, Taille (x3), Point au centre
    let r = Math.min(200, area / 2 - 16);
    if (X[3] === 1) r = Math.floor((r * 3) / 4);
    const cx = W / 2, cy = area / 2;
    out.push(
      <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r }}>
        <EpureDial hour={data.hour} minute={data.minute} r={r} k={k} x={X} />
      </View>,
    );
    let info = o.show_date ? `${data.day} ${MONTHS_SHORT[data.month]}` : "";
    if (o.show_weather && data.weather?.now != null) info += `${info ? "  ·  " : ""}${tempTxt(o, data.weather.now)}`;
    const hA = ((data.hour % 12) + data.minute / 60) * (Math.PI / 6), mA = data.minute * (Math.PI / 30);
    const down = (a: number) => a > Math.PI * 0.6 && a < Math.PI * 1.4;
    const top = down(hA) || down(mA);
    if (info) {
      const [t2, f2] = fitText(info, "R24", r);
      out.push(T(c, cx, top ? cy - r / 2 + 4 : cy + r / 2 + 14, t2, f2, { w: r + 40, align: "center" }));
    }
  } else {
    // numérique (sept segments) ; 10.0 : épaisseur du cadran (fine 7, normale 18, grasse 26 px) et séparateur
    // V14 · Taille (x0 : grande, moyenne, petite) · Inclinaison (x1 : droite, penchée) · Segments éteints (x2)
    const info = (l1 ? 50 : 0) + (l2 ? 40 : 0);
    let dh = 236;
    if (dh + info + 30 > area - 36) dh = area - 36 - info - 30;
    dh = Math.floor((dh * [100, 80, 62][X[0] % 3]) / 100);
    const top = (area - dh - info - (info ? 10 : 0)) / 2;
    const thin = o.weight === "fin", fat = o.weight === "gras";
    const nw = noonWord(data.hour, data.minute);
    if (nw) out.push(T(c, W / 2, top + (dh * 3) / 4, nw, "N116", { w: W, align: "center" }));
    else {
      out.push(
        <View key={key()} style={{ position: "absolute", left: 0, width: W, top, alignItems: "center", transform: X[1] === 1 ? [{ skewX: "-8deg" }] : [] }}>
          <SevenSegTime hour={data.hour} minute={data.minute} w={((thin ? 118 : fat ? 124 : 120) * dh) / 236} h={dh} t={Math.max(5, ((thin ? 7 : fat ? 26 : 18) * dh) / 236)} zero={zero} sep={o.sep} ghost={X[2] === 1} />
        </View>,
      );
      if (elevenEleven(data.hour, data.minute)) out.push(Star(c, W - M - 6, top + 18, 16));
    }
    let y = top + dh + 52;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 40; }
    if (l2) out.push(C(c, y, l2, "R18"));
  }
  if (msgH && message) out.push(...MessageRule(c, H - 44, message));
  out.push(...metroCorner(c, data, o, style)); // V14 : « Prochain métro »
  return (
    <View style={{ width: W, height: H }} testID={`eink-clock-${style}`}>
      {out}
    </View>
  );
}

// L'horloge à l'échelle de l'aperçu
export function EinkClockScaled({ width, height, ...p }: { width: number; height: number; style: ClockStyle; data: ClockData; options?: ClockOptions; message?: string | null }) {
  const k = width / W;
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <View style={{ position: "absolute", width: W, height: H, left: (width - W) / 2, top: (height - H) / 2, transform: [{ scale: k }] }}>
        <ClockCanvas {...p} />
      </View>
    </View>
  );
}
