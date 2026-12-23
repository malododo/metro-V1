// V14 (OBJ-05, maquettes validées le 23/12) : les cases de l'écran, dessinées pour chacune des 16 tailles (de 1 × 1 à 4 × 4).
// Règle : le texte grandit avec la case ; quand la place manque, on montre moins de choses, jamais un mot coupé.
// Même code, ligne pour ligne, que esp32/metro_display/tiles_v14.h : toute correction se fait dans les deux.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";
import { MODE_WORD, TransitEntry, TransitMode } from "@/src/api";
import { inkFonts } from "@/src/theme";
import { CASE_STYLE, Icon, capOf, fontStyle, key, leaveTextE, liveMarkW, minNum, minUnit, mode, ok, textBump, withBaseText, type Ctx } from "@/src/components/EinkCore";
import { cardEmpty, cardHead } from "@/src/components/EinkWidgets";

// ------------------------------------------------------------------ mesures
// Largeur de chaque lettre (Inter, en centièmes du corps), de l'espace au tilde ; les accents comme leur lettre
const WR = [28,29,47,63,64,98,64,30,36,36,50,66,29,46,29,36,63,41,61,62,65,59,62,57,62,62,29,30,66,66,66,51,97,69,65,73,72,60,59,75,74,27,57,67,57,90,75,76,64,76,64,64,65,74,69,99,68,68,63,36,36,36,47,46,32,56,61,57,61,58,37,61,59,24,24,55,24,88,59,60,61,61,38,53,33,59,56,82,55,56,55,43,33,43,66];
const WB = [24,34,55,65,65,102,67,34,38,38,56,68,33,47,33,39,67,43,63,65,68,62,65,58,65,65,33,34,68,68,68,56,102,75,66,74,72,61,59,75,75,28,58,72,57,93,76,77,65,78,66,65,67,73,75,104,74,73,66,38,39,38,49,48,37,58,63,59,63,60,40,63,62,27,27,58,27,91,62,61,63,63,41,56,37,62,60,85,58,60,57,47,37,47,68];
const plain = (s: string) => s.replace(/\u00a0/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/[«»]/g, "o").replace(/·/g, ".").replace(/→/g, "MM");
const em = (s: string, bold: boolean) => {
  let w = 0;
  for (const ch of plain(s)) w += (bold ? WB : WR)[ch.charCodeAt(0) - 32] ?? 62;
  return w / 100;
};
// Six tailles de texte (hauteur des capitales, en pixels de l'écran) : 14, 18, 24 (elles suivent « Taille du texte »),
// puis les trois mêmes dessinées deux fois plus grandes (28, 36, 48), comme sait le faire l'objet
// (6 : une taille de plus, 21, pour les textes sous un nom de Quai et de Tableau ; seule la police d'origine l'a sur l'objet)
const CAPS = [14, 18, 24, 28, 36, 48, 21];
export const cap = (l: number) => (l < 3 ? capOf((["R14", "R18", "R24"] as const)[l]) : l === 6 && inkFonts.bold !== "Inter-Bold" ? 18 : CAPS[l]);
const wide = () => (inkFonts.bold === "Inter-Bold" ? 1 : inkFonts.bold === "monospace" ? 1.12 : 1.06); // les autres polices de l'écran
export const tw = (s: string, l: number, bold: boolean) => Math.ceil(em(s, bold) * (cap(l) / 0.727) * wide()) + 1;
const lh = (l: number) => Math.round(cap(l) * 1.72);
// Grands chiffres : 184, 156, 116, 84, 58, 42 px ; avec « ° », seulement 116, 84, 58 et 42 (polices de l'objet)
const NCAPS = [184, 156, 116, 84, 58, 42];
export const nw = (s: string, c: number) => Math.ceil((em(s, true) - s.length * 0.05) * (c / 0.727));
export function numCap(s: string, max: number, w: number) {
  const digits = /^[0-9:.-]*$/.test(s);
  for (const c of NCAPS) if (c <= max && (digits || c < 150) && nw(s, c) <= w) return c;
  return 42;
}

// ------------------------------------------------------------------ dessin
let C: Ctx = { ink: "#000", paper: "#fff" };
let O: React.ReactNode[] = [];
type Al = 0 | 1 | 2; // gauche, centre, droite
export function cut(s: string, l: number, bold: boolean, w: number) {
  if (tw(s, l, bold) <= w) return s;
  let t = s;
  while (t.length > 1 && tw(t, l, bold) > w) t = t.slice(0, -1);
  const sp = t.lastIndexOf(" ");
  if (sp > 0) t = t.slice(0, sp);
  t = t.replace(/[\s,;:·.-]+$/, "");
  while (/ (et|de|du|des|la|le|les|à|au|aux|entre|pour|sur|en|par|chez)$/i.test(t)) t = t.replace(/ \S+$/, "").replace(/[\s,;:·-]+$/, "");
  return t;
}
// Texte sur sa ligne de base ; w > 0 : une taille en dessous s'il ne tient pas, puis coupé à la fin d'un mot
export function tx(x: number, base: number, s: string, l: number, bold = false, al: Al = 0, w = 0, ink = C.ink): number {
  if (!s) return 0;
  if (w > 0 && tw(s, l, bold) > w) {
    const less = l === 6 ? 1 : l - 1;
    if (l > 0 && l !== 3 && tw(s, less, bold) <= w) l = less;
    else s = cut(s, l, bold, w);
  }
  const fs = cap(l) / 0.727, W = tw(s, l, bold), b = W + 24;
  O.push(
    <Text key={key()} numberOfLines={1} ellipsizeMode="clip"
      style={[fontStyle(bold ? "B18" : "R18", ink), { position: "absolute", fontSize: fs, lineHeight: fs * 1.21, left: al === 0 ? x : al === 1 ? x - b / 2 : x - b, top: base - fs * 0.969, width: b, textAlign: al === 0 ? "left" : al === 1 ? "center" : "right" }]}>
      {s}
    </Text>,
  );
  return W;
}
export function num(x: number, base: number, s: string, c: number, al: Al = 0, ink = C.ink): number {
  const fs = c / 0.727, W = nw(s, c), b = W + 40;
  O.push(
    <Text key={key()} numberOfLines={1} ellipsizeMode="clip"
      style={[fontStyle("N58", ink), { position: "absolute", fontSize: fs, lineHeight: fs * 1.21, letterSpacing: -fs * 0.05, left: al === 0 ? x - fs * 0.03 : al === 1 ? x - b / 2 : x - b, top: base - fs * 0.969, width: b, textAlign: al === 0 ? "left" : al === 1 ? "center" : "right" }]}>
      {s}
    </Text>,
  );
  return W;
}
export const box = (x: number, y: number, w: number, h: number, r = 0, fill = true, ink = C.ink, dash = false) =>
  void O.push(<View key={key()} style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: r, ...(fill ? { backgroundColor: ink } : { borderWidth: 2, borderColor: ink, ...(dash ? { borderStyle: "dashed" as const } : null) }) }} />);
const disc = (cx: number, cy: number, r: number, ink = C.ink) => box(cx - r, cy - r, 2 * r, 2 * r, r, true, ink);
function seg(x0: number, y0: number, x1: number, y1: number, t: number) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  O.push(<View key={key()} style={{ position: "absolute", left: (x0 + x1) / 2 - L / 2, top: (y0 + y1) / 2 - t / 2, width: L, height: t, borderRadius: t / 2, backgroundColor: C.ink, transform: [{ rotate: `${Math.atan2(y1 - y0, x1 - x0)}rad` }] }} />);
}
// Petits dessins (Lucide) : 24 ou 32 px, et le double ; sur l'objet, les mêmes dessins en noir et blanc (icons_v14.h)
const PIC: Record<string, any> = {
  trash: "trash-2", sprout: "sprout", shirt: "shirt", cart: "shopping-cart", brush: "brush", food: "utensils", paw: "paw-print", bed: "bed", check: "check", cake: "cake", party: "party-popper",
  calendar: "calendar", mail: "mail", alert: "triangle-alert", bike: "bike", zap: "zap", parking: "circle-parking", sunrise: "sunrise", sunset: "sunset", sun: "sun", moon: "moon", trend: "trending-up", hourglass: "hourglass", wind: "wind", message: "message-circle", radio: "radio",
};
export const pic = (n: string, x: number, y: number, s: number, ink = C.ink) => {
  O.push(<View key={key()} style={{ position: "absolute", left: x, top: y }}><Lucide name={PIC[n] ?? "check"} size={s} color={ink} /></View>);
};
const picS = (l: number) => (cap(l) < 18 ? 24 : 32);
// Pastille de ligne à la taille du texte (l), centrée en hauteur sur cy
const bdH = (l: number) => (cap(l) < 18 ? 30 : cap(l) < 24 ? 38 : 46);
const bdW = (code: string, m: TransitMode, l: number) => Math.max(bdH(l), tw(code, l, true) + (m === "metro" || m === "rer" ? 12 : 20));
function bd(x: number, cy: number, code: string, m: TransitMode, l: number) {
  const h = bdH(l), w = bdW(code, m, l);
  box(x, cy - h / 2, w, h, m === "metro" ? h / 2 : m === "rer" ? 9 : m === "train" ? 10 : 6);
  tx(x + w / 2, cy + cap(l) / 2, code, l, true, 1, 0, C.paper);
  return w;
}
// Un texte sur plusieurs lignes, sans jamais couper un mot : ses lignes à cette taille, ou null s'il ne tient pas
export function wrap(s: string, l: number, bold: boolean, w: number, max: number): string[] | null {
  const out: string[] = [];
  let cur = "";
  for (const wd of s.split(" ")) {
    if (tw(wd, l, bold) > w) return null;
    const t = cur ? `${cur} ${wd}` : wd;
    if (cur && tw(t, l, bold) > w) { out.push(cur); cur = wd; } else cur = t;
  }
  if (cur) out.push(cur);
  return out.length <= max ? out : null;
}
// Le même, coupé à « max » lignes à la fin d'un mot quand il est trop long
export function wrapCut(s: string, l: number, bold: boolean, w: number, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const wd0 of s.split(" ")) {
    let wd = wd0;
    while (wd.length > 3 && tw(wd, l, bold) > w) wd = wd.slice(0, -1); // un mot plus large que la case : rien d'autre à faire
    const t = cur ? `${cur} ${wd}` : wd;
    if (cur && tw(t, l, bold) > w) { out.push(cur); cur = wd; } else cur = t;
  }
  if (cur) out.push(cur);
  if (out.length > max) { out.length = max; out[max - 1] = cut(`${out[max - 1]} x`, l, bold, tw(`${out[max - 1]} x`, l, bold) - 1); }
  return out;
}

// ------------------------------------------------------------------ une liste : des rangées réparties sur la hauteur
type Row = {
  l?: string; b?: boolean; mid?: string; // le nom (en gras), et une précision à sa suite
  r?: string; rb?: boolean; s?: string; wr?: boolean; // à droite ; dessous (sur plusieurs lignes)
  t?: string; dot?: boolean; // l'heure, en colonne ; un point : toute la journée
  p?: string; c?: number; bc?: string; bm?: TransitMode; // un dessin, une case à cocher ou une pastille devant
  n?: string; u?: string; // des minutes en grand à droite
  sec?: boolean; // « DEMAIN » : le titre d'une partie
  inv?: boolean; // en blanc sur noir
  w?: boolean; // ligne perturbée : un petit triangle après le nom
};
const sub = (l: number) => Math.max(0, l - 1);
const nCap = (l: number) => (cap(l) >= 24 ? 58 : 42);
const lead = (r: Row, l: number, tcol: number) =>
  r.p ? picS(l) + 10 : r.c != null ? cap(l) + 20 : r.bc != null ? bdW(r.bc, r.bm ?? "metro", l) + 14 : r.t ? tcol : r.dot ? 22 : 0;
const right = (r: Row, l: number) =>
  r.n != null ? nw(r.n, nCap(l)) + (r.u ? tw(r.u, sub(l), true) + 8 : 0) + 14 : r.r ? tw(r.r, l, !!r.rb) + 14 : 0;
type Lay = { h: number; name: string[]; subs: string[] };
// La place d'une rangée à la taille l ; null : elle ne tient pas en largeur (soft : on passe à la ligne ou on coupe)
function layRow(r: Row, l: number, w: number, tcol: number, soft: boolean): Lay | null {
  if (r.sec) return { h: lh(sub(l)), name: [r.l ?? ""], subs: [] };
  const room = w - lead(r, l, tcol) - (r.inv ? 16 : 0), roomN = room - right(r, l);
  let name = [r.l ?? ""];
  if (r.l && tw(r.l, l, !!r.b) + (r.mid ? tw(` ${r.mid}`, l, false) : 0) + (r.w ? 30 : 0) > roomN) {
    if (!soft) return null;
    if (!r.mid) name = wrapCut(r.l, l, !!r.b, Math.max(30, roomN), 2);
  }
  let subs: string[] = [];
  if (r.s) {
    const ls = sub(l), ws = r.wr ? room : roomN;
    const g = r.wr ? wrap(r.s, ls, false, ws, 3) : null;
    if (r.wr && !g && !soft) return null;
    subs = g ?? wrapCut(r.s, ls, false, ws, r.wr ? 3 : 1); // sur une ligne : coupé à la fin d'un mot
  }
  const h = name.length * lh(l) + subs.length * lh(sub(l)) - (subs.length ? 5 : 0);
  return { h: Math.max(h, r.n != null ? nCap(l) + 6 : 0, r.bc != null ? bdH(l) + 4 : 0, r.inv ? lh(l) + 4 : 0), name, subs };
}
const timeCol = (rows: Row[], l: number) => (rows.some((r) => r.t) ? Math.max(...rows.map((r) => (r.t ? tw(r.t, l, true) : 0))) + cap(l) : 0);
// La plus grande taille où toutes les rangées tiennent, sinon la plus petite
function fitList(rows: Row[], w: number, h: number, max: number, min = 0): number {
  max = Math.max(0, Math.min(2, max + textBump()));
  for (let l = max; l > min; l--) {
    const tcol = timeCol(rows, l);
    let sum = 0, good = true;
    for (const r of rows) {
      const a = layRow(r, l, w, tcol, false);
      if (!a) { good = false; break; }
      sum += a.h;
    }
    if (good && sum <= h) return l;
  }
  return min;
}
function list(rows0: Row[], x: number, y: number, w: number, h: number, max: number, force = -1) {
  let rows = rows0;
  const l = force >= 0 ? force : fitList(rows, w, h, max);
  const tcol = timeCol(rows, l);
  let lay = rows.map((r) => layRow(r, l, w, tcol, true) as Lay);
  let sum = lay.reduce((a, b) => a + b.h, 0);
  while (rows.length > 1 && (sum > h || rows[rows.length - 1].sec)) { // moins de choses plutôt que serrées
    sum -= lay[lay.length - 1].h;
    rows = rows.slice(0, -1);
    lay = lay.slice(0, -1);
  }
  const gap = Math.max(0, h - sum) / (rows.length + 1);
  let yy = y;
  rows.forEach((r, i) => {
    yy += gap;
    drawRow(r, lay[i], l, x, Math.round(yy), w, tcol);
    yy += lay[i].h;
  });
}
function drawRow(r: Row, a: Lay, l: number, x: number, y: number, w: number, tcol: number) {
  const cp = cap(l), L = lh(l), ls = sub(l);
  if (r.sec) { tx(x, y + (lh(ls) + cap(ls)) / 2, (r.l ?? "").toUpperCase(), ls, true, 0, w); return; }
  const ink = r.inv ? C.paper : C.ink;
  if (r.inv) { box(x - 6, y, w + 12, a.h, 9); x += 4; w -= 8; }
  const mid = y + a.h / 2, block = a.name.length * L + a.subs.length * lh(ls) - (a.subs.length ? 5 : 0);
  const top = mid - block / 2, base = top + (L + cp) / 2;
  const cy = r.s || r.n != null || r.bc != null ? mid : top + L / 2; // devant : au milieu de la rangée, ou de la première ligne
  if (r.p) pic(r.p, x, cy - picS(l) / 2, picS(l), ink);
  else if (r.c != null) {
    const s = cp + 8;
    box(x, cy - s / 2, s, s, 5, r.c === 1);
    if (r.c === 1) pic("check", x + (s - 24) / 2, cy - 12, 24, C.paper);
  } else if (r.bc != null) bd(x, cy, r.bc, r.bm ?? "metro", l);
  else if (r.t) tx(x, base, r.t, l, true, 0, 0, ink);
  else if (r.dot) disc(x + 6, base - cp / 2, 5);
  const lx = x + lead(r, l, tcol), rw = right(r, l), room = w - (lx - x) - rw;
  a.name.forEach((s, k) => {
    const W = tx(lx, base + k * L, s, l, !!r.b, 0, (r.mid ? room - tw(` ${r.mid}`, l, false) : room) - (r.w ? 30 : 0), ink);
    if (r.w && k === 0) pic("alert", lx + W + 6, base - cp / 2 - 12, 24, ink);
    if (r.c === 1) box(lx, base + k * L - cp / 2 + 1, W, 2);
    if (r.mid && k === 0) tx(lx + W + cp * 0.4, base, r.mid, l, false);
  });
  a.subs.forEach((s, k) => tx(lx, top + a.name.length * L - 3 + k * lh(ls) + (lh(ls) + cap(ls)) / 2, s, ls, false, 0, 0, ink));
  if (r.n != null) {
    const u = r.u ? tw(r.u, ls, true) : 0, nb = mid + nCap(l) / 2;
    if (r.u) tx(x + w, nb, r.u, ls, true, 2);
    num(x + w - (u ? u + 8 : 0), nb, r.n, nCap(l), 2);
  } else if (r.r === "•") disc(x + w - 8, base - cp / 2, 4, ink);
  else if (r.r) tx(x + w, r.s && !r.wr ? mid + cp / 2 : base, r.r, l, !!r.rb, 2, 0, ink);
}
// Deux colonnes séparées par un trait ; le texte à la même taille des deux côtés
function cols(a: Row[], b: Row[], x: number, y: number, w: number, h: number, max: number) {
  const cw = (w - 54) / 2;
  const l = Math.min(fitList(a, cw, h, max), fitList(b, cw, h, max));
  list(a, x, y, cw, h, max, l);
  bar(x + cw + 26, y, h);
  list(b, x + cw + 54, y, cw, h, max, l);
}
const bar = (x: number, y: number, h: number) => box(x, y - 4, 2, h + 4);
// Colonnes fines (1 × 3 et 1 × 4, choix du 23/12) : moins de lignes, écrites plus gros ; un mot passe à la ligne, jamais coupé
type Fine = [string, string, string?];
function fine(rows0: Fine[], x: number, y: number, w: number, h: number, more = "") {
  let rows = rows0;
  const lay = (r: Fine) => {
    const lt = r[0] && !wrap(r[0], 1, true, w, 1) ? 0 : 1; // le titre en 18, en 14 s'il est trop long
    const l2 = wrap(r[1], 0, !r[0], w, 2) ?? wrapCut(r[1], 0, !r[0], w, 2);
    return { lt, t: r[0] ? cut(r[0], lt, true, w) : "", l2, h: (r[0] ? lh(lt) : 0) + l2.length * 23 + (r[2] ? 23 : 0) };
  };
  let ls = rows.map(lay);
  const tot = () => ls.reduce((a, b) => a + b.h + 8, 0) + (more ? 23 : 0);
  while (rows.length > 1 && tot() > h) { rows = rows.slice(0, -1); ls = ls.slice(0, -1); }
  if (more && tot() > h) more = "";
  const gap = Math.max(0, h - tot() + ls.length * 8) / (ls.length + (more ? 2 : 1));
  let yy = y;
  ls.forEach((a, i) => {
    yy += gap;
    let b = yy;
    if (a.t) { tx(x, Math.round(b + (lh(a.lt) + cap(a.lt)) / 2), a.t, a.lt, true); b += lh(a.lt); }
    for (const s of a.l2) { tx(x, Math.round(b + 19), s, 0, !a.t); b += 23; }
    if (rows[i][2]) tx(x, Math.round(b + 19), rows[i][2]!, 0, false, 0, w);
    yy += a.h;
  });
  if (more) tx(x, Math.round(yy + gap + 19), more, 0, false, 0, w);
}
// Un nombre et son unité, sur la même ligne de base ; al 1 : l'ensemble centré sur x
export function numU(x: number, base: number, s: string, c: number, u: string, l: number, al: Al = 0): number {
  const g = l >= 4 && l < 6 ? 16 : 10, a = nw(s, c), b = u ? tw(u, l, true) + g : 0;
  const x0 = al === 0 ? x : al === 1 ? x - (a + b) / 2 : x - a - b;
  num(x0, base, s, c);
  if (u) tx(x0 + a + g, base, u, l, true);
  return a + b;
}
// L'en-tête d'une case ; un nom trop long pour la case : son mot court. Renvoie le haut du contenu
const SHORT: Record<string, string> = { Anniversaires: "Annivers.", "Info trafic": "Trafic", "Qualité de l'air": "Air", "Fériés et vacances": "Fériés" };
function head(x: number, y: number, w: number, h: number, g: string, label: string, r = "") {
  let lb = label;
  if (tw(lb.toUpperCase(), 0, true) > w - 22 - (r ? tw(r, 0, false) + 12 : 0)) lb = SHORT[lb] ?? SHORT[lb.replace("’", "'")] ?? (/ à ([^ ].*)$/.exec(lb)?.[1] || lb);
  cardHead(C, O, x, y, w, h, g, lb, r && tw(lb.toUpperCase(), 0, true) + tw(r, 0, false) + 34 <= w ? r : "");
  return y + 30;
}
const two = (x: number, cy: number, a: string, b: string, l: number, al: Al, w: number, l2 = l) => { // deux lignes centrées sur cy, la première en gras
  tx(x, cy - (lh(l2) - cap(l)) / 2 - 1, a, l, true, al, w);
  tx(x, cy + (lh(l) + cap(l2)) / 2 - 1, b, l2, false, al, w);
};
const Up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ les cases
export type TileArgs = { type: string; d: any; x: number; y: number; w: number; h: number; gw: number; gh: number };

function clock({ d, x, y, w, h, gw, gh }: TileArgs) {
  const t: string = d.time ?? "", city: string = d.city ?? "", away = !!city && city !== "Paris";
  const dl: string = d.date_long || d.date || "", sp = dl.indexOf(" ");
  const day = away ? city : sp > 0 ? dl.slice(0, sp) : dl, rest = sp > 0 ? dl.slice(sp + 1) : "";
  const short = String(d.date ?? "").replace(/^\S+ /, ""); // « 22 déc. »
  const cx = x + w / 2, cy = y + h / 2;
  if (gh === 1) {
    if (gw === 1) { const c = numCap(t, 58, w + 14); num(cx, cy + c / 2, t, c, 1); return; }
    const c = numCap(t, 58, w * 0.62);
    num(x, cy + c / 2, t, c);
    const rw = w - nw(t, c) - 16;
    if (gw === 4) { const W = tx(x + w, cy + 12, rest, 2, false, 2); tx(x + w - W - 10, cy + 12, day, 2, true, 2, rw - W - 10); }
    else two(x + w, cy, day, gw === 2 ? short : rest, gw === 2 ? 0 : 1, 2, rw);
    return;
  }
  if ((gw === 1 && gh >= 3) || (gw === 2 && gh === 4)) { // les heures au-dessus des minutes
    const [hh, mm] = t.split(":");
    const foot = gw === 2 ? 44 : 58, c = numCap("00", Math.min(184, (h - foot - 26) / 2), w + 8);
    const top = y + (h - foot - 2 * c - 22) / 2;
    num(cx, top + c, hh ?? "", c, 1);
    num(cx, top + 2 * c + 22, mm ?? "", c, 1);
    if (gw === 1) two(cx, y + h - 28, day, short, 0, 1, w);
    else line2(cx, y + h - 10, day, rest, 1, w);
    return;
  }
  if (gw === 4 && gh === 2) {
    const c = numCap(t, 116, w * 0.66);
    num(x, cy + c / 2, t, c);
    const wk = d.week ? `semaine ${d.week}` : "", L = 38, n = wk ? 3 : 2, b = cy - (n * L) / 2 + 31;
    tx(x + w, b, Up(day), 2, true, 2, w - nw(t, c) - 16);
    tx(x + w, b + L, rest, 2, false, 2, w - nw(t, c) - 16);
    if (wk) tx(x + w, b + 2 * L - 2, wk, 1, false, 2);
    return;
  }
  const l = gw === 1 ? 0 : gw === 4 ? 2 : gh === 2 && gw === 2 ? 1 : gw === 2 ? 1 : 2, foot = gw === 1 ? 54 : lh(l) + 6;
  const c = numCap(t, h - foot - 14, w + 12);
  num(cx, y + (h - foot + c) / 2, t, c, 1);
  if (gw === 1) two(cx, y + h - 26, day, short, 0, 1, w);
  else line2(cx, y + h - 8, day, rest, l, w);
}
// « mardi 22 décembre » centré, le jour en gras
function line2(cx: number, base: number, a: string, b: string, l: number, w: number) {
  while (l > 0 && tw(a, l, true) + tw(b, l, false) + cap(l) * 0.4 > w) l--;
  const g = cap(l) * 0.4, W = tw(a, l, true) + g + tw(b, l, false), x0 = cx - W / 2;
  tx(x0, base, a, l, true);
  tx(x0 + tw(a, l, true) + g, base, b, l);
}

const deg = (v: any) => `${Math.round(Number(v))}°`;
// la nuit, le soleil devient une lune
const wxIcon = (n: string, label: string) => { const k = parseInt(label, 10); return !Number.isNaN(k) && (k >= 21 || k < 6) && (n === "sun" || n === "cloud-sun") ? "moon" : n; };
const wx = (n: string, x: number, y: number, k: number) => (n === "moon" ? pic("moon", x + 2 * k, y + 1, 24 * (k > 1 ? 2 : 1)) : void O.push(Icon(C, n, x, y, k)));
function weather({ d, x, y, w, h, gw, gh }: TileArgs) {
  const wd = d.weather, precip: string = d.precip ?? "", city: string = d.city ?? "";
  if (!wd) { const top = gh > 1 ? head(x, y, w, h, "s", "Météo") : y; O.push(cardEmpty(C, x, y, w, h, top, gw === 1 ? "Indisponible" : "Météo indisponible")); return; }
  const T = deg(wd.temperature), ic: string = wd.icon ?? "sun", range = wd.day ? `${deg(wd.day.min)} / ${deg(wd.day.max)}` : "";
  const halves = d.mode === "halves";
  const hrs: { a: string; i: string; t: string }[] = halves
    ? (wd.halves ?? []).map((o: any, i: number) => ({ a: i ? "Après-midi" : "Matin", i: o.icon ?? "sun", t: deg(o.temperature) }))
    : (wd.hourly ?? []).slice(1).map((o: any) => ({ a: o.label ?? "", i: wxIcon(o.icon ?? "sun", o.label ?? ""), t: deg(o.temperature) }));
  const IW = gw > 1 || 74 + nw(T, 42) <= w + 8 ? 74 : 42; // le dessin en grand, sauf si la case est trop étroite
  const hero = (hx: number, base: number, c: number) => { const k = IW > 50 ? 2 : 1; wx(ic, hx, base - c / 2 - (k === 2 ? 32 : 17), k); num(hx + IW, base, T, c); return IW + nw(T, c); };
  const strip = (x0: number, y0: number, w0: number, h0: number, n: number, l: number) => {
    const m = Math.min(n, hrs.length), cw = w0 / Math.max(1, m), k = l > 0 ? 1 : 1, H = cap(l) * 2 + 30 * k + 16, t0 = y0 + Math.max(0, (h0 - H) / 2);
    for (let i = 0; i < m; i++) {
      const cx = x0 + i * cw + cw / 2;
      tx(cx, t0 + cap(l), hrs[i].a, l, false, 1, cw);
      wx(hrs[i].i, cx - 15, t0 + cap(l) + 6, 1);
      tx(cx, t0 + H, hrs[i].t, l, true, 1);
    }
  };
  if (gh === 1) {
    const cy = y + h / 2;
    if (gw === 1) { hero(x + (w - IW - nw(T, 42)) / 2, cy + 21, 42); return; }
    const W = hero(x, cy + 21, 42) + 18;
    if (gw === 2) { if (precip && range) two(x + w, cy, range, precip, 0, 2, w - W); else tx(x + w, cy + 9, range || precip, 1, true, 2, w - W); }
    else strip(x + W + 10, y, w - W - 10, h, gw === 3 ? 4 : 6, 0);
    return;
  }
  const here = d.here !== false, top = head(x, y, w, h, "s", here ? "Météo" : city || "Météo", here && gw > 1 ? city : "");
  if (gw === 1) {
    hero(x, top + 50, 42);
    let b = top + 82;
    if (range) { tx(x, b, range, 0, true, 0, w); b += 25; }
    if (precip) for (const s of wrapCut(precip, 0, false, w, gh === 2 ? 2 : 1)) { tx(x, b, s, 0); b += 24; }
    if (gh > 2) {
      const n = Math.min(hrs.length, gh === 3 ? 3 : 6), y0 = b - 8, st = (y + h - y0) / Math.max(1, n);
      for (let i = 0; i < n; i++) { const c = y0 + st * i + st / 2; tx(x, c + cap(0) / 2, hrs[i].a, 0, false, 0, 60); wx(hrs[i].i, x + w / 2 - 15, c - 15, 1); tx(x + w, c + cap(0) / 2, hrs[i].t, 0, true, 2); }
    }
    return;
  }
  const c = gh === 2 ? 42 : gh === 4 && gw > 2 ? 84 : 58, heroH = c + (gh === 2 ? 14 : 22), l = gw === 2 ? 0 : gh === 2 ? 0 : 2;
  hero(x, top + heroH - 8, c);
  const rw = w - IW - nw(T, c) - 20, mid = top + heroH - 8 - c / 2;
  if (range && precip) two(x + w, mid, range, precip, l, 2, rw); else tx(x + w, mid + cap(l) / 2, range || precip, l, true, 2, rw);
  const n = Math.min(hrs.length, gw === 2 ? 5 : gw === 3 ? 7 : 8), y1 = top + heroH + 4;
  if (!n) return;
  if (gh === 2 || halves) { strip(x, y1, w, y + h - y1, n, gh === 2 || gw === 2 ? 0 : 1); return; }
  const sl = gw === 2 ? 0 : 1, sh = cap(sl) * 2 + 60, ch = y + h - y1 - sh; // la courbe des températures, puis les heures
  const ts = hrs.slice(0, n).map((o) => parseInt(o.t, 10)), lo = Math.min(...ts), hi = Math.max(...ts), cw = w / n;
  const px = (i: number) => x + cw * i + cw / 2, py = (i: number) => y1 + 10 + (hi === lo ? 0.5 : (hi - ts[i]) / (hi - lo)) * (ch - 22);
  for (let i = 0; i < n; i++) { if (i) seg(px(i - 1), py(i - 1), px(i), py(i), 4); disc(px(i), py(i), 6); }
  strip(x, y + h - sh + 6, w, sh - 6, n, sl);
}

const day0 = (e: any) => e.day ?? "";
function agenda({ d, x, y, w, h, gw, gh }: TileArgs) {
  const ev: any[] = d.events ?? [];
  if (!ev.length) { const top = gh > 1 ? head(x, y, w, h, "c", "Agenda", gw > 1 ? (d.today ?? "") : "") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, "Rien de prévu")); return; }
  const row = (e: any): Row => (e.time ? { t: e.time, l: e.title } : { dot: true, l: e.title });
  if (gh === 1) {
    if (gw === 1) { const e = ev[0]; const a = e.time || day0(e) || "Journée"; two(x + w / 2, y + h / 2, a, wrapCut(e.title ?? "", 1, false, w, 1)[0] ?? "", 1, 1, w); return; }
    list(ev.slice(0, 2).map((e) => ({ ...row(e), t: day0(e) ? `${day0(e)}${e.time ? ` ${e.time}` : ""}` : e.time || "Journée", dot: false })), x, y, w, h, 1);
    return;
  }
  const top = head(x, y, w, h, "c", "Agenda", gw > 1 ? (d.today ?? "") : ""), H = y + h - top;
  const today = ev.filter((e) => !day0(e)), later = ev.filter((e) => day0(e));
  if (gw === 1) {
    const f: Fine[] = [...today.map((e): Fine => [e.time || "Journée", e.title]), ...later.map((e): Fine => [day0(e), `${e.title}${e.time ? ` à ${e.time}` : ""}`])];
    const n = gh === 2 ? 2 : gh === 3 ? 3 : 4, tom = later.filter((e) => day0(e) === "Demain").length;
    fine(f.slice(0, n), x, top, w, H, gh === 3 && today.length >= 3 && tom ? `Demain : ${tom}` : "");
    return;
  }
  const grp = (es: any[]) => { const o: Row[] = []; let cur = ""; for (const e of es) { if (day0(e) !== cur) { cur = day0(e); o.push({ sec: true, l: cur }); } o.push(row(e)); } return o; };
  const none: Row[] = today.length ? [] : [{ l: "Rien aujourd’hui" }];
  if (gw === 4 && gh === 2 && later.length) { cols([...none, ...grp(today.slice(0, 3))], grp(later).slice(0, 3), x, top, w, H, 2); return; }
  const all = [...none, ...grp(ev)];
  list(all.slice(0, gh === 2 ? 3 : gh === 3 ? 6 : 9), x, top, w, H, gw >= 3 ? 2 : 1);
}

const MO = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const ML = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
function birthday({ d, x, y, w, h, gw, gh }: TileArgs) {
  const nx: any[] = d.next ?? [], cy = y + h / 2;
  if (!nx.length) { const top = gh > 1 ? head(x, y, w, h, "b", "Anniversaires") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, "Aucun à venir")); return; }
  const b = nx[0], date = (o: any) => `${o.day} ${MO[(o.month ?? 1) - 1]}`, age = (o: any) => (o.age ? `${o.age} ans` : "");
  const inD = (n: number) => (n === 0 ? "aujourd’hui" : n === 1 ? "demain" : `${n} jours`);
  if (gh === 1) {
    if (gw === 1) { two(x + w / 2, cy, b.name, inD(b.days), 1, 1, w); return; }
    pic("cake", x, cy - 24, 48);
    const l = gw === 2 ? 0 : 1, rw = Math.max(tw(date(b), l, true), tw(inD(b.days), l, false));
    two(x + w, cy, date(b), b.days > 1 ? `${b.days} j` : inD(b.days), l, 2, rw);
    if (gw === 2) two(x + 62, cy, b.name, age(b), 1, 0, w - rw - 76, 0);
    else {
      const W = tx(x + 62, cy - 8, b.name, 1, true, 0, w - rw - 76);
      if (b.age) tx(x + 62 + W + 6, cy - 8, `· ${age(b)}`, 1, false, 0, w - rw - 84 - W);
      if (nx[1]) tx(x + 62, cy + 24, `Puis ${nx[1].name}, le ${date(nx[1])}`, 1, false, 0, w - rw - 76);
    }
    return;
  }
  const top = head(x, y, w, h, "b", "Anniversaires"), H = y + h - top;
  if (gw === 1) { list(nx.slice(0, gh === 2 ? 2 : gh === 3 ? 4 : 6).map((o) => ({ l: o.name, b: true, s: o.days > 1 ? date(o) : inD(o.days) })), x, top, w, H, 1); return; }
  const half = gw === 4 && gh === 2, wh = half ? (w - 54) / 2 : w;
  const L = gh === 2 ? (gw === 2 ? 2 : 3) : gw === 2 ? 3 : 4, c = gh === 2 || gw === 2 ? 42 : 58, ls = L >= 4 ? 2 : L === 3 && !half ? 1 : 0;
  const hh = lh(L) * (L > 2 ? 0.86 : 1) + lh(ls), t0 = half ? top + (H - hh) / 2 : top;
  const big = b.days > 1, nR = big ? nw(String(b.days), c) + tw("jours", ls, true) + 10 : tw(inD(b.days), 1, true);
  tx(x, t0 + cap(L) + 8, b.name, L, true, 0, wh - nR - 12);
  const sub1 = [age(b), wh > 400 ? `le ${b.day} ${ML[(b.month ?? 1) - 1]}` : date(b)].filter(Boolean).join(", ");
  tx(x, t0 + cap(L) + 8 + lh(ls) + 2, sub1, ls, false, 0, wh - (half ? nR + 10 : gw === 2 ? nR + 6 : nR));
  const mb = t0 + hh / 2 + c / 2;
  if (big) numU(x + wh, mb, String(b.days), c, "jours", ls, 2); else tx(x + wh, t0 + hh / 2 + 9, inD(b.days), 1, true, 2);
  const rows = nx.slice(1).map((o): Row => ({ l: o.name, b: true, mid: gw > 2 ? age(o) : "", r: date(o) }));
  if (!rows.length) return;
  if (half) { bar(x + wh + 26, top, H); list(rows.slice(0, 3), x + wh + 54, top, wh, H, 1); return; }
  if (gh > 2) box(x, t0 + hh + 8, w, 2);
  list(rows.slice(0, gh === 2 ? 2 : gh === 3 ? 3 : 5), x, t0 + hh + (gh > 2 ? 14 : 4), w, y + h - t0 - hh - (gh > 2 ? 14 : 4), gh === 2 ? (gw === 3 ? 1 : 0) : gw === 2 ? 1 : 2);
}

const LET = ["L", "M", "M", "J", "V", "S", "D"], DAY3 = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
function month({ d, x, y, w, h, gw, gh }: TileArgs) {
  const today: number = d.today ?? 1, first: number = d.first_weekday ?? 0, n: number = d.days ?? 30, label = Up(d.label ?? "");
  const marks = new Set<number>([...(d.marks ?? []), ...(d.birthdays ?? [])]);
  const wdOf = (k: number) => (first + k - 1) % 7;
  const grid = (x0: number, y0: number, w0: number, h0: number, max: number) => {
    const rows = Math.ceil((first + n) / 7), cw = w0 / 7, rh = h0 / (rows + 1);
    let l = max;
    while (l > 0 && (cap(l) + 18 > rh || tw("28", l, true) + 14 > cw)) l--;
    const R = Math.min(rh / 2, cw / 2, cap(l) + 2);
    for (let i = 0; i < 7; i++) tx(x0 + cw * i + cw / 2, y0 + rh / 2 + cap(l) / 2, LET[i], l, true, 1);
    for (let k = 1; k <= n; k++) {
      const p = first + k - 1, cx = x0 + cw * (p % 7) + cw / 2, cy = y0 + rh * (Math.floor(p / 7) + 1) + rh / 2, on = k === today;
      if (on) disc(cx, cy, R);
      tx(cx, cy + cap(l) / 2, String(k), l, on, 1, 0, on ? C.paper : C.ink);
      if (!on && marks.has(k)) disc(cx, cy + cap(l) / 2 + 6, 2.5);
    }
  };
  if (gh === 1) {
    if (gw === 1) {
      const s = String(today), W = nw(s, 42), m = MO[(d.month ?? 1) - 1], W2 = Math.max(tw(DAY3[wdOf(today)], 0, true), tw(m, 0, false)), x0 = x + (w - W - 10 - W2) / 2;
      num(x0, y + h / 2 + 21, s, 42);
      two(x0 + W + 10, y + h / 2, DAY3[wdOf(today)], m, 0, 0, W2 + 4);
      return;
    }
    const cw = w / 7, l = gw === 2 ? 0 : 1, cy = y + h * 0.66;
    for (let i = 0; i < 7; i++) {
      const k = today - wdOf(today) + i, cx = x + cw * i + cw / 2;
      tx(cx, y + h * 0.16 + 9, LET[i], 0, false, 1);
      if (k < 1 || k > n) continue;
      if (k === today) disc(cx, cy, cap(l) + 4);
      tx(cx, cy + cap(l) / 2, String(k), l, true, 1, 0, k === today ? C.paper : C.ink);
      if (k !== today && marks.has(k)) disc(cx, cy + cap(l) / 2 + 7, 2.5);
    }
    return;
  }
  if (gw === 1) {
    const top = head(x, y, w, h, "", label.split(" ")[0]);
    list(Array.from({ length: gh === 2 ? 3 : gh === 3 ? 5 : 7 }, (_, i): Row => {
      const k = today + i;
      return { t: String(k > n ? k - n : k), l: DAY3[(wdOf(today) + i) % 7], inv: i === 0, r: k <= n && marks.has(k) && i ? "•" : "" };
    }), x, top, w, y + h - top, 1);
    return;
  }
  const nx: any[] = d.next ?? [];
  if (gh === 2 && gw > 2 && nx.length) { // le mois à gauche, les deux prochains rendez-vous à droite
    const cw = gw === 3 ? (w - 40) * 0.58 : (w - 54) * 0.52, y0 = y - 4;
    grid(x, y0, cw, h + 6, 0);
    bar(x + cw + 20, y + 4, h - 4);
    list(nx.flatMap((e): Row[] => [{ sec: true, l: e.d }, { l: e.t }]), x + cw + 42, y, w - cw - 42, h, 1);
    return;
  }
  if (gh === 2) { grid(x, y - 4, w, h + 6, gw === 2 ? 0 : 0); return; }
  const top = head(x, y, w, h, "c", label);
  grid(x, top, w, y + h - top + 4, gw === 4 && gh === 4 ? 2 : gw === 2 && gh === 3 ? 0 : 1);
}

function todo({ d, x, y, w, h, gw, gh }: TileArgs) {
  const rows: Row[] = (d.rows ?? []).map((r: any): Row => ({ c: r.c ?? 0, l: r.l, r: gw > 1 ? r.r : "" })), left = d.left ?? rows.filter((r) => !r.c).length;
  const lb: string = d.label ?? "À faire", open = rows.filter((r) => !r.c);
  if (gh === 1 && gw === 1) { const s = String(left), W = nw(s, 42), x0 = x + (w - W - 10 - tw("faire", 0, false)) / 2; num(x0, y + h / 2 + 21, s, 42); tx(x0 + W + 10, y + h / 2 - 5, "à", 0); tx(x0 + W + 10, y + h / 2 + 19, "faire", 0); return; }
  const top = gh > 1 ? head(x, y, w, h, "t", lb, gw > 1 ? (d.right ?? "") : "") : y, H = y + h - top;
  if (!rows.length || (gh === 1 && !open.length)) { O.push(cardEmpty(C, x, y, w, h, gh > 1 ? top : y - 4, rows.length ? "Tout est fait" : gw === 1 ? "Rien à faire" : (d.empty ?? "Rien à faire"))); return; }
  if (gh === 1) { if (gw === 4 && open.length > 2) cols(open.slice(0, 2), open.slice(2, 4), x, top, w, H, 1); else list(open.slice(0, 2), x, top, w, H, 1); return; }
  if (gw === 4 && gh === 2 && rows.length > 3) { cols(rows.slice(0, 2), rows.slice(2, 4), x, top, w, H, 2); return; }
  list(rows.slice(0, gh === 2 ? 3 : gh === 3 ? 5 : gw === 1 ? 6 : 7), x, top, w, H, gw >= 3 ? 2 : gw === 2 ? 1 : 0);
}

function chores({ d, x, y, w, h, gw, gh }: TileArgs) {
  const all: any[] = d.list ?? (d.rows ?? []).map((r: any) => ({ ...r, n: r.r ? 1 : 0, r: r.r || "aujourd’hui", i: "check" }));
  const now = all.filter((r) => !r.n), next = all.filter((r) => r.n), lb: string = d.label ?? "Maison";
  const row = (r: any, b = false, rr = true): Row => ({ p: r.i ?? "check", l: r.l, b, r: rr ? r.r : "" });
  const live = now.filter((r) => r.c !== 1), top = gh > 1 ? head(x, y, w, h, "k", lb) : y, H = y + h - top;
  const list0 = [...live, ...next];
  if (!list0.length) { O.push(cardEmpty(C, x, y, w, h, gh > 1 ? top : y - 4, all.length ? "Tout est fait" : gw === 1 ? "Rien à faire" : (d.empty ?? "Rien à faire"))); return; }
  if (gh === 1) {
    if (gw === 1) {
      const a = list0[0], t = a.n ? a.r : "auj.", W = Math.min(w - 58, tw(t, 0, true)), x0 = x + (w - 58 - W) / 2;
      pic(a.i ?? "check", x0, y + h / 2 - 24, 48); tx(x0 + 58, y + h / 2 + 7, t, 0, true, 0, w - 58); return;
    }
    list(list0.slice(0, 2).map((r) => row(r, true)), x, top, w, H, 1);
    return;
  }
  if (gw === 1) {
    if (gh === 2) { fine(list0.slice(0, 2).map((r): Fine => ["", r.l, r.r]), x, top, w, H); return; }
    const n = gh === 3 ? 2 : 3;
    fine(list0.slice(0, n).map((r): Fine => [Up(r.n ? r.r : "aujourd’hui"), r.l]), x, top, w, H, list0.length > n && gh === 4 ? `puis ${list0.length - n} autre${list0.length - n > 1 ? "s" : ""}` : "");
    return;
  }
  if (gw === 4 && gh === 2 && live.length && next.length) { cols([{ sec: true, l: "Aujourd’hui" }, ...live.slice(0, 2).map((r) => row(r, true, false))], [{ sec: true, l: "Ensuite" }, ...next.slice(0, 3).map((r) => row(r))], x, top, w, H, 2); return; }
  list([...live.slice(0, gh === 2 ? 3 : 4).map((r) => row(r, true)), ...(gh > 2 && live.length && next.length ? [{ sec: true, l: "Ensuite" }] : []), ...next.map((r) => row(r))].slice(0, gh === 2 ? 3 : gh === 3 ? 6 : 8), x, top, w, H, gw > 2 ? 2 : 1);
}

function mail({ type, d, x, y, w, h, gw, gh }: TileArgs) {
  const rows: Row[] = (d.rows ?? []).map((r: any): Row => ({ l: r.l, b: true, r: r.r, s: r.s })), n = d.count ?? rows.length, msg = type === "messages";
  if (gh === 1 && gw === 1) { const s = String(n), W = nw(s, 42), x0 = x + (w - 60 - W) / 2; pic(msg ? "message" : "mail", x0, y + h / 2 - 24, 48); num(x0 + 60, y + h / 2 + 21, s, 42); return; }
  const top = gh > 1 ? head(x, y, w, h, msg ? "n" : "e", d.label ?? "Mails", gw === 1 ? (n ? String(n) : "") : (d.right ?? "")) : y, H = y + h - top;
  if (!rows.length) { O.push(cardEmpty(C, x, y, w, h, gh > 1 ? top : y - 4, gw === 1 ? "Aucun" : (d.empty ?? "Aucun non lu"))); return; }
  if (gh === 1) { if (gw === 4 && rows[1]) cols([rows[0]], [rows[1]], x, top, w, H, 1); else list(rows.slice(0, 1), x, top, w, H, 1); return; }
  if (gw === 1) { fine(rows.slice(0, gh === 2 ? 1 : gh === 3 ? 2 : 3).map((r): Fine => [r.l!.split(" ")[0], r.s ?? "", gh > 2 ? r.r : ""]), x, top, w, H); return; }
  if (gw === 4 && gh === 2 && rows.length > 2) { cols(rows.slice(0, 2), rows.slice(2, 4), x, top, w, H, 1); return; }
  list(rows.slice(0, gh === 2 ? 2 : gh === 3 ? 4 : 5), x, top, w, H, gw > 2 ? 2 : 1);
}

function alerts({ d, x, y, w, h, gw, gh }: TileArgs) {
  const items: any[] = d.items ?? [], cy = y + h / 2;
  const ls: any[] = d.lines ?? items.map((a) => ({ code: String(a.line_codes?.[0] ?? "!"), mode: "metro", k: a.kind === "travaux" ? "Travaux" : "Perturbé", t: a.kind === "travaux" ? "Travaux" : "Trafic perturbé", s: a.short || a.text || "" }));
  const bad = ls.filter((l) => l.k !== "Normal"), top = gh > 1 ? head(x, y, w, h, "a", "Info trafic", gw > 1 && bad.length ? `${bad.length} en cours` : "") : y, H = y + h - top;
  if (!ls.length || (gh === 1 && !bad.length)) {
    if (gh === 1) { if (gw === 1) two(x + w / 2, cy, "Trafic", "normal", 1, 1, w); else two(x, cy, "Trafic normal", "sur vos lignes", 1, 0, w, 0); return; }
    tx(x, top + 34, gw === 1 ? "Normal" : "Trafic normal", 1, true, 0, w);
    return;
  }
  const row = (l: any, s: boolean): Row => ({ bc: l.code, bm: l.mode, l: l.t, b: l.k !== "Normal", s: s && l.k !== "Normal" ? l.s : "", wr: true });
  if (gh === 1) {
    const l = bad[0];
    if (gw === 1) { const W = bdW(l.code, l.mode, 1), x0 = x + (w - 46 - W) / 2; pic("alert", x0, cy - 16, 32); bd(x0 + 46, cy, l.code, l.mode, 1); return; }
    if (gw === 2) { const W = bd(x, cy, l.code, l.mode, 1) + 14; two(x + W, cy, l.k, l.w || l.s || "", 1, 0, w - W, 0); return; }
    list([row(l, true)], x, top, w, H, 2);
    return;
  }
  if (gw === 1) { list(ls.slice(0, gh === 2 ? 3 : 4).map((l) => ({ bc: l.code, bm: l.mode, l: l.k })), x, top, w, H, 1); return; }
  if (gw === 4 && ls.length > 1) {
    const k = Math.ceil(ls.length / 2), a = ls.filter((_, i) => i % 2 === 0), b = ls.filter((_, i) => i % 2 === 1);
    cols(a.slice(0, k).map((l) => row(l, true)), b.map((l) => row(l, true)), x, top, w, H, gh === 2 ? 1 : 2);
    return;
  }
  list(ls.slice(0, gh === 2 ? 3 : 4).map((l) => row(l, gh > 2 || ls.length === 1)), x, top, w, H, gh === 2 || gw === 2 ? 1 : 2);
}

function velib({ d, x, y, w, h, gw, gh }: TileArgs) {
  const s = d.station, cy = y + h / 2;
  if (!s || s.ok === false) { const top = gh > 1 ? head(x, y, w, h, "v", "Vélib’") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, s ? "Fermée" : gw === 1 ? "À choisir" : "Choisissez une station")); return; }
  const m = s.mechanical ?? 0, e = s.ebike ?? 0, p = s.docks ?? 0, n = m + e, N = String(n), u = n > 1 ? "vélos" : "vélo", name: string = s.name ?? "";
  if (gh === 1) {
    if (gw === 1) { const x0 = x + (w - 60 - nw(N, 42)) / 2; pic("bike", x0, cy - 24, 48); num(x0 + 60, cy + 21, N, 42); return; }
    const W = numU(x, cy + 21, N, 42, u, 1) + 16;
    if (gw === 2) { tx(x + w, cy - 5, `${e} élec.`, 0, false, 2, w - W); tx(x + w, cy + 20, `${p} places`, 0, false, 2, w - W); }
    else two(x + w, cy, name, `${e} élec. · ${p} places`, 1, 2, w - W);
    return;
  }
  const top = head(x, y, w, h, "v", "Vélib’", gw > 1 ? name : ""), H = y + h - top;
  const rows: Row[] = ([["bike", "Mécaniques", "Méca.", m], ["zap", "Électriques", "Élec.", e], ["parking", "Places libres", "Places", p]] as const).map(([i, a, b, v]) => (gw === 1 ? { l: b, r: String(v), rb: true } : { p: i, l: a, r: String(v), rb: true }));
  if (gw > 2 && gh === 2) { const c = numCap(N, 116, 200), lw = gw === 4 ? 330 : 236; numU(x, top + (H + c) / 2, N, c, u, gw === 4 ? 4 : 2); list(rows, x + w - lw, top, lw, H, 1); return; }
  const c = gh === 2 ? 42 : gh === 3 ? 84 : gw === 1 ? 84 : 116;
  if (gw === 1) num(x, top + c + 8, N, c); else numU(x, top + c + 8, N, c, u, gh === 2 ? 1 : gh === 3 ? 3 : 5);
  const y1 = top + c + (gh === 2 ? 10 : 22);
  list(rows, x, y1, w, y + h - y1, gw === 1 ? 0 : gh === 2 ? 0 : 2);
}

function countdown({ d, x, y, w, h, gw, gh }: TileArgs) {
  const T: string = d.title || "Compte à rebours", days: number | null = d.days ?? null, dt: string = d.date ?? "", dl: string = d.date_long || dt, cy = y + h / 2, cx = x + w / 2;
  if (days == null || days <= 0) {
    const top = gh > 1 ? head(x, y, w, h, "g", T) : y - 4, s = days == null ? "Choisissez une date" : days === 0 ? "C’est aujourd’hui !" : "C’est passé";
    if (gh === 1) { if (days == null || gw === 1) O.push(cardEmpty(C, x, y, w, h, top, gw === 1 && days === 0 ? "Aujourd’hui" : s)); else two(x, cy, T, s, 1, 0, w); return; }
    const g = [4, 3, 2, 1, 0].map((l) => ({ l, r: wrap(s, l, true, w, 4) })).find((o) => o.r && o.r.length * lh(o.l) <= y + h - top) ?? { l: 0, r: wrapCut(s, 0, true, w, 4) };
    const t0 = top + (y + h - top - g.r!.length * lh(g.l)) / 2;
    g.r!.forEach((q, i) => tx(cx, t0 + i * lh(g.l) + (lh(g.l) + cap(g.l)) / 2, q, g.l, true, 1));
    return;
  }
  const N = String(days), u = days > 1 ? "jours" : "jour";
  if (gh === 1) {
    if (gw === 1) { numU(cx, cy + 21, N, 42, nw(N, 42) + tw(u, 1, true) + 10 <= w ? u : "j", 1, 1); return; }
    const c = numCap(N, 58, w * 0.4), W = numU(x + w, cy + c / 2, N, c, "j", 1, 2) + 16;
    two(x, cy, T, dt, gw === 2 ? (tw(T, 1, true) <= w - W ? 1 : 0) : 2, 0, w - W, gw === 2 ? 0 : 1);
    return;
  }
  if (gw === 4 && gh === 2) {
    const c = numCap(N, 116, w * 0.42), W = numU(x + w, cy + c / 2, N, c, u, 3, 2) + 20;
    pic("hourglass", x, cy - 72, 32);
    tx(x, cy + 6, T, 2, true, 0, w - W);
    tx(x, cy + 48, dl, 2, false, 0, w - W);
    return;
  }
  const top = head(x, y, w, h, "g", T), l = gw === 1 ? 0 : gw === 2 ? (gh > 2 ? 1 : 0) : 2, foot = gw === 1 ? 52 : lh(l) + 4, H = y + h - top - foot;
  let c = 42, lu = 1;
  for (const k of NCAPS) { if (gh === 2 && gw === 2 && k > 58) continue; const q = k >= 150 ? 5 : k >= 100 ? 4 : k >= 80 ? 3 : 1; if (k <= H - 12 && nw(N, k) + (gw > 1 ? tw(u, q, true) + 10 : 0) <= w) { c = k; lu = q; break; } }
  if (gw === 1) { num(cx, top + (H + c) / 2, N, c, 1); two(cx, y + h - 25, u, dt.replace(/ \S+$/, ""), 0, 1, w); return; }
  numU(cx, top + (H + c) / 2, N, c, u, lu, 1);
  tx(cx, y + h - 8, dl, l, false, 1, w);
}

function sky({ d, x, y, w, h, gw, gh }: TileArgs) {
  const sun = d.sun, moon = d.moon, len: string = d.day_length ?? "", dlt: number = d.delta ?? 0, cx = x + w / 2, cy = y + h / 2;
  if (!sun) { const top = gh > 1 ? head(x, y, w, h, "u", "Ciel") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, gw === 1 ? "Sans adresse" : "Choisissez une adresse")); return; }
  const pct = moon?.illumination != null ? `${Math.round(moon.illumination * 100)} %` : (moon?.name ?? "");
  const pair = (x0: number, base: number, w0: number, l: number) => { // lever à gauche, coucher à droite
    const s = picS(l), t = base - cap(l) / 2 - s / 2;
    pic("sunrise", x0, t, s); tx(x0 + s + 8, base, sun.rise, l, true);
    pic("sunset", x0 + w0 - s, t, s); tx(x0 + w0 - s - 8, base, sun.set, l, true, 2);
  };
  if (gh === 1) {
    if (gw === 1) { ([["sunrise", sun.rise], ["sunset", sun.set]] as const).forEach(([i, s], k) => { const b = cy + (k ? 28 : -8), x0 = x + (w - 32 - tw(s, 1, true)) / 2; pic(i, x0, b - 21, 24); tx(x0 + 32, b, s, 1, true); }); return; }
    if (gw === 2) { pair(x, cy - (len ? 4 : -9), w, 1); if (len) tx(cx, cy + 28, `${len} de jour`, 0, false, 1, w); return; }
    pair(x, cy + 12, w, 2);
    if (len) tx(cx, cy + 9, `${len} de jour`, gw === 3 ? 0 : 1, false, 1, w - 330);
    return;
  }
  const top = head(x, y, w, h, "u", "Ciel", gh === 2 && gw !== 1 && gw !== 4 ? len : "");
  const info: Row[] = [...(len ? [{ p: "sun", l: gw === 1 ? len : "Durée du jour", r: gw === 1 ? "" : len, rb: true }] : []), ...(moon ? [{ p: "moon", l: gw === 1 ? pct : "Lune", r: gw === 1 ? "" : pct, rb: true }] : [])];
  if (gw === 1) {
    list([{ p: "sunrise", l: sun.rise, b: true }, { p: "sunset", l: sun.set, b: true }, ...(gh > 2 ? info : []), ...(gh > 3 && moon?.name ? [{ l: "Lune", b: true, s: String(moon.name).toLowerCase(), wr: true }] : [])], x, top, w, y + h - top, 1);
    return;
  }
  // l'arc du soleil : des points, l'horizon, et le soleil à sa place (rien la nuit)
  const arc = (x0: number, y0: number, w0: number, a: number) => {
    const n = Math.round(w0 / 13), px = (t: number) => x0 + 10 + (w0 - 20) * t, py = (t: number) => y0 + a - 4 * a * t * (1 - t);
    const p: number | null = d.p ?? null, r = Math.max(9, Math.min(13, a * 0.12));
    for (let i = 0; i <= n; i++) { const t = i / n; if (p == null || Math.hypot(px(t) - px(p), py(t) - py(p)) > r + 5) disc(px(t), py(t), 1.7); }
    box(x0, y0 + a + 4, w0, 3);
    if (p != null) disc(px(p), py(p), r);
  };
  const half = gw === 4 && gh === 2, w0 = half ? (w - 54) * 0.5 : w, lp = half ? 1 : gh === 2 ? 1 : gw === 4 ? 3 : gw === 3 ? 2 : 1;
  const a = gh === 2 ? y + h - top - 58 : gh === 3 ? (gw === 2 ? 74 : 78) : gw === 2 ? 130 : 150;
  arc(x, top + 8, w0, a);
  const pb = top + 8 + a + 14 + (lp === 3 ? 36 : 30);
  pair(x, pb, w0, lp);
  if (half) { bar(x + w0 + 26, top, y + h - top); list(info, x + w0 + 54, top, w - w0 - 54, y + h - top, 1); return; }
  if (gh === 2) return;
  box(x, pb + 14, w, 2);
  info.push({ p: "trend", l: "Depuis hier", r: dlt ? `${dlt > 0 ? "+" : "−"}${Math.abs(dlt)} min` : "même durée", rb: true });
  list(info, x, pb + 20, w, y + h - pb - 20, gw === 2 ? 0 : gh === 3 ? 1 : gw === 4 ? 2 : 1);
}

function air({ d, x, y, w, h, gw, gh }: TileArgs) {
  const word: string = d.hero ?? "", lv: number = d.level ?? 0, cy = y + h / 2, pol: string = d.pollen ?? "";
  if (!word) { const top = gh > 1 ? head(x, y, w, h, "w", "Qualité de l'air") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, gw === 1 ? "Indisponible" : (d.empty ?? "Indisponible"))); return; }
  const gauge = (x0: number, y0: number, w0: number, t: number) => { const g = 5, s = (w0 - 5 * g) / 6; for (let i = 0; i < 6; i++) box(x0 + i * (s + g), y0, s, t, 5, i < lv); };
  const parts: any[] = d.parts ?? d.rows ?? [], rows = parts.map((r): Row => ({ l: gw === 1 ? (r.s ?? r.l) : r.l, r: gw === 1 && r.r === "aucun" ? "0" : r.r, rb: true }));
  if (gh === 1) {
    if (gw === 1) { const W = Math.min(w - 32, tw(word, 1, true)); pic("wind", x + (w - 32 - W) / 2, cy - 31, 24); tx(x + (w - 32 - W) / 2 + 32, cy - 10, word, 1, true, 0, w - 32); if (lv) gauge(x, cy + 12, w, 14); return; }
    const l = gw === 2 ? (tw(word, 2, true) > w * 0.4 ? 1 : 2) : 2; pic("wind", x, cy - 16, 32); const W = 42 + tx(x + 42, cy + cap(l) / 2, word, l, true, 0, w * 0.5) + 24;
    if (lv) gauge(x + W, cy - 24, w - W, 18);
    tx(x + W, cy + 24, gw === 2 ? Up(pol) : [lv ? `Indice ${lv} sur 6` : "", pol].filter(Boolean).join(" · "), 0, false, 0, w - W);
    return;
  }
  const top = head(x, y, w, h, "w", "Qualité de l'air", gw > 1 && lv ? `${lv} sur 6` : ""), H = y + h - top;
  const fit = (max: number, W: number) => { let l = max; while (l > 0 && tw(word, l, true) > W) l--; return l; };
  if (gw === 1) { const l = fit(2, w); tx(x, top + cap(l) + 10, word, l, true); if (lv) gauge(x, top + cap(l) + 24, w, 16); const y1 = top + cap(l) + 44; list(gh === 2 ? rows.slice(-1) : rows, x, y1, w, y + h - y1, 0); return; }
  if (gh === 2 && gw === 4) { const W = (w - 54) / 2, l = fit(4, W), t0 = top + (H - cap(l) - 44) / 2; tx(x, t0 + cap(l), word, l, true); if (lv) gauge(x, t0 + cap(l) + 20, W, 24); bar(x + W + 26, top, H); list(rows, x + W + 54, top, W, H, 1); return; }
  if (gh === 2) { const l = fit(3, w * 0.5), W = tx(x, top + 38, word, l, true); if (lv) gauge(x + W + 20, top + 38 - cap(l) / 2 - 10, w - W - 20, 20); list(gw === 2 ? rows.slice(0, 2) : rows, x, top + 50, w, H - 50, gw === 2 ? 0 : 0); return; }
  const l = fit(gw === 2 ? (gh === 3 ? 4 : 5) : 5, w), g = gh === 3 ? 22 : 32;
  tx(x, top + cap(l) + 10, word, l, true);
  if (lv) gauge(x, top + cap(l) + 28, w, g);
  const y1 = top + cap(l) + 34 + g;
  list(rows, x, y1, w, y + h - y1, 2);
}

function holiday({ d, x, y, w, h, gw, gh }: TileArgs) {
  const ls: any[] = d.list ?? [], cy = y + h / 2, zone: string = gw > 2 ? (d.right ?? "") : "";
  const inD = (n: number) => (n < 0 ? "en cours" : n === 0 ? "aujourd’hui" : n === 1 ? "demain" : `dans ${n} jours`), j = (n: number) => (n < 0 ? "en cours" : n === 0 ? "auj." : `${n} j`);
  if (!ls.length) { const top = gh > 1 ? head(x, y, w, h, "p", "Fériés et vacances") : y - 4; O.push(cardEmpty(C, x, y, w, h, top, "Rien à venir")); return; }
  const a = ls[0], nod = (s: string) => s.replace(/^\S+ /, "");
  if (gh === 1) {
    if (gw === 1) { two(x + w / 2, cy, a.l, a.n > 1 ? `dans ${a.n} j` : inD(a.n), 1, 1, w); return; }
    pic("party", x, cy - 24, 48);
    const l = gw === 2 ? 0 : 1, rs = gw === 2 ? j(a.n) : Up(inD(a.n)), rw = tw(rs, l, true);
    if (gw === 4 && ls[1]) { const s = `Puis ${ls[1].l}, ${ls[1].d}`; two(x + w, cy, rs, s, 1, 2, w - 80 - tw(a.d, 1, false)); two(x + 62, cy, a.l, a.d, 1, 0, w - 86 - Math.min(w - 80 - tw(a.d, 1, false), tw(s, 1, false))); return; }
    tx(x + w, cy + cap(l) / 2, rs, l, true, 2);
    two(x + 62, cy, a.l, a.d, 1, 0, w - rw - 78, gw === 2 ? 0 : 1);
    return;
  }
  const top = head(x, y, w, h, "p", "Fériés et vacances", zone), H = y + h - top;
  if (gw === 1) { fine(ls.slice(0, gh === 2 ? 2 : gh === 3 ? 2 : 3).map((o): Fine => (gh === 2 ? [o.l, `${nod(o.d)} · ${j(o.n)}`] : [o.l, nod(o.d), inD(o.n)])), x, top, w, H); return; }
  if (gw === 4) {
    const W = (w - 54) / 2, l0 = gh === 2 ? 4 : 5, l2 = 1;
    let l = l0;
    while (l > 1 && tw(a.l, l, true) > W) l--;
    const t0 = top + (H - lh(l) - 2 * lh(l2)) / 2;
    tx(x, t0 + (lh(l) + cap(l)) / 2, a.l, l, true, 0, W);
    tx(x, t0 + lh(l) + (lh(l2) + cap(l2)) / 2, a.dl ?? a.d, l2, false, 0, W);
    tx(x, t0 + lh(l) + lh(l2) + (lh(l2) + cap(l2)) / 2, inD(a.n), l2, true, 0, W);
    if (ls[1]) { bar(x + W + 26, top, H); list(ls.slice(1, gh === 2 ? 4 : 5).map((o) => ({ l: o.l, b: true, r: j(o.n), s: gh > 2 ? o.d : "" })), x + W + 54, top, W, H, 1); }
    return;
  }
  list(ls.slice(0, gh === 2 ? 3 : 5).map((o): Row => (gw === 2 ? { l: o.l, b: true, r: o.d } : { l: o.l, b: true, mid: o.d, r: j(o.n) })), x, top, w, H, gw === 2 ? 1 : 2);
}

function quote({ d, x, y, w, h, gw, gh }: TileArgs) {
  const s: string = gw * gh <= 1 ? (d.tiny ?? d.para) : gw * gh <= 2 ? (d.mid ?? d.para) : d.para, q = `« ${s ?? ""} »`.replace(/« /, "«\u00a0").replace(/ »/, "\u00a0»");
  for (let l = gh === 1 ? 1 : gw * gh > 8 ? 5 : 4; l >= 0; l--) {
    const r = l ? wrap(q, l, true, w, 9) : wrapCut(q, 0, true, w, Math.max(1, Math.floor(h / 24)));
    const L = l ? Math.round(cap(l) * 1.78) : 24;
    if (!r || (l && r.length * L > h)) continue;
    const t0 = y + (h - r.length * L) / 2;
    r.forEach((q2, i) => tx(x + w / 2, Math.round(t0 + i * L + (L + cap(l)) / 2), q2, l, true, 1));
    return;
  }
}

type E = Partial<TransitEntry>;
const code = (e: E) => e.line?.code ?? "?";
const then = (e: E, n: number) => { const f = (e.following ?? []).slice(0, n); return CASE_STYLE === 1 || !f.length ? "" : f.join(" · "); };
const leave = (e: E) => (CASE_STYLE === 1 ? "" : !ok(e) ? "Aucun départ" : e.leave != null ? leaveTextE(e) : "");
const walk = (e: any) => (CASE_STYLE === 2 && e.use_walk && Number(e.walk) > 0 ? `À ${e.walk} min à pied` : "");
function transit({ d, x, y, w, h, gw, gh }: TileArgs) {
  const es: E[] = d.entries ?? [], cy = y + h / 2;
  if (!es.length) { tx(x, cy + 7, gw === 1 ? "À choisir" : "Aucun transport choisi", gw === 1 ? 0 : 1, false, 0, w); return; }
  if (es.length === 1 && gh > 1) { next({ type: "next", d: es[0], x, y, w, h, gw, gh }); return; }
  if (gh === 1) { // les pastilles et leurs minutes, à la suite
    const n = Math.min(es.length, gw), l = gw === 1 ? 1 : 1, cw = w / n;
    for (let i = 0; i < n; i++) {
      const e = es[i], u = gw === 1 ? "" : minUnit(e), W = bdW(code(e), mode(e), l) + 10 + nw(minNum(e), 42) + (u ? tw(u, 0, true) + 8 : 0);
      let x0 = n === 1 ? (gw === 1 ? x + (w - W) / 2 : x) : x + i * cw + (i === n - 1 ? cw - W : i === 0 ? 0 : (cw - W) / 2);
      x0 += bd(x0, cy, code(e), mode(e), l) + 10;
      x0 += num(x0, cy + 21, minNum(e), 42);
      if (u) tx(x0 + 8, cy + 21, u, 0, true);
    }
    return;
  }
  const arrow = (e: E) => (e.direction ? `→ ${e.direction}` : "");
  const subT = (e: E) => {
    if (CASE_STYLE === 1) return "";
    if (CASE_STYLE === 2) return [leave(e), walk(e)].filter(Boolean).join(" · ") || arrow(e); // « Détaillée » : quand partir, et la marche
    return gw >= 3 || gh > 2 ? `${arrow(e)}${gw === 4 && then(e, 1) ? ` · puis ${then(e, 1)}` : ""}` : "";
  };
  const n = gh === 2 ? (gw === 1 ? 3 : 2) : 4;
  list(es.slice(0, n).map((e): Row => (gw === 1 ? { bc: code(e), bm: mode(e), n: minNum(e), u: minUnit(e) } : { bc: code(e), bm: mode(e), l: e.station ?? "", w: !!e.warn, b: true, n: minNum(e), u: minUnit(e), s: subT(e) })), x, y, w, h, gw === 1 ? 0 : gw === 2 ? 1 : 2);
}

function next({ d, x, y, w, h, gw, gh }: TileArgs) {
  const e: E = d, N = minNum(e), u = minUnit(e), good = ok(e), lv = leave(e), th = then(e, 2), cy = y + h / 2, cx = x + w / 2, m = mode(e), st = e.station ?? "";
  const title = (l: number, t0: number, W: number) => { const b = bd(x, t0 + bdH(l) / 2, code(e), m, l) + 12; const S = tx(x + b, t0 + bdH(l) / 2 + cap(l) / 2, st, l, true, 0, W - b - (e.warn ? 32 : 0)); if (e.warn) pic("alert", x + b + S + 8, t0 + bdH(l) / 2 - 12, 24); return t0 + bdH(l); };
  if (gh === 1) {
    if (gw === 1) { const W = bdW(code(e), m, 1) + 10, c = numCap(N, 58, w - W), x0 = x + (w - W - nw(N, c)) / 2; bd(x0, cy, code(e), m, 1); num(x0 + W, cy + c / 2, N, c); return; }
    const c = numCap(N, 58, w * 0.4), W = numU(x + w, cy + c / 2, N, c, u, 1, 2) + 14, l = gw === 2 ? 0 : 1;
    if (!lv && !th) { title(1, cy - bdH(1) / 2, w - W); return; }
    const ls = gw > 2 ? 1 : 0, t0 = y + (h - bdH(l) - lh(ls)) / 2 - 2;
    title(l, t0, w - W);
    tx(x, t0 + bdH(l) + 4 + (lh(ls) + cap(ls)) / 2, gw > 2 && th ? [lv, `puis ${then(e, 1)}`].filter(Boolean).join(" · ") : lv || `Puis ${th}`, ls, false, 0, w - W);
    return;
  }
  if (gw === 1) {
    bd(x, y + 18, code(e), m, 0);
    const tail: [string, boolean][] = [[u, true], ...(gh > 2 && lv ? wrapCut(lv.replace(/ min$/, "\u00a0min"), 0, false, w, 2).map((s): [string, boolean] => [s, false]) : []), ...(gh > 2 && th ? [[`Puis ${then(e, 1)}`, false] as [string, boolean]] : [])];
    const T = tail.filter(([s]) => s), foot = T.length * 24 + 4, c = numCap(N, Math.min(gh === 2 ? 84 : 116, h - foot - 50), w);
    num(cx, y + 40 + (h - foot - 40 + c) / 2, N, c, 1);
    T.forEach(([s, b], i) => tx(cx, y + h - foot + i * 24 + 20, s, 0, b, 1, w));
    return;
  }
  const lt = gw === 2 ? (gh === 2 ? 0 : 1) : 2, t1 = title(gh === 2 && gw === 3 ? 1 : gw === 2 ? 1 : lt, y, w);
  const lines: [string, number, boolean][] = [[lv, gw === 2 && gh < 4 ? 0 : 1, true], [th ? `Puis ${th}` : "", gw === 2 && gh < 4 ? 0 : 1, false], [walk(e), gw === 2 ? 0 : 1, false]];
  if (gh === 2 && gw > 2) { // la minute à gauche, le reste à droite
    const c = numCap(N, gw === 4 ? 92 : 84, w * 0.4), mid = t1 + (y + h - t1) / 2 + 2, W = numU(x, mid + c / 2, N, c, u, 2) + 20;
    const R: [string, boolean][] = ([[lv, true], [e.direction ? `→ ${e.direction}` : "", false], [th ? `Puis ${then(e, 1)}` : "", false], [walk(e), false]] as [string, boolean][]).filter(([s]) => s).slice(0, 3);
    const l = gw === 4 ? 2 : 1, L = lh(l) - (l === 2 ? 3 : 0), b0 = Math.max(t1 - (gw === 4 ? 12 : 4), mid - (R.length * L) / 2);
    R.forEach(([s, b], i) => tx(x + w, b0 + i * L + (L + cap(l)) / 2, s, l, b, 2, w - W));
    return;
  }
  let t2 = t1;
  if (gh > 2 && e.direction && CASE_STYLE !== 1) { tx(x, t1 + 32, `→ ${e.direction}`, 1, false, 0, w); t2 += 38; }
  const F = lines.filter(([s]) => s).slice(0, gh === 2 ? (CASE_STYLE === 2 ? 2 : 1) : 3), foot = F.reduce((a, [, l]) => a + lh(l), 0);
  const H = y + h - foot - t2, right2 = gw > 2 && good && e.time;
  const c = numCap(N, Math.min(gh === 4 ? (gw > 2 ? 156 : 156) : gh === 3 ? 84 : 58, H - 14), right2 ? w * 0.5 : w - 60), lu = c > 100 ? 3 : c > 60 ? 2 : 1, b = t2 + (H + c) / 2;
  const nW = numU(x, b, N, c, u, lu), lm = liveMarkW(e); // « Direct ou prévu », s'il reste la place
  if (lm && nW + 14 + lm <= (right2 ? w * 0.55 : w)) { if (e.realtime) pic("radio", x + nW + 12, b - 23, 24); else tx(x + nW + 12, b, "prévu", 0); }
  if (right2) { const tc = c > 100 ? 84 : 58; tx(x + w, b - tc - 14, `Prochain ${MODE_WORD[m]}`, 1, false, 2); num(x + w, b, e.time!, tc, 2); }
  let yy = y + h - foot;
  for (const [s, l, bo] of F) { tx(x, yy + (lh(l) + cap(l)) / 2, s, l, bo, 0, w); yy += lh(l); }
}

// ------------------------------------------------------------------ pour les écrans entiers (EinkInfo.tsx)
export function paint(c: Ctx, fn: () => void): React.ReactNode[] {
  C = c;
  O = [];
  fn();
  const out = O;
  O = [];
  return out;
}
export const inkOf = (inv: boolean) => (inv ? C.paper : C.ink);
// Pastille de hauteur h, le code à la taille l ; inv : en clair sur un fond noir ; right : x est son bord droit
export function bdS(x: number, cy: number, code: string, m: TransitMode, h: number, l: number, inv = false, right = false) {
  const w = Math.max(h, tw(code, l, true) + (m === "metro" || m === "rer" ? 14 : 22)), x0 = right ? x - w : x;
  box(x0, cy - h / 2, w, h, m === "metro" ? h / 2 : m === "rer" ? 9 : m === "train" ? 10 : 6, true, inkOf(inv));
  tx(x0 + w / 2, cy + cap(l) / 2, code, l, true, 1, 0, inkOf(!inv));
  return w;
}
export const monoW = (s: string, c: number) => Math.ceil(s.length * (c / 0.727) * 0.602);
// Chasse fixe (style Londres) ; w > 0 : coupé à la fin d'un mot
export function mono(x: number, base: number, s: string, c: number, al: Al = 0, w = 0, ink = C.ink) {
  if (w > 0) while (s.length > 1 && monoW(s, c) > w) { const k = s.lastIndexOf(" "); s = k > 6 ? s.slice(0, k) : s.slice(0, -1); }
  const fs = c / 0.727, W = monoW(s, c), b = W + 30;
  O.push(
    <Text key={key()} numberOfLines={1} ellipsizeMode="clip"
      style={[{ position: "absolute", fontFamily: "monospace", fontWeight: "700", fontSize: fs, lineHeight: fs * 1.21, color: ink, includeFontPadding: false, left: al === 0 ? x : al === 1 ? x - b / 2 : x - b, top: base - fs * 0.969, width: b, textAlign: al === 0 ? "left" : al === 1 ? "center" : "right" }]}>
      {s}
    </Text>,
  );
  return W;
}
export const dots = (x: number, y: number, w: number) => { for (let i = 0; i * 10 < w; i++) box(x + i * 10, y, 3, 3, 1.5); };
// Texte à un corps libre (écran Gare) : fs en pixels de l'écran
const rw = (s: string, fs: number, bold: boolean) => Math.ceil(em(s, bold) * fs * wide()) + 1;
export const raw = {
  wx,
  w: rw,
  fx(x: number, base: number, s: string, fs: number, bold = false, al: Al = 0, w = 0, ink = C.ink) {
    if (w > 0 && rw(s, fs, bold) > w) while (s.length > 1 && rw(s, fs, bold) > w) { const k = s.lastIndexOf(" "); s = k > 0 ? s.slice(0, k) : s.slice(0, -1); }
    const W = rw(s, fs, bold), b = W + 24;
    O.push(
      <Text key={key()} numberOfLines={1} ellipsizeMode="clip"
        style={[fontStyle(bold ? "B18" : "R18", ink), { position: "absolute", fontSize: fs, lineHeight: fs * 1.21, left: al === 0 ? x : al === 1 ? x - b / 2 : x - b, top: base - fs * 0.969, width: b, textAlign: al === 0 ? "left" : al === 1 ? "center" : "right" }]}>
        {s}
      </Text>,
    );
    return W;
  },
  // Une destination sur deux lignes, coupée à un espace ou après un tiret, la première la plus remplie possible
  halve(s: string, fs: number, w: number): [string, string] {
    let best = 0;
    for (let i = 1; i < s.length; i++) if ((s[i] === " " ? !/(^|[ -])(le|la|les|de|du|des|en|sur|sous|st|ste)$/i.test(s.slice(0, i)) : s[i - 1] === "-") && rw(s.slice(0, i), fs, true) <= w) best = i;
    return best ? [s.slice(0, best).trim(), s.slice(best).trim()] : [s, ""];
  },
};

const TILES: Record<string, (a: TileArgs) => void> = { clock, weather, agenda, birthday, month, todo, chores, mail, messages: mail, alerts, velib, countdown, sky, air, holiday, quote, transit, next };
export const hasTile = (type: string) => type in TILES;
export function Tile(c: Ctx, a: TileArgs): React.ReactNode[] {
  C = c;
  O = [];
  withBaseText(() => TILES[a.type](a));
  const out = O;
  O = [];
  return out;
}
