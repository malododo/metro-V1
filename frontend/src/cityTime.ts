// V14 lot 10 (VILLE-03, « Chaque ville à son heure ») : l'heure d'une station est celle de sa ville, pas celle du téléphone.
// Partout où l'appli écrit une heure de départ (« 23:40 »), elle passe par ici. En France et en Italie : rien ne change.
// Et Hong Kong (VILLE-02, VILLE-05) : le nom de ses lignes, connues par trois lettres (« TWL »). Calcul pur, testé dans
// scripts/test-stations.mjs.
const TZ: Record<string, { tz: string; city: string }> = { hongkong: { tz: "Asia/Hong_Kong", city: "Hong Kong" } };

/** Le fuseau et le nom de la ville d'une station (« gtfs:hongkong:MTR:TST ») ; null : l'heure du téléphone, comme avant. */
export const cityOf = (stationId: string | null | undefined) => {
  const p = (stationId ?? "").split(":");
  return p[0] === "gtfs" ? TZ[p[1]] ?? null : null;
};
export const isHK = (stationId: string | null | undefined) => (stationId ?? "").startsWith("gtfs:hongkong:");

/** « 8:05 » dans la ville de la station. */
export function hourIn(ms: number, stationId?: string | null): string {
  const c = cityOf(stationId);
  const d = new Date(ms);
  if (c) {
    try {
      const p = new Intl.DateTimeFormat("fr-FR", { timeZone: c.tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
      return p.replace(/^0(\d)/, "$1");
    } catch {
      // un moteur sans fuseaux : Hong Kong est toujours à UTC+8
      const x = new Date(ms + 8 * 3600000);
      return `${x.getUTCHours()}:${String(x.getUTCMinutes()).padStart(2, "0")}`;
    }
  }
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Le jour de la semaine là-bas (0 dimanche) : à 20 h à Paris, on est déjà demain à Hong Kong. */
export function weekdayIn(ms: number, stationId?: string | null): number {
  return isHK(stationId) ? new Date(ms + 8 * 3600000).getUTCDay() : new Date(ms).getDay();
}

const HK_LINES: Record<string, string> = {
  AEL: "Airport Express", TCL: "Tung Chung Line", TML: "Tuen Ma Line", TKL: "Tseung Kwan O Line", EAL: "East Rail Line",
  SIL: "South Island Line", TWL: "Tsuen Wan Line", ISL: "Island Line", KTL: "Kwun Tong Line", DRL: "Disneyland Resort Line",
};
/** Le nom d'une ligne de métro de Hong Kong ; null pour toutes les autres lignes. */
export const hkLineName = (line: { id: string; code: string }): string | null => (line.id.startsWith("gtfs:hongkong:MTR:") ? HK_LINES[line.code] ?? null : null);

export type HkCard = {
  kind: "rail" | "bus";
  first?: string | null;
  last?: string | null;
  peak?: number[] | null; // [min, max] minutes entre deux passages
  rest?: number[] | null;
  from?: string | null; // bus : le terminus de départ
  soon?: boolean; // métro et tram : le relevé n'a pas encore assez de jours
  days?: number;
  none?: boolean; // ne circule pas ce jour-là
  unknown?: boolean;
};
/** « toutes les 2 min », « toutes les 2 à 4 min ». */
export const everyText = (v: number[] | null | undefined): string | null => (!v ? null : v[0] === v[1] ? `toutes les ${v[0]} min` : `toutes les ${v[0]} à ${v[1]} min`);
