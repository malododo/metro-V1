// V14 (ARCH-02) : les cases de l'écran de l'objet : horloge, météo, agenda, listes, alertes…
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";
import { Alert, InfoBarItem, ResolvedWidget } from "@/src/api";
import { BIG, Badge, CAP, CARDS_AIR, CARDS_BLACK, CARDS_DASH, CARDS_FRAME, CARDS_LINES, CARDS_SHADOW, CARDS_TAG, CASE_STYLE, COLS, FRAME_R, FRAME_X, FRAME_Y, GAP, Icon, NextW, PX, S, SCREEN_W, T, TILE_W, TransitW, VG, cellW, cellX, dir, fmtOf, fontStyle, key, leaveText, mode, shrink, stripBase, textW, tileOf, type Ctx, type Fmt, type FontKey, setCaseStyle, setTileW } from "@/src/components/EinkCore";
import { box } from "@/src/components/EinkBoards";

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
export const L = (c: Ctx, x: number, y: number, w: number, s: React.ReactNode, f: FontKey, right = false) => {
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

export const setFramesOff = (off: boolean) => void (FRAMES_OFF = off);
export let FRAMES_OFF = false; // éditeur : ses propres cadres suffisent
// 10.0 · filets fins : un trait d'un pixel entre deux cases voisines (drawFilets de l'objet)
export function Filets(c: Ctx, ws: ResolvedWidget[], footer: boolean, rowTop: (y: number) => number): React.ReactNode[] {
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
export function Widget(c: Ctx, wd: ResolvedWidget, footer: boolean, rowTop: (y: number) => number, rowsH: (y: number, h: number) => number): React.ReactNode[] {
  setTileW(cellW(wd.w));
  const st = (wd as any).style ?? (wd.type === "transit" || wd.type === "next" ? (wd as any).settings?.style : null);
  setCaseStyle(st === "compact" ? 1 : st === "detail" ? 2 : 0);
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
    setTileW(0);
    setCaseStyle(0);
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
export function AlertBand(c: Ctx, y: number, a: BarItem, canGrow: boolean) {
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
export function MessageOnRule(c: Ctx, y: number, msg: string) {
  return (
    <View key={key()} style={{ position: "absolute", left: 0, width: SCREEN_W, top: y - 14, height: 28, alignItems: "center" }}>
      <Text numberOfLines={1} style={[fontStyle("B18", c.ink), { maxWidth: SCREEN_W - 2 * PX - 120, backgroundColor: c.paper, paddingHorizontal: 16 }]}>
        {msg}
      </Text>
    </View>
  );
}
