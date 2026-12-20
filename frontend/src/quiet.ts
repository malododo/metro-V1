// V14 (STAB-01) : quiet("endroit") à la place d'un « .catch(() => undefined) » : l'erreur reste sans effet pour la
// personne (comme avant), mais elle est comptée par endroit, gardée dans le téléphone, visible dans Réglages ›
// Développeur › Mesures et erreurs, et envoyée avec le journal des plantages (src/crash.ts). Rien de personnel :
// le message passe par scrub(). Rien n'est gardé pendant le développement (__DEV__), où l'erreur s'affiche en console.
import { bumpQuiet, quietMarkSent, quietMsg, quietToSend, type QuietEntry } from "@/src/quietLog";
import { scrub } from "@/src/scrub";
import { storage } from "@/src/utils/storage";

const KEY = "quiet_log";
let list: QuietEntry[] | null = null;
let loading: Promise<QuietEntry[]> | null = null;
let timer: any = null;
const subs = new Set<() => void>();

function load(): Promise<QuietEntry[]> {
  if (list) return Promise.resolve(list);
  loading ??= storage
    .getItem(KEY, "" as string)
    .then((raw) => {
      const v = typeof raw === "string" && raw ? JSON.parse(raw) : [];
      list = Array.isArray(v) ? v : [];
      return list;
    })
    .catch(() => (list = []));
  return loading;
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (list) storage.setItem(KEY, JSON.stringify(list)).catch(() => undefined); // l'écriture du journal lui-même : sans fin sinon
  }, 2000);
  subs.forEach((f) => f());
}

/** Note une erreur à cet endroit (sans jamais la relancer). */
export function noteQuiet(where: string, err: unknown): void {
  if (__DEV__) console.log(`[quiet] ${where}:`, err);
  const msg = scrub(quietMsg(err), "");
  load().then((l) => {
    list = bumpQuiet(l, where, msg, Date.now());
    save();
  });
}

/** À passer à .catch : `p.catch(quiet("api.fetchMapStops"))`. Renvoie undefined, comme l'ancien catch vide. */
export function quiet(where: string): (err: unknown) => undefined {
  return (err) => {
    noteQuiet(where, err);
    return undefined;
  };
}

export async function quietEntries(): Promise<QuietEntry[]> {
  return (await load()).slice();
}

export function onQuiet(f: () => void): () => void {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

/** Pour l'envoi avec les plantages : les comptes pas encore envoyés, puis `done()` une fois partis. */
export async function quietReport(): Promise<{ items: { where: string; msg: string; count: number }[]; done: () => void }> {
  const items = quietToSend(await load());
  return {
    items,
    done: () => {
      if (list) (list = quietMarkSent(list, items)), save();
    },
  };
}
