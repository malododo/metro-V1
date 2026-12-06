// V13 (fluidité de la carte) : les images que la carte dessine elle-même. MapLibre dessine à part, à son propre rythme :
// le compteur de l'appli pouvait dire 120 i/s alors que la carte n'en dessinait que 22. Rempli par NativeMap
// (onDidFinishRenderingFrame), seulement quand on mesure (Labo › Images par seconde, ou le banc d'essai).
const f = { n: 0, prev: 0, worst: 0 }; // le compteur du Labo (remis à zéro toutes les 2 s par FpsMeter)
// le banc d'essai : à part (le compteur de l'accueil ou de la carte, restés ouverts dessous, remettait tout à zéro)
const b = { on: false, n: 0, prev: 0, gaps: [] as number[] };

export function noteMapFrame() {
  const t = Date.now();
  // un trou de plus de 250 ms : la carte était immobile (elle ne dessine que quand elle bouge)
  if (f.prev && t - f.prev < 250) f.worst = Math.max(f.worst, t - f.prev);
  f.prev = t;
  f.n++;
  if (b.on) {
    if (b.prev && b.gaps.length < 20000) b.gaps.push(t - b.prev); // tous les intervalles, même longs : un accroc compte
    b.prev = t;
    b.n++;
  }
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
  b.n = 0;
  b.prev = 0;
  b.gaps = [];
  b.on = true;
}

/** Fin de mesure : images par seconde, médiane, 95e centile et pire intervalle (ms), part des images de plus de 20 ms */
export function stopMapMeasure(ms: number) {
  b.on = false;
  const g = [...b.gaps].sort((x, y) => x - y);
  const q = (p: number) => (g.length ? g[Math.min(g.length - 1, Math.floor(p * g.length))] : 0);
  return {
    fps: ms > 0 ? Math.round((b.n * 1000) / ms) : 0,
    frames: b.n,
    med: q(0.5),
    p95: q(0.95),
    worst: g.length ? g[g.length - 1] : 0,
    slow: g.length ? Math.round((100 * g.filter((x) => x > 20).length) / g.length) : 0,
  };
}
