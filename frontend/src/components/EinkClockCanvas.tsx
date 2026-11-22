// Les horloges de l'objet, dessinées dans l'espace de l'écran (800 × 480 px) avec les mêmes positions que
// clock_alarm.h : l'aperçu montre exactement ce que l'objet affiche (le message en bas, les lignes qui tiennent).
import React from "react";
import { Text, View } from "react-native";

import { ClockOptions, ClockStyle, faceOptions } from "@/src/api";
import { Ctx, fitText, FontKey, fontStyle, Icon, key, resetKeys, SCREEN_H, SCREEN_W, T, textW } from "@/src/components/EinkCanvas";
import { AnalogDial, ClockData, EpureDial, frenchTime, gridWords, GRID_ROWS, SevenSegTime, StationDial } from "@/src/components/EinkClock";
import { useTheme } from "@/src/theme";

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

function infoLines(d: ClockData, o: ClockOptions): [string, string] {
  const date = `${DAYS_LONG[d.weekday]} ${d.day} ${MONTHS_LONG[d.month]}`;
  let l1 = o.show_date ? date : "";
  if (o.show_weather && d.weather?.now != null) l1 += `${l1 ? "  ·  " : ""}${Math.round(d.weather.now)}°`;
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
  const [l1, l2] = infoLines(data, o);
  // 5.0 : le message en bas sur un trait, sauf chevet (sur son trait), aiguilles / gare / empilé (dans la colonne),
  // soleil (sous la courbe) et grille de lettres (jamais)
  const inColumn = style === "analog" || style === "station" || style === "stack";
  const msgH = message && !inColumn && style !== "alarm" && style !== "grid" && style !== "sun" ? MSG_H : 0;
  const area = H - msgH;
  const out: React.ReactNode[] = [];
  const zero = o.leading_zero !== false;

  if (style === "alarm") {
    // Chevet : la grande heure, la date ; sous le trait le réveil, le soleil, la météo ; le message sur le trait
    out.push(BigTime(44, 108, 208, 15, data, zero, o.sep));
    if (o.show_date) out.push(C(c, 302, `${DAYS_LONG[data.weekday]} ${data.day} ${MONTHS_LONG[data.month]}`, "R24"));
    const ruleY = 356, base = 424;
    out.push(<View key={key()} style={{ position: "absolute", left: M, top: ruleY, width: W - 2 * M, height: 2, backgroundColor: c.ink }} />);
    const al = data.alarm?.enabled && data.alarm.days.length ? (data.alarm.adjusted?.time ?? data.alarm.time) : "";
    const lab = al ? (data.alarm?.adjusted ? "Réveil avancé" : "Réveil") : "Pas de réveil";
    out.push(T(c, M, base, al ? <>{lab}<Text style={fontStyle("B24", c.ink)}>{`  ${hm(...(al.split(":").map(Number) as [number, number]))}`}</Text></> : lab, "R18", { w: 360 }));
    let right = W - M;
    const left = M + textW(lab, "R18") + 12 + (al ? textW(al, "B24") : 0);
    if (data.weather) {
      const t = `${data.weather.min}° / ${data.weather.max}°`;
      const tw = textW(t, "B24");
      out.push(T(c, W - M, base, t, "B24", { w: 220, align: "right" }));
      out.push(Icon(c, data.weather.icon, W - M - tw - 40, base - 27));
      right = W - M - tw - 48;
    }
    if (o.show_sun && data.sun) {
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
    const info = (l1 ? 54 : 0) + (l2 ? 40 : 0);
    const base = (area - 184 - info) / 2 + 184;
    // 10.0 : les heures et les minutes à part, le séparateur entre elles (« : », un point, ou rien) ; « grasse » : repassé 3 px plus loin
    const hh = `${zero ? pad(data.hour) : data.hour}`, mm = pad(data.minute);
    const bold = o.weight === "gras";
    const nw = noonWord(data.hour, data.minute);
    if (nw) out.push(T(c, W / 2, base - 20, nw, "N116", { w: W, align: "center" }));
    else if (elevenEleven(data.hour, data.minute)) out.push(Star(c, W / 2, base - 216, 16));
    if (nw) {
      // « Midi » à la place des chiffres
    } else if (o.sep === "colon") out.push(...bolder((dx) => [T(c, W / 2 + dx, base, `${hh}:${mm}`, "N184", { w: W, align: "center" })], bold, 3));
    else {
      // largeurs exactes des chiffres (digitsW) : les heures, la place du séparateur, les minutes, centrées ensemble
      const sw = Math.round((184 / 0.7275) * 0.34);
      const wh = digitsW(hh, 184), wm = digitsW(mm, 184);
      const x = (W - (wh + sw + wm)) / 2;
      out.push(...bolder((dx) => [T(c, x + dx, base, hh, "N184", { w: wh + 40 }), T(c, x + wh + sw + dx, base, mm, "N184", { w: wm + 40 })], bold, 3));
      if (o.sep === "dot") out.push(dot(c, x + wh + sw / 2, base - 92, bold ? 16 : 13));
    }
    let y = base + 54;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 40; }
    if (l2) out.push(C(c, y, l2, "R18"));
  } else if (style === "flip") {
    const cw = 160, gap = 12, mid = 44;
    const info = (l1 ? 50 : 0) + (l2 ? 38 : 0);
    let ch = 228;
    if (ch + info + 30 > area - 20) ch = Math.max(200, area - 50 - info);
    const total = 4 * cw + 2 * gap + mid;
    const x0 = (W - total) / 2, y0 = (area - ch - info) / 2 + 2;
    const dg = [Math.floor(data.hour / 10), data.hour % 10, Math.floor(data.minute / 10), data.minute % 10];
    const inv: Ctx = { ink: c.paper, paper: c.ink };
    dg.forEach((n, i) => {
      const x = x0 + i * (cw + gap) + (i >= 2 ? mid - gap : 0);
      out.push(plate(c, x, y0, cw, ch, 16));
      out.push(T(inv, x + cw / 2, y0 + (ch + 150) / 2, String(n), "N150", { w: cw + 40, align: "center" }));
      out.push(<View key={key()} style={{ position: "absolute", left: x, top: y0 + ch / 2 - 2, width: cw, height: 4, backgroundColor: c.paper }} />);
      out.push(<View key={key()} style={{ position: "absolute", left: x - 3, top: y0 + ch / 2 - 9, width: 6, height: 18, backgroundColor: c.paper }} />);
      out.push(<View key={key()} style={{ position: "absolute", left: x + cw - 3, top: y0 + ch / 2 - 9, width: 6, height: 18, backgroundColor: c.paper }} />);
    });
    const cx = x0 + 2 * cw + gap + mid / 2;
    for (const dy of [-36, 36]) out.push(<View key={key()} style={{ position: "absolute", left: cx - 7, top: y0 + ch / 2 + dy - 7, width: 14, height: 14, borderRadius: 7, backgroundColor: c.ink }} />);
    let y = y0 + ch + 44;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 38; }
    if (l2) out.push(C(c, y, l2, "R18"));
  } else if (style === "words") {
    const [w2, w3] = frenchTime(data.hour, data.minute);
    const info = (l1 ? 52 : 0) + (l2 ? 36 : 0);
    const y = (area - (24 + 170 + info)) / 2 + 24;
    out.push(C(c, y, "il est", "R24"));
    out.push(...bolder((dx) => [<View key={key()} style={{ position: "absolute", left: dx, top: 0 }}>{[C(c, y + 86, w2, "N58"), C(c, y + 170, w3, "N58")]}</View>], o.weight === "gras", 2));
    let b = y + 222;
    if (l1) { out.push(C(c, b, l1, "R18")); b += 36; }
    if (l2) out.push(C(c, b, l2, "R18"));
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
        {style === "station" ? <StationDial hour={data.hour} minute={data.minute} r={r} k={o.weight === "fin" ? 0.6 : o.weight === "gras" ? 1.4 : 1} /> : <AnalogDial hour={data.hour} minute={data.minute} r={r} ticks={o.ticks} numerals={o.numerals} k={k} />}
      </View>,
    );
    if (infoH) {
      const tx = 500;
      let y = cy - infoH / 2 + 26;
      if (o.show_date) {
        out.push(T(c, tx, y, cap(DAYS_LONG[data.weekday]), "B24", { w: 260 }), T(c, tx, y + 38, `${data.day} ${MONTHS_LONG[data.month]}`, "R24", { w: 260 }));
        y += 96;
      }
      if (wx) {
        out.push(Icon(c, data.weather!.icon, tx, y - 22), T(c, tx + 40, y, `${Math.round(data.weather!.now!)}°`, "R18", { w: 200 }));
        y += 44;
      }
      if (al) { const [t, f] = fitText(al, "R18", W - M - tx); out.push(T(c, tx, y, t, f, { w: W - M - tx })); y += 34; }
      if (sun) { const [t, f] = fitText(`Soleil ${data.sun!.rise} · ${data.sun!.set}`, "R18", W - M - tx); out.push(T(c, tx, y, t, f, { w: W - M - tx })); y += 34; }
      if (mH && message) out.push(...ColumnMessage(c, tx, y - 18 + (before ? 10 : -8), colW, message));
    }
  } else if (style === "stack") {
    // Empilé : « 06 » sur « 05 », alignés à gauche ; à droite le jour, la date, la météo, le réveil, le message
    // 9.0 : les chiffres gardent leur vrai dessin (ni coupés, ni étirés) ; le trait est posé après la paire la plus
    // large possible (« 40 »), donc il ne bouge pas d'une minute à l'autre et rien ne passe dessus
    const hh = pad(data.hour), mm = pad(data.minute);
    const tw = digitsW("40", 184);
    const x = M + 16, b1 = 26 + 184, b2 = b1 + 18 + 184;
    out.push(T(c, x, b1, hh, "N184", { w: tw + 24 }), T(c, x, b2, mm, "N184", { w: tw + 24 }));
    const cx = x + tw + 60, cw = W - M - cx;
    out.push(<View key={key()} style={{ position: "absolute", left: cx - 28, top: 46, width: 3, height: H - 92, backgroundColor: c.ink }} />);
    let y = 92;
    if (o.show_date) {
      out.push(T(c, cx, y, cap(DAYS_LONG[data.weekday]), "B24", { w: cw }), T(c, cx, y + 38, `${data.day} ${MONTHS_LONG[data.month]}`, "R24", { w: cw }));
      y += 92;
    }
    if (o.show_weather && data.weather?.now != null) {
      out.push(Icon(c, data.weather.icon, cx, y - 22), T(c, cx + 40, y, `${Math.round(data.weather.now)}°  ${data.weather.min}° / ${data.weather.max}°`, "R18", { w: cw - 40 }));
      y += 44;
    }
    const al = o.show_alarm ? alarmText(data) : "";
    if (al) { out.push(T(c, cx, y, fitText(al, "R18", cw)[0], "R18", { w: cw })); y += 34; }
    if (o.show_sun && data.sun) { out.push(T(c, cx, y, fitText(`Soleil ${data.sun.rise} · ${data.sun.set}`, "R18", cw)[0], "R18", { w: cw })); y += 34; }
    const mh = columnMessageH(message, cw);
    if (mh && message) out.push(...ColumnMessage(c, cx, y > H - 40 - mh ? y : H - 40 - mh, cw, message));
  } else if (style === "dots") {
    // Points : chiffres en matrice de 5 × 7 points, les points éteints en minuscules repères
    const info = (l1 ? 50 : 0) + (l2 ? 40 : 0);
    let step = 28;
    if (7 * step + info + 40 > area) step = Math.floor((area - info - 40) / 7);
    const r = Math.floor((step * 2) / 5);
    const dw = 5 * step, gap = step, colon = 2 * step;
    const d = [Math.floor(data.hour / 10), data.hour % 10, Math.floor(data.minute / 10), data.minute % 10];
    const skip = !zero && data.hour < 10;
    const total = (skip ? 3 : 4) * dw + (skip ? 2 : 3) * gap + colon;
    let x = (W - total) / 2;
    const y = (area - 7 * step - info) / 2;
    for (let i = skip ? 1 : 0; i < 4; i++) {
      if (i === 2) {
        if (o.sep === "colon") out.push(dot(c, x + colon / 2 - gap / 2, y + 2 * step + step / 2, r), dot(c, x + colon / 2 - gap / 2, y + 4 * step + step / 2, r));
        else if (o.sep === "dot") out.push(dot(c, x + colon / 2 - gap / 2, y + 3 * step + step / 2, r));
        x += colon;
      }
      for (let row = 0; row < 7; row++)
        for (let col = 0; col < 5; col++) {
          const on = DOT_FONT[d[i]][row] & (0x10 >> col);
          out.push(dot(c, x + col * step + step / 2, y + row * step + step / 2, on ? r : 1));
        }
      x += dw + gap;
    }
    let b = y + 7 * step + 46;
    if (l1) { out.push(C(c, b, l1, "R24")); b += 40; }
    if (l2) out.push(C(c, b, l2, "R18"));
  } else if (style === "sun") {
    // Soleil : une demi-ellipse du lever au coucher ; le soleil y avance (la lune la nuit), l'heure sous l'horizon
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
    out.push(<View key={key()} style={{ position: "absolute", left: M, top: hy, width: W - 2 * M, height: 2, backgroundColor: c.ink }} />);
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
      out.push(
        <View key={key()} style={{ position: "absolute", left: cx - 26, top: hy - ry / 2 - 6 - 26, width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: c.ink, overflow: "hidden" }}>
          <View style={{ position: "absolute", top: 0, bottom: 0, [data.moon && data.moon.index < 4 ? "left" : "right"]: 0, width: `${Math.round(ill * 100)}%`, backgroundColor: c.ink }} />
        </View>,
      );
      const toRise = nowM < rise ? rise - nowM : 1440 - nowM + rise;
      out.push(C(c, hy - 26, `Lever dans ${toRise >= 60 ? `${Math.floor(toRise / 60)} h ${pad(toRise % 60)}` : `${toRise} min`}`, "R18"));
    }
    if (data.sun) out.push(T(c, cx - rx - 30, hy + 30, data.sun.rise, "B18", { w: 120 }), T(c, cx + rx + 30, hy + 30, data.sun.set, "B18", { w: 120, align: "right" }));
    out.push(BigTime(hy + 24, 66, 124, 11, data, zero, o.sep));
    if (message) out.push(...MessageRule(c, H - 34, message));
    else if (o.show_date) out.push(C(c, H - 26, `${DAYS_LONG[data.weekday]} ${data.day} ${MONTHS_LONG[data.month]}${o.show_weather && data.weather?.now != null ? `  ·  ${Math.round(data.weather.now)}°` : ""}`, "R18"));
  } else if (style === "calendar") {
    const k = msgH ? 26 : 0;
    out.push(C(c, 112 - k, cap(DAYS_LONG[data.weekday]), "R24"));
    out.push(T(c, W / 2, 250 - k, String(data.day), "N92", { w: 400, align: "center" }));
    out.push(C(c, 298 - k, MONTHS_LONG[data.month], "R24"));
    out.push(T(c, W / 2, 384 - 2 * k, hm(data.hour, data.minute), "N42", { w: 300, align: "center" }));
    if (l2) out.push(C(c, 430 - 2 * k - (msgH ? 4 : 0), l2, "R18"));
    if (o.show_weather && data.weather?.now != null) out.push(Icon(c, data.weather.icon, M + 4, 52), T(c, M + 44, 76, `${Math.round(data.weather.now)}°`, "R18", { w: 100 }));
    if (o.show_moon !== false && data.moon) {
      const dark = data.moon.index === 0 ? 1 : data.moon.index === 4 ? 0 : 1 - data.moon.illumination;
      out.push(
        <View key={key()} style={{ position: "absolute", left: W - M - 34 - 22, top: 74 - 22, width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: c.ink, overflow: "hidden" }}>
          <View style={{ position: "absolute", top: 0, bottom: 0, [data.moon.index < 4 ? "left" : "right"]: 0, width: `${Math.round(dark * 100)}%`, backgroundColor: c.ink }} />
        </View>,
      );
    }
  } else if (style === "grid") {
    const words = gridWords(data.hour, data.minute);
    const lit = new Set(words.flatMap(([r, cc, n]) => Array.from({ length: n }, (_, i) => `${r}:${cc + i}`)));
    const x0 = 100, dx = 60, y0 = 64, dy = 39;
    words.forEach(([r, cc, n]) => {
      const left = x0 + cc * dx - 25, right = x0 + (cc + n - 1) * dx + 25;
      out.push(plate(c, left, y0 + r * dy - 16, right - left, 33, 16));
    });
    const inv: Ctx = { ink: c.paper, paper: c.ink };
    GRID_ROWS.forEach((row, r) =>
      row.split("").forEach((ch, cc) => {
        const on = lit.has(`${r}:${cc}`);
        out.push(T(on ? inv : c, x0 + cc * dx, y0 + r * dy + (on ? 9 : 7), ch, on ? "B18" : "R14", { w: 40, align: "center" }));
      }),
    );
  } else if (style === "nouveau") {
    // 10.0 · « 1900 », le cadran Art nouveau (secret : « 1900 » dans « Décrire ») : deux tiges recourbées et leurs
    // lanternes, la plaque sous un arc, l'heure en grand dessous (comme drawNouveauClock)
    const seg = (x1: number, y1: number, x2: number, y2: number, w = 3) => {
      const len = Math.hypot(x2 - x1, y2 - y1), a = Math.atan2(y2 - y1, x2 - x1);
      return <View key={key()} style={{ position: "absolute", left: (x1 + x2) / 2 - len / 2, top: (y1 + y2) / 2 - w / 2, width: len + 1, height: w, backgroundColor: c.ink, transform: [{ rotate: `${a}rad` }] }} />;
    };
    const arc = (cx: number, cy: number, r: number, a0: number, a1: number, w = 3, n = 24) => {
      const p = Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n).map((a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      return p.slice(1).map((q, i) => seg(p[i][0], p[i][1], q[0], q[1], w));
    };
    for (const side of [0, 1]) {
      const x = side ? W - 64 : 64, dir = side ? -1 : 1;
      out.push(seg(x, H - 22, x, 150, 5));
      out.push(...arc(x + dir * 46, 150, 45.5, side ? -0.1 : 3.24, side ? -1.75 : 4.88, 4));
      for (let y = 196; y < H - 40; y += 64) out.push(...arc(x - dir * 2, y, 9.5, side ? 1.0 : 2.14, side ? 5.3 : -2.16, 2, 12)); // les nœuds
      const lx = x + dir * 46;
      out.push(
        <View key={key()} style={{ position: "absolute", left: lx - 17, top: 92 - 17, width: 34, height: 34, borderRadius: 17, borderWidth: 6, borderColor: c.ink }} />,
        <View key={key()} style={{ position: "absolute", left: lx - 7, top: 92 - 7, width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink }} />,
        <View key={key()} style={{ position: "absolute", left: lx - 5, top: 92 + 16, width: 11, height: 6, backgroundColor: c.ink }} />,
      );
    }
    out.push(...arc(W / 2, 470, 380, 3.66, 5.76, 3, 40));
    out.push(
      <View key={key()} style={{ position: "absolute", left: 162, top: 22, width: W - 324, height: 74, borderRadius: 14, borderWidth: 2, borderColor: c.ink }} />,
      <View key={key()} style={{ position: "absolute", left: 170, top: 30, width: W - 340, height: 58, borderRadius: 10, backgroundColor: c.ink }} />,
    );
    out.push(SerifC({ ink: c.paper, paper: c.ink }, 71, "QUAI D'HEURE", 22, true, W - 360));
    const nw = noonWord(data.hour, data.minute);
    out.push(T(c, W / 2, 300, nw ?? hm(data.hour, data.minute), nw ? "N116" : "N92", { w: W - 200, align: "center" }));
    const [n1, n2] = infoLines(data, o);
    if (n1) out.push(SerifC(c, 384, n1, 22, false, W - 300));
    if (n2 && !msgH) out.push(SerifC(c, 420, n2, 16, false, W - 300)); // le message prend sa place (comme l'objet)
  } else if (style === "poster") {
    // 10.0 · Affiche : « Il est » en petit, puis chaque mot de l'heure sur sa ligne, à gauche, en très grand (drawPosterClock)
    const [w2, w3] = frenchTime(data.hour, data.minute);
    const words = w2.split(" ");
    const lines = words.length > 3 ? [...words.slice(0, 2), words.slice(2).join(" ")] : [...words];
    if (w3) lines.push(w3);
    const date = o.show_date ? `${DAYS_LONG[data.weekday]} ${data.day} ${MONTHS_LONG[data.month]}` : "";
    const p1 = date + (o.show_weather && data.weather?.now != null ? `${date ? "  ·  " : ""}${Math.round(data.weather.now)}°` : "");
    const p2 = o.show_alarm ? alarmText(data) : "";
    const info = (p1 ? 46 : 0) + (p2 ? 34 : 0);
    let f: FontKey = "N84", lh = 96;
    const wmax = Math.max(...lines.map((l) => textW(l, "N84")));
    if (wmax > W - 2 * M || 34 + lines.length * lh + info + 30 > area) { f = "N58"; lh = 70; }
    let y = (area - (34 + lines.length * lh + (info ? 16 + info : 0))) / 2 + 28;
    out.push(T(c, M, y, "Il est", "R24", { w: 300 }));
    for (const l of lines) {
      y += lh;
      const yy = y;
      out.push(...bolder((dx) => [T(c, M + dx, yy, l, f, { w: W - 2 * M })], o.weight === "gras", 3));
    }
    y += 16;
    if (p1) { y += 38; out.push(T(c, M, y, p1, "R24", { w: W - 2 * M })); }
    if (p2) { y += 34; out.push(T(c, M, y, p2, "R18", { w: W - 2 * M })); }
  } else if (style === "epure") {
    // 10.0 · Épuré : un cercle, deux aiguilles ; la date et la météo, courtes, dans le bas du cadran (en haut si une
    // aiguille y passe), comme drawEpureClock
    const r = Math.min(200, area / 2 - 16), cx = W / 2, cy = area / 2;
    out.push(
      <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r }}>
        <EpureDial hour={data.hour} minute={data.minute} r={r} k={k} />
      </View>,
    );
    let info = o.show_date ? `${data.day} ${MONTHS_SHORT[data.month]}` : "";
    if (o.show_weather && data.weather?.now != null) info += `${info ? "  ·  " : ""}${Math.round(data.weather.now)}°`;
    const hA = ((data.hour % 12) + data.minute / 60) * (Math.PI / 6), mA = data.minute * (Math.PI / 30);
    const down = (a: number) => a > Math.PI * 0.6 && a < Math.PI * 1.4;
    const top = down(hA) || down(mA);
    if (info) {
      const [t2, f2] = fitText(info, "R24", r);
      out.push(T(c, cx, top ? cy - r / 2 + 4 : cy + r / 2 + 14, t2, f2, { w: r + 40, align: "center" }));
    }
  } else {
    // numérique (sept segments) ; 10.0 : épaisseur du cadran (fine 7, normale 18, grasse 26 px) et séparateur
    const info = (l1 ? 50 : 0) + (l2 ? 40 : 0);
    let dh = 236;
    if (dh + info + 30 > area - 36) dh = area - 36 - info - 30;
    const top = (area - dh - info - (info ? 10 : 0)) / 2;
    const thin = o.weight === "fin", fat = o.weight === "gras";
    const nw = noonWord(data.hour, data.minute);
    if (nw) out.push(T(c, W / 2, top + (dh * 3) / 4, nw, "N116", { w: W, align: "center" }));
    else {
      out.push(BigTime(top, ((thin ? 118 : fat ? 124 : 120) * dh) / 236, dh, Math.max(5, ((thin ? 7 : fat ? 26 : 18) * dh) / 236), data, zero, o.sep));
      if (elevenEleven(data.hour, data.minute)) out.push(Star(c, W - M - 6, top + 18, 16));
    }
    let y = top + dh + 52;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 40; }
    if (l2) out.push(C(c, y, l2, "R18"));
  }
  if (msgH && message) out.push(...MessageRule(c, H - 44, message));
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
