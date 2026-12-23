// Fiche horaire (10.0) : tous les passages prévus d'une ligne à une station, un jour de semaine, un samedi ou un
// dimanche, rangés par heure (serveur : /lines/timetable). Ici, la demande au serveur et ce qu'on en tire.
import { api } from "@/src/api";
import type { HkCard } from "@/src/cityTime";

export type TimetableDay = "week" | "sat" | "sun";
export type Timetable = {
  day: TimetableDay;
  date: string;
  hours: { h: number; m: number[] }[];
  first: string | null;
  last: string | null;
  next: { h: number; m: number } | null; // aujourd'hui seulement
  count: number;
  demo: boolean;
  source?: string;
  loading?: boolean;
  unsupported?: boolean;
  card?: HkCard; // V14 (VILLE-05) : Hong Kong, qui ne publie pas ses horaires : premier, dernier, fréquence
  bands?: { from: string; to: string; lo: number; hi: number; now: boolean }[]; // V10 : métro et tram en fréquence
};

export const fetchTimetable = (stationId: string, lineId: string, direction: string | null, group: string[], day: TimetableDay) =>
  api<Timetable>(
    `/lines/timetable?station_id=${encodeURIComponent(stationId)}&line_id=${encodeURIComponent(lineId)}&day=${day}` +
      (direction ? `&direction=${encodeURIComponent(direction)}&group=${encodeURIComponent(group.join("|"))}` : ""),
    { timeout: 30000 },
  );

/** Le type du jour d'aujourd'hui (pour ouvrir la fiche sur le bon onglet). */
export const todayKind = (d = new Date()): TimetableDay => (d.getDay() === 6 ? "sat" : d.getDay() === 0 ? "sun" : "week");

/** Les `n` prochains passages (« 8:11 ») à partir du prochain, dans l'ordre de la journée. */
export function nextTimes(tt: Timetable | undefined, n = 4): string[] {
  if (!tt?.next) return [];
  const out: string[] = [];
  let on = false;
  for (const r of tt.hours) {
    for (const m of r.m) {
      if (!on && r.h === tt.next.h && m === tt.next.m) on = true;
      if (on) out.push(`${r.h}:${String(m).padStart(2, "0")}`);
      if (out.length >= n) return out;
    }
  }
  return out;
}


// V10, point 17 : RER, Transilien, TER — les prochains trains, un par colonne (code mission), aux arrêts suivants
export type TrainTable = { direction: string; stops: string[]; trains: { code: string; times: (string | null)[] }[] };
export type Trains = { tables: TrainTable[]; demo?: boolean; unsupported?: boolean; at?: string; date?: string };
export const fetchTrains = (stationId: string, lineId: string, direction: string | null, group: string[], at: string | null) =>
  api<Trains>(
    `/lines/trains?station_id=${encodeURIComponent(stationId)}&line_id=${encodeURIComponent(lineId)}` +
      (direction ? `&direction=${encodeURIComponent(direction)}&group=${encodeURIComponent(group.join("|"))}` : "") +
      (at ? `&at=${encodeURIComponent(at)}` : ""),
    { timeout: 30000 },
  );
