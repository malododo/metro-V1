// V13 (fluidité) : les réglages de l'élan de la carte (durée de la glisse, force), gardés sur le téléphone et réglables
// dans Labo › Réglage de l'élan. Le calcul de la glisse est dans l'APK (modules/app-icon) ; ses réglages viennent d'ici,
// pour les ajuster sans nouvel APK.
import { setGlideParams, setGlideTells, setPinchParams } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";

// mode « apple » : ralentissement exponentiel (durée tau) ; « android » : la glisse des listes d'Android et de Google Maps
// (OverScroller ; friction : plus petite = plus loin)
export type Glide = { tau: number; boost: number; mode?: "apple" | "android"; friction?: number; tells?: boolean };
// V14 (lot 12) : `tells` — à la fin d'une glisse à un doigt, l'appli apprend où la carte s'est arrêtée (avant : elle gardait
// l'endroit du lâcher). Éteint au départ : à allumer ici pour tout le monde, sans nouvel APK, quand Malo le voudra.
// V13 : les valeurs des systèmes eux-mêmes, sans retouche — façon Google Maps (par défaut sur Android) : la friction
// standard d'Android (ViewConfiguration, 0,015) ; façon Apple : le ralentissement normal d'iOS (0,998 par ms, soit une
// constante de 0,5 s) ; la carte repart à la vitesse exacte du doigt (force × 1)
export const GLIDE_DEFAULT: Glide = { tau: 0.5, boost: 1, mode: "android", friction: 0.015 };
// les réglages gardés avant cette version sont oubliés : tout le monde repart des valeurs des systèmes
const GLIDE_VERSION = 2;
let cur: Glide = GLIDE_DEFAULT;
let loaded = false;

export async function loadGlide(): Promise<Glide> {
  if (!loaded) {
    loaded = true;
    try {
      const raw: any = await storage.getItem("glide_params", "");
      const j = typeof raw === "string" ? (raw ? JSON.parse(raw) : null) : raw;
      if (j && j.v === GLIDE_VERSION && typeof j.tau === "number" && typeof j.boost === "number") cur = { ...GLIDE_DEFAULT, ...j };
    } catch {
      // réglages illisibles : ceux par défaut
    }
  }
  applyGlide();
  await loadPinch();
  return cur;
}

export const getGlide = () => cur;

export function applyGlide() {
  setGlideParams(cur.tau, cur.boost, cur.mode === "android" ? 1 : 0, cur.friction ?? GLIDE_DEFAULT.friction);
  setGlideTells(cur.tells === true);
}

export async function saveGlide(g: Glide) {
  cur = g;
  applyGlide();
  await storage.setItem("glide_params", JSON.stringify({ ...g, v: GLIDE_VERSION }));
}

// V14 (lot 12, MAP-20) : l'élan du zoom à deux doigts. Le mécanisme est dans l'APK (PinchGlide.kt, APK n° 40 et après) ; les
// chiffres viennent d'ici. Ceux de départ : l'élan mesuré sur la vidéo de Google Maps du 23/12 (15 niveaux de zoom par
// seconde au plus, vitesse divisée par e toutes les 0,23 s). Pour donner d'autres valeurs à tout le monde : les changer ici.
export type Pinch = { on: boolean; boost: number; tau: number; maxV: number; minV: number; regrab: number };
export const PINCH_DEFAULT: Pinch = { on: true, boost: 1, tau: 0.23, maxV: 15, minV: 1, regrab: 90 };
// (regrab : 24 points au départ. Trop peu : après un pincement vif, le doigt resté posé glisse de 30 à 75 points sur sa seule
// lancée ; il passait pour un doigt qui reprend la carte, et l'élan s'arrêtait net. 23/12, 14 h 45)
/** Chaque réglage : du plus petit au plus grand, et le pas du curseur. */
export const PINCH_RANGE = {
  boost: { min: 0.5, max: 2, step: 0.05 },
  tau: { min: 0.1, max: 0.6, step: 0.01 },
  maxV: { min: 5, max: 25, step: 1 },
  minV: { min: 0, max: 4, step: 0.1 },
  regrab: { min: 8, max: 150, step: 1 },
} as const;
export type PinchKey = keyof typeof PINCH_RANGE;

let pinch: Pinch = PINCH_DEFAULT;
let pinchLoaded = false;

function cleanPinch(o: any): Pinch {
  const out: Pinch = { ...PINCH_DEFAULT, on: typeof o?.on === "boolean" ? o.on : PINCH_DEFAULT.on };
  for (const k of Object.keys(PINCH_RANGE) as PinchKey[]) {
    const v = o?.[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.min(PINCH_RANGE[k].max, Math.max(PINCH_RANGE[k].min, v));
  }
  return out;
}

export async function loadPinch(): Promise<Pinch> {
  if (!pinchLoaded) {
    pinchLoaded = true;
    try {
      const raw: any = await storage.getItem("pinch_params", "");
      const j = typeof raw === "string" ? (raw ? JSON.parse(raw) : null) : raw;
      if (j) pinch = cleanPinch(j.regrab === 24 ? { ...j, regrab: PINCH_DEFAULT.regrab } : j); // 24 : l'ancienne valeur de départ
    } catch {
      // réglages illisibles : ceux de départ
    }
  }
  applyPinch();
  return pinch;
}

export const getPinch = () => pinch;

function applyPinch() {
  setPinchParams(pinch.on, pinch.boost, pinch.tau, pinch.maxV, pinch.minV, pinch.regrab);
}

export async function savePinch(p: Pinch) {
  pinch = cleanPinch(p);
  pinchLoaded = true;
  applyPinch();
  // aux valeurs de départ, rien n'est gardé : le téléphone suivra celles d'une prochaine mise à jour
  const same = (Object.keys(PINCH_DEFAULT) as (keyof Pinch)[]).every((k) => pinch[k] === PINCH_DEFAULT[k]);
  if (same) await storage.removeItem("pinch_params");
  else await storage.setItem("pinch_params", JSON.stringify(pinch));
}
