// 10.0 — Labo (Réglages du téléphone › Labo) : les fonctions en test, chacune avec son interrupteur.
// Les drapeaux sont gardés sur ce téléphone ; les fonctions qui se passent sur l'objet (Lucioles, le grain de l'encre)
// envoient aussi leur réglage au serveur (labo_fireflies, labo_ink). Une fonction lit son drapeau avec laboOn("…") ou
// useLabo() ; tant que son code n'est pas là, `ready` vaut false et la page montre « bientôt ».
import { useSyncExternalStore } from "react";

import { storage } from "@/src/utils/storage";

export type LaboId =
  | "live_trip" // trajet en direct : une notification qui avance avec vous
  | "auto_depart" // départ automatique : quitter la maison lance le trajet
  | "ok_google" // « Ok Google, prochain métro »
  | "moving_train" // rame en mouvement sur la carte
  | "crowding" // affluence estimée
  | "ink_grain" // le grain de l'encre : une photo tramée
  | "delay_forecast" // prévision du retard
  | "share_trip" // partager mon trajet en direct
  | "fireflies" // mode Lucioles avant le réveil
  | "map_opengl" // V13 : la carte dessinée par l'ancien moteur (OpenGL) au lieu de Vulkan (au prochain lancement)
  | "map_base" // V13 : le fond de carte d'OptiGo en Île-de-France (servi par notre serveur)
  | "engine_fling" // V13 : revenir à l'élan du moteur de carte (si le nouvel élan gêne)
  | "map_lite" // V13 : essai de fluidité, le fond de carte sans ses détails
  | "map_texture" // V13 : essai de fluidité, la carte affichée autrement sur Android (TextureView)
  | "fps"; // V11 suite (point 16) : le compteur d'images par seconde sur la carte (mesurer la fluidité)

// dev : réservé aux testeurs de la bêta (Réglages › Développeur), pas montré dans le Labo de tout le monde
export type LaboFeature = { id: LaboId; title: string; text: string; icon: string; tint: string; ready: boolean; dev?: boolean };

// Dans l'ordre du plan 10.0 (partie 10). ready : la fonction agit déjà quand on l'allume.
export const LABO_FEATURES: LaboFeature[] = [
  { id: "live_trip", title: "Trajet en direct", text: "Une notification qui avance avec vous : « Descendez dans 2 arrêts », la voiture où monter.", icon: "navigation", tint: "#0A84FF", ready: true },
  { id: "auto_depart", title: "Départ automatique", text: "Quand vous quittez la maison, le trajet se lance et l’objet passe en mode trajet.", icon: "door-open", tint: "#34C759", ready: true },
  { id: "ok_google", title: "« Ok Google, prochain métro »", text: "La réponse vient de OptiGo, sans ouvrir l’appli.", icon: "mic", tint: "#FF9500", ready: true },
  { id: "moving_train", title: "Rame en mouvement", text: "Sur la carte, un point avance le long du tracé, estimé avec le temps réel.", icon: "train-front", tint: "#30B0C7", ready: true },
  { id: "crowding", title: "Affluence estimée", text: "« Plutôt chargé », et les voitures les plus calmes.", icon: "users", tint: "#AF52DE", ready: true },
  { id: "ink_grain", title: "Le grain de l’encre", text: "Une photo de la semaine, tramée en noir et blanc, l’heure dans un coin.", icon: "image", tint: "#8E8E93", ready: true },
  { id: "delay_forecast", title: "Prévision du retard", text: "« Ce bus a souvent 4 min de retard le jeudi matin », avec une heure corrigée.", icon: "chart-line", tint: "#FF3B30", ready: true },
  { id: "share_trip", title: "Partager mon trajet", text: "Un lien en direct qu’un proche ouvre dans son navigateur. Il s’éteint à l’arrivée.", icon: "share-2", tint: "#5856D6", ready: true },
  { id: "fireflies", title: "Mode Lucioles", text: "Une demi-heure avant le réveil, l’écran s’éclaircit par étapes de trame.", icon: "sparkles", tint: "#FFCC00", ready: true },
  { id: "map_opengl", title: "Carte : moteur OpenGL", text: "La carte dessinée par l’ancien moteur (OpenGL) au lieu de Vulkan. Prend effet au prochain lancement de l’appli. Comparez avec le banc d’essai.", icon: "cpu", tint: "#FF9500", ready: true, dev: true },
  { id: "map_base", title: "Fond de carte OptiGo", text: "En Île-de-France, le fond de carte vient de notre serveur, allégé, au lieu d’OpenFreeMap. Plus léger et plus proche.", icon: "map", tint: "#5856D6", ready: true, dev: true },
  { id: "engine_fling", title: "Ancien élan de la carte", text: "Le lancé de la carte comme avant la V13 (celui du moteur), si le nouvel élan vous gêne.", icon: "hand", tint: "#8E8E93", ready: true, dev: true },
  { id: "map_lite", title: "Carte allégée", text: "Un essai de fluidité : le fond de carte sans bâtiments, petites rues ni noms de rues. Comparez l’élan avec et sans.", icon: "feather", tint: "#34C759", ready: true, dev: true },
  { id: "map_texture", title: "Carte : autre affichage", text: "Un essai de fluidité sur Android : la carte s’affiche autrement. Comparez l’élan avec et sans, puis dites-nous.", icon: "layers", tint: "#30B0C7", ready: true, dev: true },
  { id: "fps", title: "Images par seconde", text: "Sur la carte et sur l’accueil, un petit compteur : combien d’images par seconde, et la plus lente des dernières secondes.", icon: "gauge", tint: "#FF2D55", ready: true, dev: true },
];

export type LaboFlags = Partial<Record<LaboId, boolean>>;

const KEY = "labo_flags";
let flags: LaboFlags = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const getFlags = () => flags;

export async function loadLabo() {
  try {
    const raw = await storage.getItem(KEY, "");
    const p = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
    flags = p && typeof p === "object" ? (p as LaboFlags) : {};
  } catch {
    flags = {};
  }
  emit();
}
loadLabo().catch(() => undefined);

/** Une fonction du Labo est-elle allumée ? (toutes sont éteintes au départ) */
export function laboOn(id: LaboId): boolean {
  return flags[id] === true;
}
export function setLabo(id: LaboId, on: boolean) {
  flags = { ...flags, [id]: on };
  emit();
  storage.setItem(KEY, JSON.stringify(flags));
}
/** Combien de fonctions du Labo sont allumées */
export function laboCount(f: LaboFlags = flags) {
  return LABO_FEATURES.filter((x) => !x.dev && f[x.id] === true).length;
}

/** const [flags, setLabo] = useLabo(); flags.live_trip … */
export function useLabo(): [LaboFlags, (id: LaboId, on: boolean) => void] {
  const f = useSyncExternalStore(subscribe, getFlags, getFlags);
  return [f, setLabo];
}
