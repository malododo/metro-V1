// Les horloges de l'objet, dessinées dans l'espace de l'écran (800 × 480 px) avec les mêmes positions que
// clock_alarm.h : l'aperçu montre exactement ce que l'objet affiche (le message en bas, les lignes qui tiennent).
import React from "react";
import { Text, View } from "react-native";

import { ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS } from "@/src/api";
import { Ctx, fitText, FontKey, fontStyle, Icon, key, resetKeys, SCREEN_H, SCREEN_W, T, textW } from "@/src/components/EinkCanvas";
import { AnalogDial, ClockData, frenchTime, gridWords, GRID_ROWS, SevenSegTime, StationDial } from "@/src/components/EinkClock";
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
function BigTime(top: number, dw: number, dh: number, t: number, d: ClockData, zero: boolean) {
  return (
    <View key={key()} style={{ position: "absolute", left: 0, width: W, top, alignItems: "center" }}>
      <SevenSegTime hour={d.hour} minute={d.minute} w={dw} h={dh} t={t} zero={zero} />
    </View>
  );
}

const plate = (c: Ctx, x: number, y: number, w: number, h: number, r: number) => (
  <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: r, backgroundColor: c.ink }} />
);

export function ClockCanvas({ style, data, options, message }: { style: ClockStyle; data: ClockData; options?: ClockOptions; message?: string | null }) {
  const { colors } = useTheme();
  const c: Ctx = { ink: colors.einkInk, paper: colors.einkBg };
  resetKeys();
  const o = { ...DEFAULT_CLOCK_OPTIONS, ...(options ?? {}) };
  const [l1, l2] = infoLines(data, o);
  const msgH = message && style !== "alarm" ? MSG_H : 0;
  const area = H - msgH;
  const out: React.ReactNode[] = [];
  const zero = o.leading_zero !== false;

  if (style === "alarm") {
    // Chevet : la grande heure, la date ; sous le trait le réveil, le soleil, la météo ; le message sur le trait
    out.push(BigTime(44, 108, 208, 15, data, zero));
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
    out.push(T(c, W / 2, base, `${zero ? pad(data.hour) : data.hour}:${pad(data.minute)}`, "N184", { w: W, align: "center" }));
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
    out.push(C(c, y + 86, w2, "N58"), C(c, y + 170, w3, "N58"));
    let b = y + 222;
    if (l1) { out.push(C(c, b, l1, "R18")); b += 36; }
    if (l2) out.push(C(c, b, l2, "R18"));
  } else if (style === "analog" || style === "station") {
    const al = o.show_alarm ? alarmText(data) : "";
    const wx = o.show_weather && data.weather?.now != null;
    const sun = o.show_sun && !!data.sun;
    const infoH = (o.show_date ? 96 : 0) + (wx ? 44 : 0) + (al ? 34 : 0) + (sun ? 34 : 0);
    const r = Math.min(196, area / 2 - 14), cy = area / 2;
    const cx = infoH ? 250 : W / 2;
    out.push(
      <View key={key()} style={{ position: "absolute", left: cx - r, top: cy - r }}>
        {style === "station" ? <StationDial hour={data.hour} minute={data.minute} r={r} /> : <AnalogDial hour={data.hour} minute={data.minute} r={r} ticks={o.ticks} numerals={o.numerals} />}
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
      if (sun) { const [t, f] = fitText(`Soleil ${data.sun!.rise} · ${data.sun!.set}`, "R18", W - M - tx); out.push(T(c, tx, y, t, f, { w: W - M - tx })); }
    }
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
    if (message) {
      const [t] = fitText(message, "B14", W - 2 * 130 - 28);
      const pw = textW(t, "B14") + 28;
      out.push(
        <View key={key()} style={{ position: "absolute", left: (W - pw) / 2, top: H - 38, width: pw, height: 30, borderRadius: 15, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
          <Text numberOfLines={1} style={fontStyle("B14", c.paper)}>{t}</Text>
        </View>,
      );
    }
  } else {
    // numérique (sept segments)
    const info = (l1 ? 50 : 0) + (l2 ? 40 : 0);
    let dh = 236;
    if (dh + info + 30 > area - 36) dh = area - 36 - info - 30;
    const top = (area - dh - info - (info ? 10 : 0)) / 2;
    const thin = o.digits === "thin";
    out.push(BigTime(top, ((thin ? 118 : 120) * dh) / 236, dh, Math.max(5, ((thin ? 7 : 18) * dh) / 236), data, zero));
    let y = top + dh + 52;
    if (l1) { out.push(C(c, y, l1, "R24")); y += 40; }
    if (l2) out.push(C(c, y, l2, "R18"));
  }
  if (msgH && message && style !== "grid") out.push(...MessageRule(c, H - 44, message));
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
