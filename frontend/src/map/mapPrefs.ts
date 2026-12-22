// V13 (refonte de la carte, écrans 9 et 10) : les réglages de la carte gardés sur ce téléphone — où elle s'ouvre, son
// mode sombre, et ce que fait « Prévenir » d'une station touchée. Partagés en direct : la carte ouverte (gardée vivante
// au-dessus de l'appli) suit tout de suite un changement fait dans Réglages › Carte.
import { onPrefs } from "@/src/prefsBus";
import { useEffect, useState } from "react";

import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

export type MapOpen = "me" | "last" | "home";
export type MapDark = "auto" | "on" | "off";
export type MapWarn = "leave" | "five" | "pass";
export type MapPrefs = { open: MapOpen; dark: MapDark; warn: MapWarn; rotate: boolean };
export const DEFAULT_MAP_PREFS: MapPrefs = { open: "last", dark: "auto", warn: "leave", rotate: false };
const KEY = "map_prefs_v1";

let cur: MapPrefs = DEFAULT_MAP_PREFS;
let loaded = false;
const subs = new Set<(p: MapPrefs) => void>();

export function parseMapPrefs(raw: unknown): MapPrefs {
  let o: any = null;
  try {
    o = typeof raw === "string" && raw ? JSON.parse(raw) : null;
  } catch {
    o = null;
  }
  if (!o || typeof o !== "object") return DEFAULT_MAP_PREFS;
  return {
    open: ["me", "last", "home"].includes(o.open) ? o.open : DEFAULT_MAP_PREFS.open,
    dark: ["auto", "on", "off"].includes(o.dark) ? o.dark : DEFAULT_MAP_PREFS.dark,
    warn: ["leave", "five", "pass"].includes(o.warn) ? o.warn : DEFAULT_MAP_PREFS.warn,
    rotate: o.rotate === true,
  };
}

export async function loadMapPrefs(): Promise<MapPrefs> {
  if (loaded) return cur;
  try {
    cur = parseMapPrefs(await storage.getItem(KEY, ""));
  } catch (err) { noteQuiet("mapPrefs:loadMapPrefs", err); }
  loaded = true;
  subs.forEach((f) => f(cur));
  return cur;
}

onPrefs([KEY], () => {
  loaded = false;
  loadMapPrefs().catch(() => undefined);
});

export function saveMapPrefs(p: MapPrefs) {
  cur = p;
  loaded = true;
  subs.forEach((f) => f(p));
  storage.setItem(KEY, JSON.stringify(p)).catch(() => undefined);
}

export function useMapPrefs(): [MapPrefs, (p: MapPrefs) => void] {
  const [p, setP] = useState<MapPrefs>(cur);
  useEffect(() => {
    subs.add(setP);
    loadMapPrefs().then(setP);
    return () => {
      subs.delete(setP);
    };
  }, []);
  return [p, saveMapPrefs];
}
