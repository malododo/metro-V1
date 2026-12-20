// V10, point 4 — les plantages de l'appli. Chacun est gardé dans le téléphone (les 20 derniers), envoyé au serveur au
// lancement suivant (POST /api/crash), puis effacé du téléphone. Rien de personnel : le message et le haut de la pile
// d'appels passent par scrub() (src/scrub.ts), la page est le chemin sans ses paramètres (src/crashLog.ts).
// Réglages › Confidentialité le dit. Rien n'est gardé ni envoyé pendant le développement (__DEV__).
// Attrapés : les plantages d'affichage (src/components/error-boundary.tsx) et toutes les autres erreurs non rattrapées
// (ErrorUtils de React Native). Un plantage qui ferme l'appli d'un coup peut ne pas avoir le temps d'être écrit.
import Constants from "expo-constants";
import { Platform } from "react-native";

import { Crash, CrashKind, makeCrash, pushCrash } from "@/src/crashLog";
import { quietReport } from "@/src/quiet";
import { scrub } from "@/src/scrub";
import { storage } from "@/src/utils/storage";

const KEY = "crash_log";
const BACKEND = process.env.EXPO_PUBLIC_BACKEND_URL;
let where = "";
let chain: Promise<unknown> = Promise.resolve(); // les écritures se suivent : deux plantages d'affilée ne s'écrasent pas
let installed = false;

export function setCrashPlace(path: string | null | undefined) {
  where = path || "";
}

async function load(): Promise<Crash[]> {
  try {
    const raw = await storage.getItem(KEY, "" as string);
    const v = typeof raw === "string" && raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function queue(job: () => Promise<void>): Promise<void> {
  const p = chain.then(job).catch(() => undefined);
  chain = p;
  return p;
}

export function recordCrash(err: unknown, kind: CrashKind): Promise<void> {
  if (__DEV__) return Promise.resolve();
  return queue(async () => {
    const saved = await storage.getItem("device_id", "" as string);
    const code = typeof saved === "string" ? saved : "";
    const c = makeCrash(err, kind, where, Constants.expoConfig?.version ?? "?", `${Platform.OS} ${Platform.Version}`, Date.now(), (s) => scrub(s, code));
    await storage.setItem(KEY, JSON.stringify(pushCrash(await load(), c)));
  });
}

// Au lancement : les plantages gardés partent au serveur. Ceux arrivés pendant l'envoi restent pour la fois suivante.
export async function sendCrashes(): Promise<void> {
  if (__DEV__ || !BACKEND) return;
  const sent = await load();
  // V14 (STAB-01) : les erreurs comptées par quiet() partent avec, une ligne par endroit (genre « quiet »)
  const q = await quietReport().catch(() => null);
  const version = Constants.expoConfig?.version ?? "?";
  const os = `${Platform.OS} ${Platform.Version}`;
  const quietOnes = (q?.items ?? []).slice(0, Math.max(0, 20 - sent.length)).map((x) => ({ at: Date.now(), kind: "quiet", msg: x.msg, stack: "", where: x.where, version, os, count: x.count }));
  if (!sent.length && !quietOnes.length) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`${BACKEND}/api/crash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ crashes: [...sent, ...quietOnes] }),
      signal: ctrl.signal,
    });
    if (!r.ok && r.status !== 422) return; // 422 : refusés pour de bon, inutile de les renvoyer
    if (quietOnes.length && q) {
      const gone = new Set(quietOnes.map((x) => x.where));
      const items = q.items.filter((x) => gone.has(x.where));
      q.items.splice(0, q.items.length, ...items);
      q.done();
    }
    await queue(async () => {
      const now = await load();
      const left = now.filter((x) => !sent.some((y) => y.at === x.at && y.msg === x.msg && y.where === x.where));
      await storage.setItem(KEY, JSON.stringify(left));
    });
  } catch {
    // pas de réseau : on réessaiera au prochain lancement
  } finally {
    clearTimeout(timer);
  }
}

// Une seule fois, au chargement de l'appli (app/_layout.tsx)
export function installCrashHandlers() {
  if (installed) return;
  installed = true;
  const eu = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler?: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (!eu?.setGlobalHandler) return; // appli web : pas d'ErrorUtils
  const prev = eu.getGlobalHandler?.();
  eu.setGlobalHandler((e, fatal) => {
    recordCrash(e, fatal ? "fatal" : "global");
    prev?.(e, fatal);
  });
}
