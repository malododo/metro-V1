// V14 (FICHE-02 et FICHE-03, lot 7, 22/12) : les trois hauteurs de la feuille d'une station. Calcul pur, testé dans
// scripts/test-stations.mjs.
//  0 · posée en bas : la barre, le nom, les lignes (toute la carte se voit) ;
//  1 · réduite : la hauteur de son contenu, la moitié de l'écran au plus (le reste défile dedans) ;
//  2 · en grand : la hauteur de son contenu, jusqu'en haut (jamais de vide sous la dernière rangée).
export type Snap = 0 | 1 | 2;
export type SheetSizes = { winH: number; full: number; head: number; foot: number; mid: number | null; big: number | null };

/** Une mesure ne vaut que pour la station où elle a été prise ; null : pas encore mesurée. */
export const measured = (m: { id: string; h: number } | null, id: string): number | null => (m && m.id === id ? m.h : null);

/** La hauteur visible de la feuille ; null : pas encore mesurée (on ne bouge pas). */
export function sheetHeight(snap: Snap, s: SheetSizes): number | null {
  const low = Math.min(s.full, s.head + s.foot);
  if (snap === 0) return low;
  const content = snap === 1 ? s.mid : s.big;
  if (content == null || !s.head) return null;
  const cap = snap === 1 ? Math.min(s.full, Math.round(s.winH / 2)) : s.full;
  return Math.max(low, Math.min(cap, s.head + content));
}

/** Où la feuille se pose quand le doigt la lâche. `h` : sa hauteur à cet instant ; `vy` : points par milliseconde, positif
 *  vers le bas ; -1 : elle se ferme. Un geste vif va à la hauteur suivante, un geste lent à la plus proche. */
export function sheetLand(h: number, vy: number, from: Snap, s: SheetSizes, allowBig = true): Snap | -1 {
  const low = sheetHeight(0, s) as number;
  const mid = sheetHeight(1, s) ?? low;
  // le contenu de la grande taille n'est mesuré qu'une fois ouverte : en attendant, toute la hauteur
  const big = allowBig ? Math.max(mid, sheetHeight(2, s) ?? s.full) : mid;
  if (vy > 0.6) return h > mid + 12 && from === 2 ? 1 : h > low + 12 && from !== 0 ? 0 : -1;
  if (vy < -0.6) return from === 0 && h < mid ? 1 : allowBig ? 2 : 1;
  if (h < low * 0.6) return -1;
  const opts: [Snap, number][] = [[0, low], [1, mid], ...(allowBig ? ([[2, big]] as [Snap, number][]) : [])];
  // un quart du chemin suffit pour changer de taille (sinon il faut tirer la moitié de l'écran)
  const here = opts.find((o) => o[0] === from)?.[1] ?? mid;
  let best: Snap = from;
  for (const [k, v] of opts) {
    if (k === from || Math.sign(h - here) !== Math.sign(v - here) || h === here) continue;
    if (Math.abs(h - here) > Math.abs(v - here) * 0.25 && (best === from || Math.abs(v - h) < Math.abs((opts.find((o) => o[0] === best)?.[1] ?? here) - h))) best = k;
  }
  return best;
}

/** Un doigt sur la liste : elle défile, ou il tire la feuille ? `dy` : le chemin du doigt, positif vers le bas ; « wait » :
 *  pas encore de sens. V14 (22/12, Malo : « je veux juste remonter pour voir les infos, ça me réduit la feuille ») : en grand,
 *  la liste d'abord ; la feuille ne descend que d'un geste commencé liste tout en haut. Le premier relevé du geste vaut souvent
 *  0 : lu comme « vers le haut », en bas de la liste, il attrapait la feuille, qui suivait ensuite le doigt vers le bas. */
export function bodyPull(snap: Snap, scrolls: boolean, atTop: boolean, dy: number): "wait" | "scroll" | "sheet" {
  if (snap !== 2 || !scrolls) return "sheet";
  if (!atTop) return "scroll";
  return Math.abs(dy) < 2 ? "wait" : dy > 0 ? "sheet" : "scroll";
}
