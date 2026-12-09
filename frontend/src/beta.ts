// V12 : les bêta-testeurs. Un testeur entre le code que Malo lui a donné (Réglages › À propos › Programme bêta) ; le
// serveur lui rend un jeton, gardé sur le téléphone et envoyé avec chaque demande de mise à jour (en-tête
// Expo-Extra-Params) : le serveur lui sert alors aussi les mises à jour publiées « en bêta ». En quittant la bêta, le
// jeton est oublié et le serveur ramène le téléphone à la version de tout le monde.
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useSyncExternalStore } from "react";

import { BACKEND, ensureDeviceId, getToken } from "@/src/api";
import { updatesAvailable } from "@/src/appUpdates";
import { storage } from "@/src/utils/storage";

export type BetaTester = { name: string; device: string; version: string; seen: string | null };
export type BetaState = {
  member: boolean;
  token: string | null;
  admin: boolean;
  claimable: boolean;
  admin_setup?: boolean;
  code?: string | null;
  testers?: BetaTester[];
  latest?: { label?: string | null; notes: string[]; created_at?: string; name?: string } | null;
};

let token: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function useBetaToken(): string | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => token,
    () => token,
  );
}
export const betaToken = () => token;

async function apply(tok: string | null) {
  token = tok;
  emit();
  if (tok) await storage.setItem("beta_token", tok);
  else await storage.removeItem("beta_token");
  if (updatesAvailable()) await Updates.setExtraParamAsync("beta", tok ?? null).catch(() => undefined);
}

/** Au démarrage : le jeton gardé repart avec les demandes de mise à jour. */
export async function loadBeta() {
  const tok = await storage.getItem("beta_token", "" as string);
  token = typeof tok === "string" && tok ? tok : null;
  emit();
  if (token && updatesAvailable()) await Updates.setExtraParamAsync("beta", token).catch(() => undefined);
}

// V12.0.2 (sécurité) : la clé de l'organisateur (reçue une fois du serveur, gardée sur ce téléphone) et le jeton du
// testeur partent en en-têtes, jamais dans l'adresse ; l'identifiant du téléphone seul ne donne plus rien
let adminKey: string | null = null;
let keyLoaded = false;
async function loadKey() {
  if (keyLoaded) return adminKey;
  const k = await storage.getItem("beta_admin_key", "" as string);
  adminKey = typeof k === "string" && k ? k : null;
  keyLoaded = true;
  return adminKey;
}
async function saveKey(k: string | null | undefined) {
  if (!k) return;
  adminKey = k;
  keyLoaded = true;
  await storage.setItem("beta_admin_key", k);
}
async function headers(): Promise<Record<string, string>> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const k = await loadKey();
  if (k) h["X-Beta-Key"] = k;
  if (token) h["X-Beta-Token"] = token;
  // V13 : le compte connecté — l'organisateur de la bêta est rattaché à son adresse mail (réinstaller l'appli ne lui
  // fait plus perdre la bêta)
  const acc = await getToken().catch(() => null);
  if (acc) h.Authorization = `Bearer ${acc}`;
  return h;
}

const post = async (path: string, body: object) => {
  const r = await fetch(`${BACKEND}/api/beta/${path}`, { method: "POST", headers: await headers(), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j?.detail === "string" ? j.detail : "Pas de connexion au serveur.");
  return j;
};

export async function fetchBeta(): Promise<BetaState> {
  const device = await ensureDeviceId();
  const q = new URLSearchParams({ device, version: Constants.expoConfig?.version ?? "", runtime: Updates.runtimeVersion ?? "" });
  let r = await fetch(`${BACKEND}/api/beta/state?${q}`, { headers: await headers() });
  if (!r.ok) throw new Error("Pas de connexion au serveur.");
  let j = (await r.json()) as BetaState;
  // le téléphone de l'organisateur reçoit sa clé une seule fois (il prouve que c'est lui avec son jeton de testeur)
  if (j.admin_setup && token) {
    const c = await post("claim", { device }).catch(() => null);
    if (c?.key) {
      await saveKey(c.key);
      r = await fetch(`${BACKEND}/api/beta/state?${q}`, { headers: await headers() });
      if (r.ok) j = (await r.json()) as BetaState;
    }
  }
  // le serveur a oublié ce téléphone (retiré par Malo) : il quitte la bêta lui aussi
  if (!j.member && token) await apply(null);
  if (j.member && j.token && j.token !== token) await apply(j.token);
  return j;
}

export async function joinBeta(code: string, name: string) {
  const device = await ensureDeviceId();
  const j = await post("join", { device, code: code.trim().toUpperCase(), name: name.trim() });
  await apply(j.token);
}

export async function leaveBeta() {
  const device = await ensureDeviceId();
  await post("leave", { device, token: token ?? "" }).catch(() => undefined);
  await apply(null);
}

export const claimBeta = async () => {
  const j = await post("claim", { device: await ensureDeviceId() });
  await saveKey(j?.key);
  if (j?.token) await apply(j.token);
  return j;
};
export const newBetaCode = async () => post("code", { device: await ensureDeviceId() });
export const promoteBeta = async (name: string) => post("promote", { device: await ensureDeviceId(), name });
export const removeTester = async (device: string) => post("remove", { device: await ensureDeviceId(), code: device, name: "" });

// V13, point 9 : le compte Gmail qui envoie les e-mails de l'appli (netcup bloque les ports SMTP vers Gmail : ils partent
// par l'API Gmail). L'organisateur le relie une fois ; rien de secret ne passe par le téléphone.
export type MailerState = { linked: boolean; email: string | null; ready: boolean; last_ok: { at: string; via: string } | null; last_fail: { at: string; via: string; error: string } | null };
export async function fetchMailer(): Promise<MailerState> {
  const device = await ensureDeviceId();
  const r = await fetch(`${BACKEND}/api/beta/mailer?device=${encodeURIComponent(device)}`, { headers: await headers() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j?.detail === "string" ? j.detail : "Pas de connexion au serveur.");
  return j as MailerState;
}
export const linkMailer = async (): Promise<{ url: string }> => post("mailer/link", { device: await ensureDeviceId() });
export const testMailer = async (): Promise<{ ok: boolean; via: string | null; error: string | null }> => post("mailer/test", { device: await ensureDeviceId() });
export const unlinkMailer = async () => post("mailer/unlink", { device: await ensureDeviceId() });
