// V11 suite n°2, points 2 à 4 : la grille des raccourcis, comme l'écran d'accueil de HyperOS. Calculs purs (testés dans
// scripts/test-bugs.mjs) : où va chaque tuile, ce qui reste libre, si une taille tient, et l'ordre après un glisser.
// Mes transports : 4 colonnes × 2 rangées (8 places) ; petit = 1 place, large = 2 côte à côte, grand = 2 × 2.
// Mon écran : 2 colonnes × 3 rangées (6 places) ; petit = une demi-ligne, large = toute la ligne.

export type Span = { w: number; h: number };
export type Placed<K> = { k: K; c: number; r: number; w: number; h: number };
// full : une 4e taille, « Tout le long » (toute la largeur, deux rangées) — seulement pour les raccourcis qui la permettent
// huge : V14 (HOR-05) une 5e taille, « Très grand » (toute la largeur, quatre rangées) — la tuile Horaires seulement
export type GridSpec = { cols: number; rows: number; maxSize: number; full?: boolean; huge?: boolean };

export const PHONE_GRID: GridSpec = { cols: 4, rows: 2, maxSize: 2, full: true };

/**
 * V14 (HOR-05, maquettes A3 et A4) : la grille de Mes transports grandit avec ses grandes tuiles. Les autres raccourcis
 * gardent toujours leurs 8 places : une tuile « Tout le long » ajoute deux rangées, une « Très grand » en ajoute quatre.
 * (Avant, la carte « Tout le long » prenait toute la grille : plus rien d'autre ne tenait.)
 */
export function phoneGridFor(sizes: number[]): GridSpec {
  const extra = sizes.reduce((n, sz) => n + (sz >= 4 ? 4 : sz === 3 ? 2 : 0), 0);
  return { cols: 4, rows: 2 + extra, maxSize: 2, full: true, huge: true };
}
export const SCREEN_GRID: GridSpec = { cols: 2, rows: 3, maxSize: 1 };

export function spanOf(size: number, g: GridSpec): Span {
  if (size >= 4 && g.huge) return { w: g.cols, h: Math.min(4, g.rows) }; // V14 : « Très grand »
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
  g = { ...g, rows: Math.max(g.rows, 8) };
  const b = spanOf(base, g);
  const full = max >= 3 && !!g.full;
  const huge = max >= 4 && !!g.huge;
  const w = Math.max(1, Math.min(full ? g.cols : 2, b.w + Math.round(dx / Math.max(1, cw))));
  const h = g.maxSize >= 2 ? Math.max(1, Math.min(huge ? 4 : 2, b.h + Math.round(dy / Math.max(1, rh)))) : 1;
  return sizeOfSpan(w, h, g, full, huge);
}
/** La taille d'une place de w colonnes sur h rangées (ce que vise le doigt). */
function sizeOfSpan(w: number, h: number, g: GridSpec, full: boolean, huge: boolean) {
  if (h >= 3 && huge && w >= g.cols) return 4;
  if (h >= 2) return full && w >= g.cols ? 3 : 2;
  return w >= 2 ? 1 : 0;
}

/**
 * V13 (09/12, Malo : « ça grésille ») : comme `sizeFromDrag`, mais avec une marge. Chaque côté ne change qu'une fois le
 * doigt bien passé (aux deux tiers de la case suivante), et ne revient qu'une fois bien revenu : au bord d'une case, le
 * moindre tremblement du doigt ne fait plus passer la taille d'avant en arrière à chaque image.
 */
export function sizeFromDragH(base: number, cur: number, dx: number, dy: number, cw: number, rh: number, g: GridSpec, max = g.maxSize): number {
  // V14 (vidéo de Malo du 20/12, 19 h 58, rejouée dans scripts/test-bugs.mjs) : LA cause de « j'ai même pas fait la
  // moitié du chemin » : la grille reçue est celle des tailles du MOMENT. Dès que la tuile passait à Moyen, la grille
  // n'avait plus que 2 rangées, et « Très grand » (le point de départ du doigt) y était lu comme 4 × 2 au lieu de 4 × 4 :
  // le même doigt valait d'un coup deux rangées de plus, la tuile tombait à Large ; en revenant un peu, elle remontait à
  // Très grand. Les tailles sont maintenant lues dans une grille assez haute pour elles.
  g = { ...g, rows: Math.max(g.rows, 8) };
  const b = spanOf(base, g);
  const c = spanOf(cur, g);
  const full = max >= 3 && !!g.full;
  const huge = max >= 4 && !!g.huge;
  // V14 (vidéo de Malo du 20/12, 18 h 45 : « je suis même pas à 1/4 que l'on a déjà réduit tout le widget ») : une
  // tuile n'a que certaines largeurs (1, 2 ou toute la ligne) et hauteurs (1, 2 ou 4). Avant, le doigt était lu case par
  // case : en partant de « toute la ligne » (4 colonnes), un recul d'un peu plus d'une demi-colonne donnait 3 colonnes,
  // qui n'existe pas, et la tuile tombait d'un coup à 2. Maintenant le doigt vise la taille permise la plus proche, et
  // ne la quitte qu'une fois le doigt presque arrivé à la suivante.
  const pick = (f: number, now: number, allowed: number[]) => {
    const near = allowed.reduce((a, x) => (Math.abs(f - x) < Math.abs(f - a) ? x : a), allowed[0]);
    if (near === now || !allowed.includes(now)) return near;
    // V14 (vidéo de Malo du 20/12, 19 h 43 : le doigt tirait l'arc et rien ne bougeait pendant 2 s, puis tout sautait) :
    // on passe à la taille suivante un peu après le milieu du chemin (0,15 case de marge de chaque côté du milieu) :
    // entre deux tailles voisines, 0,65 case comme avant ; de toute la ligne à 2 colonnes, 1,15 case (1,65 en 13.6.8,
    // trop dur ; 0,65 en 13.6.7, trop sensible)
    return Math.abs(f - now) - Math.abs(f - near) >= 0.3 ? near : now;
  };
  const W = full ? [1, 2, g.cols] : [1, Math.min(2, g.cols)];
  const H = g.maxSize >= 2 ? (huge ? [1, 2, 4] : [1, 2]) : [1];
  const w = pick(b.w + dx / Math.max(1, cw), c.w, W);
  const h = pick(b.h + dy / Math.max(1, rh), c.h, H);
  return sizeOfSpan(w, h, g, full, huge);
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

// ---- V13 (point 11) : chaque raccourci garde la place où on l'a posé, cases vides comprises (comme l'écran d'accueil
// d'un téléphone). `pos` : l'ancre (colonne, rangée) de chaque raccourci posé à la main ; ceux qui n'en ont pas (ou dont
// la place est prise ou n'existe plus) vont à la première place libre, dans l'ordre.
export type Pos<K extends string> = Partial<Record<K, { c: number; r: number }>>;

function fitIn(c: number, r: number, w: number, h: number, g: GridSpec) {
  return { c: Math.max(0, Math.min(g.cols - w, c)), r: Math.max(0, Math.min(g.rows - h, r)) };
}

/** Comme `pack`, mais les raccourcis posés à la main restent à leur place. */
export function place<K extends string>(keys: K[], sizeOf: (k: K) => number, g: GridSpec, pos?: Pos<K>): { placed: Placed<K>[]; overflow: K[]; rows: number } {
  if (!pos) return pack(keys, sizeOf, g);
  const busy: boolean[][] = Array.from({ length: g.rows }, () => Array(g.cols).fill(false));
  const isFree = (c: number, r: number, w: number, h: number) => {
    if (c < 0 || r < 0 || c + w > g.cols || r + h > g.rows) return false;
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (busy[y][x]) return false;
    return true;
  };
  const take = (c: number, r: number, w: number, h: number) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) busy[y][x] = true;
  };
  const out = new Map<K, Placed<K>>();
  const later: K[] = [];
  for (const k of keys) {
    const p = pos[k];
    const { w, h } = spanOf(sizeOf(k), g);
    if (p) {
      const a = fitIn(p.c, p.r, w, h, g);
      if (isFree(a.c, a.r, w, h)) {
        take(a.c, a.r, w, h);
        out.set(k, { k, c: a.c, r: a.r, w, h });
        continue;
      }
    }
    later.push(k);
  }
  const overflow: K[] = [];
  for (const k of later) {
    const { w, h } = spanOf(sizeOf(k), g);
    let done = false;
    for (let r = 0; r + h <= g.rows && !done; r++)
      for (let c = 0; c + w <= g.cols && !done; c++)
        if (isFree(c, r, w, h)) {
          take(c, r, w, h);
          out.set(k, { k, c, r, w, h });
          done = true;
        }
    if (!done) overflow.push(k);
  }
  const placed = closeEmptyRows(keys.map((k) => out.get(k)).filter(Boolean) as Placed<K>[]);
  return { placed, overflow, rows: placed.reduce((n, p) => Math.max(n, p.r + p.h), 0) };
}

/**
 * V14 (20/12, photo de Malo : une rangée vide entre la tuile Horaires agrandie et Carte, Météo, Trafic) : une rangée
 * entièrement vide AU MILIEU de l'accueil est refermée (ce qui est dessous remonte). Les cases vides à côté d'un
 * raccourci restent, comme on les a posées.
 */
function closeEmptyRows<K>(placed: Placed<K>[]): Placed<K>[] {
  let out = placed.map((p) => ({ ...p }));
  const bottom = () => out.reduce((n, p) => Math.max(n, p.r + p.h), 0);
  for (let r = 0; r < bottom(); ) {
    if (out.some((p) => r >= p.r && r < p.r + p.h)) {
      r++;
      continue;
    }
    out = out.map((p) => (p.r > r ? { ...p, r: p.r - 1 } : p));
  }
  return out;
}

/** Les places de tout le monde, figées (après un glisser, on garde la grille telle qu'on la voit). */
export function posOf<K extends string>(placed: Placed<K>[]): Pos<K> {
  const o: Pos<K> = {};
  for (const p of placed) o[p.k] = { c: p.c, r: p.r };
  return o;
}

/**
 * Le raccourci `k` posé sur la place (c, r) : il y reste, même s'il laisse des cases vides avant lui. Ceux qu'il recouvre
 * prennent la place qu'il quitte si elle leur va, sinon la première place libre. `null` : rien ne change, ou ça ne
 * tiendrait pas.
 */
export function moveTo<K extends string>(keys: K[], sizeOf: (k: K) => number, g: GridSpec, pos: Pos<K> | undefined, k: K, cell: { c: number; r: number }): Pos<K> | null {
  const now = place(keys, sizeOf, g, pos).placed;
  const mine = now.find((p) => p.k === k);
  if (!mine) return null;
  const a = fitIn(cell.c, cell.r, mine.w, mine.h, g);
  if (a.c === mine.c && a.r === mine.r) return null;
  const hit = (p: Placed<K>) => p.k !== k && p.c < a.c + mine.w && a.c < p.c + p.w && p.r < a.r + mine.h && a.r < p.r + p.h;
  const moved = now.filter(hit);
  const next: Pos<K> = posOf(now.filter((p) => !hit(p)));
  next[k] = a;
  // les recouverts : d'abord la place laissée (même ancre, décalée d'autant), sinon la première place libre
  for (const p of moved) {
    next[p.k] = { c: mine.c + (p.c - a.c), r: mine.r + (p.r - a.r) };
  }
  // le raccourci posé passe en premier, puis ceux qui ne bougent pas, puis les recouverts
  const order = [k, ...keys.filter((x) => x !== k && !moved.some((p) => p.k === x)), ...moved.map((p) => p.k)];
  const res = place(order, sizeOf, g, next);
  if (res.overflow.length) return null;
  return posOf(res.placed);
}

/**
 * V13 (bug de Malo, 09/12) : `k` change de taille sur place. Il garde sa place (poussé vers l'intérieur s'il touche le
 * bord) et ce sont les voisins qu'il recouvre qui vont à la première place libre. Avant, si un voisin passait avant lui
 * dans la liste, c'est le raccourci agrandi qui sautait ailleurs (souvent en bas) : ça arrivait surtout après avoir
 * bougé les raccourcis. `null` : ça ne tiendrait pas.
 */
export function resizeAt<K extends string>(keys: K[], sizeOf: (k: K) => number, g: GridSpec, pos: Pos<K> | undefined, k: K, size: number): Pos<K> | null {
  // V14 (20/12, vidéo de Malo) : la grille d'avant se lit avec assez de rangées pour les tailles d'avant. `g` est celle
  // des NOUVELLES tailles : en réduisant « Très grand », elle n'a plus que 2 rangées, la grande tuile y était écrasée et
  // les voisins replacés au hasard (la Horaires, devenue petite, descendait d'une rangée).
  const now = place(keys, sizeOf, { ...g, rows: g.rows + 12 }, pos).placed;
  const at = posOf(now);
  const sz = (x: K) => (x === k ? size : sizeOf(x));
  // en rapetissant, les voisins qu'elle avait poussés sous elle remontent dans les places qu'elle libère, dans l'ordre où
  // on les voit ; ceux qui étaient à côté d'elle ne bougent pas
  const was = now.find((p) => p.k === k);
  const smaller = !!was && (spanOf(size, g).w < was.w || spanOf(size, g).h < was.h);
  const reading = (a: Placed<K>, b: Placed<K>) => a.r - b.r || a.c - b.c;
  let under: K[] = smaller && was ? now.filter((p) => p.k !== k && p.r >= was.r + was.h).sort(reading).map((p) => p.k) : [];
  // en grandissant, ceux qu'elle recouvre et tous ceux qui les suivent se rangent à la suite, dans l'ordre où on les
  // voit (avant, le recouvert sautait à la première place libre et passait devant les autres)
  if (was && !smaller) {
    const sp = spanOf(size, g);
    const a = fitIn(was.c, was.r, sp.w, sp.h, g);
    const hit = now.filter((p) => p.k !== k && p.c < a.c + sp.w && a.c < p.c + p.w && p.r < a.r + sp.h && a.r < p.r + p.h);
    if (hit.length) {
      const first = [...hit].sort(reading)[0];
      under = now.filter((p) => p.k !== k && reading(p, first) >= 0).sort(reading).map((p) => p.k);
    }
  }
  for (const x of under) delete at[x];
  const order = [k, ...keys.filter((x) => x !== k && !under.includes(x)), ...under];
  const res = place(order, sz, g, at);
  if (!res.overflow.length) return posOf(res.placed);
  // V14 (20/12, Malo : « Plus de place » en passant à Très grand) : les voisins, laissés à leur place, peuvent hacher les
  // cases libres au point qu'un « grand » ne tienne plus nulle part. Alors : le raccourci reste où il est et les autres
  // se rangent à la suite, dans l'ordre où on les voit (de gauche à droite, de haut en bas) ; sinon, tout est rangé.
  const seen = [...now].sort((a, b) => a.r - b.r || a.c - b.c).map((p) => p.k).filter((x) => x !== k);
  const mine = now.find((p) => p.k === k);
  const again = place([k, ...seen, ...keys.filter((x) => x !== k && !seen.includes(x))], sz, g, mine ? ({ [k]: { c: mine.c, r: mine.r } } as Pos<K>) : {});
  if (!again.overflow.length) return posOf(again.placed);
  const rest = [...seen, ...keys.filter((x) => x !== k && !seen.includes(x))];
  const packed = pack([k, ...rest], sz, g);
  if (!packed.overflow.length) return posOf(packed.placed);
  // en dernier : les plus grands d'abord (un « grand » 2 × 2 avant les petits qui lui prendraient sa place)
  const area = (x: K) => spanOf(sz(x), g).w * spanOf(sz(x), g).h;
  const big = pack([k, ...[...rest].sort((a, b) => area(b) - area(a))], sz, g);
  return big.overflow.length ? null : posOf(big.placed);
}

/** Tout tient-il, si `k` prend la taille `size` (avec les places posées à la main) ? */
export function fitsAt<K extends string>(keys: K[], sizeOf: (k: K) => number, k: K, size: number, g: GridSpec, pos?: Pos<K>) {
  return resizeAt(keys, sizeOf, g, pos, k, size) !== null;
}

/** Peut-on ajouter un raccourci de taille `size`, sans bouger ceux qui sont posés ? */
export function canAddAt<K extends string>(keys: K[], sizeOf: (k: K) => number, size: number, g: GridSpec, probe: K, pos?: Pos<K>) {
  return place([...keys, probe], (x) => (x === probe ? size : sizeOf(x)), g, pos).overflow.length === 0;
}
