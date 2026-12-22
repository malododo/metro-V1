// V14 (accueil, maquette « le plan de métro en fond du bleu », validée le 15/12) : le fond du bandeau de Mes transports.
// Réglages › Apparence › Fond de l'accueil : Cercle (le grand rond clair d'avant) ou Plan de métro — le vrai plan des
// lignes autour de chez soi (serveur : /home/plan), en traits blancs très légers ; « Mes lignes en avant » (les lignes
// de l'accueil plus marquées, avec leurs stations), l'Intensité (Discrète / Marquée) et la Ville (celle de chez soi, ou
// une autre). Le dernier plan reçu est gardé sur le téléphone : il reste là hors ligne.
import { onPrefs, wrote } from "@/src/prefsBus";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { api } from "@/src/api";

export type HomeBg = { mode: "cercle" | "plan"; net: string | null; mine: boolean; intensity: "discrete" | "marquee" };
export const HOME_BG_KEY = "home_bg_v1"; // un réglage de l'appli : gardé à la déconnexion (src/api.ts APP_KEYS_KEPT)
const PLAN_KEY = "home_plan_v1"; // le plan autour de chez soi : effacé à la déconnexion (il dit où l'on habite)
const DEFAULT: HomeBg = { mode: "plan", net: null, mine: true, intensity: "discrete" };

let cur: HomeBg = DEFAULT;
let version = 0;
const subs = new Set<() => void>();
const read = () =>
  AsyncStorage.getItem(HOME_BG_KEY)
    .then((raw) => {
      if (!raw) return;
      cur = { ...DEFAULT, ...JSON.parse(raw) };
      version++;
      subs.forEach((f) => f());
    })
    .catch(() => undefined);
read();
onPrefs([HOME_BG_KEY], () => void read());

export function setHomeBg(patch: Partial<HomeBg>) {
  cur = { ...cur, ...patch };
  version++;
  subs.forEach((f) => f());
  AsyncStorage.setItem(HOME_BG_KEY, JSON.stringify(cur)).then(() => wrote(HOME_BG_KEY)).catch(() => undefined);
}
export function useHomeBg(): HomeBg {
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => version,
    () => version,
  );
  return cur;
}

export type HomePlan = {
  net: string | null;
  city: string | null;
  center?: [number, number];
  mode: "metro" | "tram" | null;
  lines: { code: string; mode: string; color: string; parts: [number, number][][] }[];
  stations: { x: number; y: number; codes: string[] }[];
  loading?: boolean;
};

/** Le plan autour de `at` (chez soi), ou de la ville choisie ; le dernier reçu sert tout de suite (et hors ligne). */
export function useHomePlan(at: { lat: number; lon: number } | null, net: string | null, enabled = true) {
  const key = at ? `${net ?? "auto"}:${at.lat.toFixed(2)}:${at.lon.toFixed(2)}` : null;
  return useQuery({
    queryKey: ["home-plan", key],
    enabled: enabled && !!key,
    staleTime: 6 * 3600000,
    gcTime: 24 * 3600000,
    retry: 1,
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<HomePlan | null> => {
      const saved = await AsyncStorage.getItem(PLAN_KEY).catch(() => null);
      const old = saved ? (JSON.parse(saved) as { key: string; plan: HomePlan }) : null;
      try {
        const p = await api<HomePlan>(`/home/plan?lat=${at!.lat.toFixed(2)}&lon=${at!.lon.toFixed(2)}${net ? `&net=${encodeURIComponent(net)}` : ""}`);
        if (p.loading && old?.key === key) return old.plan; // la ville se prépare : on garde l'ancien plan
        if (!p.loading) AsyncStorage.setItem(PLAN_KEY, JSON.stringify({ key, plan: p })).catch(() => undefined);
        return p;
      } catch (e) {
        if (old?.key === key) return old.plan; // hors ligne : le dernier plan
        throw e;
      }
    },
  });
}

/** Le plan dessiné dans un cadre w × h : les tracés en chemins SVG, les lignes « à moi » à part, leurs stations.
 *  Centré sur `center` (chez soi) placé à 58 % de la largeur et 50 % de la hauteur, comme la maquette ; environ 4 km
 *  de large. */
export function planPaths(plan: HomePlan | null | undefined, w: number, h: number, mine: Set<string>, center?: [number, number]) {
  if (!plan || !plan.lines.length || w <= 0 || h <= 0) return null;
  const [clon, clat] = center ?? plan.center ?? [0, 0];
  const pxKm = w / 4;
  const kx = 111.2 * Math.cos((clat * Math.PI) / 180) * pxKm;
  const ky = 111.2 * pxKm;
  const X = (lon: number) => w * 0.58 + (lon - clon) * kx;
  const Y = (lat: number) => h * 0.5 - (lat - clat) * ky;
  const d = (parts: [number, number][][]) => parts.map((p) => p.map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join("")).join("");
  const others: string[] = [];
  const strong: string[] = [];
  for (const l of plan.lines) (mine.has(l.code) ? strong : others).push(d(l.parts));
  const dots = plan.stations.filter((s) => s.codes.some((c) => mine.has(c))).map((s) => ({ x: X(s.x), y: Y(s.y) }));
  return { others: others.join(""), strong: strong.join(""), dots };
}
