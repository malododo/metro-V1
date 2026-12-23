// Icône de l'appli (Android) : module natif local. Absent (aperçu web, APK de secours) : rien ne se passe.
// iOS : le module n'existe que pour Android (expo-module.config.json) ; sur iPhone, Native vaut null et chaque fonction
// ci-dessous rend sa valeur « rien fait » (false, null, « unknown »…) sans planter. Réveils 10.0 compris : iOS ne laisse
// ni lire ni créer les réveils de l'Horloge.
import { requireOptionalNativeModule } from "expo-modules-core";

const Native = requireOptionalNativeModule<{
  setIcon(chosen: string, all: string[]): boolean;
  getIcon(all: string[], fallback: string): string;
  setTileConfig(api: string, device: string, pin: string): boolean;
  openAppSettings(): boolean;
  openAutostart?(): boolean;
  batteryUnrestricted?(): boolean;
  askBatteryUnrestricted?(): boolean;
  keepScreenOn?(on: boolean): boolean;
  boardMode?(on: boolean): boolean;
  manufacturer?(): string;
  setCountdown(title: string, sub: string, times: number[]): boolean;
  eventColors(ids: string[]): Record<string, string>;
  nextPhoneAlarm(): number;
  phoneAlarmInfo?(): { at: number; pkg: string; app: string; kept: boolean; reason: string };
  setAlarmRules?(from: number, to: number, ignore: string[]): Promise<boolean>;
  setAlarmFollow(on: boolean): Promise<boolean>;
  alarmSyncedAt(): number;
  setPhoneAlarm(hour: number, minute: number, days: number[], label: string): boolean;
  addClockAlarm?(hour: number, minute: number, days: number[], label: string, skipUi: boolean): string;
  openClockAlarms?(): boolean;
  alarmJournal?(): string;
  autostartState?(): string;
  openAddAccount(): boolean;
  pinWidget(name: string): boolean;
  syncIconExtras?(name: string, design: string, tint: string): boolean;
  tuneMaps?(baseMs: number, threshold: number): boolean;
  mapFrames?(): number[];
  setGlide?(on: boolean): boolean;
  mapDiag?(): string;
  setGlideParams?(tau: number, boost: number, minV: number, maxV: number, mode: number, friction: number): boolean;
  setGlideTells?(on: boolean): boolean;
  setPinchParams?(on: boolean, boost: number, tau: number, maxV: number, minV: number, regrab: number): boolean;
  mapTune?(target: string, method: string, args: (number | boolean | null)[]): string;
  setMapBackend?(v: string): boolean;
  mapBackend?(): string[];
  onWifi?(): boolean;
}>("AppIcon");

const call = <T,>(f: () => T, fallback: T): T => {
  try {
    return f();
  } catch {
    return fallback;
  }
};
// Widget « Compte à rebours » d'Android : les heures des prochains passages (ms)
export const setCountdown = (title: string, sub: string, times: number[]) =>
  call(() => (Native?.setCountdown ? Native.setCountdown(title, sub, times) : false), false);
// Couleurs des événements de l'agenda (Google Agenda)
export const eventColors = (ids: string[]): Record<string, string> => call(() => (Native?.eventColors ? Native.eventColors(ids) : {}), {});
// Réveils du téléphone : lire le prochain, en créer un dans l'appli Horloge
export const phoneAlarmsAvailable = () => !!Native?.nextPhoneAlarm;
export const nextPhoneAlarm = (): number | null => call(() => {
  const t = Native?.nextPhoneAlarm ? Native.nextPhoneAlarm() : -1;
  return t > 0 ? t : null;
}, null);
// 9.0 : le prochain réveil tel qu'Android le donne, avec l'appli qui l'a posé et s'il est suivi
export type PhoneAlarmInfo = { at: number | null; pkg: string; app: string; kept: boolean; reason: "ok" | "hours" | "ignored" | "not_clock" | "self" | "none" };
export const phoneAlarmInfo = (): PhoneAlarmInfo | null =>
  call(() => {
    if (!Native?.phoneAlarmInfo) return null;
    const r = Native.phoneAlarmInfo();
    return { at: r.at > 0 ? r.at : null, pkg: r.pkg || "", app: r.app || "", kept: !!r.kept, reason: (r.reason || "none") as PhoneAlarmInfo["reason"] };
  }, null);
// Les heures de réveil suivies (de, à ; égales : toute la journée) et les applis écartées ; renvoie l'heure aussitôt
export async function setAlarmRules(from: number, to: number, ignore: string[]): Promise<boolean> {
  try {
    return Native?.setAlarmRules ? await Native.setAlarmRules(from, to, ignore) : false;
  } catch {
    return false;
  }
}
// Suivre le réveil du téléphone en arrière-plan (récepteur Android) ; renvoie true si l'heure est partie au serveur
export const alarmFollowNative = () => !!Native?.setAlarmFollow;
export async function setAlarmFollow(on: boolean): Promise<boolean> {
  try {
    return Native?.setAlarmFollow ? await Native.setAlarmFollow(on) : false;
  } catch {
    return false;
  }
}
export const alarmSyncedAt = (): number | null => call(() => {
  const t = Native?.alarmSyncedAt ? Native.alarmSyncedAt() : 0;
  return t > 0 ? t : null;
}, null);
export const setPhoneAlarm = (hour: number, minute: number, days: number[], label: string) =>
  call(() => (Native?.setPhoneAlarm ? Native.setPhoneAlarm(hour, minute, days, label) : false), false);

// 10.0 : poser un réveil dans l'Horloge du téléphone sans l'ouvrir. « ok », « no_app » (pas d'Horloge qui répond),
// « denied », « error », « unavailable » (iPhone, appli sans le module 10.0 : rien n'est fait)
export type ClockResult = "ok" | "no_app" | "denied" | "error" | "unavailable";
export const clockAlarmsAvailable = () => !!Native?.addClockAlarm || !!Native?.setPhoneAlarm;
export function addClockAlarm(hour: number, minute: number, days: number[], label: string): ClockResult {
  return call((): ClockResult => {
    if (Native?.addClockAlarm) return (Native.addClockAlarm(hour, minute, days, label, true) || "error") as ClockResult;
    if (Native?.setPhoneAlarm) return Native.setPhoneAlarm(hour, minute, days, label) ? "ok" : "error"; // module plus ancien : l'Horloge s'ouvre
    return "unavailable";
  }, "error");
}
// La liste des réveils de l'Horloge (pour en retirer un à la main : Android ne laisse pas une appli le faire)
export const openClockAlarms = () => call(() => (Native?.openClockAlarms ? Native.openClockAlarms() : false), false);
// Journal du récepteur Android (appli fermée) : [{ t, k: "trigger" | "read" | "send", at?, app?, r?, ok?, d? }]
export type NativeAlarmEvent = { t: number; k: string; at?: number; app?: string; r?: string; ok?: boolean; d?: string };
export function alarmJournal(): NativeAlarmEvent[] {
  return call(() => {
    const raw = Native?.alarmJournal ? Native.alarmJournal() : "[]";
    const list = JSON.parse(raw || "[]");
    return Array.isArray(list) ? (list as NativeAlarmEvent[]) : [];
  }, []);
}
// « Démarrage automatique » (Xiaomi) : « on », « off », ou « unknown » (le téléphone ne le dit pas)
export const autostartState = (): "on" | "off" | "unknown" =>
  call(() => {
    const s = Native?.autostartState ? Native.autostartState() : "unknown";
    return s === "on" || s === "off" ? s : "unknown";
  }, "unknown" as const);
export const openAddAccount = () => call(() => (Native?.openAddAccount ? Native.openAddAccount() : false), false);

export const appIconAvailable = !!Native;

export function setAppIcon(chosen: string, all: string[]): boolean {
  try {
    return Native ? Native.setIcon(chosen, all) : false;
  } catch {
    return false;
  }
}

export function getAppIcon(all: string[], fallback: string): string {
  try {
    return Native ? Native.getIcon(all, fallback) : fallback;
  } catch {
    return fallback;
  }
}

// V12 (point 7) : la petite icône des notifications et la vignette des applis récentes suivent l'icône choisie
export const syncIconExtras = (name: string, design: string, tint: string) =>
  call(() => (Native?.syncIconExtras ? Native.syncIconExtras(name, design, tint) : false), false);
// V12 (point 2) : l'élan de la carte (lancé plus long et plus doux, zoom qui continue après le lâcher)
// V12 (point 2) : sur un réseau sans compteur (Wi-Fi) ? Faux si on ne peut pas savoir (rien n'est alors téléchargé)
export const onWifi = () => call(() => (Native?.onWifi ? Native.onWifi() : false), false);
export const tuneMaps = (baseMs: number, threshold: number) => call(() => (Native?.tuneMaps ? Native.tuneMaps(baseMs, threshold) : false), false);

// Tuile « Pause de l'écran » du volet rapide d'Android
export function setTileConfig(api: string, device: string, pin: string) {
  try {
    if (Native) Native.setTileConfig(api, device, pin);
  } catch {}
}

// V10 : l'appli ne lit plus les notifications du téléphone (Google Play Protect bloque l'installation des applis qui
// le demandent). Ces fonctions restent pour le code qui les appelle encore, sans rien faire.
export const musicAvailable = () => false;
export const mailAvailable = () => false;
export const messagesAvailable = () => false;
export function setMusicEnabled(_on: boolean) {}
export function setMailEnabled(_on: boolean) {}
export function setMessagesEnabled(_on: boolean, _text = true) {}
export const musicAccess = () => false;
export const openMusicAccess = () => false;
// 8.0 : la marque du téléphone, et sa page « Démarrage automatique »
export function phoneMaker(): string {
  try {
    return Native?.manufacturer ? String(Native.manufacturer()).toLowerCase() : "";
  } catch {
    return "";
  }
}
export function openAutostart() {
  try {
    return Native?.openAutostart ? Native.openAutostart() : openAppSettings();
  } catch {
    return false;
  }
}

export function openAppSettings() {
  try {
    return Native ? Native.openAppSettings() : false;
  } catch {
    return false;
  }
}

// Ajouter un widget sur l'écran d'accueil (le lanceur demande confirmation) ; false : à poser à la main
export const pinWidget = (name: string) => call(() => (Native?.pinWidget ? Native.pinWidget(name) : false), false);

// Mode tableau : l'écran reste allumé (Android) ; sans effet ailleurs
export function keepScreenOn(on: boolean) {
  try {
    return Native?.keepScreenOn ? Native.keepScreenOn(on) : false;
  } catch {
    return false;
  }
}

/** Mode tableau (Android) : écran allumé, rotation libre, barres du système cachées ; false pour tout remettre. */
export function boardMode(on: boolean) {
  try {
    if (Native?.boardMode) return Native.boardMode(on);
    return Native?.keepScreenOn ? Native.keepScreenOn(on) : false;
  } catch {
    return false;
  }
}

/** 9.0 : l'appli échappe-t-elle à l'économie de batterie (Android) ? true ailleurs, et si on ne peut pas savoir. */
export function batteryUnrestricted(): boolean {
  try {
    return Native?.batteryUnrestricted ? Native.batteryUnrestricted() : true;
  } catch {
    return true;
  }
}
export function askBatteryUnrestricted(): boolean {
  try {
    return Native?.askBatteryUnrestricted ? Native.askBatteryUnrestricted() : openAppSettings();
  } catch {
    return false;
  }
}

/** V13 (fluidité) : les images que le moteur de carte a dessinées depuis la dernière lecture, comptées par Android lui-même
 *  (APK V13 et après) : [nombre, médiane, 95e centile, pire intervalle en ms, rythme de l'écran en Hz]. null sans l'APK. */
export const mapFrames = (): number[] | null => call(() => (Native?.mapFrames ? Native.mapFrames() : null), null);
/** V13 : l'élan de la carte calculé par l'appli (vrai) ou celui du moteur (faux) */
export const setGlide = (on: boolean) => call(() => (Native?.setGlide ? Native.setGlide(on) : false), false);
/** V13 : le rapport du réglage natif de la carte (moteur, cartes trouvées, écouteurs, élan…) ; null sans l'APK V13 bis */
export const mapDiag = (): string | null => call(() => (Native?.mapDiag ? Native.mapDiag() : null), null);
/** V13 : le moteur de la carte au prochain lancement : « vulkan », « opengl » ou « auto » */
export const setMapBackend = (v: "vulkan" | "opengl" | "auto") => call(() => (Native?.setMapBackend ? Native.setMapBackend(v) : false), false);
/** V13 : [moteur actif, moteur voulu] (ex. ["VULKAN", "vulkan"]) ; null sans l'APK V13 bis */
export const mapBackend = (): string[] | null => call(() => (Native?.mapBackend ? Native.mapBackend() : null), null);
/** V13 : les réglages de l'élan (durée de la glisse en s, force, vitesses mini/maxi en px/s) ; sans effet sans l'APK V13 ter */
export const setGlideParams = (tau: number, boost: number, mode = 0, friction = 0.015, minV = 250, maxV = 16000) =>
  call(() => (Native?.setGlideParams ? Native.setGlideParams(tau, boost, minV, maxV, mode, friction) : false), false);
/** V14 (lot 12) : à la fin d'une glisse à un doigt, dire à l'appli où la carte s'est arrêtée (APK n° 40 et après) */
export const setGlideTells = (on: boolean) => call(() => (Native?.setGlideTells ? Native.setGlideTells(on) : false), false);
/** V14 (lot 12) : l'élan du zoom à deux doigts (APK n° 40 et après). Avant : celui du moteur, et rien à régler. */
export const pinchAvailable = () => !!Native?.setPinchParams;
export const setPinchParams = (on: boolean, boost: number, tau: number, maxV: number, minV: number, regrab: number) =>
  call(() => (Native?.setPinchParams ? Native.setPinchParams(on, boost, tau, maxV, minV, regrab) : false), false);
/** V13 : un réglage du moteur de carte par son nom (cible « map », « ui » ou « view »), sans nouvel APK */
export const mapTune = (target: "map" | "ui" | "view", method: string, args: (number | boolean | null)[] = []): string | null =>
  call(() => (Native?.mapTune ? Native.mapTune(target, method, args) : null), null);
