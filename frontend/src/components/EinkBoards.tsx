// V14 (ARCH-02) : les tableaux entiers de l'objet : Magazine et le trajet « En route ». Quai, Tableau, Londres et Gare sont
// dans EinkInfo.tsx (OBJ-03).
import React from "react";
import { Text, View } from "react-native";
import { ResolvedWidget, TransitEntry, TransitMode } from "@/src/api";
import { AlertBand, MessageOnRule, type BarItem } from "@/src/components/EinkWidgets";
import { Badge, PX, PY, Rule, S, SCREEN_H, SCREEN_W, T, badgeW, key, minNum, minUnit, mode, ok, textW, type Ctx } from "@/src/components/EinkCore";

// Bas des styles Magazine et En route : la perturbation en bandeau noir tout en bas, le message sur un trait
// juste au-dessus (drawBands de l'objet). Renvoie la hauteur réservée.
type Bands = { banner?: BarItem | null; message?: string | null };
const bandsReserve = (b: Bands) => (b.banner ? 44 : 0) + (b.message ? 38 : 0);
function BandsNodes(c: Ctx, b: Bands): React.ReactNode[] {
  const bottom = SCREEN_H - 14;
  const out: React.ReactNode[] = [];
  if (b.banner) out.push(AlertBand(c, bottom - 13, b.banner));
  if (b.message) {
    const ry = b.banner ? bottom - 52 : bottom - 16;
    out.push(Rule(c, ry), MessageOnRule(c, ry, b.message));
  }
  return out;
}

// ------------------------------------------------------------------ styles de l'écran Transport (comme drawBoard / drawLondon de l'objet)
export type BoardStyle = "epure" | "tableau" | "londres" | "gare" | "quai" | "magazine";
export const box = (c: Ctx, x: number, y: number, w: number, h: number) => (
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
const hline = (c: Ctx, x: number, y: number, w: number, h = 1) => <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, backgroundColor: c.ink }} />;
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
export function Magazine(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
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
export function Trip(c: Ctx, tp: TripView, bands: Bands = {}) {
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
