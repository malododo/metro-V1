// V14 (SITE-02) : les réglages de l'appli suivent le compte. Chaque réglage est une ligne à part : le dernier changé gagne.
// Restent propres à l'appareil : notifications, mises à jour, icône, widgets, Labo, carte hors ligne.
// La première fois : ce que le compte a déjà l'emporte ; un vrai téléphone passe quand même devant ce qui ne vient que d'un
// navigateur (sinon un ordinateur connecté en premier effacerait l'accueil arrangé sur le téléphone).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";

import { api, getToken } from "@/src/api";
import { listenWrites, reloadPrefs } from "@/src/prefsBus";
import { quiet } from "@/src/quiet";
import { isWeb } from "@/src/web";

// la même liste que backend/comptes_routes.py (APP_PREFS)
export const SYNCED = [
  "theme_pref", "accent_pref", "accent_icons", "font_pref", "lang_pref", "a11y_prefs", "home_bg_v1",
  "phone_home_v1", "phone_shortcuts_v1", "phone_shortcuts_wide_v1", "phone_shortcuts_grand_v1", "phone_shortcuts_full_v1", "phone_shortcuts_huge_v1", "phone_shortcuts_pos_v1",
  "screen_tiles_v1", "screen_tiles_wide_v1", "my_stations_v1", "timetable_tile_gare_v1",
  "map_look", "map_prefs_v1", "board_opts_v1", "journey_favs_v1", "journey_margin", "trip_warn_prefs_v1",
];
const SEEN = "prefs_seen_v1"; // ce que le compte avait la dernière fois ; effacé à la déconnexion
type Vals = Record<string, string>;

const readAll = async (): Promise<Vals> => Object.fromEntries((await AsyncStorage.multiGet(SYNCED)).filter((x): x is [string, string] => typeof x[1] === "string"));

let running: Promise<void> | null = null;
let again = false;
async function once() {
  const tok = await getToken();
  if (!tok) return;
  const raw = await AsyncStorage.getItem(SEEN);
  const seen: Vals | null = raw ? JSON.parse(raw) : null;
  const before = await readAll();
  const mine = Object.fromEntries(Object.entries(before).filter(([k, v]) => !seen || seen[k] !== v));
  const r = await api<{ prefs: Vals }>("/account/prefs", { method: "POST", body: JSON.stringify({ items: mine, first: !seen, source: isWeb ? "web" : "app" }) });
  if ((await getToken()) !== tok) return; // déconnecté pendant la demande
  const now = await readAll();
  const put: [string, string][] = [];
  for (const k of SYNCED) {
    const v = r.prefs[k];
    if (typeof v !== "string" || now[k] === v) continue;
    if (now[k] !== before[k]) again = true; // changé ici pendant la demande : il repartira
    else put.push([k, v]);
  }
  if (put.length) await AsyncStorage.multiSet(put);
  await AsyncStorage.setItem(SEEN, JSON.stringify(r.prefs));
  if (put.length) reloadPrefs(put.map((x) => x[0]));
}
/** Range les réglages changés ici, prend ceux changés ailleurs. Jamais deux fois en même temps. */
export function syncPrefs(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = once()
    .catch(quiet("prefsSync"))
    .then(() => {
      running = null;
      if (again) {
        again = false;
        setTimeout(() => syncPrefs(), 1500);
      }
    });
  return running;
}

/** Au démarrage : tout de suite, au retour dans l'appli, et peu après chaque changement. */
export function watchPrefs() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = Date.now();
  listenWrites((key) => {
    if (!SYNCED.includes(key)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => syncPrefs(), 1500);
  });
  syncPrefs();
  const back = () => {
    if (Date.now() - last < 10000) return;
    last = Date.now();
    syncPrefs();
  };
  const sub = AppState.addEventListener("change", (st) => (st === "active" ? back() : undefined));
  return () => {
    sub.remove();
    if (timer) clearTimeout(timer);
  };
}
