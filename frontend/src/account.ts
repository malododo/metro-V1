// Compte OptiGo (facultatif) : un e-mail et un mot de passe pour retrouver ses écrans sur un autre téléphone
// et les partager avec ses proches. Les réglages des écrans restent sur le serveur, liés à leur code.
import { useQuery } from "@tanstack/react-query";

// 10.0 : le dernier mail de confirmation (parti à quelle heure), « Renvoyer » limité, la sauvegarde automatique, l'export
// dans un fichier et la restauration (vérifiée par le serveur, puis confirmée) des réglages d'un écran.
import { Linking, Platform } from "react-native";

import { api, ApiError, BACKEND, Device, dropDevice, ensureDeviceId, forgetAccountData, forgetMyDevice, getPin, getToken, linkToAccount, myDevices, queryClientRef, rememberDevice, setToken, switchDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { betaToken } from "@/src/beta";
import { getLang, t } from "@/src/i18n";
import { syncPrefs } from "@/src/prefsSync";

// « 3 lieux », « 1 réveil » : le nombre et le mot, traduits ensemble (gabarits de src/i18n10/compte.ts). Une espace
// insécable les sépare : la typographie le veut, et les gabarits ne visent ainsi que des nombres. Zéro prend le
// singulier en français (« 0 réveil »), le pluriel ailleurs (« 0 alarms »).
export const countLabel = (k: number, one: string, many: string) => t(`${k} ${k > 1 || (k === 0 && getLang() !== "fr") ? many : one}`);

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
  verify_mail?: { at: string; ok: boolean; via: string | null } | null; // 10.0 : le dernier mail de confirmation
  verify_wait?: number; // secondes avant de pouvoir le renvoyer
  auto_backup?: boolean; // sauvegarde automatique (active d'origine)
  backup_at?: string | null; // la dernière
  last_device?: string | null; // V11 suite : le dernier écran ouvert (sur n'importe quel téléphone)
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
// V14 (AUTH-03) : une seule relance : « Compte injoignable » arrive en 2 s (avant : l'indicateur tournait plus de 8 s)
export function useAccount() {
  return useQuery({ queryKey: ["account"], queryFn: fetchAccount, staleTime: 60000, retry: 1 });
}

// Après la connexion : les écrans de ce téléphone rejoignent le compte, ceux du compte arrivent sur ce téléphone
// V11 suite (point 11) : sur un téléphone neuf, le code tiré à la première ouverture n'est pas un écran — il ne
// rejoint pas le compte (avant, chaque connexion ajoutait un « Mon écran » vide) ; on rouvre le dernier écran ouvert.
async function syncDevices(acc: Account): Promise<Account> {
  let out = acc;
  const local = await myDevices();
  const owned = [...acc.devices, ...acc.shared];
  const cur = await ensureDeviceId();
  const curDev = queryClientRef().getQueryData<Device>(["device"]) ?? (await api<Device>(`/devices/${cur}`).catch(() => null));
  const blank = owned.length > 0 && !owned.some((x) => x.id === cur) && !(curDev?.profiles?.home?.station || curDev?.profiles?.work?.station);
  for (const d of local) {
    if (blank && d.id === cur) continue;
    if (acc.devices.some((x) => x.id === d.id)) continue;
    try {
      out = (await linkToAccount(d.id, d.name)) ?? out;
    } catch (e) {
      // écran supprimé (10.0) : il quitte ce téléphone ; inconnu du serveur ou protégé par un autre code : on le laisse
      if ((e as ApiError)?.status === 410) await dropDevice(d.id);
    }
  }
  for (const d of [...out.devices, ...out.shared]) await rememberDevice(d.id, d.name);
  if (blank) {
    const all = [...out.devices, ...out.shared];
    const target = all.find((x) => x.id === out.last_device) ?? all[0];
    await switchDevice(target.id);
    await forgetMyDevice(cur);
  }
  queryClientRef().setQueryData(["account"], out);
  return out;
}

async function enter(path: string, body: Record<string, string>) {
  // V14 (SITE-02) : dans un navigateur, créer un compte demande d'être invité : le jeton du code part avec la demande
  const tok = betaToken();
  const r = await api<{ token: string; account: Account }>(path, { method: "POST", body: JSON.stringify(body), headers: tok ? { "X-Beta-Token": tok } : {} });
  await setToken(r.token);
  const acc = await syncDevices(r.account);
  syncPrefs(); // V14 (SITE-02) : les réglages de l'appli arrivent avec le compte
  return acc;
}
export const signup = (email: string, password: string, name: string) => enter("/account/signup", { email, password, name });
// 8.0 : sans mot de passe — un code arrive par e-mail ; le compte est créé au premier passage
export const mailCode = (email: string) => api<{ sent: boolean; exists: boolean }>("/account/code", { method: "POST", body: JSON.stringify({ email: email.trim() }), headers: betaToken() ? { "X-Beta-Token": betaToken()! } : {} });
export const mailCodeConfirm = (email: string, code: string, name = "") => enter("/account/code/confirm", { email: email.trim(), code: code.trim(), name: name.trim() });
export const login = (email: string, password: string) => enter("/account/login", { email, password });

export async function logout() {
  const acc = queryClientRef().getQueryData<Account>(["account"]) ?? null;
  await setToken(null);
  queryClientRef().setQueryData(["account"], null);
  // V14 (point 11) : rien du compte ne reste sur ce téléphone (voir forgetAccountData)
  await forgetAccountData(acc ? [...acc.devices, ...acc.shared].map((d) => d.id) : []).catch(() => undefined);
}

// V14 (sécurité, point 11) : se déconnecter efface de ce téléphone tout ce qui vient du compte : on le dit avant
export function askLogout(then: () => void) {
  iosAlert("Se déconnecter ?", "Ce téléphone oublie les écrans et les trajets de ce compte. Tout revient en vous reconnectant.", [
    { text: "Annuler", style: "cancel" },
    { text: "Se déconnecter", style: "destructive", onPress: () => logout().then(then).catch(() => undefined) },
  ]);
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

// V14 (point 11) : un compte créé avec un code par e-mail n'a pas de mot de passe connu : on le supprime avec un code
export async function deleteAccount(email: string, password: string, code = "") {
  await api("/account/delete", { method: "POST", body: JSON.stringify({ email, password, code: code.trim() }) });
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
// 10.0 : au plus un envoi par minute (et cinq par heure) ; sinon `retry_after` dit combien de secondes attendre
export type ResendResult = { sent: boolean; verified?: boolean; mail_ready?: boolean; retry_after?: number; sent_at?: string; via?: string | null; error?: string | null };
export async function resendVerify() {
  const r = await api<ResendResult>("/account/verify/resend", { method: "POST", timeout: 40000 });
  queryClientRef().invalidateQueries({ queryKey: ["account"] });
  return r;
}

export async function setAutoBackup(on: boolean) {
  const acc = await api<Account>("/account", { method: "PUT", body: JSON.stringify({ auto_backup: on }) });
  queryClientRef().setQueryData(["account"], acc);
  return acc;
}

// ---------- sauvegarde des réglages d'un écran (10.0)
export type BackupSummary = { places: number; lines: number; widgets: number; alarms: number; birthdays: number };
export type ServerBackup = { id: string; kind: "auto" | "avant_restauration"; at: string; summary: BackupSummary };
export type RestorePreview = {
  ok: boolean;
  source: string;
  exported_at?: string | null;
  name?: string;
  code?: string | null;
  summary: BackupSummary;
  current: BackupSummary;
};
export type RestoreSource = { file: string } | { backup_id: string };

// « Exporter dans un fichier » : le serveur prépare un lien de téléchargement (10 min) que le navigateur du téléphone
// enregistre dans Téléchargements (« optigo-cuisine-2026-11-14.json »)
export async function exportBackup(id: string, name: string) {
  const r = await api<{ url: string }>(`/devices/${id}/backup/link`, { method: "POST", body: JSON.stringify({ name }), headers: { "X-Pin": await getPin(id) } });
  const url = `${BACKEND}${r.url}`;
  if (Platform.OS === "web" && typeof window !== "undefined") window.open(url, "_blank");
  else await Linking.openURL(url);
}
export async function listBackups(id: string) {
  return (await api<{ backups: ServerBackup[] }>(`/devices/${id}/backups`, { headers: { "X-Pin": await getPin(id) } })).backups;
}
// Restaurer : d'abord vérifier (le résumé sert à demander confirmation), puis appliquer
export async function previewRestore(id: string, src: RestoreSource) {
  return api<RestorePreview>(`/devices/${id}/restore`, { method: "POST", body: JSON.stringify(src), headers: { "X-Pin": await getPin(id) }, timeout: 45000 });
}
export async function applyRestore(id: string, src: RestoreSource, name: string) {
  const r = await api<RestorePreview & { restored: boolean; device: Device }>(`/devices/${id}/restore`, {
    method: "POST",
    body: JSON.stringify({ ...src, apply: true, name }),
    headers: { "X-Pin": await getPin(id) },
    timeout: 45000,
  });
  if ((await ensureDeviceId()) === id) queryClientRef().setQueryData(["device"], r.device);
  queryClientRef().invalidateQueries();
  return r;
}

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
