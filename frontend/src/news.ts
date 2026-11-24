// V10 : la carte « OptiGo 10 est là » de l'accueil, montrée une seule fois après la mise à jour (pas à une première
// installation : la présentation passe d'abord). Fermée, ou la page Nouveautés ouverte : elle ne revient plus.
import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";

export const NEWS_VERSION = "10.0";
const KEY = "news_seen";
const listeners = new Set<(v: boolean) => void>();

export async function markNewsSeen() {
  await storage.setItem(KEY, NEWS_VERSION);
  listeners.forEach((f) => f(false));
}

/** true : montrer la carte (quelqu'un qui avait déjà l'appli, et qui n'a pas encore vu les nouveautés de la V10). */
export function useNewsCard(): [boolean, () => void] {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const seen = String(await storage.getItem(KEY, ""));
      const known = String(await storage.getItem("tutorial_seen", "")) === "1";
      if (alive) setShow(seen !== NEWS_VERSION && known);
    })();
    listeners.add(setShow);
    return () => {
      alive = false;
      listeners.delete(setShow);
    };
  }, []);
  return [show, () => void markNewsSeen()];
}
