// Raccourcis de la page Téléphone (V10, point 15) : quatre places, au départ Me prévenir, Trafic, Carte et Horaires.
// Un appui long sur une tuile de l'accueil les change, les déplace ou les retire (src/components/PhoneShortcuts.tsx).
// Le choix est gardé sur ce téléphone ; un choix d'avant (jusqu'à six) garde ses quatre premiers.
import { onPrefs } from "@/src/prefsBus";
import { useEffect, useState } from "react";

import type { LaboFlags, LaboId } from "@/src/labo";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";
import { isWeb } from "@/src/web";

// V11 suite, point 6 : Mes transports ne garde que les trajets ; Message, Mode nuit et Réveil sont sur Mon écran, et le
// mode tableau a été supprimé (D01). Nouveau : Dernier métro.
export type ShortcutKey = "timetables" | "home" | "alerts" | "leave" | "map" | "share" | "lastmetro" | "weather" | "velib" | "walk" | "widgets";
// labo : un raccourci qui n'existe que si sa fonction du Labo est allumée
export type ShortcutMeta = { key: ShortcutKey; label: string; short: string; sub: string; icon: string; tint: string; labo?: LaboId };

// label : le nom dans la liste pour en choisir un ; short : le nom sur la tuile ; sub : ce qu'il fait (dans la liste)
export const SHORTCUTS: ShortcutMeta[] = [
  { key: "timetables", label: "Fiches horaires", short: "Horaires", sub: "Les horaires théoriques de toutes les lignes", icon: "table-2", tint: "#30B0C7" },
  { key: "home", label: "Rentrer à la maison", short: "Rentrer", sub: "L’itinéraire depuis là où vous êtes", icon: "house", tint: "#0A84FF" },
  { key: "alerts", label: "Trafic", short: "Trafic", sub: "Les perturbations de vos lignes", icon: "triangle-alert", tint: "#FF3B30" },
  { key: "leave", label: "Me prévenir", short: "Me prévenir", sub: "Une alerte quand il faut partir", icon: "bell-ring", tint: "#FF9500" },
  { key: "map", label: "Carte", short: "Carte", sub: "Les stations et les lignes autour", icon: "map", tint: "#34C759" },
  { key: "share", label: "Partager mon trajet", short: "Partager", sub: "Un lien en direct pour un proche", icon: "share-2", tint: "#5856D6", labo: "share_trip" },
  { key: "weather", label: "Météo de l’heure", short: "Météo", sub: "Pluie dans l’heure, heure par heure", icon: "cloud-sun", tint: "#0A84FF" },
  { key: "velib", label: "Vélib’ autour", short: "Vélib’", sub: "Vélos et places libres", icon: "bike", tint: "#34C759" },
  { key: "lastmetro", label: "Dernier métro", short: "Dernier métro", sub: "L’heure du dernier, et un rappel 30 min avant", icon: "moon-star", tint: "#5856D6" },
  { key: "walk", label: "Temps de marche", short: "Temps de marche", sub: "Mesuré pour de vrai", icon: "footprints", tint: "#AF52DE" },
  { key: "widgets", label: "Widgets", short: "Widgets", sub: "Sur l’écran d’accueil du téléphone", icon: "layout-dashboard", tint: "#5856D6" },
];
// V11 suite n°2, point 2 : 8 places (4 × 2) ; d'origine 4 petits : Horaires, Me prévenir, Trafic, Carte
export const MAX_SHORTCUTS = 8;
export const DEFAULT_SHORTCUTS: ShortcutKey[] = ["timetables", "leave", "alerts", "map"];
export const shortcutMeta = (k: ShortcutKey) => SHORTCUTS.find((x) => x.key === k)!;
/** Le raccourci peut-il servir ? (ceux du Labo, seulement quand leur fonction est allumée) */
export const shortcutAvailable = (k: ShortcutKey, labo: LaboFlags) => {
  const m = shortcutMeta(k);
  if (isWeb && k === "widgets") return false; // V14 (SITE-04) : pas de widgets dans un navigateur
  return !m.labo || labo[m.labo] === true;
};
const KEY = "phone_shortcuts_v1";

let mem: ShortcutKey[] | null = null;
const subs = new Set<(k: ShortcutKey[]) => void>();

/** Les raccourcis connus, sans doublon, huit au plus (un raccourci retiré par une mise à jour disparaît). */
export function normalizeShortcuts(list: unknown): ShortcutKey[] {
  if (!Array.isArray(list)) return DEFAULT_SHORTCUTS;
  const out: ShortcutKey[] = [];
  // V11 suite, point 6 : un « Mode tableau » posé laisse sa place à Fiches horaires
  for (const raw of list) {
    const k = raw === "board" ? "timetables" : raw;
    if (SHORTCUTS.some((x) => x.key === k) && !out.includes(k as ShortcutKey)) out.push(k as ShortcutKey);
  }
  return out.slice(0, MAX_SHORTCUTS);
}

const readShortcuts = () =>
  storage.getItem(KEY, "").then((raw) => {
    let v = DEFAULT_SHORTCUTS;
    try {
      if (raw) v = normalizeShortcuts(JSON.parse(String(raw)));
    } catch (err) { noteQuiet("shortcuts:useEffect", err); }
    mem = v;
    subs.forEach((f) => f(v));
  });
onPrefs([KEY], () => void readShortcuts().catch(() => undefined));

export function useShortcuts(): [ShortcutKey[], (k: ShortcutKey[]) => void] {
  const [list, setList] = useState<ShortcutKey[]>(mem ?? DEFAULT_SHORTCUTS);
  useEffect(() => {
    subs.add(setList);
    if (!mem) readShortcuts().catch(() => undefined);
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

// ---------------------------------------------------------------- V11 (D18) : la taille des raccourcis, et ceux de Mon écran
// Un raccourci agrandi (tiré par son coin, dans l'appui long) prend deux places. Gardé sur ce téléphone, par page.
const lists: Record<string, string[] | undefined> = {};
const listSubs: Record<string, Set<(v: string[]) => void>> = {};
const readList = (key: string, def: string[]) =>
  storage.getItem(key, "").then((raw) => {
    let x = def;
    try {
      if (raw) {
        const p = JSON.parse(String(raw));
        if (Array.isArray(p)) x = p.filter((k) => typeof k === "string");
      }
    } catch (err) { noteQuiet("shortcuts:useEffect", err); }
    lists[key] = x;
    (listSubs[key] ?? new Set()).forEach((f) => f(x));
  });
export function useStoredList(key: string, def: string[]): [string[], (v: string[]) => void] {
  const [v, setV] = useState<string[]>(lists[key] ?? def);
  useEffect(() => {
    const subs = (listSubs[key] ??= new Set());
    subs.add(setV);
    onPrefs([key], () => void readList(key, def).catch(() => undefined));
    if (!lists[key]) readList(key, def).catch(() => undefined);
    return () => {
      subs.delete(setV);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = (x: string[]) => {
    lists[key] = x;
    (listSubs[key] ?? new Set()).forEach((f) => f(x));
    storage.setItem(key, JSON.stringify(x)).catch(() => undefined);
  };
  return [v, save];
}
export const WIDE_KEY = { phone: "phone_shortcuts_wide_v1", screen: "screen_tiles_wide_v1" };
// V11 suite, point 8 : un raccourci de Mes transports peut aussi passer en « grand » (deux places, deux fois plus haut :
// un petit tableau) ; gardé à part, la liste « wide » restant celle des deux places
export const GRAND_KEY = "phone_shortcuts_grand_v1";
// V12.0.3 : « Tout le long » (toute la largeur, deux rangées) — le raccourci Carte
export const FULL_KEY = "phone_shortcuts_full_v1";
// V14 (HOR-05) : « Très grand » (toute la largeur, quatre rangées) — la tuile Horaires
export const HUGE_KEY = "phone_shortcuts_huge_v1";
// V13 (point 11) : la place posée à la main de chaque raccourci (« clé@colonne,rangée »), cases vides comprises
export const POS_KEY = "phone_shortcuts_pos_v1";
export function readPos(list: string[]): Record<string, { c: number; r: number }> {
  const o: Record<string, { c: number; r: number }> = {};
  for (const x of list) {
    const m = /^([^@]+)@(\d+),(\d+)$/.exec(x);
    if (m) o[m[1]] = { c: +m[2], r: +m[3] };
  }
  return o;
}
export const writePos = (o: Record<string, { c: number; r: number } | undefined>) =>
  Object.entries(o).filter(([, v]) => !!v).map(([k, v]) => `${k}@${v!.c},${v!.r}`);

// Les tuiles de Mon écran (Message, Dessin, Réveil, Fond noir…) : leur dessin à elles (tuile blanche, rond de couleur)
export type ScreenTileKey = "message" | "drawing" | "alarm" | "dark" | "pause" | "photo" | "refresh" | "timer" | "birthday" | "weather";
export const SCREEN_TILES: { key: ScreenTileKey; label: string; sub: string; icon: string; tint: string }[] = [
  { key: "message", label: "Message", sub: "Écrire un mot sur l’écran", icon: "message-square", tint: "#FF9500" },
  { key: "drawing", label: "Dessin", sub: "Dessiner sur l’écran", icon: "pencil", tint: "#FF2D55" },
  { key: "alarm", label: "Réveil", sub: "Le prochain réveil, et l’allumer", icon: "alarm-clock", tint: "#34C759" },
  { key: "dark", label: "Fond noir", sub: "L’écran en blanc sur noir", icon: "moon", tint: "#5856D6" },
  { key: "pause", label: "Pause", sub: "Mettre l’écran en veille une heure", icon: "pause", tint: "#FF9500" },
  { key: "photo", label: "Photo", sub: "Envoyer une photo à l’écran", icon: "image", tint: "#30B0C7" },
  // V11 suite, point 6 : quatre nouveaux, rien que pour l'écran
  { key: "refresh", label: "Rafraîchir", sub: "Redessiner l’écran, sans traces", icon: "refresh-cw", tint: "#0A84FF" },
  { key: "timer", label: "Minuteur", sub: "Un compte à rebours sur l’écran", icon: "timer", tint: "#FF3B30" },
  { key: "birthday", label: "Anniversaire", sub: "Le prochain, en grand sur l’écran", icon: "cake", tint: "#AF52DE" },
  // V13 (10/12, Malo) : plus de Météo ici — l'écran l'affiche déjà ; une Météo déjà posée disparaît d'elle-même
];
export const DEFAULT_SCREEN_TILES: ScreenTileKey[] = ["message", "drawing", "alarm", "dark"];
// V12 (point 11) : les familles de la feuille « Remplacer » (Sur l'écran, Le moment, Infos)
export const TILE_FAMILY: Record<ScreenTileKey, "ecran" | "moment" | "infos"> = {
  message: "ecran",
  drawing: "ecran",
  photo: "ecran",
  dark: "ecran",
  alarm: "moment",
  pause: "moment",
  timer: "moment",
  birthday: "infos",
  weather: "infos",
  refresh: "infos",
};
// V11 suite n°2, point 4 : Mon écran a 6 places (2 × 3) ; d'origine Message, Dessin, Réveil, Fond noir
export const MAX_SCREEN_TILES = 6;
