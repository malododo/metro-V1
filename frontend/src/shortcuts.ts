// Raccourcis de la page Téléphone (10.0) : on en choisit six au plus, dans l'ordre voulu (Réglages du téléphone ›
// Raccourcis, ou un appui long sur un raccourci de l'accueil). Le choix est gardé sur ce téléphone, comme les blocs
// de la page (src/phoneBlocks.ts). Sans choix enregistré : les six d'avant la 10.0, dans le même ordre.
import { useEffect, useState } from "react";

import type { LaboFlags, LaboId } from "@/src/labo";
import { storage } from "@/src/utils/storage";

export type ShortcutKey = "timetables" | "home" | "alerts" | "leave" | "map" | "share" | "message" | "night" | "alarm" | "weather" | "velib" | "board" | "walk" | "widgets";
// labo : un raccourci qui n'existe que si sa fonction du Labo est allumée
export type ShortcutMeta = { key: ShortcutKey; label: string; short: string; sub: string; icon: string; tint: string; labo?: LaboId };

// label : le nom dans les listes ; short : le titre de la tuile ; sub : ce qu'il fait (listes de la page Raccourcis)
export const SHORTCUTS: ShortcutMeta[] = [
  { key: "timetables", label: "Fiches horaires", short: "Fiches horaires", sub: "Les horaires théoriques de toutes les lignes", icon: "table-2", tint: "#30B0C7" },
  { key: "home", label: "Rentrer à la maison", short: "Rentrer", sub: "L’itinéraire depuis là où vous êtes", icon: "house", tint: "#0A84FF" },
  { key: "alerts", label: "Trafic", short: "Trafic", sub: "Les perturbations de vos lignes", icon: "triangle-alert", tint: "#FF3B30" },
  { key: "leave", label: "Me prévenir", short: "Me prévenir", sub: "Une alerte quand il faut partir", icon: "bell-ring", tint: "#FF9500" },
  { key: "map", label: "Carte", short: "Carte", sub: "Les stations et les lignes autour", icon: "map", tint: "#34C759" },
  { key: "share", label: "Partager mon trajet", short: "Partager", sub: "Un lien en direct pour un proche", icon: "share-2", tint: "#5856D6", labo: "share_trip" },
  { key: "message", label: "Message sur l’objet", short: "Message", sub: "Écrire un mot qui s’affiche à la maison", icon: "message-square", tint: "#34C759" },
  { key: "night", label: "Objet en mode nuit", short: "Mode nuit", sub: "Éteindre l’écran tout de suite", icon: "moon", tint: "#5856D6" },
  { key: "alarm", label: "Réveil de demain", short: "Réveil", sub: "Voir et changer l’heure en un geste", icon: "alarm-clock", tint: "#FF3B30" },
  { key: "weather", label: "Météo de l’heure", short: "Météo", sub: "Pluie dans l’heure, heure par heure", icon: "cloud-sun", tint: "#0A84FF" },
  { key: "velib", label: "Vélib’ autour", short: "Vélib’", sub: "Vélos et places libres", icon: "bike", tint: "#34C759" },
  { key: "board", label: "Mode tableau", short: "Mode tableau", sub: "Le téléphone en grand", icon: "tablet", tint: "#30B0C7" },
  { key: "walk", label: "Temps de marche", short: "Temps de marche", sub: "Mesuré pour de vrai", icon: "footprints", tint: "#AF52DE" },
  { key: "widgets", label: "Widgets", short: "Widgets", sub: "Sur l’écran d’accueil du téléphone", icon: "layout-dashboard", tint: "#5856D6" },
];
export const MAX_SHORTCUTS = 6;
export const DEFAULT_SHORTCUTS: ShortcutKey[] = ["leave", "alerts", "map", "widgets", "board", "walk"];
export const shortcutMeta = (k: ShortcutKey) => SHORTCUTS.find((x) => x.key === k)!;
/** Le raccourci peut-il servir ? (ceux du Labo, seulement quand leur fonction est allumée) */
export const shortcutAvailable = (k: ShortcutKey, labo: LaboFlags) => {
  const m = shortcutMeta(k);
  return !m.labo || labo[m.labo] === true;
};
const KEY = "phone_shortcuts_v1";

let mem: ShortcutKey[] | null = null;
const subs = new Set<(k: ShortcutKey[]) => void>();

/** Les raccourcis connus, sans doublon, six au plus (un raccourci retiré par une mise à jour disparaît). */
export function normalizeShortcuts(list: unknown): ShortcutKey[] {
  if (!Array.isArray(list)) return DEFAULT_SHORTCUTS;
  const out: ShortcutKey[] = [];
  for (const k of list) if (SHORTCUTS.some((x) => x.key === k) && !out.includes(k as ShortcutKey)) out.push(k as ShortcutKey);
  return out.slice(0, MAX_SHORTCUTS);
}

export function useShortcuts(): [ShortcutKey[], (k: ShortcutKey[]) => void] {
  const [list, setList] = useState<ShortcutKey[]>(mem ?? DEFAULT_SHORTCUTS);
  useEffect(() => {
    subs.add(setList);
    if (!mem)
      storage
        .getItem(KEY, "")
        .then((raw) => {
          let v = DEFAULT_SHORTCUTS;
          try {
            if (raw) v = normalizeShortcuts(JSON.parse(String(raw)));
          } catch {}
          mem = v;
          subs.forEach((f) => f(v));
        })
        .catch(() => undefined);
    return () => {
      subs.delete(setList);
    };
  }, []);
  const save = (k: ShortcutKey[]) => {
    mem = normalizeShortcuts(k);
    subs.forEach((f) => f(mem!));
    storage.setItem(KEY, JSON.stringify(mem)).catch(() => undefined);
  };
  return [list, save];
}
