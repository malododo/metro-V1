// V13 (10/12, Malo) : la « Vue admin » de l'organisateur de la bêta. Allumée (au départ), Réglages montre en plus Horaires
// (l'état du serveur) et Développeur ; éteinte, il voit l'appli exactement comme tout le monde. L'interrupteur est dans
// Réglages › Compte, et n'existe que sur le compte de l'organisateur (le serveur le dit : /beta/state → admin). Aucune
// adresse e-mail dans l'appli.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { fetchBeta } from "@/src/beta";
import { storage } from "@/src/utils/storage";

const KEY = "admin_view";
let now: boolean | null = null;
const subs = new Set<(v: boolean) => void>();

export function useAdminView(): [boolean, (v: boolean) => void] {
  const [v, setV] = useState<boolean>(now ?? true);
  useEffect(() => {
    let live = true;
    subs.add(setV);
    if (now == null)
      storage.getItem<boolean>(KEY, true).then((raw) => {
        if (!live) return;
        now = raw !== false;
        setV(now);
      });
    return () => {
      live = false;
      subs.delete(setV);
    };
  }, []);
  const set = (x: boolean) => {
    now = x;
    subs.forEach((f) => f(x));
    storage.setItem(KEY, x);
  };
  return [v, set];
}

/** l'organisateur de la bêta (le serveur le dit) */
export function useIsOrganizer() {
  const q = useQuery({ queryKey: ["beta-state", "settings"], queryFn: fetchBeta, staleTime: 5 * 60_000, retry: false });
  return !!q.data?.admin;
}

/** ce qu'il faut montrer : l'organisateur ET sa vue admin allumée */
export function useShowAdmin() {
  const org = useIsOrganizer();
  const [on] = useAdminView();
  return org && on;
}
