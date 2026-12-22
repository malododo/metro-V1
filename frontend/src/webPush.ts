// V14 (SITE-04) : les alertes dans le navigateur. Une page web ne sait pas sonner à une heure donnée : elle confie ses
// alertes au serveur (backend/push_routes.py), qui les envoie à l'heure, même écran verrouillé.
// iPhone : iOS 16.4 au moins, et seulement quand OptiGo est ouvert depuis l'écran d'accueil (Safari seul n'a rien).
import { api } from "@/src/api";
import { isIosWeb, isStandalone } from "@/src/ios";
import { noteQuiet } from "@/src/quiet";
import { isWeb } from "@/src/web";

const BASE = process.env.EXPO_PUBLIC_WEB_BASE_PATH ?? "";
type Item = { id: string; title: string; body: string; at: number; url: string };

/** yes : les alertes marchent ici ; install : sur cet iPhone, il faut d'abord garder OptiGo sur l'écran d'accueil ; no : jamais. */
export function pushSupport(): "yes" | "install" | "no" {
  if (!isWeb || typeof window === "undefined") return "no";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "yes";
  return isIosWeb() && !isStandalone() ? "install" : "no";
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function subscription(create: boolean): Promise<PushSubscription | null> {
  if (pushSupport() !== "yes") return null;
  const old = await navigator.serviceWorker.getRegistration(`${BASE}/`);
  if (!old && !create) return null;
  const reg = old ?? (await navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/` }));
  const sub = await reg.pushManager.getSubscription();
  if (sub || !create) return sub;
  const { key } = await api<{ key: string }>("/push/key");
  await navigator.serviceWorker.ready;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
}

export const webAllowed = () => pushSupport() === "yes" && Notification.permission === "granted";

/** Demande l'accord (iOS l'exige juste après un toucher), puis abonne ce navigateur. */
export async function askWebPush(): Promise<boolean> {
  if (pushSupport() !== "yes") return false;
  try {
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    return p === "granted" && !!(await subscription(true));
  } catch (err) {
    noteQuiet("webPush:ask", err);
    return false;
  }
}

/** Les alertes d'une famille, remplacées d'un coup. Vrai si le serveur les a prises. */
export async function planWebPush(prefix: string, items: Item[]): Promise<boolean> {
  if (!webAllowed()) return false;
  try {
    const sub = await subscription(items.length > 0);
    if (!sub) return false;
    const k = sub.toJSON().keys ?? {};
    await api("/push/plan", { method: "POST", body: JSON.stringify({ sub: { endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth }, prefix, items }) });
    return true;
  } catch (err) {
    noteQuiet("webPush:plan", err);
    return false;
  }
}
