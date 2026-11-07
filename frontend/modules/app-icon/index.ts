// Icône de l'appli (Android) : module natif local. Absent (aperçu web, APK de secours) : rien ne se passe.
import { requireOptionalNativeModule } from "expo-modules-core";

const Native = requireOptionalNativeModule<{
  setIcon(chosen: string, all: string[]): boolean;
  getIcon(all: string[], fallback: string): string;
  setTileConfig(api: string, device: string, pin: string): boolean;
  setMusicEnabled(on: boolean): boolean;
  musicAccess(): boolean;
  openMusicAccess(): boolean;
  openAppSettings(): boolean;
}>("AppIcon");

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

// Tuile « Pause de l'écran » du volet rapide d'Android
export function setTileConfig(api: string, device: string, pin: string) {
  try {
    if (Native) Native.setTileConfig(api, device, pin);
  } catch {}
}

// « En écoute » : la musique lancée sur le téléphone (Spotify, Deezer…), relayée vers l'objet par Android
export const musicAvailable = () => !!Native && typeof Native.musicAccess === "function";
export function setMusicEnabled(on: boolean) {
  try {
    if (Native) Native.setMusicEnabled(on);
  } catch {}
}
export function musicAccess(): boolean {
  try {
    return Native ? Native.musicAccess() : false;
  } catch {
    return false;
  }
}
export function openMusicAccess() {
  try {
    return Native ? Native.openMusicAccess() : false;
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
