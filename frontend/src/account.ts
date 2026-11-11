// Compte Quai d'heure (facultatif) : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone
// et les partager avec ses proches. Les réglages des écrans restent sur le serveur, liés à leur code.
import { useQuery } from "@tanstack/react-query";

import { api, ensureDeviceId, getPin, getToken, linkToAccount, myDevices, queryClientRef, rememberDevice, setToken } from "@/src/api";

export type AccountDevice = { id: string; name: string };
export type SharedDevice = { id: string; name: string; by: string };
export type Account = {
  email: string;
  name: string;
  created_at?: string;
  devices: AccountDevice[];
  shared: SharedDevice[];
  prefs: Record<string, any>;
  avatar?: string | null; // photo (data URL, 256 px)
  birthday?: { day: number; month: number; year?: number | null } | null;
  city?: string;
  bio?: string;
  color?: string | null;
  email_verified?: boolean;
  mail_ready?: boolean; // le serveur sait envoyer des e-mails (clé Resend)
};

export async function fetchAccount(): Promise<Account | null> {
  if (!(await getToken())) return null;
  try {
    return await api<Account>("/account");
  } catch (e: any) {
    if (e?.status === 401) {
      await setToken(null); // mot de passe changé ailleurs, ou compte supprimé
      return null;
    }
    throw e;
  }
}
export function useAccount() {
  return useQuery({ queryKey: ["account"], queryFn: fetchAccount, staleTime: 60000 });
}

// Après la connexion : les écrans de ce téléphone rejoignent le compte, ceux du compte arrivent sur ce téléphone
async function syncDevices(acc: Account): Promise<Account> {
  let out = acc;
  const local = await myDevices();
  for (const d of local) {
    if (acc.devices.some((x) => x.id === d.id)) continue;
    try {
      out = (await linkToAccount(d.id, d.name)) ?? out;
    } catch {
      // écran inconnu du serveur (jamais configuré) ou protégé par un autre code : on le laisse
    }
  }
  for (const d of [...out.devices, ...out.shared]) await rememberDevice(d.id, d.name);
  queryClientRef().setQueryData(["account"], out);
  return out;
}

async function enter(path: string, body: Record<string, string>) {
  const r = await api<{ token: string; account: Account }>(path, { method: "POST", body: JSON.stringify(body) });
  await setToken(r.token);
  return syncDevices(r.account);
}
export const signup = (email: string, password: string, name: string) => enter("/account/signup", { email, password, name });
// 8.0 : sans mot de passe — un code arrive par e-mail ; le compte est créé au premier passage
export const mailCode = (email: string) => api<{ sent: boolean; exists: boolean }>("/account/code", { method: "POST", body: JSON.stringify({ email: email.trim() }) });
export const mailCodeConfirm = (email: string, code: string, name = "") => enter("/account/code/confirm", { email: email.trim(), code: code.trim(), name: name.trim() });
export const login = (email: string, password: string) => enter("/account/login", { email, password });

export async function logout() {
  await setToken(null);
  queryClientRef().setQueryData(["account"], null);
}

export async function renameAccount(name: string) {
  return updateProfile({ name });
}
// Profil : photo (base64, réduite par le serveur), anniversaire (ajouté à ses écrans), ville, petit mot, couleur
export async function updateProfile(patch: {
  name?: string;
  avatar?: string;
  birthday?: { day: number; month: number; year?: number | null };
  clear_birthday?: boolean;
  city?: string;
  bio?: string;
  color?: string;
}) {
  const acc = await api<Account>("/account", { method: "PUT", body: JSON.stringify(patch), timeout: 45000 });
  queryClientRef().setQueryData(["account"], acc);
  return acc;
}

export async function changePassword(old: string, next: string) {
  const r = await api<{ token: string }>("/account/password", { method: "POST", body: JSON.stringify({ old, new: next }) });
  await setToken(r.token);
}

export async function deleteAccount(email: string, password: string) {
  await api("/account/delete", { method: "POST", body: JSON.stringify({ email, password }) });
  await logout();
}

export async function relinkThisPhone() {
  const acc = await fetchAccount();
  return acc ? syncDevices(acc) : null;
}

export async function unlinkDevice(id: string) {
  const acc = await api<Account>(`/account/devices/${id}`, { method: "DELETE" });
  queryClientRef().setQueryData(["account"], acc);
  return acc;
}

// Partager l'écran en cours avec quelqu'un, par son e-mail (il le verra dans son appli une fois connecté)
export async function shareByEmail(email: string) {
  const id = await ensureDeviceId();
  const d = await api(`/devices/${id}/share`, { method: "POST", body: JSON.stringify({ email }), headers: { "X-Pin": await getPin(id) } });
  queryClientRef().setQueryData(["device"], d);
  return d;
}
export async function stopSharing(email: string) {
  const id = await ensureDeviceId();
  const d = await api(`/devices/${id}/share/${encodeURIComponent(email)}`, { method: "DELETE" });
  queryClientRef().setQueryData(["device"], d);
  return d;
}

export const initials = (name: string, email: string) =>
  (name.trim() || email).split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

// E-mail confirmé par un code à 6 chiffres
export async function verifyEmail(code: string) {
  const acc = await api<Account>("/account/verify", { method: "POST", body: JSON.stringify({ code: code.trim() }) });
  queryClientRef().setQueryData(["account"], acc);
  return acc;
}
export const resendVerify = () => api<{ sent: boolean; mail_ready?: boolean }>("/account/verify/send", { method: "POST" });

// Mot de passe oublié : un code par e-mail, puis le nouveau mot de passe
export const resetRequest = (email: string) =>
  api<{ ok: boolean; mail_ready: boolean }>("/account/reset/request", { method: "POST", body: JSON.stringify({ email: email.trim() }) });
export const resetConfirm = (email: string, code: string, password: string) =>
  enter("/account/reset/confirm", { email: email.trim(), code: code.trim(), password });

// Déconnecter tous les autres téléphones (et le site)
export async function logoutOthers() {
  const r = await api<{ token: string }>("/account/logout_others", { method: "POST" });
  await setToken(r.token);
}
