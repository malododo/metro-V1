// V13 (fluidité) : les réglages de l'élan de la carte (durée de la glisse, force), gardés sur le téléphone et réglables
// dans Labo › Réglage de l'élan. Le calcul de la glisse est dans l'APK (modules/app-icon) ; ses réglages viennent d'ici,
// pour les ajuster sans nouvel APK.
import { setGlideParams } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";

// mode « apple » : ralentissement exponentiel (durée tau) ; « android » : la glisse des listes d'Android et de Google Maps
// (OverScroller ; friction : plus petite = plus loin)
export type Glide = { tau: number; boost: number; mode?: "apple" | "android"; friction?: number };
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
  return cur;
}

export const getGlide = () => cur;

export function applyGlide() {
  setGlideParams(cur.tau, cur.boost, cur.mode === "android" ? 1 : 0, cur.friction ?? GLIDE_DEFAULT.friction);
}

export async function saveGlide(g: Glide) {
  cur = g;
  applyGlide();
  await storage.setItem("glide_params", JSON.stringify({ ...g, v: GLIDE_VERSION }));
}
