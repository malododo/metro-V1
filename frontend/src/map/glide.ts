// V13 (fluidité) : les réglages de l'élan de la carte (durée de la glisse, force), gardés sur le téléphone et réglables
// dans Labo › Réglage de l'élan. Le calcul de la glisse est dans l'APK (modules/app-icon) ; ses réglages viennent d'ici,
// pour les ajuster sans nouvel APK.
import { setGlideParams } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";

export type Glide = { tau: number; boost: number };
// Plans d'Apple ≈ 0,5 s de glisse ; un peu plus long et un peu plus de force : lancée franche, arrêt doux
export const GLIDE_DEFAULT: Glide = { tau: 0.6, boost: 1.15 };
let cur: Glide = GLIDE_DEFAULT;
let loaded = false;

export async function loadGlide(): Promise<Glide> {
  if (!loaded) {
    loaded = true;
    try {
      const raw: any = await storage.getItem("glide_params", "");
      const j = typeof raw === "string" ? (raw ? JSON.parse(raw) : null) : raw;
      if (j && typeof j.tau === "number" && typeof j.boost === "number") cur = { tau: j.tau, boost: j.boost };
    } catch {
      // réglages illisibles : ceux par défaut
    }
  }
  applyGlide();
  return cur;
}

export const getGlide = () => cur;

export function applyGlide() {
  setGlideParams(cur.tau, cur.boost);
}

export async function saveGlide(g: Glide) {
  cur = g;
  applyGlide();
  await storage.setItem("glide_params", JSON.stringify(g));
}
