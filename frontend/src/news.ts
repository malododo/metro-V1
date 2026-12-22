// V11 (D32) : après une mise à jour, un résumé court (« OptiGo 11 est là · Trois choses à savoir »), une seule fois, jamais
// pendant un trajet en cours ; pas à une première installation (la présentation passe d'abord). Fermé, ou la page
// Nouveautés ouverte : il ne revient plus. On retient aussi la date où chaque version a été ouverte la première fois
// (« installée le 2 décembre »).
import { useEffect, useState } from "react";

import { CHANGELOG } from "@/src/changelog";
import { storage } from "@/src/utils/storage";

export const NEWS_VERSION = CHANGELOG[0]?.version ?? "11.0";
// V11 suite n°2 : « 11.0-2 » ; V12 : la version elle-même
const SEEN = NEWS_VERSION;
const KEY = "news_seen";
const listeners = new Set<(v: boolean) => void>();

export async function markNewsSeen() {
  await storage.setItem(KEY, SEEN);
  listeners.forEach((f) => f(false));
}

/** La date (ms) où cette version a été ouverte pour la première fois sur ce téléphone. */
export async function installedAt(version: string): Promise<number> {
  const k = `installed_at_${version}`;
  const v = Number(await storage.getItem(k, ""));
  if (v > 0) return v;
  const now = Date.now();
  await storage.setItem(k, String(now));
  return now;
}

/** true : montrer le résumé (quelqu'un qui avait déjà l'appli, et qui n'a pas encore vu les nouveautés de cette version). */
export function useNewsCard(): [boolean, () => void] {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      installedAt(NEWS_VERSION).catch(() => undefined);
      const seen = String(await storage.getItem(KEY, ""));
      const known = String(await storage.getItem("tutorial_seen", "")) === "1";
      // V14 (parcours 1) : une première installation n'a rien de « nouveau » à découvrir : sans cette ligne, le résumé
      // s'ouvrait par-dessus l'accueil au deuxième lancement
      if (!known && seen !== SEEN) return void storage.setItem(KEY, SEEN);
      if (alive) setShow(seen !== SEEN && known);
    })();
    listeners.add(setShow);
    return () => {
      alive = false;
      listeners.delete(setShow);
    };
  }, []);
  return [show, () => void markNewsSeen()];
}
