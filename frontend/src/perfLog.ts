// V14 (PERF-01) : trois mesures de vitesse, gardées dans le téléphone (rien n'est envoyé). Calcul pur (aucun import),
// testé dans scripts/test-bugs.mjs.
export type PerfKey = "home" | "map" | "fps";
export type PerfLog = Partial<Record<PerfKey, number[]>>;

export const PERF_KEEP = 20; // les 20 dernières mesures de chaque sorte

export function pushPerf(log: PerfLog, key: PerfKey, v: number): PerfLog {
  if (!Number.isFinite(v) || v < 0) return log;
  const xs = [...(log[key] ?? []), Math.round(v * 10) / 10].slice(-PERF_KEEP);
  return { ...log, [key]: xs };
}

export function median(xs: number[] | undefined): number | null {
  if (!xs?.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Les images par seconde d'un glissement : `frames` images comptées pendant `ms` millisecondes (≥ 300 ms, sinon rien). */
export function fpsOf(frames: number, ms: number): number | null {
  if (ms < 300 || frames < 2) return null;
  return Math.min(144, (frames * 1000) / ms);
}
