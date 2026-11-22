// Petits secrets de l'appli : la « ligne d'or » (couleur et icône dorées), débloquée en touchant 7 fois la version.
import { useSyncExternalStore } from "react";

import { storage } from "@/src/utils/storage";

let gold = false;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => gold;

export async function loadSecrets() {
  gold = (await storage.getItem("secret_gold", false as boolean)) === true;
}
export function unlockGold() {
  gold = true;
  storage.setItem("secret_gold", true);
  listeners.forEach((l) => l());
}
export function useGold() {
  return useSyncExternalStore(subscribe, get, get);
}

// 10.0 : « 1900 » écrit dans « Décrire » : le cadran Art nouveau rejoint la liste des cadrans de l'Horloge
let nouveau = false;
const getNouveau = () => nouveau;
storage
  .getItem("secret_1900", false as boolean)
  .then((v) => {
    nouveau = v === true;
    listeners.forEach((l) => l());
  })
  .catch(() => undefined);
export function unlock1900() {
  nouveau = true;
  storage.setItem("secret_1900", true);
  listeners.forEach((l) => l());
}
export function use1900() {
  return useSyncExternalStore(subscribe, getNouveau, getNouveau);
}

// Le petit mot sous l'animation d'ouverture, selon le moment
export function introLine(d = new Date()) {
  const h = d.getHours();
  const day = d.getDay();
  const md = `${d.getMonth() + 1}-${d.getDate()}`;
  if (md === "4-1") return "Attention à la marche en descendant du poisson";
  if (md === "12-31" && h >= 18) return "Dernier métro de l’année";
  if (md === "1-1") return "Bonne année, bon voyage";
  if (md === "7-14") return "Bon 14 Juillet";
  if (md === "12-25") return "Joyeux Noël";
  if (h >= 1 && h < 5) return "Service de nuit";
  if (h >= 5 && h < 7) return "Premier métro";
  if (day === 5 && h >= 17) return "Bon week‑end";
  if (h >= 22 || h < 1) return "Dernières rames";
  return "Prochain départ";
}
