// V10, point 8 bis : les mises à jour de l'appli sans réinstaller d'APK (expo-updates, servies par notre serveur netcup,
// signées). Réglages › Mise à jour de l'appli montre l'état ; « Mises à jour automatiques » (allumé par défaut) cherche
// à l'ouverture et télécharge en arrière-plan : la mise à jour s'installe la prochaine fois qu'on ouvre l'appli (c'est
// ainsi qu'expo-updates fonctionne : une mise à jour téléchargée est toujours lancée au démarrage suivant).
// Si une mise à jour plante au démarrage, expo-updates revient tout seul à la version d'avant.
import * as Updates from "expo-updates";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { BACKEND } from "@/src/api";
import { betaToken } from "@/src/beta";
import { storage } from "@/src/utils/storage";

export type UpdateState = "off" | "idle" | "checking" | "available" | "downloading" | "ready" | "uptodate" | "error";
export type UpdateInfo = { label?: string | null; notes: string[]; size?: number; created_at?: string };
export type UpdateStatus = { state: UpdateState; info?: UpdateInfo; checkedAt?: number; auto: boolean };

/** Les mises à jour ne marchent que dans l'APK (pas sur le web, pas en développement). */
export const updatesAvailable = () => Platform.OS !== "web" && !__DEV__ && Updates.isEnabled;

let status: UpdateStatus = { state: updatesAvailable() ? "idle" : "off", auto: true };
const listeners = new Set<() => void>();
const set = (p: Partial<UpdateStatus>) => {
  status = { ...status, ...p };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => status;

export function useAppUpdate(): UpdateStatus {
  return useSyncExternalStore(subscribe, get, get);
}

export async function loadUpdatePrefs() {
  const auto = await storage.getItem("updates_auto", true as boolean);
  const at = await storage.getItem("updates_checked_at", 0 as number);
  set({ auto: auto !== false, checkedAt: typeof at === "number" && at > 0 ? at : undefined });
}

export function setAutoUpdates(on: boolean) {
  storage.setItem("updates_auto", on);
  set({ auto: on });
  if (on) autoUpdate().catch(() => undefined);
}

// le nom de la version, ses nouveautés et son poids (le serveur les a rangés à la publication)
async function fetchInfo(): Promise<UpdateInfo | undefined> {
  try {
    // V12 : un bêta-testeur voit la dernière bêta (son jeton)
    const tok = betaToken();
    // V14 (20/12) : la mise à jour qu'a ce téléphone, pour que le poids montré soit ce qu'il téléchargera vraiment
    const cur = Updates.updateId ? `&current=${encodeURIComponent(Updates.updateId)}` : "";
    const q = `platform=${Platform.OS}&runtime=${encodeURIComponent(Updates.runtimeVersion ?? "")}${tok ? `&beta=${encodeURIComponent(tok)}` : ""}${cur}`;
    const r = await fetch(`${BACKEND}/api/updates/latest?${q}`);
    const j = await r.json();
    return j?.update ? { label: j.update.label, notes: j.update.notes ?? [], size: j.update.size, created_at: j.update.created_at } : undefined;
  } catch {
    return undefined;
  }
}

let busy: Promise<void> | null = null;

export function checkForUpdate(): Promise<void> {
  if (!updatesAvailable()) return Promise.resolve();
  if (busy) return busy;
  const was = status.state;
  set({ state: "checking" });
  busy = (async () => {
    try {
      const r = await Updates.checkForUpdateAsync();
      const checkedAt = Date.now();
      storage.setItem("updates_checked_at", checkedAt);
      if (r.isAvailable) set({ state: was === "ready" ? "ready" : "available", info: (await fetchInfo()) ?? status.info, checkedAt });
      else set({ state: was === "ready" ? "ready" : "uptodate", checkedAt });
    } catch {
      set({ state: was === "ready" ? "ready" : "error" });
    } finally {
      busy = null;
    }
  })();
  return busy;
}

export async function downloadUpdate(): Promise<void> {
  if (!updatesAvailable() || status.state === "downloading") return;
  set({ state: "downloading" });
  try {
    const r = await Updates.fetchUpdateAsync();
    set({ state: r.isNew ? "ready" : "uptodate" });
  } catch {
    set({ state: "error" });
  }
}

export function restartNow() {
  Updates.reloadAsync().catch(() => undefined);
}

/** À l'ouverture de l'appli (et au retour dedans, au plus une fois par heure) : chercher, puis télécharger. */
export async function autoUpdate(): Promise<void> {
  if (!updatesAvailable() || !status.auto) return;
  if (status.state === "ready" || status.state === "downloading") return;
  if (status.checkedAt && Date.now() - status.checkedAt < 3600_000 && status.state !== "idle") return;
  await checkForUpdate();
  if (get().state === "available") await downloadUpdate();
}

/** Pour les photos du banc de captures (sur le web, où les mises à jour n'existent pas) : un état d'exemple. */
export function previewStatus(kind: string | undefined): UpdateStatus | null {
  if (updatesAvailable() || !kind) return null;
  const info: UpdateInfo = { label: "11.1", notes: ["« Ajouter un lieu » en une seule page", "Une station plus loin, sur une autre ligne", "Corrections dans Mes lieux"], size: 6_400_000 };
  const state: UpdateState = kind === "disponible" ? "available" : kind === "telechargement" ? "downloading" : kind === "prete" ? "ready" : "uptodate";
  return { state, info, checkedAt: Date.now(), auto: true };
}
