// V14 (ARCH-02) : les tableaux entiers de l'objet : Quai, Magazine, Tableau, Londres, Gare, et le trajet.
import React from "react";
import { Text, View } from "react-native";
import { ResolvedWidget, TransitEntry, TransitMode } from "@/src/api";
import { AlertBand, L, MessageOnRule, type BarItem } from "@/src/components/EinkWidgets";
import { Badge, PX, PY, Rule, S, SCREEN_H, SCREEN_W, T, badgeW, capOf, key, leaveTextE, minNum, minUnit, minWithUnit, mode, ok, textW, type Ctx, type FontKey } from "@/src/components/EinkCore";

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
const subOf = (e: Partial<TransitEntry>, good: boolean) => `${e.station ?? ""}${good && e.leave != null ? `  ·  ${leaveTextE(e)}` : ""}`;
const thenOf = (e: Partial<TransitEntry>, n: number) => ((e.following ?? []).length ? `Puis ${(e.following ?? []).slice(0, n).join("  ·  ")}` : "");
const hline = (c: Ctx, x: number, y: number, w: number, h = 1) => <View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, backgroundColor: c.ink }} />;
// ------------------------------------------------------------------ 10.0 · thèmes (comme drawQuai, drawMagazine)
// Quai : bandeau noir (l'heure, le jour, la météo), puis une rangée par ligne : pastille, DESTINATION, la minute, la suivante
export function Quai(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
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

// Tableau des départs : 1 à 4 transports (1 : tout l'écran ; 2 : deux grandes rangées ; 3-4 : une rangée par ligne)
export function Board(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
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
export function London(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}) {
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
export function Gare(c: Ctx, widgets: ResolvedWidget[], g: GareView | undefined, bands: Bands = {}) {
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
