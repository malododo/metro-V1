// Grille 4 × 4 de l'écran : où vont les autres cases quand on en déplace ou en agrandit une.
// Comme l'écran d'accueil d'un téléphone : la case posée prend sa place, celles qu'elle recouvre s'écartent
// (d'abord vers la place qu'elle vient de quitter, sinon vers la place libre la plus proche), et ne rapetissent
// qu'en dernier recours. Si rien ne tient, on le dit (null) et rien ne bouge.
export type Box = { id: string; x: number; y: number; w: number; h: number };
type Rect = { x: number; y: number; w: number; h: number };

export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r: Rect, cols: number, rows: number) => r.x >= 0 && r.y >= 0 && r.x + r.w <= cols && r.y + r.h <= rows;
export const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// Les tailles qu'une case peut prendre, de la sienne à la plus petite (la plus grande surface d'abord)
function sizesOf(b: Box): [number, number][] {
  const out: [number, number][] = [];
  for (let w = b.w; w >= 1; w--) for (let h = b.h; h >= 1; h--) out.push([w, h]);
  return out.sort((p, q) => (p[0] === b.w && p[1] === b.h ? -1 : q[0] === b.w && q[1] === b.h ? 1 : q[0] * q[1] - p[0] * p[1] || q[0] - p[0]));
}

export function planLayout(all: Box[], id: string, target: Rect, cols = 4, rows = 4): Box[] | null {
  const me = all.find((b) => b.id === id);
  if (!me || !inside(target, cols, rows)) return null;
  const placedMe: Box = { id, ...target };
  const others = all.filter((b) => b.id !== id);
  const fixed = others.filter((b) => !overlaps(b, target));
  const movers = others.filter((b) => overlaps(b, target)).sort((a, b) => b.w * b.h - a.w * a.h);
  if (!movers.length) return all.map((b) => (b.id === id ? placedMe : b));

  // places possibles d'une case à écarter, la meilleure d'abord (shrink : elle peut rapetisser, en dernier recours)
  const cands = (b: Box, shrink: boolean) => {
    const out: { r: Rect; cost: number }[] = [];
    (shrink ? sizesOf(b) : [[b.w, b.h] as [number, number]]).forEach(([w, h], si) => {
      for (let y = 0; y + h <= rows; y++)
        for (let x = 0; x + w <= cols; x++) {
          const r = { x, y, w, h };
          if (overlaps(r, target)) continue;
          // sa place actuelle d'abord (cases qui ne gênent pas), puis celle que la case déplacée vient de quitter
          // (les deux échangent leur place), puis la plus proche
          const stay = x === b.x && y === b.y && w === b.w && h === b.h;
          const swap = x === me.x && y === me.y;
          out.push({ r, cost: si * 100 + (stay ? 0 : swap ? 1 : 2 + Math.abs(x - b.x) + Math.abs(y - b.y)) });
        }
    });
    return out.sort((p, q) => p.cost - q.cost);
  };
  // place une liste de cases, les autres restant où elles sont ; null si impossible
  const solve = (moving: Box[], staying: Box[], shrink: boolean): Box[] | null => {
    const lists = moving.map((b) => cands(b, shrink));
    const chosen: Box[] = [];
    let steps = 0;
    const free = (r: Rect) => !staying.some((f) => overlaps(f, r)) && !chosen.some((c) => overlaps(c, r));
    const go = (i: number): boolean => {
      if (i === moving.length) return true;
      for (const { r } of lists[i]) {
        if (++steps > 40000) return false; // garde-fou : jamais de gel de l'appli
        if (!free(r)) continue;
        chosen.push({ id: moving[i].id, ...r });
        if (go(i + 1)) return true;
        chosen.pop();
      }
      return false;
    };
    return go(0) ? chosen : null;
  };
  const bySize = (a: Box, b: Box) => b.w * b.h - a.w * a.h;
  // 1. seules les cases recouvertes s'écartent ; 2. toutes les cases peuvent bouger (sans rapetisser) ;
  // 3. les cases recouvertes rapetissent, en dernier recours
  const tries: [Box[], Box[], boolean][] = [
    [movers, fixed, false],
    [[...others].sort(bySize), [], false],
    [movers, fixed, true],
  ];
  for (const [moving, staying, shrink] of tries) {
    const got = solve(moving, staying, shrink);
    if (!got) continue;
    const moved = new Map(got.map((c) => [c.id, c]));
    return all.map((b) => (b.id === id ? placedMe : moved.get(b.id) ?? b));
  }
  return null;
}

// Première place libre pour une case de cette taille (de haut en bas, de gauche à droite)
export function firstFree(all: Box[], w: number, h: number, cols = 4, rows = 4, skip: string | null = null): { x: number; y: number } | null {
  for (let y = 0; y + h <= rows; y++)
    for (let x = 0; x + w <= cols; x++) {
      const r = { x, y, w, h };
      if (!all.some((b) => b.id !== skip && overlaps(b, r))) return { x, y };
    }
  return null;
}
