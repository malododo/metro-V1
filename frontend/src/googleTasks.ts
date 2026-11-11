// Google Tasks (6.0) : le lien se fait par le serveur (il garde le jeton et lit la liste pour l'écran). L'appli ouvre la
// page de Google dans le navigateur, puis revient ici (frontend://reglages/taches) ; on relit alors l'état.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";

import { api, ensureDeviceId } from "@/src/api";

export type GoogleStatus = { linked: boolean; ready: boolean; email?: string; lists?: { id: string; title: string }[]; reachable?: boolean; gmail?: boolean };

export function useGoogle(enabled = true) {
  return useQuery({
    queryKey: ["google"],
    enabled,
    queryFn: async () => api<GoogleStatus>(`/devices/${await ensureDeviceId()}/google`),
    staleTime: 60_000,
  });
}

export function useGoogleTasks(list: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["google-tasks", list],
    enabled: enabled && !!list,
    queryFn: async () => api<{ tasks: { title: string; due?: string | null }[]; ok: boolean }>(`/devices/${await ensureDeviceId()}/google/tasks?list=${encodeURIComponent(list!)}`),
    staleTime: 60_000,
  });
}

// Ouvre Google ; true si l'on revient relié. what = "gmail" : Gmail aussi (7.0), retour sur la page Mails
export async function linkGoogle(what: "tasks" | "gmail" = "tasks"): Promise<boolean> {
  const id = await ensureDeviceId();
  const { url } = await api<{ url: string }>(`/devices/${id}/google/link?what=${what}`, { method: "POST" });
  const r = await WebBrowser.openAuthSessionAsync(url, what === "gmail" ? "frontend://reglages/mails" : "frontend://reglages/taches");
  return r.type === "success" && /linked=1/.test((r as any).url ?? "");
}

export type GmailItem = { key: string; sender: string; subject: string; app: string; at: number };
export function useGmail(enabled: boolean) {
  return useQuery({
    queryKey: ["gmail"],
    enabled,
    queryFn: async () => api<{ mails: GmailItem[]; ok: boolean }>(`/devices/${await ensureDeviceId()}/google/gmail`),
    staleTime: 60_000,
  });
}

export async function unlinkGmail() {
  const id = await ensureDeviceId();
  await api(`/devices/${id}/google/gmail`, { method: "DELETE" });
}

export async function unlinkGoogle() {
  const id = await ensureDeviceId();
  await api(`/devices/${id}/google`, { method: "DELETE" });
}

export function useGoogleRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["google"] });
    qc.invalidateQueries({ queryKey: ["google-tasks"] });
    qc.invalidateQueries({ queryKey: ["gmail"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
}
