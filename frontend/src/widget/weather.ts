// 10.0 : la météo d'un lieu pour un widget « Composé » (« la météo de la salle de sport »). Le serveur ne donne que
// celle de l'écran ; le téléphone la demande donc lui-même à Open-Meteo (sans clé, comme la recherche de villes), et la
// garde 30 min. Ce qui part : les coordonnées du lieu, arrondies à 2 décimales (~1 km).
import { storage } from "@/src/utils/storage";

export type SpotWeather = { temp: number; code: number; night: boolean; at: number };
const KEEP = 30 * 60000;
const key = (lat: number, lon: number) => `widget_wx_${lat.toFixed(2)}_${lon.toFixed(2)}`;

export async function cachedWeather(lat: number, lon: number): Promise<SpotWeather | null> {
  try {
    const raw = await storage.getItem(key(lat, lon), "");
    return raw ? (JSON.parse(String(raw)) as SpotWeather) : null;
  } catch {
    return null;
  }
}

/** La météo du lieu : celle gardée si elle a moins de 30 min, sinon demandée (et l'ancienne si le réseau manque). */
export async function spotWeather(lat: number, lon: number, force = false): Promise<SpotWeather | null> {
  const old = await cachedWeather(lat, lon);
  if (old && !force && Date.now() - old.at < KEEP) return old;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code,is_day&timezone=auto`,
      { signal: ctl.signal },
    );
    clearTimeout(timer);
    if (!r.ok) return old;
    const j = await r.json();
    const c = j?.current;
    if (typeof c?.temperature_2m !== "number") return old;
    const w: SpotWeather = { temp: Math.round(c.temperature_2m), code: Number(c.weather_code ?? 3), night: c.is_day === 0, at: Date.now() };
    await storage.setItem(key(lat, lon), JSON.stringify(w));
    return w;
  } catch {
    return old;
  }
}
