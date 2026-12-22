// V14 (SITE-03) : un iPhone (ou un iPad) dans son navigateur, et OptiGo ouvert depuis l'écran d'accueil.
import { Platform } from "react-native";

export function isIosWeb() {
  if (Platform.OS !== "web" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && (navigator as any).maxTouchPoints > 1);
}
export function isStandalone() {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  return !!(navigator as any).standalone || !!window.matchMedia?.("(display-mode: standalone)")?.matches;
}
