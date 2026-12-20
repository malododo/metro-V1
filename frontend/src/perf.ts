// V14 (PERF-01) : trois mesures visibles dans Réglages › Développeur › Mesures et erreurs, gardées dans le téléphone,
// rien de personnel et rien d'envoyé : le temps jusqu'au premier contenu de l'accueil (depuis l'ouverture de l'appli),
// le temps d'affichage de la carte (de l'ouverture de la page à la carte dessinée), et les images par seconde pendant un
// glissement de l'accueil.
import { fpsOf, pushPerf, type PerfKey, type PerfLog } from "@/src/perfLog";
import { storage } from "@/src/utils/storage";

const KEY = "perf_log";
export const APP_T0 = Date.now(); // ce fichier est lu tout au début (app/_layout.tsx)
let log: PerfLog | null = null;
let homeDone = false;

async function load(): Promise<PerfLog> {
  if (log) return log;
  try {
    const raw = await storage.getItem(KEY, "" as string);
    const v = typeof raw === "string" && raw ? JSON.parse(raw) : {};
    log = v && typeof v === "object" ? v : {};
  } catch {
    log = {};
  }
  return log!;
}

export function notePerf(key: PerfKey, v: number): void {
  load().then((l) => {
    log = pushPerf(l, key, v);
    storage.setItem(KEY, JSON.stringify(log)).catch(() => undefined); // l'écriture des mesures : rien à signaler
  });
}

export async function perfLog(): Promise<PerfLog> {
  return { ...(await load()) };
}

/** L'accueil montre son premier contenu : une seule mesure par lancement. */
export function markHomeReady(): void {
  if (homeDone) return;
  homeDone = true;
  notePerf("home", Date.now() - APP_T0);
}

/** Un compteur d'images pour un glissement : start() au début, stop() à la fin (la mesure est notée si assez longue). */
export function scrollFps() {
  let raf = 0;
  let frames = 0;
  let t0 = 0;
  let api: { start(): void; stop(): void };
  const tick = () => {
    frames++;
    raf = requestAnimationFrame(tick);
    if (Date.now() - t0 > 8000) api.stop(); // jamais un compteur oublié (8 s au plus)
  };
  return (api = {
    start() {
      if (raf) return;
      frames = 0;
      t0 = Date.now();
      raf = requestAnimationFrame(tick);
    },
    stop() {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      const f = fpsOf(frames, Date.now() - t0);
      if (f != null) notePerf("fps", f);
    },
  });
}
