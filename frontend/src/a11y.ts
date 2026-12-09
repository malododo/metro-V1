// 10.0 — Accessibilité (Réglages du téléphone › Accessibilité) : un petit magasin de préférences gardé sur ce téléphone.
//  - gros texte dans l'appli : un facteur d'échelle lu par le Text de l'appli (src/components/TText.tsx) ;
//  - contraste renforcé : textes gris plus sombres, séparations plus nettes (lu par src/theme.ts) ;
//  - réduire les animations : le nôtre OU celui du téléphone (useReduceMotion) ;
//  - vibrations : haptic() ne vibre que si elles sont permises ;
//  - lire les départs en phrases : departureSentence() donne « Ligne 12, Abbesses, dans 4 minutes » au lecteur d'écran.
// Les pages et composants des autres chantiers lisent ces réglages avec useA11y(), useReduceMotion() ou haptic().
import * as Haptics from "expo-haptics";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

import { t } from "@/src/i18n";
import { setHighContrast } from "@/src/theme";
import { storage } from "@/src/utils/storage";

export type A11yPrefs = {
  bigText: boolean; // gros texte dans l'appli (en plus de la taille choisie dans le téléphone)
  contrast: boolean; // contraste renforcé
  reduceMotion: boolean; // réduire les animations (le réglage du téléphone compte aussi)
  haptics: boolean; // vibrations au toucher
  speak: boolean; // lecteur d'écran : les départs lus en phrases
  /** V12 (point 26) : la taille du texte, une glissière à 4 crans (0 Petit, 1 Standard, 2 Grand, 3 Très grand) ;
   *  absente : d'après l'ancien « Gros texte » */
  textSize?: number;
  /** 9/12 (Malo : « elles vont super vite des fois ») : la vitesse de toutes les animations de l'appli (src/motion.ts) */
  motionSpeed?: MotionSpeed;
};
export type MotionSpeed = "rapide" | "normale" | "douce" | "lente";
export const DEFAULT_A11Y: A11yPrefs = { bigText: false, contrast: false, reduceMotion: false, haptics: true, speak: true };
export const TEXT_SIZES: { label: string; k: number }[] = [
  { label: "Petit", k: 0.9 },
  { label: "Standard", k: 1 },
  { label: "Grand", k: 1.15 },
  { label: "Très grand", k: 1.3 },
];
export const textSizeIndex = (p: A11yPrefs = prefs) => (typeof p.textSize === "number" ? Math.max(0, Math.min(3, p.textSize)) : p.bigText ? 2 : 1);

// Ce qui agit déjà dans l'appli. Un chantier qui branche un réglage passe sa valeur à true ; tant qu'elle est à false,
// la page Accessibilité affiche « bientôt » sous l'interrupteur (pas de réglage qui ne fait rien en silence).
export const A11Y_WIRED: Record<keyof A11yPrefs, boolean> = {
  textSize: true, // src/components/TText.tsx
  bigText: true, // src/components/TText.tsx
  contrast: true, // src/theme.ts
  reduceMotion: true, // pages (app/_layout.tsx), feuilles, listes en cascade, cartes qui deviennent pages, minutes (src/motion.ts)
  haptics: true, // toutes les vibrations passent par haptic()
  speak: true, // aperçu de l'écran, « Autour de moi », page « Prochain départ » (departureSentence)
  motionSpeed: true, // src/motion.ts : DUR, SPRING et le freinage des carrousels
};

// Gros texte : chaque taille de texte de l'appli multipliée par ce facteur (titre 28 → 32, texte 16 → 18,4)
export const BIG_TEXT_SCALE = 1.15;

const KEY = "a11y_prefs";
let prefs: A11yPrefs = DEFAULT_A11Y;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function getA11y(): A11yPrefs {
  return prefs;
}
export function textScale(): number {
  return TEXT_SIZES[textSizeIndex()].k;
}
export function subscribeA11y(l: () => void) {
  return subscribe(l);
}

export async function loadA11y() {
  try {
    const raw = await storage.getItem(KEY, "");
    const p = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
    prefs = { ...DEFAULT_A11Y, ...(p && typeof p === "object" ? p : {}) };
  } catch {
    prefs = DEFAULT_A11Y;
  }
  loaded = true;
  setHighContrast(prefs.contrast);
  emit();
}

export function setA11y(patch: Partial<A11yPrefs>) {
  prefs = { ...prefs, ...patch };
  if ("contrast" in patch) setHighContrast(prefs.contrast);
  emit();
  storage.setItem(KEY, JSON.stringify(prefs));
}

// Lu une fois, dès que le module est importé (la page d'accueil importe le Text de l'appli, donc ce module)
if (!loaded) loadA11y().catch(() => undefined);

/** Les réglages d'accessibilité et de quoi les changer : const [a11y, setA11y] = useA11y(); */
export function useA11y(): [A11yPrefs, (patch: Partial<A11yPrefs>) => void] {
  const p = useSyncExternalStore(subscribe, getA11y, getA11y);
  return [p, setA11y];
}

// « Réduire les animations » du téléphone (Android : Supprimer les animations ; iPhone : Réduire les animations)
let systemReduce = false;
const sysListeners = new Set<(v: boolean) => void>();
let sysWatching = false;
function watchSystem() {
  if (sysWatching) return;
  sysWatching = true;
  try {
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((v: boolean) => {
        systemReduce = !!v;
        sysListeners.forEach((l) => l(systemReduce));
      })
      .catch(() => undefined);
    AccessibilityInfo.addEventListener?.("reduceMotionChanged", (v: boolean) => {
      systemReduce = !!v;
      sysListeners.forEach((l) => l(systemReduce));
    });
  } catch {
    // aperçu web ou module absent : seul notre réglage compte
  }
}
export function systemReducesMotion() {
  return systemReduce;
}

/** Vrai quand il faut des fondus simples, sans rebond : notre réglage OU celui du téléphone. */
export function useReduceMotion(): boolean {
  const p = useSyncExternalStore(subscribe, getA11y, getA11y);
  const [sys, setSys] = useState(systemReduce);
  useEffect(() => {
    watchSystem();
    setSys(systemReduce);
    sysListeners.add(setSys);
    return () => {
      sysListeners.delete(setSys);
    };
  }, []);
  return p.reduceMotion || sys;
}
/** La même chose, hors d'un composant (au moment de lancer une animation). */
export function reduceMotionNow(): boolean {
  watchSystem();
  return prefs.reduceMotion || systemReduce;
}

/** Une vibration légère, seulement si l'on n'a pas coupé les vibrations. */
export function haptic(kind: "light" | "medium" | "heavy" | "select" | "success" | "warning" = "light") {
  if (!prefs.haptics) return;
  try {
    if (kind === "select") Haptics.selectionAsync().catch(() => undefined);
    else if (kind === "success") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    else if (kind === "warning") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    else
      Haptics.impactAsync(kind === "heavy" ? Haptics.ImpactFeedbackStyle.Heavy : kind === "medium" ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
  } catch {}
}

/** Le départ dit en une phrase, pour le lecteur d'écran : « Ligne 12, vers Mairie d'Issy, Abbesses, dans 4 minutes ». */
export function departureSentence(line: string | null | undefined, station: string | null | undefined, minutes: number | null | undefined, direction?: string | null): string {
  const parts = [line ? `Ligne ${line}` : "", direction ? `vers ${direction}` : "", station ?? ""].filter(Boolean);
  const when = minutes == null ? "" : minutes <= 0 ? "à quai" : minutes === 1 ? "dans 1 minute" : `dans ${minutes} minutes`;
  return [...parts, when].filter(Boolean).map((x) => t(x)).join(", "); // chaque morceau se traduit (« Line 12, Abbesses, in 4 minutes »)
}

/** 10.0 : vrai quand un lecteur d'écran (TalkBack, VoiceOver) est allumé : on montre alors une autre voie que les
 *  gestes (ex. la taille d'une case en boutons, au lieu de tirer son coin). */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isScreenReaderEnabled().then((v) => live && setOn(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", (v: boolean) => setOn(v));
    return () => {
      live = false;
      sub?.remove?.();
    };
  }, []);
  return on;
}
