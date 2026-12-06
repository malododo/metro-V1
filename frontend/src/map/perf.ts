// V13 (fluidité de la carte) : les images que la carte dessine elle-même. MapLibre dessine à part, à son propre rythme :
// le compteur de l'appli pouvait dire 120 i/s alors que la carte n'en dessinait que 22. Rempli par NativeMap
// (onDidFinishRenderingFrame), seulement quand on mesure (Labo › Images par seconde, ou le banc d'essai).
const f = { n: 0, prev: 0, worst: 0, gaps: [] as number[], keep: false };

export function noteMapFrame() {
  const t = Date.now();
  // un trou de plus de 250 ms : la carte était immobile (elle ne dessine que quand elle bouge)
  if (f.prev && t - f.prev < 250) {
    const g = t - f.prev;
    f.worst = Math.max(f.worst, g);
    if (f.keep && f.gaps.length < 5000) f.gaps.push(g);
  }
  f.prev = t;
  f.n++;
}

/** Pour le compteur : combien d'images depuis la dernière lecture, et le plus long trou (puis on repart de zéro) */
export function takeMapFrames(): { n: number; worst: number } {
  const r = { n: f.n, worst: f.worst };
  f.n = 0;
  f.worst = 0;
  return r;
}

/** Pour le banc d'essai : on repart de zéro et on garde chaque intervalle entre deux images */
export function startMapMeasure() {
  f.n = 0;
  f.worst = 0;
  f.prev = 0;
  f.gaps = [];
  f.keep = true;
}

/** Fin de mesure : images par seconde, médiane, 95e centile et pire intervalle (ms), part des images de plus de 20 ms */
export function stopMapMeasure(ms: number) {
  f.keep = false;
  const g = [...f.gaps].sort((a, b) => a - b);
  const q = (p: number) => (g.length ? g[Math.min(g.length - 1, Math.floor(p * g.length))] : 0);
  return {
    fps: ms > 0 ? Math.round((f.n * 1000) / ms) : 0,
    frames: f.n,
    med: q(0.5),
    p95: q(0.95),
    worst: g.length ? g[g.length - 1] : 0,
    slow: g.length ? Math.round((100 * g.filter((x) => x > 20).length) / g.length) : 0,
  };
}
