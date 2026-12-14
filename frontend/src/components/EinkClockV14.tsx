// V14 (point 4) : l'aperçu des 6 nouveaux cadrans, aux mêmes places que l'objet (esp32/metro_display/faces_v14.h) :
// La ligne, Le temps qui passe, Mots croisés, Le ticket, La frise, La journée en %. Les 5 réglages de chaque cadran sont
// dans o.x (0 = le réglage d'origine), leur sens est écrit au-dessus de chaque dessin et dans src/clockSettings.ts.
import React from "react";
import { Text, View } from "react-native";
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";

import type { ClockOptions, ClockStyle } from "@/src/api";
import { Ctx, key, SCREEN_H, SCREEN_W, T, textW } from "@/src/components/EinkCanvas";
import type { ClockData } from "@/src/components/EinkClock";
import { crossDef, crossLayout, crossOrder, dayPercent, timeKeyWords, timeWords } from "@/src/clockWords";
import { inkFonts } from "@/src/theme";

const W = SCREEN_W;
const H = SCREEN_H;
const M = 40;
const DAYS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MSHORT_FR = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const MSHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const hm = (h: number, m: number) => `${h}:${pad(m)}`;
const SEP = "  ·  ";

type O = ClockOptions & { x: number[]; date_long: boolean; show_date: boolean };

export const tempTxt = (o: ClockOptions, c: number) => `${o.temp_unit === "f" ? Math.round((c * 9) / 5 + 32) : Math.round(c)}°`;

/** la date comme l'objet : en entier (« mercredi 9 décembre »), ou courte (« mer. 9 déc. ») ; en anglais si demandé */
export function dateText(d: ClockData, o: O, en: boolean) {
  const day = (en ? DAYS_EN : DAYS_FR)[d.weekday];
  if (!o.date_long) return `${day.slice(0, 3)}${en ? "" : "."} ${d.day} ${(en ? MSHORT_EN : MSHORT_FR)[d.month]}`;
  return `${day} ${d.day} ${(en ? MONTHS_EN : MONTHS_FR)[d.month]}`;
}

function info(d: ClockData, o: O, en: boolean) {
  let s = o.show_date ? dateText(d, o, en) : "";
  if (o.show_weather && d.weather?.now != null) s += `${s ? SEP : ""}${tempTxt(o, d.weather.now)}`;
  return s;
}

const sx = (a: number, r: number, cx: number) => cx + Math.sin(a) * r;
const sy = (a: number, r: number, cy: number) => cy - Math.cos(a) * r;
// un bâton (aiguille droite) en polygone
function baton(cx: number, cy: number, a: number, from: number, to: number, w: number) {
  const s = Math.sin(a), c = -Math.cos(a), px = -c, py = s, hw = w / 2;
  const ax = cx + s * from, ay = cy + c * from, bx = cx + s * to, by = cy + c * to;
  return `${ax + px * hw},${ay + py * hw} ${ax - px * hw},${ay - py * hw} ${bx - px * hw},${by - py * hw} ${bx + px * hw},${by + py * hw}`;
}
function sector(cx: number, cy: number, r: number, a1: number) {
  if (a1 >= Math.PI * 2 - 0.001) return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`;
  const large = a1 > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${large} 1 ${sx(a1, r, cx)} ${sy(a1, r, cy)} Z`;
}

/** Le dessin d'un nouveau cadran ; null si le style n'en est pas un */
export function v14Face(style: ClockStyle, c: Ctx, d: ClockData, o: O, area: number): React.ReactNode[] | null {
  const x = o.x;
  const out: React.ReactNode[] = [];
  const svg = (children: React.ReactNode) => (
    <View key={key()} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
      <Svg width={W} height={H}>{children}</Svg>
    </View>
  );
  const hA = ((d.hour % 12) + d.minute / 60) * (Math.PI / 6), mA = d.minute * (Math.PI / 30);
  const wordsEn = o.words_lang === "en", daysEn = o.days_lang === "en";

  if (style === "ligne") {
    // x0 rame · x1 stations · x2 épaisseur · x3 au centre · x4 aiguille des minutes
    const r = Math.min(190, area / 2 - 34), cx = W / 2, cy = area / 2;
    const lw = x[2] === 0 ? 14 : x[2] === 1 ? 9 : 5;
    const g: React.ReactNode[] = [<Circle key="ring" cx={cx} cy={cy} r={r} stroke={c.ink} strokeWidth={lw} fill="none" />];
    for (let h = 0; h < 12; h++) {
      const q = h % 3 === 0;
      if (x[1] === 2 || (x[1] === 1 && !q)) continue;
      const a = (h * Math.PI) / 6, sr = q ? 13 : 9;
      g.push(<Circle key={`s${h}`} cx={sx(a, r, cx)} cy={sy(a, r, cy)} r={sr - 2} fill={c.paper} stroke={c.ink} strokeWidth={4} />);
    }
    g.push(<Polygon key="h" points={baton(cx, cy, hA, 0, r * 0.5, 10)} fill={c.ink} />);
    if (x[0] === 0)
      for (let v = -1; v <= 1; v++) {
        const a = hA + v * 0.085, vx = sx(a, r, cx), vy = sy(a, r, cy);
        g.push(<Rect key={`v${v}`} x={vx - 11} y={vy - 11} width={22} height={22} rx={6} fill={c.ink} />);
        g.push(<Rect key={`w${v}`} x={vx - 6} y={vy - 4} width={12} height={5} fill={c.paper} />);
      }
    if (x[4] === 0) g.push(<Polygon key="m" points={baton(cx, cy, mA, 0, r * 0.78, 5)} fill={c.ink} />);
    g.push(<Circle key="c" cx={cx} cy={cy} r={9} fill={c.ink} />);
    out.push(svg(g));
    ["12", "3", "6", "9"].forEach((n, q) => {
      const a = (q * Math.PI) / 2;
      out.push(T(c, sx(a, r - 42, cx), sy(a, r - 42, cy) + 9, n, "B18", { w: 60, align: "center" }));
    });
    const mid = x[3] === 1 ? `${d.day} ${MSHORT_FR[d.month]}` : x[3] === 0 && d.metro ? `LIGNE ${d.metro.code}` : "";
    if (mid) out.push(T(c, cx, cy + r / 3 + 8, mid, "B14", { w: 200, align: "center" }));
    const inf = info(d, o, false);
    const ix = cx + r + 34;
    if (inf && ix < W - M - 80) out.push(T(c, ix, M + 24, inf, "R18", { w: W - M - ix, lines: 3 }));
    return out;
  }

  if (style === "temps") {
    // x0 remplissage · x1 sens · x2 graduations · x3 aiguille des heures · x4 minutes écrites
    const r = Math.min(180, area / 2 - 40), cx = W / 2, cy = area / 2;
    const fillA = x[0] === 1 ? hA : mA;
    const white = x[1] === 1;
    const g: React.ReactNode[] = [<Circle key="d" cx={cx} cy={cy} r={r} fill={white ? c.ink : c.paper} />];
    if (fillA > 0.01) g.push(<Path key="s" d={sector(cx, cy, r, fillA)} fill={white ? c.paper : c.ink} />);
    g.push(<Circle key="b" cx={cx} cy={cy} r={r - 1.5} stroke={c.ink} strokeWidth={3} fill="none" />);
    if (x[2] !== 2)
      for (let i = 0; i < 60; i++) {
        const hour = i % 5 === 0;
        if (!hour && x[2] === 0) continue;
        g.push(<Polygon key={`t${i}`} points={baton(cx, cy, (i * Math.PI) / 30, r + 12, r + (hour ? 30 : 20), hour ? 4 : 2)} fill={c.ink} />);
      }
    if (x[3] !== 2) {
      const lh = r * 0.62;
      if (x[3] === 0) {
        g.push(<Polygon key="ho" points={baton(cx, cy, hA, 0, lh + 3, 17)} fill={c.ink} />);
        g.push(<Polygon key="hi" points={baton(cx, cy, hA, 0, lh - 2, 7)} fill={c.paper} />);
      } else g.push(<Polygon key="h" points={baton(cx, cy, hA, 0, lh, 10)} fill={c.ink} />);
      g.push(<Circle key="c" cx={cx} cy={cy} r={8} fill={x[3] === 0 ? c.paper : c.ink} stroke={c.ink} strokeWidth={2} />);
    }
    out.push(svg(g));
    if (x[4] === 0) out.push(T(c, cx + r - 10, cy + r + 4, `${d.minute} min`, "B18", { w: 160 }));
    const inf = info(d, o, false);
    if (inf) out.push(T(c, M, M + 24, inf, "R18", { w: Math.max(120, cx - r - M - 40), lines: 3 }));
    return out;
  }

  if (style === "croises") {
    // x0 cases noires · x1 police · x2 taille · x3 définitions · x4 numéros
    const cw = crossLayout(timeKeyWords(d.hour, d.minute, wordsEn));
    const xs = cw.flatMap((w) => [w.x, w.down ? w.x : w.x + w.w.length - 1]);
    const ys = cw.flatMap((w) => [w.y, w.down ? w.y + w.w.length - 1 : w.y]);
    const minX = Math.min(...xs), minY = Math.min(...ys), cols = Math.max(...xs) - minX + 1, rows = Math.max(...ys) - minY + 1;
    const ar = area - 56;
    const leftW = x[3] === 0 ? W / 2 + 20 : W - 2 * M;
    let s = x[2] === 1 ? 40 : x[2] === 2 ? 60 : 50;
    while (s > 26 && (cols * s > leftW - M || rows * s > ar - 30)) s -= 2;
    const gx = Math.max(M, M + (leftW - M - cols * s) / 2), gy = (ar - rows * s) / 2 + 12;
    const g: React.ReactNode[] = [];
    if (x[0] === 1) g.push(<Rect key="bg" x={gx} y={gy} width={cols * s} height={rows * s} fill={c.ink} />);
    // les numéros comme dans une vraie grille : de haut en bas, puis de gauche à droite (crossOrder, comme l'objet)
    const order = crossOrder(cw);
    const letters: React.ReactNode[] = [];
    const nums: React.ReactNode[] = [];
    const fs = Math.max(10, Math.round(s * 0.26));
    cw.forEach((w, i) =>
      [...w.w].forEach((ch, u) => {
        const px = gx + ((w.down ? w.x : w.x + u) - minX) * s, py = gy + ((w.down ? w.y + u : w.y) - minY) * s;
        g.push(<Rect key={`c${i}-${u}`} x={px + 1} y={py + 1} width={s - 1} height={s - 1} fill={c.paper} stroke={c.ink} strokeWidth={2} />);
        letters.push(T(c, px + s / 2, py + s / 2 + 9, ch, s >= 46 ? "B24" : "B18", { w: s, align: "center" }));
        // le numéro, petit, dans le coin en haut à gauche de la première case (dessiné après toutes les cases)
        if (u === 0 && x[4] === 0)
          nums.push(
            <Text key={key()} style={{ position: "absolute", left: px + 4, top: py + 3, fontFamily: inkFonts.bold, fontSize: fs, lineHeight: fs + 1, color: c.ink, includeFontPadding: false }}>
              {order.indexOf(i) + 1}
            </Text>,
          );
      }),
    );
    out.push(svg(g), ...letters, ...nums);
    if (x[3] === 0) {
      let y = gy + 20;
      order.forEach((i, n) => {
        if (y >= ar) return;
        const w = cw[i];
        out.push(T(c, leftW + 30, y, `${n + 1} ${w.down ? "↓" : "→"}`, "B18", { w: 80 }));
        out.push(T(c, leftW + 30, y + 26, crossDef(cw, i, wordsEn), "R18", { w: W - M - leftW - 30 }));
        y += 70;
      });
    }
    const inf = info(d, o, wordsEn);
    out.push(T(c, W / 2, area - 22, `${hm(d.hour, d.minute)}${inf ? SEP + inf : ""}`, "B18", { w: W - 2 * M, align: "center" }));
    return out;
  }

  if (style === "ticket") {
    // x0 bande noire · x1 trou du poinçon · x2 police · x3 coins · x4 ligne et date en bas
    const [w2, w3] = timeWords(d.hour, d.minute, wordsEn);
    const tw = W - 2 * M - 40, th = Math.min(300, area - 120);
    const tx = (W - tw) / 2, ty = (area - th) / 2 - (x[4] === 0 ? 14 : 0);
    const g: React.ReactNode[] = [
      <Rect key="t" x={tx + 2} y={ty + 2} width={tw - 4} height={th - 4} rx={x[3] === 0 ? 20 : 0} fill="none" stroke={c.ink} strokeWidth={4} />,
    ];
    if (x[1] === 0) g.push(<Circle key="hole" cx={tx + tw - 50} cy={ty + 42} r={15} fill="none" stroke={c.ink} strokeWidth={3} />);
    if (x[0] === 0) g.push(<Rect key="band" x={tx + 4} y={ty + th - 56} width={tw - 8} height={22} fill={c.ink} />);
    out.push(svg(g));
    out.push(T(c, tx + 34, ty + 46, "T I C K E T", "B14", { w: 200 }));
    const maxW = tw - 70;
    const big = 2 * textW(w2, "B24") <= maxW && 2 * textW(w3, "B24") <= maxW;
    // (la police « classique » de l'objet : l'aperçu garde la police de l'appli)
    const line = (s: string, y: number) => T(c, tx + 34, y, s, big ? "N42" : "B24", { w: maxW });
    out.push(line(w2, ty + (big ? 132 : 112)));
    if (w3) out.push(line(w3, ty + (big ? 202 : 156)));
    if (x[4] === 0) {
      let s = o.show_date ? `${wordsEn ? "valid " : "valable le "}${dateText(d, o, wordsEn)}` : "";
      if (d.metro) s += `${s ? " · " : ""}${wordsEn ? "line" : "ligne"} ${d.metro.code}`;
      if (o.show_weather && d.weather?.now != null) s += `${s ? " · " : ""}${tempTxt(o, d.weather.now)}`;
      if (s) out.push(T(c, tx + 34, ty + th + 34, s, "R18", { w: tw - 68 }));
    }
    return out;
  }

  if (style === "frise") {
    // x0 début · x1 le jour en épais · x2 heure · x3 tes rendez-vous · x4 heures du soleil
    const start = x[0] === 1 ? 360 : 0;
    const x0 = M + 10, x1 = W - M - 10, ay = 300;
    const X = (min: number) => x0 + ((x1 - x0) * (((min - start) % 1440) + 1440) % 1440) / 1440;
    const g: React.ReactNode[] = [<Rect key="axis" x={x0} y={ay} width={x1 - x0} height={3} fill={c.ink} />];
    for (let h = 0; h <= 24; h += 3) g.push(<Rect key={`t${h}`} x={x0 + ((x1 - x0) * h) / 24 - 1} y={ay - 8} width={3} height={19} fill={c.ink} />);
    const toMin = (s?: string) => {
      const m = /^(\d+):(\d+)/.exec(s ?? "");
      return m ? +m[1] * 60 + +m[2] : -1;
    };
    const rise = toMin(d.sun?.rise), set = toMin(d.sun?.set);
    if (x[1] === 0 && rise >= 0 && set > rise) {
      const a = X(rise), b = X(set);
      if (b > a) g.push(<Rect key="day" x={a} y={ay - 7} width={b - a} height={17} fill={c.ink} />);
      else g.push(<Rect key="d1" x={a} y={ay - 7} width={x1 - a} height={17} fill={c.ink} />, <Rect key="d2" x={x0} y={ay - 7} width={b - x0} height={17} fill={c.ink} />);
    }
    if (x[3] === 0) (d.events ?? []).forEach((e, i) => g.push(<Rect key={`e${i}`} x={X(e.m) - 3} y={ay - 44} width={7} height={26} fill={c.ink} />));
    const nx = X(d.hour * 60 + d.minute);
    g.push(<Polygon key="now" points={`${nx - 11},${ay - 34} ${nx + 11},${ay - 34} ${nx},${ay - 16}`} fill={c.ink} />);
    out.push(svg(g));
    out.push(x[2] === 0 ? T(c, M, 140, hm(d.hour, d.minute), "N58", { w: 400 }) : T(c, M, 110, hm(d.hour, d.minute), "B24", { w: 300 }));
    const dayName = (daysEn ? DAYS_EN : DAYS_FR)[d.weekday];
    if (o.show_date) out.push(T(c, W - M, 92, `${dayName} ${d.day}`.toUpperCase(), "B18", { w: 300, align: "right" }));
    if (o.show_weather && d.weather?.now != null) out.push(T(c, W - M, 122, tempTxt(o, d.weather.now), "R18", { w: 200, align: "right" }));
    for (let h = 0; h <= 24; h += 3) {
      let lab = (h + start / 60) % 24;
      if (h === 24 && start === 0) lab = 24;
      out.push(T(c, x0 + ((x1 - x0) * h) / 24, ay + 40, `${lab}h`, "R14", { w: 60, align: "center" }));
    }
    if (x[3] === 0) (d.events ?? []).forEach((e) => out.push(T(c, X(e.m), ay - 56, e.t, "B14", { w: 130, align: "center" })));
    if (x[4] === 0 && rise >= 0 && d.sun) {
      let l = `${daysEn ? "Sun" : "Soleil"} ${d.sun.rise} – ${d.sun.set}`;
      if (x[1] === 0 && !(o.show_metro && d.metro)) l += daysEn ? " · the thick line is the day" : " · le trait épais, c’est le jour";
      out.push(T(c, M, area - 30, l, "R18", { w: W - 2 * M }));
    }
    return out;
  }

  if (style === "pourcent") {
    // x0 barre · x1 pourcentage · x2 compter depuis · x3 ce qu'il reste · x4 heure
    const from = x[2] === 1 ? 6 : 0;
    const p = dayPercent(d.hour, d.minute, from);
    out.push(T(c, M, 76, daysEn ? "THE DAY IS" : "LA JOURNÉE EST PASSÉE À", "B18", { w: W - 2 * M }));
    const pc = `${p} %`;
    out.push(x[1] === 0 ? T(c, M, 230, pc, "N84", { w: W - 2 * M }) : T(c, M, 190, pc, "N58", { w: W - 2 * M }));
    if (daysEn) out.push(T(c, M + 10 + (x[1] === 0 ? 2 * textW(pc, "N42") : textW(pc, "N58")), x[1] === 0 ? 230 : 190, "done", "B24", { w: 200 }));
    const bx = M, by = 290, bw = W - 2 * M, bh = 34;
    const g: React.ReactNode[] = [];
    if (x[0] === 0) {
      g.push(<Rect key="o" x={bx + 1.5} y={by + 1.5} width={bw - 3} height={bh - 3} rx={bh / 2 - 1.5} fill="none" stroke={c.ink} strokeWidth={3} />);
      const fw = ((bw - 12) * p) / 100;
      if (fw > bh - 12) g.push(<Rect key="f" x={bx + 6} y={by + 6} width={fw} height={bh - 12} rx={(bh - 12) / 2} fill={c.ink} />);
    } else {
      const seg = 24, gap = 6, sw = (bw - (seg - 1) * gap) / seg, lit = Math.floor((p * seg) / 100);
      for (let i = 0; i < seg; i++)
        g.push(<Rect key={`s${i}`} x={bx + i * (sw + gap) + (i < lit ? 0 : 1)} y={by + (i < lit ? 0 : 1)} width={sw - (i < lit ? 0 : 2)} height={bh - (i < lit ? 0 : 2)} fill={i < lit ? c.ink : "none"} stroke={c.ink} strokeWidth={i < lit ? 0 : 2} />);
    }
    out.push(svg(g));
    const left = 1440 - ((d.hour * 60 + d.minute - from * 60 + 1440) % 1440);
    let l = x[4] === 0 ? hm(d.hour, d.minute) : "";
    if (x[3] === 0) {
      const r = daysEn
        ? `still ${Math.floor(left / 60) ? `${Math.floor(left / 60)} h ` : ""}${left % 60} min before tomorrow`
        : `encore ${Math.floor(left / 60) ? `${Math.floor(left / 60)} h ${pad(left % 60)}` : `${left % 60}`} avant demain`;
      l += `${l ? SEP : ""}${r}`;
    }
    if (l) out.push(T(c, M, 380, l, "R24", { w: W - 2 * M }));
    const inf = info(d, o, daysEn);
    if (inf) out.push(T(c, M, 420, inf, "R18", { w: W - 2 * M }));
    return out;
  }
  return null;
}

/** « Prochain métro » : la pastille de la ligne et les minutes, en bas à droite (tous les cadrans) */
export function metroCorner(c: Ctx, d: ClockData, o: ClockOptions, style: ClockStyle): React.ReactNode[] {
  if (!o.show_metro || !d.metro || d.metro.minutes < 0 || d.metro.minutes > 99) return [];
  if (style === "grid" || ["nouveau", "cartouche", "muguet", "plaque", "indicateur"].includes(style)) return [];
  // le badge de la ligne : une pilule noire à la taille du numéro, le numéro centré dedans, posée sur la même ligne
  // que « 6 min » (même dessin que drawNextMetroCorner de l'objet)
  const t = `${d.metro.minutes} min`;
  const tw = textW(t, "B18");
  const x = W - M - 6 - tw, y = H - 24;
  const bw = Math.max(36, textW(d.metro.code, "B18") + 20), bh = 28, bx = x - 10 - bw;
  return [
    <View key={key()} style={{ position: "absolute", left: bx, top: y - 21, width: bw, height: bh, borderRadius: bh / 2, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: inkFonts.bold, fontSize: 17, lineHeight: 20, color: c.paper, includeFontPadding: false }}>{d.metro.code}</Text>
    </View>,
    T(c, x, y, t, "B18", { w: tw + 10 }),
  ];
}
