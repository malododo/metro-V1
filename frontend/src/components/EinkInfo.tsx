// V14 (OBJ-03, OBJ-04, maquettes validées le 23/12) : Tableau, Quai, Londres et Gare, et l'info du moment (perturbation,
// rendez-vous, message) à la place libre de chacun, au lieu d'une même pilule serrée en bas. Même code que
// esp32/metro_display/boards_v14.h : toute correction se fait dans les deux.
import React from "react";
import { ResolvedWidget, TransitEntry, TransitMode } from "@/src/api";
import { SCREEN_H as H, SCREEN_W as W, inkBattery, leaveTextE, minNum, minUnit, minWithUnit, mode, ok, type Ctx } from "@/src/components/EinkCore";
import { bdS, box, cap, cut, inkOf, mono, monoW, num, numCap, numU, nw, paint, pic, dots, raw, tw, tx, wrap, wrapCut } from "@/src/components/EinkTiles";
import type { BarItem } from "@/src/components/EinkWidgets";

export type Bands = { banner?: BarItem | null; message?: string | null; also?: BarItem | null };
type E = Partial<TransitEntry>;
// L'info du moment, prête à écrire
export type Info =
  | { k: "alert"; codes: string[]; state: string; head: string; where: string; place: string }
  | { k: "event"; time: string; title: string; leave: string }
  | { k: "msg"; text: string };
export function infoOf(b: BarItem | null | undefined): Info | null {
  if (!b) return null;
  if (b.kind === "event") {
    const late = b.leave_ts != null && Date.now() / 1000 >= b.leave_ts;
    return { k: "event", time: b.time, title: b.title, leave: b.leave ? (late ? "maintenant" : b.leave) : "" };
  }
  const a = b as any, raw0: string = a.where ?? "", where = raw0.replace(" - ", " – "), brief: string = a.short || a.text || "";
  const m = /^(.+) – (.+)$/.exec(where);
  return { k: "alert", codes: (a.line_codes ?? []).map(String), state: a.state || "Perturbé", head: a.head || "Trafic perturbé", where, place: m ? `Entre ${m[1]} et ${m[2]}` : where ? `${where[0].toUpperCase()}${where.slice(1)}` : brief === a.head ? "" : brief };
}
const infoNow = (b: Bands): Info | null => (b.message && !b.banner ? { k: "msg", text: b.message } : infoOf(b.banner));
// La perturbation touche-t-elle cette ligne ?
const hits = (i: Info | null, e: E) => i?.k === "alert" && (i.codes.length ? i.codes.includes(String(e.line?.code ?? "")) : !!e.warn);
const leaveS = (i: { leave: string }) => (i.leave === "maintenant" ? "Partez maintenant" : i.leave ? `Partir à ${i.leave}` : "");

function boardData(widgets: ResolvedWidget[]) {
  const clock = widgets.find((w) => w.type === "clock")?.data, t = widgets.find((w) => w.type === "weather")?.data?.weather?.temperature;
  return { es: (widgets.find((w) => w.type === "transit")?.data?.entries ?? []) as E[], clk: (clock?.time as string) ?? "", date: (clock?.date as string) ?? "", tmp: t != null ? `${Math.round(t)}°` : "" };
}
const dest = (e: E) => e.direction ?? e.station ?? "";
const go = (e: E) => (ok(e) && e.leave != null ? leaveTextE(e) : ok(e) ? "" : "Aucun départ");
const join = (...s: (string | undefined)[]) => s.filter(Boolean).join(" · ");
const then = (e: E, n: number) => ((e.following ?? []).length ? `Puis ${(e.following ?? []).slice(0, n).join(" · ")}` : "");

// La ligne coupée par un texte au centre (rendez-vous, message) ; ico : « calendar » ou « alert »
export function ruleText2(cy: number, m: number, ico: string, a: string, b: string, l: number) {
  while (l > 0 && tw(a, l, true) + (b ? tw(b, l, false) + cap(l) : 0) + (ico ? 42 : 0) + 100 > W - 2 * m) l--;
  const room = W - 2 * m - 100 - (ico ? 42 : 0) - tw(a, l, true) - (b ? cap(l) : 0);
  b = b ? cut(b, l, false, room) : "";
  a = cut(a, l, true, W - 2 * m - 100);
  const wa = tw(a, l, true), wb = b ? tw(b, l, false) + cap(l) * 0.5 : 0, w = (ico ? 42 : 0) + wa + wb;
  let x = (W - w) / 2;
  box(m, cy - 1, x - 14 - m, 2);
  box(x + w + 14, cy - 1, W - m - x - w - 14, 2);
  if (ico) { pic(ico, x, cy - 16, 32); x += 42; }
  tx(x, cy + cap(l) / 2, a, l, true);
  if (b) tx(x + wa + cap(l) * 0.5, cy + cap(l) / 2, b, l);
}
const ruleInfo = (i: Info, cy: number, m: number, l: number) =>
  i.k === "msg" ? ruleText2(cy, m, "", i.text, "", l) : i.k === "event" ? ruleText2(cy, m, "calendar", leaveS(i) || i.time, i.title, l) : ruleText2(cy, m, "alert", i.head, i.where, l);

// ------------------------------------------------------------------ Épuré, 3 lignes : l'info à gauche, l'heure et la météo à droite
export function EpureFoot(c: Ctx, widgets: ResolvedWidget[], b: Bands): React.ReactNode[] {
  const i = infoNow(b), { clk, tmp } = boardData(widgets), icon = widgets.find((w) => w.type === "weather")?.data?.weather?.icon ?? "sun";
  return paint(c, () => {
    if (!i) return;
    const M = 40, cy = 433;
    box(M, 398, W - 2 * M, 2);
    let r = W - M;
    if (tmp) { r -= tx(r, cy + cap(1) / 2, tmp, 1, true, 2) + 37; raw.wx(icon, r, cy - 17, 1); }
    if (tmp && clk) { r -= 13; box(r, cy - 15, 2, 30); r -= 12; }
    if (clk) r -= tx(r, cy + cap(1) / 2, clk, 1, true, 2);
    let x = M;
    const room = () => r - 16 - x;
    if (i.k === "msg") { tx(x, cy + cap(1) / 2, i.text, 1, true, 0, room()); return; }
    pic(i.k === "alert" ? "alert" : "calendar", x, cy - 12, 24); x += 34;
    if (i.k === "event") {
      const a = leaveS(i) || i.time;
      x += tx(x, cy + cap(1) / 2, a, 1, true) + 12;
      tx(x, cy + cap(1) / 2, i.title, 1, false, 0, room());
      return;
    }
    if (i.codes[0]) x += bdS(x, cy, i.codes[0], codeMode(widgets, i.codes[0]), 32, 0) + 10;
    const s = i.place ? `${i.state} ${i.place[0].toLowerCase()}${i.place.slice(1)}` : i.head;
    tx(x, cy + (tw(s, 1, true) <= room() ? cap(1) : cap(0)) / 2, s, 1, true, 0, room());
  });
}
const codeMode = (ws: ResolvedWidget[], code: string) => { const e = boardData(ws).es.find((x) => String(x.line?.code) === code); return e ? mode(e) : /^[A-E]$/.test(code) ? "rer" : "metro"; };

// ------------------------------------------------------------------ Quai
// En bas : l'info prend la place libre (grande avec une ligne, moyenne avec deux)
function foot(i: Info, y: number, big: boolean, md: TransitMode) {
  const M = 40, h = H - y, a = i.k === "alert", p = a ? inkOf(true) : inkOf(false), cy = y + (a ? 0 : 3) + (h - (a ? 0 : 3)) / 2;
  if (a) box(0, y, W, h); else box(M, y, W - 2 * M, 3);
  if (i.k === "msg") { const r = wrapCut(i.text, big ? 3 : 2, true, W - 2 * M, 2), L = big ? 52 : 42; r.forEach((s, k) => tx(W / 2, cy + (k - (r.length - 1) / 2) * L + cap(big ? 3 : 2) / 2, s, big ? 3 : 2, true, 1)); return; }
  const s = big ? 64 : 48, x = M + s + (big ? 24 : 18), lt = big ? 3 : 2, ls = big ? 6 : 1; // ls : la petite ligne
  pic(a ? "alert" : "calendar", M, cy - s / 2, s, p);
  if (i.k === "alert") {
    const r = i.codes[0] ? bdS(W - M, cy, i.codes[0], md, big ? 64 : 48, big ? 2 : 1, true, true) + 20 : 0, room = W - M - r - x;
    const l = tw(i.head, lt, true) <= room ? lt : lt - 1;
    if (!i.place) { tx(x, cy + cap(l) / 2, i.head, l, true, 0, room, p); return; }
    tx(x, cy - 5, i.head, l, true, 0, room, p);
    tx(x, cy + 11 + cap(ls), i.place, ls, false, 0, room, p);
    return;
  }
  const now = i.leave === "maintenant", c = 42;
  const rw = !i.leave ? 0 : now ? tw("maintenant", 1, true) : Math.max(tw("Partir à", ls, false), nw(i.leave, c)), room = W - M - rw - (rw ? 22 : 0) - x;
  if (now) { tx(W - M, cy - 5, "Partez", 1, false, 2); tx(W - M, cy + 10 + cap(1), "maintenant", 1, true, 2); }
  else if (i.leave) { const hh = cap(ls) + 12 + c, t = cy - hh / 2; tx(W - M, t + cap(ls), "Partir à", ls, false, 2); num(W - M, t + hh, i.leave, c, 2); }
  const l = tw(i.title, 2, true) <= room ? 2 : 1;
  tx(x, cy - 5, i.title, l, true, 0, room);
  tx(x, cy + 11 + cap(ls), `À ${i.time}`, ls);
}
// À droite : une colonne, toujours au même endroit
function side(i: Info, y: number, wd: number, md: TransitMode) {
  const a = i.k === "alert", x0 = W - wd, x = x0 + 24, w = wd - 46, p = inkOf(a), h = H - y;
  if (a) box(x0, y, wd, h); else box(x0, y + 18, 3, h - 36);
  if (i.k === "msg") { const l = wrap(i.text, 1, true, w, 9) ? 1 : 0, r = wrapCut(i.text, l, true, w, 9), L = cap(l) * 1.8; r.forEach((s, k) => tx(x, y + h / 2 + (k - (r.length - 1) / 2) * L + cap(l) / 2, s, l, true)); return; }
  const txt = i.k === "alert" ? i.place : i.title, lt = !txt || wrap(txt, 1, false, w, 4) ? 1 : 0, r = txt ? wrapCut(txt, lt, false, w, 4) : [], L = lt ? 31 : 25;
  if (i.k === "alert") {
    const l = tw(i.state, 2, true) <= w ? 2 : 1, hh = 48 + 26 + cap(l) + 16 + r.length * L;
    let t = y + (h - hh) / 2;
    pic("alert", x, t, 48, p);
    if (i.codes[0]) bdS(x + 60, t + 24, i.codes[0], md, 48, 1, true);
    t += 48 + 26 + cap(l);
    tx(x, t, i.state, l, true, 0, 0, p);
    r.forEach((s, k) => tx(x, t + 16 + k * L + (L + cap(lt)) / 2, s, lt, false, 0, 0, p));
    return;
  }
  const hh = 34 + 14 + r.length * L + (i.leave ? 18 + cap(1) + 12 + 42 : 0);
  let t = y + (h - hh) / 2;
  pic("calendar", x, t, 32);
  tx(x + 44, t + 16 + cap(2) / 2, i.time, 2, true);
  t += 48;
  r.forEach((s, k) => tx(x, t + k * L + (L + cap(lt)) / 2, s, lt));
  t += r.length * L + 18 + cap(1);
  if (i.leave === "maintenant") { tx(x, t, "Partez", 1); tx(x, t + 34, "maintenant", 1, true, 0, w); }
  else if (i.leave) { tx(x, t, "Partir à", 1); num(x, t + 54, i.leave, 42); }
}
// Exactement la hauteur voulue si elle tient, sinon la taille d'en dessous
const capFit = (s: string, c: number, w: number) => (/^[0-9:.-]*$/.test(s) && nw(s, c) <= w ? c : numCap(s, c, w));
export function Quai(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}): React.ReactNode[] {
  const { es, clk, tmp, date } = boardData(widgets), i = infoNow(bands), n = Math.min(es.length, 4), M = 40, BAND = 80;
  return paint(c, () => {
    const P = inkOf(true);
    box(0, 0, W, BAND);
    num(M, 40 + 21, clk, 42, 0, P);
    tx(W - M, 40 + (inkBattery() ? 22 : cap(2) / 2), date.replace(/\./g, "").toUpperCase() + (tmp ? ` · ${tmp}` : ""), 2, true, 2, 460, P);
    if (!n) { tx(M, BAND + 70, "Aucun transport choisi", 1); if (i) foot(i, H - 112, false, "metro"); return; }
    const right = !!i && n >= 3, fh = i && !right ? (n === 1 ? 150 : 112) : 0, R = right ? W - 236 : W, rm = right ? 22 : M, rh = (H - fh - BAND) / n;
    const md: TransitMode = i?.k === "alert" && i.codes[0] ? codeMode(widgets, i.codes[0]) : "metro";
    const lsub = right && n > 3 ? 0 : n === 1 ? 6 : 1, c0 = n === 1 ? 92 : n === 2 ? 78 : 58, bs = n === 1 ? 60 : n === 2 ? 50 : 46, ln = n === 1 ? 3 : n === 2 ? 2 : right ? 1 : 2;
    es.slice(0, n).forEach((e, k) => {
      const y = BAND + k * rh, cy = y + rh / 2, N = ok(e) ? minNum(e) : "-", cc = capFit(N, c0, 230);
      if (k) box(M, Math.round(y) - 1, R - M - rm, 3);
      const x = M + bdS(M, cy, e.line?.code ?? "?", mode(e), bs, n === 1 ? 2 : 1) + 16, room = R - rm - nw(N, cc) - 20 - x;
      const D = dest(e).toUpperCase(), l = tw(D, ln, true) <= room ? ln : Math.max(0, ln - 1), sub = join(right ? "" : e.station, ok(e) ? then(e, 2) : "Aucun départ");
      tx(x, cy + (sub ? -4 : cap(l) / 2), D, l, true, 0, room);
      if (sub) tx(x, cy + 12 + cap(lsub), sub, lsub, false, 0, room);
      num(R - rm, cy + cc / 2, N, cc, 2);
    });
    if (i) { if (right) side(i, BAND, 236, md); else foot(i, H - fh, n === 1, md); }
  });
}

// ------------------------------------------------------------------ Tableau
export function Board(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}): React.ReactNode[] {
  const { es, clk, tmp } = boardData(widgets), n = Math.min(es.length, 4), M = 32, i = infoNow(bands);
  return paint(c, () => {
    tx(M, 32 + cap(1) / 2, "Prochains départs", 1, true);
    const R = W - M - inkBattery(), tW = tmp ? tx(R, 32 + cap(1) / 2, tmp, 1, true, 2) + 16 : 0;
    tx(R - tW, 32 + cap(1) / 2, clk, 1, true, 2);
    box(M, 56, W - 2 * M, 3);
    if (!n) { tx(M, 140, "Aucun transport choisi", 1); if (i) ruleInfo(i, 447, M, 1); return; }
    const mark = (x: number, cy: number, st: string, l: number) => { // « Perturbé », en blanc dans une pastille noire
      const w = 58 + tw(st, l, true), h = l ? 40 : 32;
      box(x, cy - h / 2, w, h, h / 2); pic("alert", x + 12, cy - 12, 24, inkOf(true)); tx(x + 42, cy + cap(l) / 2, st, l, true, 0, 0, inkOf(true));
      return w + 12;
    };
    if (n === 1) { // le problème à côté du nom ; le rendez-vous dans un bandeau, en bas ; les deux ont leur place
      const e = es[0], hit = hits(i, e), al = hit && i?.k === "alert" ? i : null, low = al ? infoOf(bands.also) : i, b = low ? 404 : 470;
      const code = e.line?.code ?? "?", x = M + bdS(M, 98, code, mode(e), 56, 2) + 18, D = dest(e);
      let room = W - M - x;
      if (al) { // en entier s'il reste la place, sinon le mot seul
        const lw = Math.max(tw(al.state, 6, true), al.where ? tw(al.where, 1, false) : 0) + 98, full = tw(D, 3, true) + lw + 26 <= room;
        if (full) {
          const bx = W - M - lw;
          box(bx, 76, lw, 88, 18); pic("alert", bx + 16, 96, 48, inkOf(true));
          tx(bx + 78, al.where ? 114 : 120 + cap(6) / 2, al.state, 6, true, 0, 0, inkOf(true));
          if (al.where) tx(bx + 78, 145, al.where, 1, false, 0, 0, inkOf(true));
          room -= lw + 26;
        } else { const w = 58 + tw(al.state, 1, true); mark(W - M - w, 98, al.state, 1); room -= w + 20; }
        tx(M, 150 + cap(1) / 2, join(e.station, go(e)), 1, false, 0, full ? W - 2 * M - lw - 26 : W - 2 * M);
      } else tx(M, 150 + cap(1) / 2, join(e.station, go(e)), 1, false, 0, W - 2 * M);
      tx(x, 98 + cap(3) / 2, D, tw(D, 3, true) <= room ? 3 : 2, true, 0, room);
      box(M, 180, W - 2 * M, 1.5);
      const N = minNum(e), u = minUnit(e), time = ok(e) && e.time, lu = low ? 4 : 5, cc = numCap(N, 116, (time ? 430 : 730) - (u ? tw(u, lu, true) + 16 : 0)), tb = b - 62, base = 184 + (tb - 184 + cc) / 2;
      numU(M, base, N, cc, u, lu);
      if (time) { const c2 = 67; num(W - M, base, e.time!, c2, 2); tx(W - M, base - c2 - 18, "Départ", 1, false, 2); }
      tx(M, b - (low ? 28 : 38) + cap(2) / 2, then(e, 3), 2, false, 0, W - 2 * M);
      if (low) lowBand(low, M);
      return;
    }
    const any = es.slice(0, n).some((e) => hits(i, e)), rule = !!i && !(i.k === "alert" && any), bot = rule ? 420 : 476, rh = (bot - 59) / n;
    const bs = n === 2 ? 54 : 48, ld = n === 2 ? 3 : 2, c0 = n === 2 ? 78 : n === 3 ? 58 : 42;
    es.slice(0, n).forEach((e, k) => {
      const y = 59 + k * rh, cy = y + rh / 2, hit = hits(i, e) && i?.k === "alert" ? i : null, N = minNum(e), cc = capFit(N, c0, 200), u = minUnit(e), at = n === 2 && ok(e) && e.time ? `à ${e.time}` : "";
      if (k) box(M, Math.round(y), W - 2 * M, 1.5);
      const x = M + bdS(M, cy, e.line?.code ?? "?", mode(e), bs, 1) + 18, hN = cc + (at ? 14 + cap(1) : 0);
      const nW = numU(W - M, cy - hN / 2 + cc, N, cc, u, n === 2 ? 3 : n === 3 ? 2 : 1, 2);
      if (at) tx(W - M, cy + hN / 2, at, 1, false, 2);
      const room = W - M - nW - 24 - x, l1 = join(e.station, go(e)), l2 = then(e, 3), two = n === 2;
      const rows = (hit ? (two ? 2 : 1) : two && l2 ? 2 : 1), lb = tw(dest(e), ld, true) <= room ? ld : 2, hh = cap(lb) + rows * 35 + (hit ? 6 : 0), t0 = cy - hh / 2;
      tx(x, t0 + cap(lb), dest(e), lb, true, 0, room);
      let b1 = t0 + cap(lb) + (hit && !two ? 41 : 35);
      if (!hit || two) { tx(x, b1, l1, 1, false, 0, room); b1 += hit ? 41 : 35; }
      if (hit) { const lm = n > 3 ? 0 : 1, wm = mark(x, b1 - cap(1) / 2, hit.state, lm); tx(x + wm, b1, hit.where, 1, true, 0, room - wm); }
      else if (two && l2) tx(x, b1, l2, 1, false, 0, room);
    });
    if (rule) ruleInfo(i!, 447, M, 1);
  });
}
// Le bandeau du bas, cerclé pour ne pas le confondre avec une perturbation
function lowBand(i: Info, M: number) {
  const y = 408, h = 56, cy = y + h / 2, P = inkOf(i.k === "alert");
  box(M, y, W - 2 * M, h, 18, i.k === "alert");
  if (i.k === "msg") { tx(W / 2, cy + cap(1) / 2, i.text, 1, true, 1, W - 2 * M - 40); return; }
  pic(i.k === "alert" ? "alert" : "calendar", M + 18, cy - 16, 32, P);
  let x = M + 64;
  if (i.k === "alert") { x += tx(x, cy + cap(1) / 2, i.head, 1, true, 0, W - M - 20 - x, P) + 14; if (W - M - 20 - x > 120) tx(x, cy + cap(1) / 2, i.where, 1, false, 0, W - M - 20 - x, P); return; }
  const s = leaveS(i), r = W - M - 20 - (s ? tx(W - M - 20, cy + cap(1) / 2, s, 1, true, 2) + 18 : 0);
  x += tx(x, cy + cap(1) / 2, i.time, 1, true) + 12;
  tx(x, cy + cap(1) / 2, i.title, 1, false, 0, r - x);
}

// ------------------------------------------------------------------ Londres
export function London(c: Ctx, widgets: ResolvedWidget[], bands: Bands = {}): React.ReactNode[] {
  const { es, clk } = boardData(widgets), n = Math.min(es.length, 4), M = 40, i = infoNow(bands), R = W - M;
  return paint(c, () => {
    box(0, 0, W, H, 0, true, inkOf(true));
    if (!n) mono(M, 130, "Aucun transport choisi", 24);
    const any = es.slice(0, n).some((e) => hits(i, e)), mid = !!i && !(i.k === "alert" && any);
    const big = n === 1 && !mid && i ? 1 : 0; // une seule ligne et sa perturbation : un peu plus grand
    let y = i ? (any ? [0, 155, 119, 80, 52][n] : [0, 118, 96, 82, 62][n]) : n <= 2 ? 130 : n === 3 ? 98 : 84;
    const step = i ? (any ? [0, 66, 70, 66, 56][n] : n === 4 ? 56 : 62) : 64;
    for (const e of es.slice(0, n)) {
      const m = mode(e), code = String(e.line?.code ?? ""), tag = m === "rer" ? `RER ${code}` : m === "train" ? `Train ${code}` : m === "bus" ? `Bus ${code}` : m === "tram" ? code : `M${code}`;
      const r = ok(e) ? (e.minutes === 0 ? "À quai" : minWithUnit(e)) : "--", cp = big ? 30 : 24;
      mono(R, y, r, cp, 2);
      mono(M, y, `${tag} ${dest(e)}`, cp, 0, R - monoW(r, cp) - 24 - M);
      if (hits(i, e) && i?.k === "alert") {
        const s = i.state.toUpperCase(), w = monoW(s, 18) + 20, b = y + (n > 3 ? 38 : 44);
        box(M, b - 27, w, 36); mono(M + 10, b, s, 18, 0, 0, inkOf(true));
        mono(M + w + 16, b, i.where, 18, 0, R - M - w - 16);
        y += n > 3 ? 46 : 52;
      }
      y += step;
    }
    if (mid && i) {
      const b = [262, 262, 276, 304, 316][n];
      const s = i.k === "msg" ? i.text : i.k === "alert" ? `${i.head}${i.where ? ` : ${i.where}` : ""}` : "";
      dots(M, b - 40, R - M); dots(M, b + 20, R - M);
      if (i.k !== "event") mono(W / 2, b, s, 18, 1, R - M);
      else { const l = i.leave === "maintenant" ? ", partez maintenant" : i.leave ? `, partir à ${i.leave}` : "", t = `${i.time} `; mono(W / 2, b, `${t}${cut2(i.title, R - M - monoW(t + l, 18))}${l}`, 18, 1, R - M); }
    }
    if (clk) mono(W / 2, i ? H - 48 : H - 70, clk, 42, 1);
  });
}
const cut2 = (s: string, w: number) => { let t = s; while (t.length > 1 && monoW(t, 18) > w) { const k = t.lastIndexOf(" "); t = k > 0 ? t.slice(0, k) : t.slice(0, -1); } return t.replace(/ (de|du|des|la|le|les|et|à|chez|avec)$/, ""); };

// ------------------------------------------------------------------ Gare (OBJ-04) : la maquette C, tout multiplié par 1,04
export type GareView = { name: string; rows: { time: string; type: string; number: string; dest: string; platform: string; hint?: string; delay: number; cancelled: boolean }[]; demo?: boolean; board?: "departs" | "arrivees" } | null;
export function Gare(c: Ctx, widgets: ResolvedWidget[], g: GareView | undefined): React.ReactNode[] {
  const { clk } = boardData(widgets), arr = g?.board === "arrivees", M = 26, rows = (g?.rows ?? []).slice(0, 6), k = 1.04;
  // les capitales, en pixels : les petites suivent « Taille du texte »
  const small = Math.min(1.2, cap(0) / 14), F = { t: 29 * k, ty: 17 * k * small, d: 27 * k, d2: 22 * k, h: 19.3 * k * small, v: 24 * k, ha: 19 * k * small, s: 18 * k * small };
  return paint(c, () => {
    const P = inkOf(true), fx = raw.fx, w = raw.w;
    box(0, 0, W, 58);
    const R = W - M - inkBattery(), hd = arr ? "Arrivées" : "Départs";
    const cw = clk ? fx(R, 41, clk, 33 * k, true, 2, 0, P) : 0, hw = fx(M, 41, hd, 33 * k, true, 0, 0, P);
    fx(M + hw + 22, 40, `${g?.name ?? "Choisissez une gare"}${g?.demo ? " · démo" : ""}`, 25 * k, false, 0, R - cw - 24 - M - hw - 22, P);
    // V14 (Malo, 23/12) : l'écran Gare ne montre que les trains : ni perturbation, ni rendez-vous, ni message
    if (!rows.length) { tx(M, 170, g ? (arr ? "Aucune arrivée pour le moment" : "Aucun départ pour le moment") : "Choisissez une gare dans l’appli (Transport › Style)", 1, false, 0, W - 2 * M); return; }
    const st = (r: (typeof rows)[number]) => (r.cancelled ? "Supprimé" : r.delay > 0 ? `+${r.delay} min` : "À l’heure"), pill = (r: (typeof rows)[number]) => r.cancelled || r.delay > 0;
    const sW = Math.max(...rows.map((r) => (pill(r) ? w(st(r), F.s, true) + 24 : w(st(r), F.s, false))), 86);
    const vo = (r: (typeof rows)[number]) => (r.platform ? { t: r.platform, f: F.v, b: true } : r.hint === "—" ? null : { t: r.hint || "?", f: F.ha, b: false });
    const vW = Math.max(74, ...rows.map((r) => { const v = vo(r); return v ? w(v.t, v.f, v.b) + 22 : 0; })), xV = W - M - sW - 26 - vW;
    const xT = M + w("00:00", F.t, true) + 14, tT = Math.min(170, Math.max(...rows.map((r) => Math.max(w(r.type, F.ty, true), w(r.number, F.ty, false))))), xD = xT + tT + 16;
    const y0 = 101, bot = 473, n = Math.min(rows.length, Math.floor((bot - y0) / 55)), rh = Math.min(96, (bot - y0) / Math.max(1, n));
    ([[M, "Heure", 0], [xT, "Train", 0], [xD, arr ? "Provenance" : "Destination", 0], [xV, "Voie", 0], [W - M, "État", 2]] as const).forEach(([x, s, a]) => fx(x, 89, s, F.h, false, a));
    rows.slice(0, n).forEach((r, i) => {
      const y = y0 + i * rh, m = y + rh / 2, room = xV - 16 - xD, on = (f: number) => (f * 0.727) / 2;
      if (i) box(M, Math.round(y), W - 2 * M, 1);
      fx(M, m + on(F.t), r.time, F.t, true);
      fx(xT, m - 4, r.type, F.ty, true, 0, tT);
      fx(xT, m + 6 + F.ty * 0.727, r.number, F.ty, false, 0, tT);
      // la destination en entier : en grand, un cran plus petit, ou sur deux lignes
      if (w(r.dest, F.d, true) <= room) fx(xD, m + on(F.d), r.dest, F.d, true);
      else if (w(r.dest, F.d2, true) <= room) fx(xD, m + on(F.d2), r.dest, F.d2, true);
      else {
        const [a, b] = raw.halve(r.dest, F.d2, room);
        fx(xD, m - 5, a, F.d2, true, 0, room);
        fx(xD, m + 5 + F.d2 * 0.727, b, F.d2, true, 0, room);
      }
      const v = vo(r);
      if (v) { box(xV, m - 19, vW, 38, 8, false, undefined, !r.platform); fx(xV + vW / 2, m + on(v.f), v.t, v.f, v.b, 1); } else fx(xV + vW / 2, m + 8, "—", F.v, false, 1);
      if (pill(r)) { const W2 = w(st(r), F.s, true) + 24; box(W - M - W2, m - 15, W2, 30, 15); fx(W - M - 12, m + on(F.s), st(r), F.s, true, 2, 0, P); } else fx(W - M, m + on(F.s), st(r), F.s, false, 2);
    });
  });
}
