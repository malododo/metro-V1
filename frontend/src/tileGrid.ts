// V11 suite n°2, points 2 à 4 : la grille des raccourcis, comme l'écran d'accueil de HyperOS. Calculs purs (testés dans
// scripts/test-bugs.mjs) : où va chaque tuile, ce qui reste libre, si une taille tient, et l'ordre après un glisser.
// Mes transports : 4 colonnes × 2 rangées (8 places) ; petit = 1 place, large = 2 côte à côte, grand = 2 × 2.
// Mon écran : 2 colonnes × 3 rangées (6 places) ; petit = une demi-ligne, large = toute la ligne.

export type Span = { w: number; h: number };
export type Placed<K> = { k: K; c: number; r: number; w: number; h: number };
// full : une 4e taille, « Tout le long » (toute la largeur, deux rangées) — seulement pour les raccourcis qui la permettent
export type GridSpec = { cols: number; rows: number; maxSize: number; full?: boolean };

export const PHONE_GRID: GridSpec = { cols: 4, rows: 2, maxSize: 2, full: true };
export const SCREEN_GRID: GridSpec = { cols: 2, rows: 3, maxSize: 1 };

export function spanOf(size: number, g: GridSpec): Span {
  if (size >= 3 && g.full) return { w: g.cols, h: Math.min(2, g.rows) }; // V12.0.3 : « Tout le long »
  const s = Math.max(0, Math.min(g.maxSize, size));
  if (s === 0) return { w: 1, h: 1 };
  if (s === 1) return { w: Math.min(2, g.cols), h: 1 };
  return { w: Math.min(2, g.cols), h: Math.min(2, g.rows) };
}

/** Chaque tuile à la première place libre, dans l'ordre (lecture de gauche à droite, de haut en bas). */
export function pack<K>(keys: K[], sizeOf: (k: K) => number, g: GridSpec): { placed: Placed<K>[]; overflow: K[]; rows: number } {
  const busy: boolean[][] = Array.from({ length: g.rows }, () => Array(g.cols).fill(false));
  const placed: Placed<K>[] = [];
  const overflow: K[] = [];
  for (const k of keys) {
    const { w, h } = spanOf(sizeOf(k), g);
    let done = false;
    for (let r = 0; r + h <= g.rows && !done; r++)
      for (let c = 0; c + w <= g.cols && !done; c++) {
        let free = true;
        for (let y = r; y < r + h && free; y++) for (let x = c; x < c + w && free; x++) if (busy[y][x]) free = false;
        if (!free) continue;
        for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) busy[y][x] = true;
        placed.push({ k, c, r, w, h });
        done = true;
      }
    if (!done) overflow.push(k);
  }
  const rows = placed.reduce((n, p) => Math.max(n, p.r + p.h), 0);
  return { placed, overflow, rows };
}

/** Les places libres (pour les « + » de « Modifier l'accueil »), dans l'ordre de lecture, sur `rows` rangées. */
export function freeCells<K>(placed: Placed<K>[], g: GridSpec, rows = g.rows): { c: number; r: number }[] {
  const out: { c: number; r: number }[] = [];
  for (let r = 0; r < Math.min(rows, g.rows); r++)
    for (let c = 0; c < g.cols; c++) if (!placed.some((p) => c >= p.c && c < p.c + p.w && r >= p.r && r < p.r + p.h)) out.push({ c, r });
  return out;
}

export const used = <K,>(keys: K[], sizeOf: (k: K) => number, g: GridSpec) => keys.reduce((n, k) => n + spanOf(sizeOf(k), g).w * spanOf(sizeOf(k), g).h, 0);

/** Tout tient-il, si `k` prend la taille `size` ? (jamais un raccourci retiré en douce) */
export function fitsWith<K>(keys: K[], sizeOf: (k: K) => number, k: K, size: number, g: GridSpec) {
  return pack(keys, (x) => (x === k ? size : sizeOf(x)), g).overflow.length === 0;
}

/** Peut-on ajouter un raccourci de taille `size` ? */
export function canAdd<K>(keys: K[], sizeOf: (k: K) => number, size: number, g: GridSpec, probe: K) {
  return pack([...keys, probe], (x) => (x === probe ? size : sizeOf(x)), g).overflow.length === 0;
}

/** La taille que vise le doigt qui tire l'arc du coin (dx, dy en points ; cw, rh : une colonne, une rangée). */
export function sizeFromDrag(base: number, dx: number, dy: number, cw: number, rh: number, g: GridSpec, max = g.maxSize): number {
  const b = spanOf(base, g);
  const full = max >= 3 && !!g.full;
  const w = Math.max(1, Math.min(full ? g.cols : 2, b.w + Math.round(dx / Math.max(1, cw))));
  const h = g.maxSize >= 2 ? Math.max(1, Math.min(2, b.h + Math.round(dy / Math.max(1, rh)))) : 1;
  if (h >= 2) return full && w >= g.cols ? 3 : 2;
  return w >= 2 ? 1 : 0;
}

/** La place (colonne, rangée) sous un point de la grille. */
export function cellAt(x: number, y: number, cw: number, rh: number, gapX: number, gapY: number, g: GridSpec) {
  const c = Math.max(0, Math.min(g.cols - 1, Math.floor(x / (cw + gapX))));
  const r = Math.max(0, Math.min(g.rows - 1, Math.floor(y / (rh + gapY))));
  return { c, r };
}

/**
 * L'ordre quand la tuile `k` tenue arrive sur la place (c, r) : elle prend la place de la tuile qui s'y trouve (les autres
 * se poussent) ; sur une place vide, elle va après la dernière tuile avant cette place. `null` : rien ne change, ou ça
 * ne tiendrait pas.
 */
export function moveOver<K>(keys: K[], sizeOf: (k: K) => number, k: K, cell: { c: number; r: number }, g: GridSpec): K[] | null {
  const { placed } = pack(keys, sizeOf, g);
  const over = placed.find((p) => p.k !== k && cell.c >= p.c && cell.c < p.c + p.w && cell.r >= p.r && cell.r < p.r + p.h);
  const mine = placed.find((p) => p.k === k);
  if (mine && cell.c >= mine.c && cell.c < mine.c + mine.w && cell.r >= mine.r && cell.r < mine.r + mine.h) return null;
  const rest = keys.filter((x) => x !== k);
  let at: number;
  if (over) {
    const was = keys.indexOf(k);
    const oi = keys.indexOf(over.k);
    at = rest.indexOf(over.k) + (oi > was ? 1 : 0);
  } else {
    const idx = cell.r * g.cols + cell.c;
    at = rest.filter((x) => {
      const p = placed.find((q) => q.k === x);
      return !!p && p.r * g.cols + p.c < idx;
    }).length;
  }
  const next = [...rest.slice(0, at), k, ...rest.slice(at)];
  if (next.join("|") === keys.join("|")) return null;
  if (pack(next, sizeOf, g).overflow.length) return null;
  return next;
}
