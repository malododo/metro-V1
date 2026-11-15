// Journal du réveil (10.0) : ce que l'appli a fait pour les réveils, gardé dans le téléphone (60 lignes au plus).
// Il nourrit l'écran « Diagnostic du réveil » (ce qui s'est passé, avec l'heure) et « Copier le journal ».
// Le récepteur Android (appli fermée) tient son propre journal, lu ici et mêlé à celui-ci (alarmJournal).
// Rien n'y est envoyé ailleurs : ni mot de passe, ni code PIN, ni adresse.
import { alarmJournal, NativeAlarmEvent } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";

export const ALARM_LOG_MAX = 60;
const KEY = "alarm_log";
const STATUS = "alarm_status";

// k : « read » réveil du téléphone lu · « skip » réveil écarté · « send » envoyé au serveur · « save » réveils de
// l'appli enregistrés · « clock » posé dans l'Horloge · « trigger » ce qui a réveillé le récepteur Android
export type AlarmEventKind = "read" | "skip" | "send" | "save" | "clock" | "trigger";
// src : qui agit — l'appli ouverte, la tâche de fond (toutes les 15 min), ou Android (récepteur, appli fermée)
export type AlarmEventSource = "app" | "fond" | "android";
export type AlarmEvent = {
  t: number; // quand (ms)
  k: AlarmEventKind;
  src: AlarmEventSource;
  at?: number | null; // heure du réveil concerné (ms)
  app?: string; // appli qui a posé le réveil du téléphone (« Horloge »)
  r?: string; // raison : écarté (hours, ignored, self, none, same) ; échec (timeout, offline, network, pin, http 500…)
  ok?: boolean;
  d?: string; // détail court (« 0,8 s », « 7:00 · L M M J V »)
};

let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(f: () => Promise<T>): Promise<T> => {
  const p = queue.then(f, f);
  queue = p.catch(() => undefined);
  return p;
};

async function load(): Promise<AlarmEvent[]> {
  try {
    const list = JSON.parse(String((await storage.getItem(KEY, "[]")) || "[]"));
    return Array.isArray(list) ? (list as AlarmEvent[]) : [];
  } catch {
    return [];
  }
}

export function logAlarm(e: Omit<AlarmEvent, "t"> & { t?: number }): Promise<void> {
  return serial(async () => {
    const list = await load();
    list.push({ ...e, t: e.t ?? Date.now() });
    try {
      await storage.setItem(KEY, JSON.stringify(list.slice(-ALARM_LOG_MAX)));
    } catch {}
  });
}

export async function clearAlarmLog() {
  await serial(async () => {
    try {
      await storage.setItem(KEY, "[]");
    } catch {}
  });
}

function fromNative(n: NativeAlarmEvent): AlarmEvent | null {
  if (!n || typeof n.t !== "number") return null;
  const k: AlarmEventKind = n.k === "read" ? (n.r && n.r !== "ok" ? "skip" : "read") : n.k === "send" ? "send" : "trigger";
  return { t: n.t, k, src: "android", at: n.at ?? null, app: n.app, r: n.r === "ok" ? undefined : n.r, ok: n.ok, d: n.d };
}

// Tout le journal (appli + Android), le plus récent d'abord
export async function alarmEvents(): Promise<AlarmEvent[]> {
  const mine = await load();
  const native = alarmJournal().map(fromNative).filter((x): x is AlarmEvent => !!x);
  return [...mine, ...native].sort((a, b) => b.t - a.t);
}

// Dernier état connu, pour savoir si la vérification de fond passe vraiment (toutes les 15 min)
export type AlarmStatus = { bgAt?: number; appAt?: number; sendAt?: number; sendOk?: boolean; sendWhy?: string; lastRead?: string; lastSent?: string };
export async function alarmStatus(): Promise<AlarmStatus> {
  try {
    const s = JSON.parse(String((await storage.getItem(STATUS, "{}")) || "{}"));
    return s && typeof s === "object" ? (s as AlarmStatus) : {};
  } catch {
    return {};
  }
}
export function setAlarmStatus(patch: Partial<AlarmStatus>): Promise<void> {
  return serial(async () => {
    const cur = await alarmStatus();
    try {
      await storage.setItem(STATUS, JSON.stringify({ ...cur, ...patch }));
    } catch {}
  });
}

const p2 = (n: number) => String(n).padStart(2, "0");
const stamp = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};
const hm = (ms?: number | null) => {
  if (!ms) return "—";
  const d = new Date(ms);
  return `${d.getHours()}:${p2(d.getMinutes())} (${p2(d.getDate())}/${p2(d.getMonth() + 1)})`;
};

// « Copier le journal » : du texte simple, en français (on le colle dans un message ou dans « Signaler un souci »)
export function alarmLogText(events: AlarmEvent[], head: string[]): string {
  const lines = events.map((e) => {
    const who = e.src === "android" ? "Android" : e.src === "fond" ? "fond" : "appli";
    const what =
      e.k === "read" ? `réveil lu ${hm(e.at)}${e.app ? ` · ${e.app}` : ""}`
      : e.k === "skip" ? `écarté ${hm(e.at)}${e.app ? ` · ${e.app}` : ""} · ${e.r ?? ""}`
      : e.k === "send" ? `envoyé au serveur : ${e.ok ? "ok" : `échec (${e.r ?? "?"})`}${e.at ? ` · ${hm(e.at)}` : ""}`
      : e.k === "save" ? `réveils enregistrés : ${e.ok ? "ok" : `échec (${e.r ?? "?"})`}`
      : e.k === "clock" ? `Horloge du téléphone : ${e.ok ? "posé" : `non (${e.r ?? "?"})`}`
      : `déclenché par ${e.d ?? "?"}`;
    return `${stamp(e.t)}  [${who}]  ${what}${e.d && e.k !== "trigger" ? ` · ${e.d}` : ""}`;
  });
  return ["Quai d’heure · journal du réveil", ...head, "", ...lines].join("\n");
}
