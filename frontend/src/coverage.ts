// 10.0 · Couverture : toute la France, région par région, telle que le serveur la calcule chaque semaine
// (GET /coverage/france ← backend/tools/build_france.py). Partagée par la page Réglages › À propos › Couverture et la
// ligne « Couverture » d'À propos (même clé de cache).
import { api } from "@/src/api";

export type CoverRegion = {
  code: string;
  name: string;
  communes: number;
  population: number;
  served: number;
  schedules: number;
  live: number;
  networks: number;
  live_networks: number;
  missing: { code: string; name: string; population: number }[];
};
export type CoverFrance = {
  regions: CoverRegion[];
  france: { population: number; schedules: number; live: number; communes: number; served: number; networks: number; live_networks: number };
  near_km: number;
  built: string;
  source: string;
  networks_loaded?: number;
};
export const COVER_KEY = ["coverage-france"] as const;
export const fetchCover = () => api<CoverFrance>("/coverage/france");
