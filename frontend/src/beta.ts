// V12 : les bêta-testeurs. Un testeur entre le code que Malo lui a donné (Réglages › À propos › Programme bêta) ; le
// serveur lui rend un jeton, gardé sur le téléphone et envoyé avec chaque demande de mise à jour (en-tête
// Expo-Extra-Params) : le serveur lui sert alors aussi les mises à jour publiées « en bêta ». En quittant la bêta, le
// jeton est oublié et le serveur ramène le téléphone à la version de tout le monde.
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { useSyncExternalStore } from "react";

import { BACKEND, ensureDeviceId } from "@/src/api";
import { updatesAvailable } from "@/src/appUpdates";
import { storage } from "@/src/utils/storage";

export type BetaTester = { name: string; device: string; version: string; seen: string | null };
export type BetaState = {
  member: boolean;
  token: string | null;
  admin: boolean;
  claimable: boolean;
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

const post = async (path: string, body: object) => {
  const r = await fetch(`${BACKEND}/api/beta/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j?.detail === "string" ? j.detail : "Pas de connexion au serveur.");
  return j;
};

export async function fetchBeta(): Promise<BetaState> {
  const device = await ensureDeviceId();
  const q = new URLSearchParams({ device, version: Constants.expoConfig?.version ?? "", runtime: Updates.runtimeVersion ?? "" });
  const r = await fetch(`${BACKEND}/api/beta/state?${q}`);
  if (!r.ok) throw new Error("Pas de connexion au serveur.");
  const j = (await r.json()) as BetaState;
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
  await post("leave", { device }).catch(() => undefined);
  await apply(null);
}

export const claimBeta = async () => post("claim", { device: await ensureDeviceId() });
export const newBetaCode = async () => post("code", { device: await ensureDeviceId() });
export const promoteBeta = async (name: string) => post("promote", { device: await ensureDeviceId(), name });
export const removeTester = async (device: string) => post("remove", { device: await ensureDeviceId(), code: device, name: "" });
