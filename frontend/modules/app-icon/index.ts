// Icône de l'appli (Android) : module natif local. Absent (aperçu web, APK de secours) : rien ne se passe.
import { requireOptionalNativeModule } from "expo-modules-core";

const Native = requireOptionalNativeModule<{
  setIcon(chosen: string, all: string[]): boolean;
  getIcon(all: string[], fallback: string): string;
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
