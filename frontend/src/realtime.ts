// 10.0 · Temps réel : la couverture des 30 plus grandes villes, telle que le serveur la mesure (GET /realtime/coverage,
// backend/realtime.py). Partagée par la page Réglages › À propos › Temps réel et la ligne « Temps réel » d'À propos
// (même clé de cache : la page s'ouvre déjà remplie). Le serveur dit seulement si une clé est présente, jamais sa valeur.
import { api } from "@/src/api";

// « live » : minutes en direct ; « soon » : en cours (clé à demander, flux en vérification ou coupé) ; « scheduled » :
// horaires prévus seulement
export type RealtimeState = "live" | "soon" | "scheduled";
export type RealtimeNet = { id: string; label: string; state: RealtimeState; reason: string; country?: string };
export type City = { rank: number; name: string; population: number; modes: string[]; state: RealtimeState; reason: string; networks: RealtimeNet[] };
export type Coverage = {
  total: number;
  live: number;
  soon: number;
  scheduled: number;
  goal: number;
  goal_count: number;
  reached: boolean;
  cities: City[];
  others: { total: number; live: number; france: number; networks: RealtimeNet[] };
  keys: { env: string; set: boolean }[];
  source: string;
  checked_at: string;
};

export const COVERAGE_KEY = ["realtime-coverage"] as const;
export const fetchCoverage = () => api<Coverage>("/realtime/coverage");
