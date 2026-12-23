// V14 (ARCH-02) : les cases de l'écran de l'objet : horloge, météo, agenda, listes, alertes…
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";
import { Alert, InfoBarItem, ResolvedWidget } from "@/src/api";
import { Badge, CARDS_AIR, CARDS_BLACK, CARDS_DASH, CARDS_FRAME, CARDS_LINES, CARDS_SHADOW, CARDS_TAG, COLS, FRAME_R, FRAME_X, FRAME_Y, GAP, Icon, NextW, PX, S, SCREEN_W, T, TransitW, VG, cellW, cellX, dir, fmtOf, fontSize, fontStyle, key, leaveText, mode, stripBase, textW, tileOf, type Ctx, type Fmt, type FontKey, setCaseStyle, setTileW } from "@/src/components/EinkCore";
import { Tile, hasTile } from "@/src/components/EinkTiles";

type WxItem = { label: string; icon: string; t: string };
function wxItems(d: any, max: number): WxItem[] {
  const wx = d.weather;
  if (!wx) return [];
  if (d.mode === "day" && wx.day) return [{ label: "", icon: wx.day.icon, t: `${wx.day.min}° / ${wx.day.max}°` }];
  if (d.mode === "halves") return (wx.halves ?? []).slice(0, 2).map((h: any, i: number) => ({ label: i === 0 ? "Matin" : "Ap.-midi", icon: h.icon, t: `${h.temperature}°` }));
  if (d.mode === "hourly") return (wx.hourly ?? []).slice(0, max).map((h: any) => ({ label: h.label, icon: h.icon, t: `${h.temperature}°` }));
  return [{ label: "", icon: wx.icon, t: `${wx.temperature}°` }];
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
const GLYPH: Record<string, any> = { c: "calendar", b: "cake", s: "sun", h: "clock", a: "triangle-alert", v: "bike", g: "hourglass", m: "moon", q: "quote", w: "wind", t: "square-check", e: "mail", k: "house", n: "message-circle", u: "sunrise", p: "party-popper" };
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
export function cardHead(c0: Ctx, out: React.ReactNode[], x: number, y: number, w: number, h: number, g: string, label: string, right = "") {
  let rw = right ? textW(right, "R14") * 1.06 + 6 : 0;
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
export const cardEmpty = (c: Ctx, x: number, y: number, w: number, h: number, top: number, s: string) =>
  L(c, x, h >= TALL_H ? top + 34 : y + 50, w, s, h >= TALL_H ? "R18" : "B18");

// ------------------------------------------------------------------ le pied de page : chaque case sur une seule ligne
// (les autres tailles sont dessinées par EinkTiles). Comme drawStrip de l'objet.
const agendaWhen = (e: any) => (e.time ? (e.day ? `${e.day} ${e.time}` : e.time) : e.day || "Aujourd’hui");
const MO = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
function bdayWhen(b: any) {
  if (b.days === 0) return "aujourd’hui";
  if (b.days === 1) return "demain";
  if (b.days < 7) return `dans ${b.days} j`;
  return `${b.day} ${MO[(b.month ?? 1) - 1] ?? ""}`;
}
function Strip(c: Ctx, type: string, d: any, x: number, y: number, w: number, h: number, right: boolean): React.ReactNode[] {
  const base = stripBase(y, h);
  switch (type) {
    case "clock": {
      const t: string = d.time ?? "", city: string = d.city ?? "", away = !!city && city !== "Paris", label = away ? city : d.show_date ? d.date ?? "" : "";
      if (right) return [T(c, x + w, base, <>{label ? S(c, `${label}   `, "R18") : null}{t}</>, "B24", { w, align: "right" })];
      return [T(c, x, base, <>{t}{label ? S(c, `   ${label}`, "R18") : null}</>, "B24", { w })];
    }
    case "weather": {
      const precip: string = d.precip ?? "", pw = precip ? textW(precip, "R18") + 24 : 0; // « Pluie vers 17h »
      const { nodes, total } = weatherLine(c, d, 6, right ? x + pw : x, base, w - pw, right, "B24", "R18");
      if (!pw || !total) return nodes;
      return [...nodes, right ? T(c, x + w - total - 24, base, precip, "R18", { w: 300, align: "right" }) : T(c, x + total + 24, base, precip, "R18", { w: 300 })];
    }
    case "alerts": {
      const a = (d.items ?? [])[0];
      if (!a) return []; // trafic normal : rien à dire
      const head = `${a.kind === "travaux" ? "Travaux" : "Perturbation"}${a.line_labels?.length ? ` · ${a.line_labels[0]}` : ""}`;
      return [
        <View key={key()} style={{ position: "absolute", left: x, top: base - 24 }}>
          <Lucide name="triangle-alert" size={24} color={c.ink} />
        </View>,
        L(c, x + 32, base, w - 32, `${head} · ${a.short || a.text}`, "B18"),
      ];
    }
    case "velib": {
      const st = d.station;
      if (!st) return [T(c, x, base, "Vélib’ : choisissez une station", "R14", { w })];
      const eb = st.ebike ?? 0, n = (st.mechanical ?? 0) + eb;
      return [T(c, x, base, <>{`${n} ${n > 1 ? "vélos" : "vélo"}`}{S(c, `   dont ${eb} élec.`, "R18")}</>, "B24", { w })];
    }
    case "agenda": {
      const e = (d.events ?? [])[0];
      if (!e) return [];
      const when = agendaWhen(e), ww = textW(when, "B24") + 14;
      return [T(c, x, base, when, "B24"), T(c, x + ww, base, e.title, "R18", { w: w - ww })];
    }
    case "birthday": {
      const b = (d.next ?? [])[0];
      if (!b) return [];
      return [T(c, x, base, `${b.days === 0 ? `Anniversaire de ${b.name}` : `${b.name} · ${bdayWhen(b)}`}${b.age ? ` · ${b.age} ans` : ""}`, "B24", { w })];
    }
    case "countdown": {
      const title: string = d.title || "Compte à rebours", days: number | null = d.days ?? null;
      if (days == null) return [];
      return [L(c, x, base, w, days === 0 ? `${title} : aujourd’hui !` : days > 0 ? `${title}${days === 1 ? " demain" : ` dans ${days} jours`}` : `${title} : passé`, "B24")];
    }
    case "month": return [L(c, x, base, w, d.label ?? "", "B24")];
    case "sky": return d.sun ? [L(c, x, base, w, `Soleil ${d.sun.rise} - ${d.sun.set}${d.day_length ? ` · ${d.day_length}` : ""}`, "B24")] : [];
    default: return [L(c, x, base, w, d.strip ?? "", "B24")]; // pensée, air, fériés, à faire, maison, mails, messages
  }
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
  // V14 (OBJ-05) : chaque case a son dessin à chaque taille (EinkTiles). Deux exceptions : le pied de page, sur une ligne,
  // et le transport en grand de l'écran Épuré, au-dessus de ce pied de page
  const big = footer && wd.h === 3 && (wd.type === "transit" || wd.type === "next") && (wd.w >= 3 || (wd.w === 2 && (wd.type === "next" || (d.entries ?? []).length < 2)));
  if (wd.type !== "transit" && wd.type !== "next" && hasTile(wd.type)) return f === "strip" ? Strip(c, wd.type, d, x, y, w, h, right) : Tile(c, { type: wd.type, d, x, y, w, h, gw: wd.w, gh: wd.h });
  if (f !== "strip" && !big && hasTile(wd.type)) return Tile(c, { type: wd.type, d, x, y, w, h, gw: wd.w, gh: wd.h });
  switch (wd.type) {
    case "transit": return TransitW(c, d.entries ?? [], f, x, y, w, h);
    case "next": return NextW(c, d, f, x, y, w, h);
    case "text": return TextW(c, d, f, x, y, w, h);
    case "station":
      return [Badge(c, x, y + 20, f === "strip" ? 14 : 20, d.line?.code ?? "?", mode(d)), T(c, x + 52, y + 29, d.station ?? "", "B24", { w: w - 52 }), ...(f !== "strip" ? [dir(c, x, y + 70, w, d, "R18")] : [])];
    default: {
      const s = wd.type === "leave" ? leaveText(d.minutes) : `Puis ${(d.times ?? []).join("  ·  ")}`;
      return [T(c, right ? x + w : x, f === "strip" ? stripBase(y, h) : y + 30, s, "B24", { w, align: right ? "right" : "left" })];
    }
  }
}

// V14 (OBJ-02, maquette A validée le 22/12) : l'info du moment, sur une seule ligne, dans une pilule aux bouts entièrement
// arrondis (comme drawAlertBand de l'objet) : noire, seulement pour une perturbation (OBJ-03 : un rendez-vous s'écrit sur le trait). La phrase courte vient du serveur ; elle rétrécit un peu plutôt que d'être coupée.
export type BarItem = Alert | InfoBarItem;
// 34 px de haut, un peu plus quand le texte choisi est grand (les jambages restaient dehors), toujours centré au même endroit
const barH = (f: FontKey) => Math.max(34, Math.round(fontSize(f) * 1.5));
const pill = (y: number, f: FontKey) => ({ position: "absolute" as const, left: PX, top: y - 4 - barH(f) / 2, width: SCREEN_W - 2 * PX, height: barH(f), borderRadius: barH(f) / 2, flexDirection: "row" as const, alignItems: "center" as const, gap: 10, paddingHorizontal: 18 });
// « Partir à 13:10  ·  Révision chimie » : le rendez-vous, au milieu du trait
export function eventText(a: BarItem): string {
  if (a.kind !== "event") return "";
  const late = a.leave_ts != null && Date.now() / 1000 >= a.leave_ts;
  return `${a.leave ? (late ? "Partez maintenant" : `Partir à ${a.leave}`) : a.time}  ·  ${a.title}`;
}
export function AlertBand(c: Ctx, y: number, a: BarItem) {
  if (a.kind === "event") return null; // le rendez-vous s'écrit sur le trait (eventText, OBJ-03)
  const works = a.kind === "travaux" || (a.kind === "alert" && a.cause === "travaux");
  const brief = a.short || a.text, one = a.kind === "alert" && a.line_codes?.length === 1 && brief && !/ligne /i.test(brief) ? a.line_codes[0] : null;
  const full = one ? `Ligne ${one} : ${brief[0].toLowerCase()}${brief.slice(1)}` : brief; // on sait laquelle
  const tiny = a.tiny || brief;
  const head = works && !/^travaux/i.test(tiny) ? "Travaux · " : "";
  const room = SCREEN_W - 2 * PX - 70;
  const cands: [string, FontKey][] = [[head + full, one ? "R14" : "B14"], [head + full, "R14"], [head + tiny, "B14"], [head + tiny, "R14"], [tiny, "B14"], [tiny, "R14"]];
  const [s, f] = cands.find(([x, k]) => textW(x, k) <= room) ?? [tiny, "R14"];
  return (
    <View key={key()} style={[pill(y, f), { backgroundColor: c.ink }]} testID="eink-alert-band">
      <Lucide name="triangle-alert" size={20} color={c.paper} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[fontStyle(f, c.paper), { flex: 1, lineHeight: undefined }]}>
        {s}
      </Text>
    </View>
  );
}
// Message du téléphone : posé au milieu du trait, en gras, sans cadre
export function MessageOnRule(c: Ctx, y: number, msg: string) {
  return (
    <View key={key()} style={{ position: "absolute", left: 0, width: SCREEN_W, top: y - 14, height: 28, alignItems: "center" }}>
      <Text numberOfLines={1} style={[fontStyle("B18", c.ink), { maxWidth: SCREEN_W - 2 * PX - 90, backgroundColor: c.paper, paddingHorizontal: 16 }]}>
        {msg}
      </Text>
    </View>
  );
}
