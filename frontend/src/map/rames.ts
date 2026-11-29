// V11 suite, point 15 : les rames en direct sur la carte (maquettes « Carte » 1 à 9).
// Le serveur (/api/map/rames, d'après PRIM) donne pour chaque rame l'arrêt d'avant, le prochain et celui d'après avec
// leurs heures. Ici, sans réseau : la rame est placée sur le tracé de sa ligne entre ces arrêts, à l'heure qu'il est,
// et avance toute seule entre deux mises à jour (accélère en partant, freine en arrivant, s'arrête en station).
// Une rame est dessinée à sa vraie longueur, voiture par voiture (5 de 15 m pour le métro), à la couleur de sa ligne ;
// de près ou en 3D, chaque voiture devient un volume (côtés, bande de vitres, toit plus clair) dessiné par la carte.

export type RameStop = { name: string; lon: number; lat: number; at: number; dep: number };
export type Rame = {
  id: string;
  line: string; // « line:IDFM:C01382 »
  code: string;
  mode: string;
  color: string;
  text_color: string;
  dest: string;
  prev: RameStop | null;
  next: RameStop;
  after: RameStop | null;
  delay: number; // minutes
  calls: { name: string; at: number }[];
};
export type RamesFeed = { at: number | null; now: number; ok: boolean | null; why: string | null; rames: Rame[] };

type Part = { pts: number[][]; cum: number[]; len: number };
export type LineGeo = Map<string, Part[]>;

// la vraie longueur : voitures × longueur (m) ; l'écart entre deux voitures
export const SHAPE: Record<string, { cars: number; car: number }> = {
  metro: { cars: 5, car: 15 },
  rer: { cars: 8, car: 24 },
  train: { cars: 8, car: 24 },
  tram: { cars: 3, car: 11 },
};
const GAP = 1.4;
export const shapeOf = (mode: string) => SHAPE[mode] ?? SHAPE.metro;
export const rameLength = (mode: string) => {
  const s = shapeOf(mode);
  return s.cars * s.car + (s.cars - 1) * GAP;
};

const R = 6371008.8;
function dist(a: number[], b: number[]) {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  const dx = ((b[0] - a[0]) * Math.PI) / 180 * R * k;
  const dy = ((b[1] - a[1]) * Math.PI) / 180 * R;
  return Math.hypot(dx, dy);
}

/** Les tracés des lignes (le réseau de la carte) : id de ligne → morceaux, avec leurs distances cumulées. */
export function lineGeo(fc: any): LineGeo {
  const out: LineGeo = new Map();
  for (const f of fc?.features ?? []) {
    const p = f?.properties;
    if (p?.kind !== "line" || !p.id) continue;
    const g = f.geometry;
    const cs: number[][][] = g?.type === "LineString" ? [g.coordinates] : g?.type === "MultiLineString" ? g.coordinates : [];
    const parts = out.get(p.id) ?? [];
    for (const pts of cs) {
      if (!pts || pts.length < 2) continue;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
      parts.push({ pts, cum, len: cum[cum.length - 1] });
    }
    if (parts.length) out.set(p.id, parts);
  }
  return out;
}

/** Le point du morceau le plus proche : sa distance le long du morceau (d) et l'écart en mètres (m). */
function snapPart(part: Part, lon: number, lat: number) {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = { d: 0, m: Infinity };
  for (let i = 1; i < part.pts.length; i++) {
    const a = part.pts[i - 1];
    const b = part.pts[i];
    const ax = (a[0] - lon) * k, ay = a[1] - lat, bx = (b[0] - lon) * k, by = b[1] - lat;
    const vx = bx - ax, vy = by - ay;
    const L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L)) : 0;
    const x = ax + vx * t, y = ay + vy * t;
    const m = (Math.hypot(x, y) * Math.PI * R) / 180;
    if (m < best.m) best = { d: part.cum[i - 1] + (part.cum[i] - part.cum[i - 1]) * t, m };
  }
  return best;
}

export function at(part: Part, d: number): number[] {
  d = Math.max(0, Math.min(part.len, d));
  const c = part.cum;
  let lo = 1, hi = c.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  const a = part.pts[lo - 1], b = part.pts[lo];
  const t = (d - c[lo - 1]) / Math.max(1e-6, c[lo] - c[lo - 1]);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const ease = (f: number) => f * f * (3 - 2 * f); // démarre et freine en douceur
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export type Placed = { part: Part; head: number; dir: 1 | -1; len: number; atStop: boolean };

/** Où est la rame à `now` (secondes) : sur quel morceau de sa ligne, l'avant (distance) et le sens. null : on ne sait pas. */
export function placeRame(r: Rame, geo: LineGeo, now: number): Placed | null {
  const parts = geo.get(r.line);
  if (!parts?.length) return null;
  // le morceau où le prochain arrêt colle au tracé (et, s'il y est, celui d'avant ou d'après aussi)
  let best: { part: Part; n: number; p: number | null; a: number | null; score: number } | null = null;
  for (const part of parts) {
    const n = snapPart(part, r.next.lon, r.next.lat);
    if (n.m > 180) continue;
    const p = r.prev ? snapPart(part, r.prev.lon, r.prev.lat) : null;
    const a = r.after ? snapPart(part, r.after.lon, r.after.lat) : null;
    const pOk = p && p.m < 180 && Math.abs(p.d - n.d) > 30 ? p.d : null;
    const aOk = a && a.m < 180 && Math.abs(a.d - n.d) > 30 ? a.d : null;
    if (pOk == null && aOk == null) continue;
    const score = n.m + (pOk == null ? 500 : 0) + (aOk == null ? 100 : 0);
    if (!best || score < best.score) best = { part, n: n.d, p: pOk, a: aOk, score };
  }
  if (!best) return null;
  const { part, n, p, a } = best;
  const len = rameLength(r.mode);
  let base: number;
  let dir: 1 | -1;
  let atStop = false;
  if (now >= r.next.at && now <= r.next.dep) {
    // à quai
    dir = p != null ? (n >= p ? 1 : -1) : a != null ? (a >= n ? 1 : -1) : 1;
    base = n;
    atStop = true;
  } else if (now > r.next.dep && r.after && a != null) {
    // repartie vers l'arrêt d'après (en attendant les nouvelles du serveur)
    dir = a >= n ? 1 : -1;
    const span = r.after.at - r.next.dep;
    const f = span > 0 ? clamp((now - r.next.dep) / span, 0, 1) : 1;
    base = n + (a - n) * ease(f);
  } else if (r.prev && p != null) {
    dir = n >= p ? 1 : -1;
    const span = r.next.at - r.prev.dep;
    const f = now <= r.prev.dep ? 0 : span > 0 ? clamp((now - r.prev.dep) / span, 0, 1) : 1;
    base = p + (n - p) * ease(f);
    atStop = now <= r.prev.dep;
  } else if (a != null) {
    // pas d'arrêt d'avant : on remonte depuis le prochain, à la vitesse de son trajet suivant
    dir = a >= n ? 1 : -1;
    const v = clamp(Math.abs(a - n) / Math.max(30, r.after!.at - r.next.dep), 4, 22);
    base = n - dir * clamp((r.next.at - now) * v, 0, 1200);
  } else return null;
  // la rame est centrée sur sa position (en station : au milieu du quai)
  const head = clamp(base + (dir * len) / 2, 0, part.len);
  return { part, head, dir, len, atStop };
}

function sample(part: Part, d0: number, d1: number, n: number) {
  const out: number[][] = [];
  for (let i = 0; i <= n; i++) out.push(at(part, d0 + ((d1 - d0) * i) / n));
  return out;
}

// un rectangle de `w` mètres de large autour du segment a→b (une voiture vue de dessus)
function box(a: number[], b: number[], w: number) {
  const k = Math.cos((a[1] * Math.PI) / 180);
  const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  const n = Math.hypot(dx, dy) || 1;
  const off = (w / 2 / R) * (180 / Math.PI);
  const nx = (-dy / n) * off / k, ny = (dx / n) * off;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]];
}

const lighten = (hex: string, a: number) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#C8C8C8";
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => Math.round(x + (255 - x) * a));
  return "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
};

export type RameOpts = {
  solid?: boolean; // les voitures en volume (3D ou de près)
  widthM?: number; // largeur d'une voiture en volume (m) : la vraie (2,9) de près, plus large de loin pour qu'on la voie
  sel?: string | null; // la rame choisie (entourée)
  line?: string | null; // une ligne isolée : les rames des autres lignes ne sont pas dessinées
  box?: [number, number, number, number] | null; // ce que l'écran montre (ouest, sud, est, nord), avec une marge
};

/** Les rames à dessiner (une seule source pour la carte) : la gélule de chaque rame, ses voitures, sa cabine, son
 *  centre ; en volume : un bloc par voiture, sa bande de vitres et son toit. */
export function rameFeatures(list: Rame[], geo: LineGeo, now: number, o: RameOpts = {}) {
  const feats: any[] = [];
  const centers: Record<string, { lon: number; lat: number; bearing: number }> = {};
  for (const r of list) {
    if (o.line && r.line !== o.line) continue;
    const pl = placeRame(r, geo, now);
    if (!pl) continue;
    const { part, head, dir, len } = pl;
    const mid = at(part, head - (dir * len) / 2);
    if (o.box && (mid[0] < o.box[0] || mid[0] > o.box[2] || mid[1] < o.box[1] || mid[1] > o.box[3]) && r.id !== o.sel) continue;
    const ahead = at(part, head);
    const tail = at(part, head - dir * len);
    const k = Math.cos((mid[1] * Math.PI) / 180);
    centers[r.id] = { lon: mid[0], lat: mid[1], bearing: (Math.atan2((ahead[0] - tail[0]) * k, ahead[1] - tail[1]) * 180) / Math.PI };
    const props = { id: r.id, line: r.line, code: r.code, color: r.color || "#888888", roof: lighten(r.color, 0.4), sel: r.id === o.sel ? 1 : 0 };
    feats.push({ type: "Feature", geometry: { type: "Point", coordinates: mid }, properties: { ...props, part: "center" } });
    const { cars, car } = shapeOf(r.mode);
    if (o.solid) {
      const w = o.widthM ?? 2.9;
      for (let i = 0; i < cars; i++) {
        const d1 = head - dir * i * (car + GAP), d0 = d1 - dir * car;
        const a = at(part, d0), b = at(part, d1);
        feats.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [box(a, b, w)] }, properties: { ...props, part: "box", i } });
        const wa = at(part, d0 + dir * 0.6), wb = at(part, d1 - dir * (i === 0 ? 2.2 : 0.3));
        feats.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [box(wa, wb, w + Math.max(0.12, w * 0.05))] }, properties: { ...props, part: "win", i } });
      }
      continue;
    }
    feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: sample(part, head, head - dir * len, Math.max(4, Math.round(len / 6))) }, properties: { ...props, part: "rame" } });
    for (let i = 0; i < cars; i++) {
      const d1 = head - dir * (i * (car + GAP) + 0.6), d0 = d1 - dir * (car - 1.2);
      feats.push({ type: "Feature", geometry: { type: "LineString", coordinates: sample(part, d1, d0, 3) }, properties: { ...props, part: "car", i } });
    }
    feats.push({ type: "Feature", geometry: { type: "Point", coordinates: at(part, head - dir * 2) }, properties: { ...props, part: "head" } });
  }
  return { fc: { type: "FeatureCollection", features: feats }, centers };
}

/** « Temps réel · Retard de 2 min » / « À l'heure » : l'état d'une rame pour sa fiche. */
export function rameState(r: Rame): { late: boolean; text: string } {
  return r.delay >= 1 ? { late: true, text: `Retard de ${r.delay} min` } : { late: false, text: "À l’heure" };
}
