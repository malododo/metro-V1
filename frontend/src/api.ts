import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import React from "react";

import { haversine } from "@/src/geo";
import { getLang, t } from "@/src/i18n";
import { pinKind, pinTarget } from "@/src/pinStatus";
import { setNetDown } from "@/src/netState";
import { startOfflineCache } from "@/src/offlineCache";
import { singleFlight } from "@/src/singleFlight";
import { queryClient } from "@/src/query-client";
export const queryClientRef = () => queryClient;
import { storage } from "@/src/utils/storage";
import { setTileConfig } from "@/modules/app-icon";
import { quiet } from "@/src/quiet";

export const BACKEND = process.env.EXPO_PUBLIC_WEB_BASE_PATH === "/app" && typeof window !== "undefined"
  ? window.location.origin
  : process.env.EXPO_PUBLIC_BACKEND_URL;
const BASE = `${BACKEND}/api`;

export type ProfileKey = "home" | "work";
export type Pace = "relaxed" | "normal" | "fast";
// 7.0 : « train » (Transilien, TER) n'est plus rangé avec le RER
export type TransitMode = "metro" | "rer" | "train" | "bus" | "tram";
export const TRANSIT_MODES: TransitMode[] = ["metro", "rer", "train", "tram", "bus"];
export const MODE_LABEL: Record<TransitMode, string> = { metro: "Métro", rer: "RER", train: "Train", bus: "Bus", tram: "Tram" };
export const MODE_WORD: Record<TransitMode, string> = { metro: "métro", rer: "RER", train: "train", bus: "bus", tram: "tram" };
export const MODE_ICON: Record<TransitMode, string> = { metro: "train-front-tunnel", rer: "train-front", train: "train-track", tram: "tram-front", bus: "bus" };
export type Line = { id: string; code: string; color: string; text_color: string; mode?: TransitMode };
export type Address = { label: string; city: string; lat: number; lon: number };
export type Station = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  distance_m: number;
  lines: Line[];
  walk_minutes?: number;
};
// Arrêt supplémentaire (métro, RER ou bus) affiché en plus du trajet principal
export type ExtraStop = {
  id: string;
  station: Station;
  line: Line;
  direction: string | null;
  both_directions: boolean;
  walk_minutes: number; // 0 = calculé depuis la distance
  visible?: boolean; // false : gardé, mais pas affiché sur l'écran
  place_id?: string | null; // lieu d'où l'on part
  direction_group?: string[]; // tous les terminus de ce sens (« Jules Joffrin » avec « Mairie d'Aubervilliers »)
};
// 4.0 : les lieux d'où l'on part (Domicile, Travail, Maison de vacances…) — leurs départs vont tous sur le même écran
// V12.1 (point 13) : `color` choisie (sinon celle de l'icône) ; `icon` peut être « emoji:🏖️ » ou « letter » (l'initiale)
export type Place = { id: string; name: string; icon: string; address: Address; color?: string | null };
/** L'adresse « de chez soi » d'un écran : le lieu Domicile, sinon le premier lieu, sinon l'adresse du trajet principal
 * (9.0 : on lisait device.address, qui n'existe pas, et la recherche ne partait jamais de chez vous). */
export function homeAddress(d?: { places?: Place[]; profiles?: Record<string, { address?: Address | null } | undefined>; active_profile?: string } | null): Address | null {
  if (!d) return null;
  const p = d.places?.find((x) => x.icon === "house") ?? d.places?.[0];
  return p?.address ?? d.profiles?.[d.active_profile ?? "home"]?.address ?? d.profiles?.home?.address ?? null;
}
export const MAX_PLACES = 8;
export const PLACE_ICONS = ["house", "briefcase", "tree-palm", "school", "dumbbell", "heart", "users", "building-2", "tent", "star", "map-pin", "baby"] as const;
export const MAIN_STOP_ID = "main";
export const MAX_EXTRAS = 7; // 8 lignes en tout, autant de métros, RER ou bus qu'on veut
export type DisplayMode = "transport" | "clock" | "home";
export type ClockStyle = "digital" | "classic" | "stack" | "dots" | "flip" | "analog" | "station" | "epure" | "sun" | "words" | "poster" | "grid" | "calendar" | "alarm" | "nouveau" | "cartouche" | "muguet" | "plaque" | "indicateur"
  // V14 (point 4) : Aiguilles · La ligne, Le temps qui passe ; Mots · Mots croisés, Le ticket ; Journée · La frise, La journée en %
  | "ligne" | "temps" | "croises" | "ticket" | "frise" | "pourcent";
export type ClockOptions = {
  dark: boolean;
  show_date: boolean;
  show_weather: boolean;
  show_alarm: boolean;
  ticks: "all" | "hours" | "none";
  numerals: "none" | "quarters" | "all";
  digits: "segments" | "thin";
  leading_zero: boolean;
  show_sun?: boolean; // « Soleil 7:58 · 17:12 » sous l'heure
  show_moon?: boolean; // phase de la lune sur le calendrier
  faces?: Partial<Record<ClockStyle, FaceOptions>>; // 10.0 : réglages propres à chaque cadran
  // V14 (réglages de famille) : prochain métro, °C / °F, la langue des cadrans Mots et des jours, changer tout seul
  show_metro?: boolean;
  temp_unit?: "c" | "f";
  words_lang?: "fr" | "en";
  days_lang?: "fr" | "en";
  auto_face?: "off" | "day" | "hour";
  station_1900?: boolean; // V14 (famille 1900) : le nom de ta station sous l'heure
  msg_1900?: boolean; // … et le message du téléphone à la place de la date
  mine?: ClockStyle[] | null; // V13 : « Mes cadrans », dans l'ordre (absent : la liste de départ, voir mineOrDefault)
};
// 10.0 : ce qu'un cadran règle pour lui seul (absent : comme les autres cadrans)
export type FaceWeight = "fin" | "normal" | "gras";
export type FaceSep = "colon" | "dot" | "none";
export type FaceBg = "tiles" | "plain";
export type FaceBulbs = "fill" | "one";
// V13 (10/12) : bg (La plaque : sur le carrelage ou sur un mur uni), bulbs (L'indicateur : les ampoules se remplissent, ou une seule)
export type FaceOptions = { weight?: FaceWeight | null; sep?: FaceSep | null; dark?: boolean | null; show_date?: boolean | null; bg?: FaceBg | null; bulbs?: FaceBulbs | null;
  x?: number[] | null; // V14 : les réglages propres à chaque cadran (src/clockSettings.ts : FACE_SETTINGS)
  date_long?: boolean | null; // V14 : la date en entier ou courte
};
// Les épaisseurs que chaque cadran sait dessiner (l'objet : clock_alarm.h), et ceux qui ont un séparateur
export const FACE_WEIGHTS: Partial<Record<ClockStyle, FaceWeight[]>> = {
  digital: ["fin", "normal", "gras"],
  classic: ["normal", "gras"],
  analog: ["fin", "normal", "gras"],
  station: ["fin", "normal", "gras"],
  epure: ["fin", "normal", "gras"],
  words: ["normal", "gras"],
  poster: ["normal", "gras"],
  stack: ["normal", "gras"], // V14 (maquette Empilé : « Épaisseur »)
};
export const FACE_SEP: ClockStyle[] = ["digital", "classic", "dots", "sun", "alarm"];
export const FACE_DATE: ClockStyle[] = ["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "alarm"];
/** Les options en vigueur pour un cadran : les siennes, sinon celles de tous les cadrans (comme drawClockScreen de l'objet). */
export function faceOptions(o: ClockOptions | null | undefined, style: ClockStyle): ClockOptions & { weight: FaceWeight; sep: FaceSep; bg: FaceBg; bulbs: FaceBulbs; x: number[]; date_long: boolean } {
  const all = { ...DEFAULT_CLOCK_OPTIONS, ...(o ?? {}) };
  const f = all.faces?.[style] ?? {};
  const weight: FaceWeight = f.weight ?? (all.digits === "thin" && (style === "digital" || style === "alarm") ? "fin" : "normal");
  const x = [0, 1, 2, 3, 4].map((i) => f.x?.[i] ?? 0);
  return { ...all, dark: f.dark ?? all.dark, show_date: f.show_date ?? all.show_date, weight, sep: f.sep ?? "colon", bg: f.bg ?? "tiles", bulbs: f.bulbs ?? "fill", x, date_long: f.date_long !== false };
}
export const DEFAULT_CLOCK_OPTIONS: ClockOptions = {
  dark: false,
  show_date: true,
  show_weather: false,
  show_alarm: true,
  ticks: "hours",
  numerals: "none",
  digits: "segments",
  leading_zero: true,
  show_sun: false,
  show_moon: true,
};
// Même ordre que le bouton de l'objet (appui long)
// Les cadrans, rangés en familles (Chiffres, Aiguilles, Mots, Infos) : même ordre que l'appui long sur le bouton de l'objet
export type ClockFamily = "digits" | "hands" | "words" | "info" | "1900";
export const CLOCK_STYLES: { style: ClockStyle; label: string; desc: string; family: ClockFamily; isNew?: boolean }[] = [
  { style: "digital", label: "Numérique", desc: "Chiffres de réveil, à segments", family: "digits" },
  { style: "classic", label: "Classique", desc: "De vrais chiffres, en très grand", family: "digits" },
  { style: "stack", label: "Empilé", desc: "Les heures sur les minutes, la journée à côté", family: "digits" },
  { style: "dots", label: "Points", desc: "Des chiffres en points lumineux", family: "digits" },
  { style: "flip", label: "Palettes", desc: "Les volets d’un tableau d’aéroport", family: "digits" },
  { style: "analog", label: "Aiguilles", desc: "Un cadran classique", family: "hands" },
  { style: "station", label: "Gare", desc: "L’horloge des quais, en bâtons", family: "hands" },
  { style: "epure", label: "Épuré", desc: "Un cercle et deux aiguilles", family: "hands", isNew: true },
  { style: "sun", label: "Soleil", desc: "La course du soleil, la lune la nuit", family: "info" },
  { style: "words", label: "En lettres", desc: "« six heures et quart »", family: "words" },
  { style: "poster", label: "Affiche", desc: "L’heure en toutes lettres, en très grand", family: "words", isNew: true },
  { style: "grid", label: "Grille", desc: "Les mots de l’heure s’allument", family: "words" },
  { style: "calendar", label: "Calendrier", desc: "Le jour en grand", family: "info" },
  { style: "alarm", label: "Chevet", desc: "L’heure, le réveil et la météo", family: "info" },
  // V13 : la famille « 1900 », d'après les entrées de métro d'Hector Guimard
  { style: "nouveau", label: "L’entrée", desc: "Les candélabres, l’heure sur l’enseigne", family: "1900", isNew: true },
  { style: "cartouche", label: "Le cartouche", desc: "L’heure dans un cadre en coup de fouet", family: "1900", isNew: true },
  { style: "muguet", label: "À aiguilles", desc: "Une tige tient sa lampe au-dessus de midi", family: "1900", isNew: true },
  // 9/12 (Malo choisit la plaque et l'indicateur parmi les idées de maquettes)
  { style: "plaque", label: "La plaque", desc: "L’heure sur la plaque émaillée d’une station", family: "1900", isNew: true },
  { style: "indicateur", label: "L’indicateur", desc: "Une ampoule s’allume toutes les 5 minutes", family: "1900", isNew: true },
  // V14 (point 4, choisis le 13/12) : 5 cadrans par famille
  { style: "ligne", label: "La ligne", desc: "Une ligne de métro en cercle, une rame pour aiguille", family: "hands", isNew: true },
  { style: "temps", label: "Le temps qui passe", desc: "Les minutes de l’heure se remplissent en noir", family: "hands", isNew: true },
  { style: "croises", label: "Mots croisés", desc: "Les mots de l’heure se croisent dans une grille", family: "words", isNew: true },
  { style: "ticket", label: "Le ticket", desc: "L’heure en mots, sur un ticket de métro", family: "words", isNew: true },
  { style: "frise", label: "La frise", desc: "Toute la journée sur une ligne, le jour en épais", family: "info", isNew: true },
  { style: "pourcent", label: "La journée en %", desc: "Où en est la journée, et ce qu’il reste", family: "info", isNew: true },
];
// V13 : les familles (« Ajouter un cadran ») et leur petite icône : un glyphe ou une icône, sur sa couleur
export const CLOCK_FAMILIES: { key: ClockFamily; label: string; glyph?: string; icon?: string; tint: string }[] = [
  { key: "digits", label: "Chiffres", glyph: "12", tint: "#0A84FF" },
  { key: "hands", label: "Aiguilles", icon: "clock", tint: "#FF9500" },
  { key: "words", label: "Mots", glyph: "Aa", tint: "#AF52DE" },
  { key: "info", label: "Journée", icon: "sun", tint: "#FFCC00" },
  { key: "1900", label: "1900", glyph: "M", tint: "#2F5A4C" },
];
export const clockFace = (st: ClockStyle) => CLOCK_STYLES.find((c) => c.style === st) ?? CLOCK_STYLES[0];
// V13 : « Mes cadrans » — la liste de départ (comme transit.mine_or_default du serveur), le cadran de l'écran dedans
export const DEFAULT_MINE: ClockStyle[] = ["stack", "analog", "nouveau", "calendar"];
export const MINE_MAX = 12;
export function mineOrDefault(mine: ClockStyle[] | null | undefined, current: ClockStyle): ClockStyle[] {
  if (mine?.length) return Array.from(new Set(mine)).slice(0, MINE_MAX);
  return DEFAULT_MINE.includes(current) ? DEFAULT_MINE : [current, ...DEFAULT_MINE.slice(0, 3)];
}
export type BatteryDisplay = "always" | "low" | "never";
// Coins de l'écran de l'objet : rayon en pixels (800 × 480 px pour 163 × 98 mm)
export type ScreenCorners = "none" | "soft" | "round";
export const CORNER_PX: Record<ScreenCorners, number> = { none: 0, soft: 24, round: 44 };
export type RefreshMinutes = 1 | 2 | 5;
export const LOW_BATTERY = 20; // %, même seuil que le serveur et l'objet
export function batteryShown(display: BatteryDisplay | undefined, level: number | null | undefined) {
  if (level == null || display === "never") return false;
  return display !== "low" || level <= LOW_BATTERY;
}
export type AlarmAdjusted = { time: string; ring: string; day: number; minute: number; reason: string };
export type Alarm = {
  id?: string;
  label?: string; // « Semaine », « Week-end »…
  traffic_advance?: number; // minutes d'avance si le trafic est perturbé (0 = non)
  adjusted?: AlarmAdjusted | null; // calculé par le serveur : réveil avancé aujourd'hui
  enabled: boolean;
  time: string; // "HH:MM"
  days: number[]; // 0 = lundi … 6 = dimanche
  snooze_minutes: number;
  gentle?: boolean; // réveil progressif
  held?: boolean; // en attente pendant que l'objet suit le réveil du téléphone
  once?: string | null; // 6.0 : « AAAA-MM-JJ » : une seule fois (réveil d'un trajet)
  next?: string | null;
  next_in_minutes?: number | null;
  trip?: TripAlarm | null; // V13 (point 32) : réveil de trajet
  plan?: TripPlan | null; // calculé par le serveur : le plan du jour (tripplan.py)
};
// V13 (point 32) : « arriver à Travail à 9:00, prêt en 45 min » — le serveur règle le réveil chaque matin
export type TripAlarm = { from_id: string; from_name: string; to_id: string; to_name: string; arrive_by: string; prep: number; max_advance: number; on_object: boolean; who?: string; ring?: boolean };
export type TripPlan = {
  day: string;
  ring: string;
  ring_hm: string;
  advance: number; // minutes plus tôt que l'heure réglée (0 : jour normal)
  dep_ts: number;
  arr_ts: number;
  safe_by_ts: number;
  dep: string;
  arr: string;
  safe_by: string;
  verdict: "sur" | "juste" | null;
  days: number;
  lines: { code: string; color: string; text_color: string; mode: TransitMode }[];
  lines_text: string;
  from: string;
  to_name: string;
  tight: boolean;
  reason: { line: string; text: string } | null;
};
export async function fetchTripPlan(o: { from: { id: string; name: string }; to: { id: string; name: string }; arriveBy: string; day: string; prep: number; maxAdvance?: number }) {
  const q = new URLSearchParams({ from_id: o.from.id, to_id: o.to.id, from_name: o.from.name, to_name: o.to.name, arrive_by: o.arriveBy, day: o.day, prep: String(o.prep), max_advance: String(o.maxAdvance ?? 20) });
  return api<{ plan: TripPlan | null; journey: Journey | null; journeys: Journey[]; demo?: boolean }>(`/trip_plan?${q.toString()}`);
}
export type HouseSettings = { morning: boolean; start: string; end: string; days: number[]; incoming: boolean; beep: boolean };
export const DEFAULT_HOUSE: HouseSettings = { morning: true, start: "07:00", end: "09:00", days: [0, 1, 2, 3, 4], incoming: true, beep: false };
export const DEFAULT_ALARM: Alarm = { id: "a1", label: "", enabled: false, time: "07:00", days: [0, 1, 2, 3, 4], snooze_minutes: 9, gentle: true, traffic_advance: 0 };
export const MAX_ALARMS = 4;
export const TRAFFIC_ADVANCE_OPTIONS = [0, 10, 15, 20, 30];
export function newAlarm(existing: Alarm[]): Alarm {
  let n = existing.length + 1;
  while (existing.some((a) => a.id === `a${n}`)) n++;
  return { ...DEFAULT_ALARM, id: `a${n}`, enabled: true };
}
// Programme des écrans : un écran pendant une plage (et jusqu'à deux plages de plus), un autre le reste du temps
export type ScreenSlot = { start: string; end: string; days: number[]; screen: DisplayMode };
export type ScreenSchedule = {
  enabled: boolean; start: string; end: string; days: number[]; screen?: DisplayMode; other?: DisplayMode; slots?: ScreenSlot[];
  next_switch?: string | null; override?: boolean;
};
export const DEFAULT_SCHEDULE: ScreenSchedule = { enabled: false, start: "07:00", end: "09:00", days: [0, 1, 2, 3, 4] };
export type DeviceMessage = { text: string; until?: string; sender?: string; minutes_left?: number | null; forever?: boolean; daily?: boolean };
export type Member = { name: string; joined_at: string };
export type BatteryEstimate = { hours_left: number | null; days_left: number | null; per_day: number | null; charging: boolean };
export type VelibStation = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  mechanical: number;
  ebike: number;
  docks: number;
  ok: boolean;
  distance_m?: number;
  walk_minutes?: number;
  demo?: boolean;
};
export const DAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
export const DAY_NAMES = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
export type TransitEntry = {
  id: string;
  mode: TransitMode;
  line: Line;
  station: string;
  direction: string | null;
  state: "ok" | "no_service";
  minutes: number | null;
  time: string | null;
  destination?: string | null;
  leave: number | null;
  following: string[];
  walk_total: number;
  far?: boolean; // passage à plus de 99 min : on montre l'heure
  leave_at?: string | null; // « 20:58 » pour un passage lointain
  demo?: boolean;
  visible?: boolean;
  place?: string | null; // nom du lieu d'où l'on part
  place_id?: string | null;
  too_far?: boolean; // 6.0 : arrêt à plus de 2,5 km de son lieu : pas de « Partir dans … »
  realtime?: boolean | null; // 10.0 : la minute vient du temps réel (true) ou des horaires prévus (false) ; absent : inconnu
  warn?: boolean; // 10.0 : sa ligne est perturbée : petit ⚠ dans la case (perturbation légère ou grave)
  delay_hint?: DelayHint | null; // 10.0 (Labo) : le retard habituel de ce créneau (serveur, d'après les passages notés)
};
export type DelayHint = { minutes: number; day: string; part: string; n: number };
/** 10.0 (Labo, « Prévision du retard ») : « Souvent 4 min de retard le jeudi matin », et l'heure corrigée quand
 * l'heure affichée est celle prévue (une heure en direct compte déjà le retard). */
export function delayText(e: Pick<TransitEntry, "delay_hint" | "time" | "realtime">): string | null {
  const h = e.delay_hint;
  if (!h) return null;
  const base = t(`Souvent ${h.minutes} min de retard le ${t(h.day)} ${t(h.part)}`);
  const m = e.realtime === false && e.time ? /^(\d{1,2}):(\d{2})$/.exec(e.time) : null;
  if (!m) return base;
  const mins = (Number(m[1]) * 60 + Number(m[2]) + h.minutes) % 1440;
  return `${base} · ${t(`plutôt ${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, "0")}`)}`;
}
// 10.0 : barre d'info de l'objet (calculée par le serveur) : 0, 1 ou 2 infos par priorité, qui alternent toutes les 5 min
export type InfoBarItem =
  | { kind: "alert"; cause: "travaux" | "perturbation"; title: string; text: string; short?: string; tiny?: string; line_codes?: string[]; level?: number }
  | { kind: "event"; time: string; title: string; start: number; leave: string | null; leave_ts: number | null };
export type InfoBar = { items: InfoBarItem[]; period: number; band?: string | null };
export type InfoLead = 0 | 10 | 15 | 20 | 30 | 45 | 60;
export type Toggles = { screen: boolean; time: boolean; weather: boolean; departures: boolean; walking: boolean; live?: boolean };
export type Profile = {
  address: Address | null;
  station: Station | null;
  line: Line | null;
  direction: string | null;
  both_directions: boolean;
  walk_auto: number;
  walk_adjust: number;
  pace: Pace;
  margin: number;
  toggles: Toggles;
  quiet_start: string;
  quiet_end: string;
  timezone: string;
  weather_mode: WeatherMode;
  departures_count: number;
  widgets: Widget[] | null;
  widgets_weekend?: Widget[] | null;
  home_widgets?: Widget[] | null; // écran Maison (null : disposition par défaut)
  weekend_enabled?: boolean;
  night_mode?: boolean;
  rain_alert?: boolean; // « Pluie vers 17h » à côté de la météo
  extras?: ExtraStop[];
  main_visible?: boolean;
  transport_count?: number | null; // 1, 2 ou 3 transports à l'écran (les premiers de la liste)
  stop_order?: string[]; // "main" puis les ids des arrêts, dans l'ordre de l'écran
  direction_group?: string[];
  place_id?: string | null;
};
export type WidgetType = "station" | "next" | "leave" | "following" | "clock" | "weather" | "alerts" | "text" | "transit" | "velib" | "agenda" | "birthday" | "countdown" | "month" | "sky" | "quote" | "air" | "holiday" | "todo" | "mail" | "chores" | "messages";
// Widgets de transport qui peuvent suivre un arrêt précis (réglage « stop » : "main" ou l'id d'un arrêt ajouté)
export const STOP_WIDGETS: WidgetType[] = ["station", "next", "leave", "following"];
export type Widget = { id: string; type: WidgetType; x: number; y: number; w: number; h: number; settings: Record<string, any> };
export type Alert = {
  id: string;
  kind: "travaux" | "perturbation";
  title: string;
  text: string;
  line_codes?: string[];
  line_labels?: string[]; // « RER A », « Bus 69 », « M14 »
  severity: string;
  upcoming?: boolean;
  begins?: number | null; // début (secondes) d'une perturbation à venir
  tiny?: string; // encore plus court (une seule ligne)
  short?: string; // version courte pour l'écran (« Mar.–sam. 4h30–6h, trafic interrompu… »)
  full?: string; // le message en entier
  level?: 0 | 1 | 2 | 3; // gravité : info, perturbé, très perturbé, interrompu
};
// Plus c'est grave, plus c'est foncé : rose, rouge, rouge foncé, noir
export const ALERT_COLORS = ["#E8457A", "#E0362C", "#9E1B1B", "#1C1C1E"];
export const ALERT_LEVEL_LABEL = ["Information", "Trafic perturbé", "Trafic très perturbé", "Trafic interrompu"];
export type ResolvedWidget = Widget & { hidden: boolean; data: any };
export type City = { city: string; country?: string; lat: number; lon: number; timezone: string };
export const GRID_COLS = 4; // grille de l'écran : 4 colonnes × 4 rangées
export const GRID_ROWS = 4;

export const WIDGET_META: Record<WidgetType, { label: string; icon: any; desc: string; tint: string }> = {
  transit: { label: "Mes transports", icon: "train-front", desc: "Vos métros, RER et bus, dans votre ordre", tint: "#0A84FF" },
  next: { label: "Un transport", icon: "timer", desc: "Les minutes d’un seul métro, RER ou bus", tint: "#30B0C7" },
  clock: { label: "Heure", icon: "clock", desc: "L’heure, d’ici ou d’ailleurs", tint: "#FF9500" },
  weather: { label: "Météo", icon: "cloud-sun", desc: "Maintenant, la journée ou heure par heure", tint: "#0A84FF" },
  alerts: { label: "Info trafic", icon: "triangle-alert", desc: "Travaux et perturbations sur vos lignes", tint: "#FF3B30" },
  velib: { label: "Vélib’", icon: "bike", desc: "Les vélos disponibles à une station", tint: "#34C759" },
  agenda: { label: "Agenda", icon: "calendar-days", desc: "Vos prochains rendez-vous", tint: "#FF2D55" },
  birthday: { label: "Anniversaires", icon: "cake", desc: "Le prochain anniversaire, puis les suivants", tint: "#AF52DE" },
  countdown: { label: "Compte à rebours", icon: "hourglass", desc: "Vacances, mariage, concert : les jours qui restent", tint: "#FF9500" },
  month: { label: "Mois", icon: "calendar-range", desc: "Le calendrier du mois, aujourd’hui entouré", tint: "#FF2D55" },
  sky: { label: "Ciel", icon: "sunrise", desc: "Lever et coucher du soleil, durée du jour, lune", tint: "#5856D6" },
  quote: { label: "Pensée du jour", icon: "quote", desc: "Une phrase courte, nouvelle chaque matin", tint: "#AF52DE" },
  air: { label: "Qualité de l’air", icon: "wind", desc: "L’indice du jour et les pollens présents", tint: "#30B0C7" },
  holiday: { label: "Fériés et vacances", icon: "party-popper", desc: "Le prochain jour férié, les vacances de votre zone", tint: "#34C759" },
  todo: { label: "À faire", icon: "list-checks", desc: "Une petite liste à cocher depuis l’appli", tint: "#FF3B30" },
  mail: { label: "Mails", icon: "mail", desc: "Les mails non lus : qui écrit, et l’objet", tint: "#0A84FF" },
  messages: { label: "Messages", icon: "message-circle", desc: "WhatsApp, SMS, Telegram… : qui vous écrit, et quoi", tint: "#34C759" },
  chores: { label: "Maison", icon: "house", desc: "Les tâches du jour : poubelles, plantes, ménage…", tint: "#34C759" },
  text: { label: "Message", icon: "type", desc: "Un mot affiché en permanence", tint: "#AF52DE" },
  station: { label: "Station", icon: "map-pin", desc: "Ligne, station et direction", tint: "#8E8E93" },
  leave: { label: "Départ", icon: "footprints", desc: "Quand partir de chez vous", tint: "#8E8E93" },
  following: { label: "Départs suivants", icon: "list-ordered", desc: "Les métros suivants", tint: "#8E8E93" },
};
// Ce que l'on propose dans une case (les autres types restent affichés s'ils existent déjà)
// (le message s'écrit depuis Accueil › Messages : plus de case « texte »)
export const PICKABLE: WidgetType[] = ["transit", "next", "agenda", "birthday", "clock", "weather", "alerts", "velib", "countdown", "month", "sky", "todo", "chores", "mail", "holiday", "air", "quote"];
// Tailles proposées pour une case (largeur × hauteur, grille 4 × 4), de la plus petite à la plus grande
// 4.0 : toutes les tailles, de 1 × 1 à 4 × 4 (chaque case s'adapte à la place qu'on lui donne)
const SIZE_NAMES: Record<string, string> = {
  "1x1": "Mini", "2x1": "Petite", "3x1": "Bandeau court", "4x1": "Bandeau", "1x2": "Étroite", "2x2": "Carrée", "3x2": "Large",
  "4x2": "Demi-écran", "1x3": "Haute et fine", "2x3": "Haute", "3x3": "Grande", "4x3": "Très grande", "1x4": "Colonne fine",
  "2x4": "Colonne", "3x4": "Trois quarts", "4x4": "Plein écran",
};
export const WIDGET_SIZES: { w: number; h: number; label: string }[] = [1, 2, 3, 4].flatMap((h) =>
  [1, 2, 3, 4].map((w) => ({ w, h, label: SIZE_NAMES[`${w}x${h}`] })),
).sort((a, b) => a.w * a.h - b.w * b.h || a.h - b.h);

// Dispositions prêtes sur la grille 2 × 4 : [x, y, largeur, hauteur] par case, de haut en bas
export type LayoutTemplate = { id: string; label: string; slots: [number, number, number, number][] };
export const LAYOUTS: LayoutTemplate[] = [
  { id: "big_two", label: "Grand + 2 infos", slots: [[0, 0, 4, 3], [0, 3, 2, 1], [2, 3, 2, 1]] },
  { id: "big_strip", label: "Grand + bandeau", slots: [[0, 0, 4, 3], [0, 3, 4, 1]] },
  { id: "one", label: "Plein écran", slots: [[0, 0, 4, 4]] },
  { id: "halves", label: "Deux moitiés", slots: [[0, 0, 4, 2], [0, 2, 4, 2]] },
  { id: "top_two", label: "Grand + 2 cases", slots: [[0, 0, 4, 2], [0, 2, 2, 2], [2, 2, 2, 2]] },
  { id: "columns", label: "Deux colonnes", slots: [[0, 0, 2, 4], [2, 0, 2, 4]] },
  { id: "columns_strip", label: "Colonnes + bandeau", slots: [[0, 0, 2, 3], [2, 0, 2, 3], [0, 3, 4, 1]] },
  { id: "four", label: "Quatre cases", slots: [[0, 0, 2, 2], [2, 0, 2, 2], [0, 2, 2, 2], [2, 2, 2, 2]] },
  { id: "mosaic", label: "Mosaïque", slots: [[0, 0, 3, 2], [3, 0, 1, 1], [3, 1, 1, 1], [0, 2, 2, 2], [2, 2, 2, 2]] },
  { id: "side", label: "Grand + colonne", slots: [[0, 0, 3, 4], [3, 0, 1, 2], [3, 2, 1, 2]] },
];
// Modèles d'écran complets : une disposition et son contenu, en un geste (page « Sur mesure »)
export type ScreenPreset = { id: string; label: string; icon: string; tint: string; widgets: () => Widget[] };
// Modèles dessinés en demi-écrans (x et largeur sur 2 colonnes), convertis pour la grille 4 × 4
const P = (type: WidgetType, x: number, y: number, w: number, h: number, settings: Record<string, any> = {}): Widget => ({
  id: `${type}-${Math.random().toString(36).slice(2, 8)}`,
  type, x: x * 2, y, w: w * 2, h, settings,
});
// Même chose, directement sur la grille 4 × 4
const Q = (type: WidgetType, x: number, y: number, w: number, h: number, settings: Record<string, any> = {}): Widget => ({
  id: `${type}-${Math.random().toString(36).slice(2, 8)}`,
  type, x, y, w, h, settings,
});
export const SCREEN_PRESETS: ScreenPreset[] = [
  { id: "minimal", label: "Minimal", icon: "minus", tint: "#1C1C1E", widgets: () => [P("next", 0, 0, 2, 4, { stop: "main" })] },
  { id: "transport", label: "Transport", icon: "train-front", tint: "#0A84FF",
    widgets: () => [P("transit", 0, 0, 2, 3, { count: 3 }), P("clock", 0, 3, 1, 1), P("weather", 1, 3, 1, 1, { mode: "now" })] },
  { id: "traffic", label: "Info trafic", icon: "triangle-alert", tint: "#FF3B30",
    widgets: () => [P("transit", 0, 0, 2, 2, { count: 2 }), P("alerts", 0, 2, 2, 1, { scope: "line" }), P("clock", 0, 3, 1, 1), P("weather", 1, 3, 1, 1, { mode: "now" })] },
  { id: "travel", label: "Voyage", icon: "globe", tint: "#30B0C7",
    widgets: () => [
      P("next", 0, 0, 2, 2, { stop: "main" }),
      P("clock", 0, 2, 1, 1, { city: "New York", timezone: "America/New_York" }),
      P("clock", 1, 2, 1, 1, { city: "Tokyo", timezone: "Asia/Tokyo" }),
      P("clock", 0, 3, 1, 1),
      P("weather", 1, 3, 1, 1, { mode: "now" }),
    ] },
  { id: "weekend", label: "Week-end", icon: "sun", tint: "#FF9500",
    widgets: () => [P("clock", 0, 0, 2, 2, { show_date: true }), P("weather", 0, 2, 2, 1, { mode: "hourly" }), P("next", 0, 3, 2, 1, { stop: "main" })] },
  { id: "agenda", label: "Agenda", icon: "calendar-days", tint: "#FF2D55",
    widgets: () => [P("next", 0, 0, 2, 2, { stop: "main" }), P("agenda", 0, 2, 1, 2), P("clock", 1, 2, 1, 1, { show_date: true }), P("weather", 1, 3, 1, 1, { mode: "now" })] },
  // Les départs à gauche, la journée à droite (une liste claire), l'heure et la météo en bas
  { id: "departs_agenda", label: "Départs + agenda", icon: "calendar-clock", tint: "#FF2D55",
    widgets: () => [Q("transit", 0, 0, 2, 3, { count: 2 }), Q("agenda", 2, 0, 2, 3), Q("clock", 0, 3, 2, 1), Q("weather", 2, 3, 2, 1, { mode: "now" })] },
  { id: "departs_anniv", label: "Départs + anniversaires", icon: "cake", tint: "#AF52DE",
    widgets: () => [Q("transit", 0, 0, 2, 3, { count: 2 }), Q("birthday", 2, 0, 2, 3), Q("clock", 0, 3, 2, 1), Q("weather", 2, 3, 2, 1, { mode: "now" })] },
  { id: "journee", label: "Ma journée", icon: "sun-medium", tint: "#FF9500",
    widgets: () => [Q("transit", 0, 0, 2, 3, { count: 2 }), Q("agenda", 2, 0, 2, 2), Q("birthday", 2, 2, 2, 1), Q("clock", 0, 3, 2, 1), Q("weather", 2, 3, 2, 1, { mode: "now" })] },
  { id: "calendrier", label: "Calendrier", icon: "calendar-range", tint: "#FF2D55",
    widgets: () => [Q("transit", 0, 0, 2, 2, { count: 1 }), Q("month", 2, 0, 2, 4), Q("clock", 0, 2, 2, 1, { show_date: true }), Q("weather", 0, 3, 2, 1, { mode: "now" })] },
  { id: "douceur", label: "Douceur", icon: "sunrise", tint: "#FF9500",
    widgets: () => [Q("clock", 0, 0, 2, 2, { show_date: true }), Q("sky", 2, 0, 2, 2), Q("countdown", 0, 2, 2, 2, { title: "Vacances d'été", date: "2026-07-04", yearly: true }), Q("weather", 2, 2, 2, 2, { mode: "hourly" })] },
  { id: "meteo", label: "Météo", icon: "cloud-sun", tint: "#0A84FF",
    widgets: () => [Q("transit", 0, 0, 2, 4, { count: 2 }), Q("weather", 2, 0, 2, 4, { mode: "hourly" })] },
  { id: "mosaic", label: "Mosaïque", icon: "layout-grid", tint: "#5856D6",
    widgets: () => [Q("transit", 0, 0, 3, 2, { count: 2 }), Q("clock", 3, 0, 1, 1), Q("weather", 3, 1, 1, 1, { mode: "now" }), Q("agenda", 0, 2, 2, 2), Q("alerts", 2, 2, 2, 2, { scope: "line" })] },
  { id: "bike", label: "Vélo", icon: "bike", tint: "#34C759",
    widgets: () => [P("velib", 0, 0, 1, 2), P("weather", 1, 0, 1, 2, { mode: "now" }), P("transit", 0, 2, 2, 1, { count: 2 }), P("clock", 0, 3, 1, 1), P("alerts", 1, 3, 1, 1, { scope: "line" })] },
];

// Écran Maison : modèles pour la vie de la maison (les transports restent possibles)
export const HOME_PRESETS: ScreenPreset[] = [
  { id: "maison", label: "Maison", icon: "house", tint: "#34C759",
    widgets: () => [Q("agenda", 0, 0, 2, 4), Q("weather", 2, 0, 2, 1, { mode: "day" }), Q("chores", 2, 1, 2, 2, { items: [] }), Q("birthday", 2, 3, 2, 1)] },
  { id: "famille", label: "Famille", icon: "users", tint: "#FF9500",
    widgets: () => [Q("month", 0, 0, 2, 4), Q("agenda", 2, 0, 2, 2), Q("chores", 2, 2, 2, 1, { items: [] }), Q("birthday", 2, 3, 2, 1)] },
  // V10.5 : plus de modèle « Messages » (l'appli ne lit plus les notifications du téléphone)
  { id: "salon", label: "Le salon", icon: "sofa", tint: "#5856D6",
    widgets: () => [Q("clock", 0, 0, 2, 2, { show_date: true }), Q("weather", 2, 0, 2, 2, { mode: "hourly" }), Q("agenda", 0, 2, 2, 2), Q("mail", 2, 2, 2, 2)] },
  { id: "bureau", label: "Bureau", icon: "briefcase", tint: "#0A84FF",
    widgets: () => [Q("agenda", 0, 0, 2, 3), Q("mail", 2, 0, 2, 3), Q("clock", 0, 3, 2, 1, { show_date: true }), Q("weather", 2, 3, 2, 1, { mode: "now" })] },
  { id: "matin", label: "Le matin", icon: "sunrise", tint: "#FF2D55",
    widgets: () => [Q("transit", 0, 0, 2, 2, { count: 2 }), Q("weather", 2, 0, 2, 2, { mode: "hourly" }), Q("agenda", 0, 2, 2, 2), Q("chores", 2, 2, 2, 2, { items: [] })] },
  { id: "calme", label: "Calme", icon: "leaf", tint: "#30B0C7",
    widgets: () => [Q("clock", 0, 0, 4, 2, { show_date: true }), Q("quote", 0, 2, 2, 2), Q("sky", 2, 2, 2, 2)] },
  { id: "courses", label: "Courses", icon: "shopping-basket", tint: "#AF52DE",
    widgets: () => [Q("todo", 0, 0, 2, 4, { items: [] }), Q("chores", 2, 0, 2, 2, { items: [] }), Q("agenda", 2, 2, 2, 2)] },
];

export function templateOf(ws: Widget[] | null | undefined): LayoutTemplate | null {
  if (!ws) return LAYOUTS[0];
  const key = (r: number[]) => r.join(",");
  const have = ws.map((w) => key([w.x, w.y, w.w, w.h])).sort().join("|");
  return LAYOUTS.find((t) => t.slots.map(key).sort().join("|") === have) ?? null;
}

// Le format de chaque case (bandeau, petite, large, haute, grande) est calculé par EinkCanvas.fmtOf, comme sur l'objet.

export const PRESET_CITIES: City[] = [
  ["Paris", 48.8566, 2.3522, "Europe/Paris"],
  ["Londres", 51.5074, -0.1278, "Europe/London"],
  ["Berlin", 52.52, 13.405, "Europe/Berlin"],
  ["Madrid", 40.4168, -3.7038, "Europe/Madrid"],
  ["Rome", 41.9028, 12.4964, "Europe/Rome"],
  ["Amsterdam", 52.3676, 4.9041, "Europe/Amsterdam"],
  ["Bruxelles", 50.8503, 4.3517, "Europe/Brussels"],
  ["Genève", 46.2044, 6.1432, "Europe/Zurich"],
  ["Lisbonne", 38.7223, -9.1393, "Europe/Lisbon"],
  ["Istanbul", 41.0082, 28.9784, "Europe/Istanbul"],
  ["Moscou", 55.7558, 37.6173, "Europe/Moscow"],
  ["Casablanca", 33.5731, -7.5898, "Africa/Casablanca"],
  ["Alger", 36.7538, 3.0588, "Africa/Algiers"],
  ["Tunis", 36.8065, 10.1815, "Africa/Tunis"],
  ["Dakar", 14.7167, -17.4677, "Africa/Dakar"],
  ["Le Caire", 30.0444, 31.2357, "Africa/Cairo"],
  ["Lagos", 6.5244, 3.3792, "Africa/Lagos"],
  ["Nairobi", -1.2921, 36.8219, "Africa/Nairobi"],
  ["Johannesburg", -26.2041, 28.0473, "Africa/Johannesburg"],
  ["Dubaï", 25.2048, 55.2708, "Asia/Dubai"],
  ["Mumbai", 19.076, 72.8777, "Asia/Kolkata"],
  ["New Delhi", 28.6139, 77.209, "Asia/Kolkata"],
  ["Bangkok", 13.7563, 100.5018, "Asia/Bangkok"],
  ["Singapour", 1.3521, 103.8198, "Asia/Singapore"],
  ["Hong Kong", 22.3193, 114.1694, "Asia/Hong_Kong"],
  ["Shanghai", 31.2304, 121.4737, "Asia/Shanghai"],
  ["Pékin", 39.9042, 116.4074, "Asia/Shanghai"],
  ["Séoul", 37.5665, 126.978, "Asia/Seoul"],
  ["Tokyo", 35.6762, 139.6503, "Asia/Tokyo"],
  ["Sydney", -33.8688, 151.2093, "Australia/Sydney"],
  ["Melbourne", -37.8136, 144.9631, "Australia/Melbourne"],
  ["Auckland", -36.8485, 174.7633, "Pacific/Auckland"],
  ["New York", 40.7128, -74.006, "America/New_York"],
  ["Montréal", 45.5019, -73.5674, "America/Toronto"],
  ["Toronto", 43.6532, -79.3832, "America/Toronto"],
  ["Chicago", 41.8781, -87.6298, "America/Chicago"],
  ["Los Angeles", 34.0522, -118.2437, "America/Los_Angeles"],
  ["San Francisco", 37.7749, -122.4194, "America/Los_Angeles"],
  ["Mexico", 19.4326, -99.1332, "America/Mexico_City"],
  ["São Paulo", -23.5505, -46.6333, "America/Sao_Paulo"],
  ["Rio de Janeiro", -22.9068, -43.1729, "America/Sao_Paulo"],
  ["Buenos Aires", -34.6037, -58.3816, "America/Argentina/Buenos_Aires"],
  ["Lima", -12.0464, -77.0428, "America/Lima"],
].map(([city, lat, lon, timezone]) => ({ city: city as string, lat: lat as number, lon: lon as number, timezone: timezone as string }));

// Any city in the world (Open-Meteo geocoding, free, no key)
// V10 (relecture) : 10 s au plus (sans réponse, la recherche restait en attente), et les noms dans la langue de l'appli
export async function searchCity(q: string): Promise<City[]> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  let j: any;
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=${encodeURIComponent(getLang() || "fr")}&format=json`,
      { signal: ctl.signal },
    );
    if (!res.ok) throw new Error("city search failed");
    j = await res.json();
  } finally {
    clearTimeout(timer);
  }
  return (j.results || [])
    .filter((r: any) => r.timezone)
    .map((r: any) => ({
      city: r.name,
      country: [r.admin1, r.country ?? r.country_code].filter(Boolean).join(", "),
      lat: r.latitude,
      lon: r.longitude,
      timezone: r.timezone,
    }));
}
export type WeatherMode = "now" | "day" | "halves" | "hourly";
export type WeatherPoint = { label?: string; temperature: number; weather_code: number; icon: string };
export const WEATHER_MODE_LABEL: Record<WeatherMode, string> = {
  now: "Maintenant",
  day: "Journée (min / max)",
  halves: "Matin et après-midi",
  hourly: "Heure par heure",
};
export const CITIES: { timezone: string; city: string }[] = [
  { timezone: "Europe/Paris", city: "Paris" },
  { timezone: "Europe/London", city: "Londres" },
  { timezone: "America/New_York", city: "New York" },
  { timezone: "America/Toronto", city: "Montréal" },
  { timezone: "America/Los_Angeles", city: "Los Angeles" },
  { timezone: "America/Sao_Paulo", city: "São Paulo" },
  { timezone: "Asia/Hong_Kong", city: "Hong Kong" },
  { timezone: "Asia/Shanghai", city: "Shanghai" },
  { timezone: "Asia/Tokyo", city: "Tokyo" },
  { timezone: "Asia/Singapore", city: "Singapour" },
  { timezone: "Asia/Dubai", city: "Dubaï" },
  { timezone: "Australia/Sydney", city: "Sydney" },
];
export function cityName(tz?: string) {
  return CITIES.find((c) => c.timezone === tz)?.city ?? "Paris";
}
export type ScreenFont = "helvetica" | "moderne" | "classique" | "machine" | "lucida" | "journal" | "dactylo" | "elegante" | "pixel";
export type BoardStyle = "epure" | "tableau" | "londres" | "gare" | "quai" | "magazine";
export type BatteryShape = "barres" | "jauge" | "chiffres" | "anneau";
export type Ringtone = "bips" | "carillon" | "oiseaux" | "montee" | "quai" | "pulsation" | "elise" | "joie" | "aube" | "valse" | "fichier";
export type PhotoWhen = "off" | "night" | "weekend" | "always" | "pause" | "range";
export type Sound = { ringtone: Ringtone; volume: number; button_beep: boolean; hourly_chime: boolean; chime_start: string; chime_end: string };
export const DEFAULT_SOUND: Sound = { ringtone: "bips", volume: 5, button_beep: false, hourly_chime: false, chime_start: "08:00", chime_end: "21:00" };
export type DailyMessage = { enabled: boolean; text: string; start: string; end: string; days: number[] };
export const DEFAULT_DAILY: DailyMessage = { enabled: false, text: "", start: "07:00", end: "09:00", days: [0, 1, 2, 3, 4] };
export type Device = {
  device_id: string;
  active_profile: ProfileKey;
  profiles: Record<ProfileKey, Profile>;
  battery_level: number | null;
  wifi_ok: boolean | null;
  last_seen: string | null;
  auto_switch?: boolean;
  work_start?: string;
  work_end?: string;
  display_mode?: DisplayMode;
  clock_style?: ClockStyle;
  battery_display?: BatteryDisplay;
  clock_options?: ClockOptions;
  transport_dark?: boolean;
  home_enabled?: boolean;
  home_cards?: CardStyle; // séparation des cases de l’écran Maison (cadres par défaut)
  mail_on?: boolean;
  mail?: MailItem[];
  messages_on?: boolean; // 6.0 : messages reliés (WhatsApp, SMS…)
  messages_text?: boolean; // le texte du dernier message sur l'écran
  messages?: MessageItem[];
  google?: { linked: boolean; email?: string; lists?: { id: string; title: string }[] }; // 6.0 : Google Tasks relié
  screen_corners?: ScreenCorners;
  refresh_minutes?: RefreshMinutes;
  paused_until?: string | null;
  alarm?: Alarm;
  alarms?: Alarm[];
  screen_schedule?: ScreenSchedule;
  screen_override_until?: string | null;
  message?: DeviceMessage | null;
  members?: Member[];
  house?: HouseSettings; // V13 (point 32) : Réglages › La maison
  shares?: { email: string; by: string; at: string }[]; // partagé par e-mail avec ces comptes
  battery_estimate?: BatteryEstimate;
  auto_dark?: AutoDark;
  clean_minutes?: CleanMinutes;
  clean_now?: boolean; // V11 suite, point 6 : « Rafraîchir » — l'objet redessine tout l'écran à son prochain passage
  birthdays?: Birthday[];
  birthday_display?: BirthdayDisplay;
  agenda?: AgendaEvent[];
  agenda_on_screen?: boolean;
  agenda_updated?: string | null;
  info_alerts?: boolean; // 10.0 : perturbation grave dans la barre d'info de l'objet
  info_lead?: InfoLead; // 10.0 : minutes pour aller au prochain rendez-vous (« partir à … »)
  away_until?: string | null; // « 2026-11-10 » : écran éteint jusqu'à ce jour
  away_alarms?: boolean;
  firmware_update?: boolean;
  firmware_version?: number | null;
  firmware_latest?: number | null;
  pin_set?: boolean;
  screen_font?: ScreenFont;
  transport_style?: BoardStyle;
  london_light?: boolean;
  gare?: { id: string; name: string; board?: "departs" | "arrivees"; trains?: "tous" | "grandes" | "rer" } | null;
  battery_style?: BatteryShape;
  battery_percent?: boolean;
  sound?: Sound;
  message_daily?: DailyMessage;
  quote_of_day?: boolean;
  message_history?: string[];
  photo_when?: PhotoWhen;
  photo_start?: string;
  photo_end?: string;
  places?: Place[];
  follow_phone_alarm?: boolean;
  phone_alarm?: { at: string | null; synced: string; app?: string; skipped?: string | null } | null;
  photo_version?: number | null;
  week_photos?: number; // 10.0 (Labo, « Le grain de l'encre ») : les photos de la semaine
  week_photos_v?: number;
  labo_fireflies?: boolean; // 10.0 (Labo) : « Lucioles » avant le réveil
  labo_ink?: boolean; // 10.0 (Labo) : « Le grain de l'encre »
  drawing_until?: string | null;
  drawing_version?: number | null;
  screen_text?: "normal" | "grand";
  text_step?: number; // 10.0 : taille du texte de l'objet, 6 crans (0 ou absent : d'après screen_text)
  bold_digits?: boolean; // 10.0 : grands chiffres plus gras
  light_sensor?: boolean;
  music_band?: boolean; // « En écoute » : la musique en cours sur l'écran (lue par le serveur chez Spotify / Last.fm)
  spotify?: { linked: boolean; name?: string };
  lastfm_user?: string;
  card_style?: CardStyle; // en-têtes des cases
  sound_file?: { name: string; v: number; seconds: number } | null; // son de réveil envoyé du téléphone
  music_seconds?: 30 | 60 | 120 | 240;
  now_playing?: { title: string; artist: string; app: string; at: string } | null;
  battery_history?: [number, number][]; // un point par heure [secondes, %], 2 recharges au plus
};
export type AutoDark = "off" | "sun";
export type CleanMinutes = 15 | 60 | 240;
export type BirthdayDisplay = "wake" | "day" | "never";
export type Birthday = { id: string; name: string; day: number; month: number; year?: number | null };
// Un mail non lu reçu sur le téléphone : expéditeur et objet seulement
export type MailItem = { key: string; sender: string; subject: string; app: string; at: number };
// Une conversation non lue (WhatsApp, Messages, Telegram…) : qui, le dernier message, combien
export type MessageItem = { key: string; who: string; sender: string; text: string; app: string; count: number; at: number };
// Une tâche de la maison : son nom et ses jours (0 = lundi)
export type Chore = { t: string; days: number[] };
export type AgendaEvent = { title: string; start: number; end?: number | null; all_day: boolean };
export type AgendaItem = { time: string; day: string; title: string; label: string };
export type ClockView = { epoch: number; utc_offset: number; time: string; date: string; city: string; timezone: string };
export type DashboardView = {
  display_mode?: DisplayMode;
  clock_style?: ClockStyle;
  battery_display?: BatteryDisplay;
  clock_options?: ClockOptions;
  transport_dark?: boolean;
  transport_count?: number;
  battery?: { level: number | null; bars: number | null; low: boolean; estimate?: BatteryEstimate };
  pause_minutes_left?: number | null;
  alarms?: Alarm[];
  screen_schedule?: ScreenSchedule;
  message?: DeviceMessage | null;
  disruption?: string | null;
  clock?: ClockView;
  alarm?: Alarm;
  transit?: TransitEntry[];
  profile: ProfileKey;
  configured: boolean;
  time: string;
  city: string;
  timezone: string;
  weather_mode: WeatherMode;
  departures_count: number;
  widgets?: ResolvedWidget[];
  night?: { time: string; date: string; wake: string; label?: string; tomorrow?: { min: number; max: number; icon: string } | null } | null;
  widgets_custom?: boolean;
  message_history?: string[];
  layout?: "week" | "weekend" | "home";
  weekend_enabled?: boolean;
  home_enabled?: boolean;
  cards?: CardStyle; // style des cases de cet écran
  alerts?: Alert[];
  alert_banner?: Alert | null;
  info_bar?: InfoBar | null; // 10.0 : remplace alert_banner (et le mot du jour : « band ») sur l'objet 24 et plus
  london_light?: boolean; // style Londres sur fond blanc
  gare?: { id?: string; name: string; rows: { time: string; type: string; number: string; dest: string; platform: string; hint?: string; delay: number; cancelled: boolean }[]; demo?: boolean; board?: "departs" | "arrivees"; trains?: "tous" | "grandes" | "rer" } | null;
  state: "ok" | "no_metro" | "not_configured";
  toggles: Toggles;
  quiet_start: string;
  quiet_end: string;
  quiet_now: boolean;
  /** V13 (point 12) : « Voir sur l'écran maintenant » : minutes avant que la nuit reprenne */
  night_skip_left?: number | null;
  screen_on: boolean;
  walk: { minutes: number; margin: number; pace: Pace; total: number };
  station?: string;
  line?: Line;
  direction?: string | null;
  next_minutes?: number;
  next_time?: string;
  leave_in_minutes?: number | null;
  following?: string[];
  skipped?: string | null;
  weather?:
    | (WeatherPoint & {
        day?: { min: number; max: number; weather_code: number; icon: string };
        halves?: WeatherPoint[];
        hourly?: WeatherPoint[];
        precip?: string | null; // « Pluie vers 17h »
      })
    | null;
  demo: boolean;
  picture?: { kind: "photo" | "drawing"; v: number; path: string } | null;
  music?: { text: string; app: string; until: number } | null; // « En écoute » : bandeau du morceau en cours
  day_band?: string | null;
  agenda_next?: AgendaItem[];
  birthdays_today?: { name: string; age?: number | null }[];
  sun?: { rise: string; set: string; night: boolean } | null;
  moon?: { age: number; index: number; name: string; illumination: number } | null;
  away?: { until: number; text: string } | null;
  device: { battery_level: number | null; wifi_ok: boolean | null; last_seen: string | null; online: boolean | null; paired: boolean };
};

export const PACE_KMH: Record<Pace, number> = { relaxed: 3.5, normal: 4.8, fast: 6 };
export const PACE_LABEL: Record<Pace, string> = { relaxed: "Tranquille", normal: "Normale", fast: "Rapide" };

export function walkMinutes(distanceM: number, pace: Pace) {
  return Math.max(1, Math.ceil((distanceM * 1.3) / ((PACE_KMH[pace] * 1000) / 60)));
}

// Code PIN de l'objet (facultatif) : gardé dans le trousseau du téléphone, un par objet, envoyé à chaque requête.
export class PinError extends Error {
  locked: boolean;
  constructor(locked: boolean) {
    super(locked ? "PIN_LOCKED" : "PIN_REQUIRED");
    this.locked = locked;
  }
}
const pinMem: Record<string, string> = {};
export async function getPin(id: string) {
  if (pinMem[id] == null) pinMem[id] = String((await storage.secureGet(`pin_${id}`, "")) ?? "");
  return pinMem[id];
}
export async function setPin(id: string, pin: string) {
  pinMem[id] = pin;
  if (pin) await storage.secureSet(`pin_${id}`, pin);
  else await storage.secureRemove(`pin_${id}`);
  syncTile().catch(quiet("api:804"));
}
// Tuile « Pause de l'écran » du volet rapide d'Android : l'objet en cours et son code PIN
export async function syncTile() {
  const id = await ensureDeviceId();
  setTileConfig(BASE, id, await getPin(id));
}
export async function sendNowPlaying(title: string, artist: string, app: string) {
  const id = await ensureDeviceId();
  return api(`/devices/${id}/now_playing`, { method: "PUT", body: JSON.stringify({ title, artist, app }) });
}
export function isPinError(e: unknown): e is PinError {
  return e instanceof PinError || (e as any)?.message === "PIN_REQUIRED" || (e as any)?.message === "PIN_LOCKED";
}

// Compte (facultatif) : son jeton est gardé dans le trousseau et envoyé à chaque requête.
let tokenMem: string | null | undefined;
// 8.0 : le jeton du compte est gardé dans le coffre du téléphone et, en secours, dans le stockage ordinaire — sur certains
// téléphones (Xiaomi…), le coffre refuse d'écrire ou se vide après une mise à jour, et l'on se retrouvait déconnecté
export async function getToken(): Promise<string | null> {
  if (tokenMem === undefined) {
    const sec = String((await storage.secureGet("account_token", "")) ?? "");
    tokenMem = sec || String((await storage.getItem("account_token_b", "")) ?? "") || null;
  }
  return tokenMem;
}
export async function setToken(t: string | null) {
  tokenMem = t;
  if (t) {
    await storage.secureSet("account_token", t);
    await storage.setItem("account_token_b", t);
  } else {
    await storage.secureRemove("account_token");
    await storage.removeItem("account_token_b");
  }
  // V14 (sécurité) : un autre compte (ou plus de compte) : l'appli redemande tout de suite au serveur qui est
  // l'organisateur, au lieu de garder 5 minutes la réponse du compte d'avant (la Vue admin restait visible)
  queryClient.removeQueries({ queryKey: ["beta-state"] });
}
// Erreur du serveur avec son message (« E-mail ou mot de passe incorrect »…)
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, init?: RequestInit & { timeout?: number }): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeout ?? 15000);
  try {
    // V10 (relecture) : le code PIN de l'écran que vise la demande (« /devices/K7Q2ZP/… »), pas forcément celui ouvert :
    // un réglage mis en attente hors ligne pour un autre écran partait avec le mauvais code et bloquait toute la file
    const target = pinTarget(path) ?? deviceIdMem;
    const pin = target ? await getPin(target) : "";
    const tok = await getToken();
    let res: Response;
    const go = () =>
      fetch(`${BASE}${path}`, {
        ...init,
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", ...(pin ? { "X-Pin": pin } : {}), ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(init?.headers || {}) },
      });
    try {
      try {
        res = await go();
      } catch (e) {
        // V14 (NET-01, 21/12, Malo : « le réseau saute assez souvent… il faut que j'enlève puis que je remette ma
        // connexion ») : une demande de lecture qui échoue tout de suite (une connexion gardée ouverte mais morte après
        // un passage Wi-Fi ↔ 4G) est refaite une fois sur une connexion neuve, avant de conclure quoi que ce soit
        if (ctrl.signal.aborted || (init?.method && init.method !== "GET")) throw e;
        await new Promise((r) => setTimeout(r, 300));
        res = await go();
      }
    } catch (e) {
      // V14 (NET-01) : une réponse trop lente n'est pas une absence de réseau. Le délai dépassé, on demande au serveur
      // un simple « ping » : s'il répond, le réseau est là (c'est la demande qui était lente) ; sinon, hors ligne.
      // Avant, chaque réponse lente affichait « Pas de réseau » sur la carte.
      if (ctrl.signal.aborted) checkNetSoon();
      else setNetDown(true); // V13, point 7 : pas de réponse du tout (réseau coupé, serveur injoignable)
      throw e;
    }
    setNetDown(false);
    if (!res.ok) {
      let detail = "";
      try {
        const j = await res.json();
        detail = typeof j?.detail === "string" ? j.detail : "";
      } catch {}
      // V10 : l'écran du code seulement si le serveur parle vraiment du code PIN (voir src/pinStatus.ts)
      const kind = pinKind(path, res.status, detail);
      if (kind) throw new PinError(kind === "locked");
      throw new ApiError(res.status, detail || `HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

// V14 (NET-01) : après une demande trop lente, un « ping » court (un seul à la fois) dit si le réseau est là
let checking = false;
function checkNetSoon() {
  if (checking) return;
  checking = true;
  const c = new AbortController();
  const h = setTimeout(() => c.abort(), 5000);
  fetch(`${BASE}/ping`, { signal: c.signal })
    .then(() => setNetDown(false), () => setNetDown(true))
    .finally(() => ((checking = false), clearTimeout(h)));
}

// V13, point 7 : une page qui montre l'état du réseau (Réglages › Hors ligne, le bandeau des réglages) le vérifie elle-même
// en ouvrant — une petite demande au serveur, au plus toutes les 20 s (avant, « Connecté » restait affiché tant
// qu'aucune autre demande n'avait échoué)
let probedAt = 0;
export async function probeNet() {
  if (Date.now() - probedAt < 20000) return;
  probedAt = Date.now();
  await api("/ping", { timeout: 6000 }).catch(quiet("api:897"));
}

// État du serveur : horaires en temps réel (clé PRIM acceptée) ou démonstration
export type ServerStatus = {
  live: boolean;
  prim_key: boolean;
  prim_ok: boolean | null;
  prim_at: string | null;
  reason: string | null;
  // V13 : aussi l'info trafic et la requête globale (rames en direct), quotas lus chez PRIM
  usage: { passages: number; navitia: number; trafic?: number; global?: number };
  quota: { passages: number; navitia: number; trafic?: number; global?: number };
  db: boolean;
};
export const fetchStatus = (check = false) => api<ServerStatus>(`/status${check ? "?check=true" : ""}`);
export function useServerStatus() {
  return useQuery({ queryKey: ["status"], queryFn: () => fetchStatus(false), staleTime: 60000, retry: 2 });
}

// ---------- device id + local cache
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
let deviceIdMem: string | null = null;

// V10 (relecture) : les appels simultanés du premier lancement partagent une seule lecture (singleFlight) ; avant,
// chacun pouvait tirer son propre code, et l'appli changeait de code au lancement suivant
// V14 (AUTH-01) : un code tiré au hasard (premier lancement, ou juste après une déconnexion) reste « en attente » : gardé
// en mémoire seulement, il ne devient un écran (sur le serveur et sur ce téléphone) qu'avec « Commencer » (registerDevice)
// ou en rejoignant un écran. Avant, chaque ouverture et chaque déconnexion laissaient un écran vide sur le serveur.
let freshId = false;
const loadDeviceId = singleFlight(async () => {
  const saved = await storage.getItem("device_id", "");
  let id: string = typeof saved === "string" ? saved : "";
  if (!id && !deviceIdMem) {
    id = Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
    freshId = true;
  }
  if (!deviceIdMem) deviceIdMem = id; // un écran choisi entre-temps (activateDevice) garde la main
  return deviceIdMem;
});
// true : ce téléphone n'a pas encore d'écran (Bienvenue, sans rien créer)
export async function isFreshDevice(): Promise<boolean> {
  await ensureDeviceId();
  return freshId;
}
export function useFreshDevice() {
  return useQuery({ queryKey: ["freshDevice"], queryFn: isFreshDevice, staleTime: Infinity });
}
// « Commencer » : le code en attente devient l'écran de ce téléphone (créé sur le serveur)
export async function registerDevice(): Promise<Device> {
  const id = await ensureDeviceId();
  await storage.setItem("device_id", id);
  freshId = false;
  queryClient.setQueryData(["freshDevice"], false);
  return queryClient.fetchQuery({ queryKey: ["device"], queryFn: fetchDevice, staleTime: 0 });
}
export async function ensureDeviceId(): Promise<string> {
  if (deviceIdMem) return deviceIdMem;
  return loadDeviceId();
}

export async function cacheDevice(d: Device) {
  await storage.setItem("device_cache", JSON.stringify(d));
}

async function loadCachedDevice(): Promise<Device | null> {
  const s = await storage.getItem("device_cache", "");
  if (!s || typeof s !== "string") return null;
  try {
    return JSON.parse(s) as Device;
  } catch {
    return null;
  }
}

// Démarrage instantané : on affiche tout de suite les dernières données connues ; le serveur répond ensuite.
// (Offre gratuite de Render : le serveur s'endort après 15 min et met jusqu'à une minute à se réveiller.)
export async function primeFromCache() {
  if (BACKEND) fetch(`${BACKEND}/health`).catch(quiet("api:975")); // on le réveille dès l'ouverture
  await startOfflineCache().catch(quiet("api:976")); // V13, point 7 : le reste de l'appli, gardé pour le hors ligne
  const d = await loadCachedDevice();
  if (!d) return;
  queryClient.setQueryData(["device"], d, { updatedAt: 1 }); // « périmé » : rechargé aussitôt en arrière-plan
  const raw = await storage.getItem("dash_cache", "");
  if (!raw || typeof raw !== "string") return;
  try {
    const { key, data } = JSON.parse(raw);
    if (Array.isArray(key) && data) queryClient.setQueryData(key, data, { updatedAt: 1 });
  } catch {
    // cache illisible : on attend le serveur
  }
}
// V14 (AUTH-04) : le lancement attend au plus 8 s. S'il reste l'écran gardé sur ce téléphone, l'accueil s'ouvre avec
// lui (la demande au serveur continue et le remplace à son arrivée) ; sinon « Pas de connexion ». Renvoie true s'il y en avait un.
export async function showCachedDevice(): Promise<boolean> {
  if (queryClient.getQueryData(["device"])) return true;
  const c = await loadCachedDevice().catch(() => null);
  if (!c) return false;
  if (!queryClient.getQueryData(["device"])) queryClient.setQueryData(["device"], c, { updatedAt: 1 });
  return true;
}
export function cacheDashboard(key: unknown[], data: DashboardView) {
  storage.setItem("dash_cache", JSON.stringify({ key, data })).catch(quiet("api:999"));
}

export function useDeviceId() {
  return useQuery({ queryKey: ["deviceId"], queryFn: ensureDeviceId, staleTime: Infinity });
}

export async function fetchDevice(): Promise<Device> {
  const id = await ensureDeviceId();
  try {
    // V13, point 7 : les réglages changés hors ligne partent d'abord ; s'il en reste en attente, l'appli garde ce qu'elle
    // montre (sinon l'objet relu au retour du réseau remettait l'ancien écran le temps de l'envoi)
    if (ops?.length) await flushWrites().catch(() => false);
    const d = await api<Device>(`/devices/${id}`, { method: "POST" });
    if (ops?.length) {
      const c = await loadCachedDevice();
      if (c && c.device_id === d.device_id) return c;
    }
    await cacheDevice(d);
    setSearchBias(homeAddress(d)); // 8.0 : les adresses cherchées autour de chez vous d'abord
    return d;
  } catch (e) {
    if (isPinError(e)) throw e; // l'accueil demande le code
    // 10.0 : écran supprimé (ici ou sur un autre téléphone) : il quitte la liste et un autre devient l'écran courant
    // (s'il n'en reste aucun : un nouveau code, comme au premier lancement)
    if ((e as ApiError)?.status === 410) {
      await dropDevice(id);
      if (freshId) throw e; // plus aucun écran : Bienvenue (voir dropDevice), sans en créer un
      return fetchDevice();
    }
    const c = await loadCachedDevice();
    if (c) return c;
    throw e;
  }
}

export function useDevice() {
  const fresh = useFreshDevice().data;
  return useQuery({ queryKey: ["device"], queryFn: fetchDevice, staleTime: 30000, enabled: fresh === false, retry: (n: number, e: unknown) => !isPinError(e) && n < 2 });
}

export async function updateDevice(body: {
  active_profile?: ProfileKey;
  profile_key?: ProfileKey;
  profile?: Partial<Profile>;
  auto_switch?: boolean;
  work_start?: string;
  work_end?: string;
  display_mode?: DisplayMode;
  clock_style?: ClockStyle;
  battery_display?: BatteryDisplay;
  clock_options?: ClockOptions;
  transport_dark?: boolean;
  home_enabled?: boolean;
  home_cards?: CardStyle;
  mail_on?: boolean;
  messages_on?: boolean;
  messages_text?: boolean;
  screen_corners?: ScreenCorners;
  refresh_minutes?: RefreshMinutes;
  pause_minutes?: number; // 0 = reprendre
  night_skip_minutes?: number; // V13 : la nuit, montrer l'écran n minutes (0 : la nuit reprend)
  alarm?: Alarm;
  alarms?: Alarm[];
  screen_schedule?: ScreenSchedule;
  message_text?: string; // "" = effacer
  message_forget?: string[]; // V14 (point 7) : oublier ces messages récents
  message_forget_all?: boolean; // … ou tous
  message_minutes?: number;
  message_sender?: string;
  auto_dark?: AutoDark;
  clean_minutes?: CleanMinutes;
  birthdays?: Birthday[];
  birthday_display?: BirthdayDisplay;
  agenda?: AgendaEvent[];
  agenda_on_screen?: boolean;
  info_alerts?: boolean;
  info_lead?: InfoLead;
  away_until?: string; // "" = fin de l'absence
  away_alarms?: boolean;
  show_qr?: boolean;
  firmware_update?: boolean;
  new_pin?: string; // "" = retirer le code
  message_forever?: boolean;
  screen_font?: ScreenFont;
  transport_style?: BoardStyle;
  london_light?: boolean;
  gare?: { id: string; name: string; board?: "departs" | "arrivees"; trains?: "tous" | "grandes" | "rer" } | null;
  battery_style?: BatteryShape;
  battery_percent?: boolean;
  sound?: Sound;
  sound_test?: boolean;
  message_daily?: DailyMessage;
  quote_of_day?: boolean;
  photo_when?: PhotoWhen;
  photo_start?: string;
  photo_end?: string;
  labo_fireflies?: boolean;
  labo_ink?: boolean;
  follow_phone_alarm?: boolean;
  screen_text?: "normal" | "grand";
  text_step?: number; // 10.0 : taille du texte de l'objet, 6 crans (0 ou absent : d'après screen_text)
  bold_digits?: boolean; // 10.0 : grands chiffres plus gras
  light_sensor?: boolean;
  music_band?: boolean;
  music_seconds?: 30 | 60 | 120 | 240;
  card_style?: CardStyle;
  clean_now?: boolean; // V11 suite, point 6 : « Rafraîchir »
}) {
  const id = await ensureDeviceId();
  const d = await api<Device>(`/devices/${id}`, { method: "PUT", body: JSON.stringify(body) });
  queryClient.setQueryData(["device"], d);
  await cacheDevice(d);
  return d;
}

// ---------- photo de la semaine, dessin du téléphone (convertis en noir et blanc par le serveur)
async function deviceCall(path: string, method: "PUT" | "DELETE", body?: unknown) {
  const id = await ensureDeviceId();
  const d = await api<Device>(`/devices/${id}${path}`, { method, body: body ? JSON.stringify(body) : undefined, timeout: 45000 });
  queryClient.setQueryData(["device"], d);
  queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  await cacheDevice(d);
  return d;
}
export const uploadPhoto = (image: string, when?: Exclude<PhotoWhen, "off">) => deviceCall("/photo", "PUT", { image, when });
export const removePhoto = () => deviceCall("/photo", "DELETE");
// 10.0 (easter egg) : 7 touchers sur la version : l'objet montre un tableau de gare à palettes pendant une minute
export async function easterFlap() {
  const id = await ensureDeviceId();
  return api<{ ok: boolean; until: number }>(`/devices/${id}/easter`, { method: "POST", body: JSON.stringify({ kind: "flap" }) });
}
// 10.0 (Labo, « Le grain de l'encre ») : jusqu'à 8 photos, une par semaine, tramées avec du grain, l'heure dans un coin
export const uploadWeekPhotos = (images: string[], when?: Exclude<PhotoWhen, "off">) => deviceCall("/photos/week", "PUT", { images, when });
export const removeWeekPhotos = () => deviceCall("/photos/week", "DELETE");
/** La photo de cette semaine (la même que choisit le serveur : numéro de semaine ISO, à tour de rôle). */
export function weekPhotoIndex(count: number, d = new Date()) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const week = Math.ceil(((x.getTime() - Date.UTC(x.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  return count > 0 ? week % Math.min(count, 8) : 0;
}
export type Stroke = { points: number[]; width: 1 | 2 | 3 | 4 };
export type DrawingText = { t: string; x: number; y: number; size: 1 | 2 | 3 | 4 };
export const sendDrawing = (strokes: Stroke[], minutes: number, texts: DrawingText[] = []) => deviceCall("/drawing", "PUT", { strokes, minutes, texts });
export const removeDrawing = () => deviceCall("/drawing", "DELETE");
// Son de réveil choisi sur le téléphone (MP3, WAV…) : converti par le serveur pour le buzzer de l'objet
export const uploadSoundFile = (name: string, audio: string) => deviceCall("/sound_file", "PUT", { name, audio });
export const removeSoundFile = () => deviceCall("/sound_file", "DELETE");
export async function pictureSource(kind: "photo" | "drawing" | `week${number}`, v?: number | null) {
  const id = await ensureDeviceId();
  const pin = await getPin(id);
  return { uri: `${BASE}/devices/${id}/picture/${kind}.png?v=${v ?? 0}`, headers: pin ? { "X-Pin": pin } : undefined };
}

// ---------- réinitialiser l'appli : ce téléphone oublie tout (l'objet garde ses réglages, sur le serveur)
export async function forgetEverything() {
  const list = await myDevices().catch(() => [] as MyDevice[]);
  for (const x of list) await storage.secureRemove(`pin_${x.id}`).catch(quiet("api:1158"));
  if (deviceIdMem) await storage.secureRemove(`pin_${deviceIdMem}`).catch(quiet("api:1159"));
  for (const k of Object.keys(pinMem)) delete pinMem[k];
  deviceIdMem = null;
  await setToken(null).catch(quiet("api:1162")); // déconnecté du compte (le compte, lui, reste)
  await AsyncStorage.clear();
  queryClient.clear();
}

// V14 (sécurité, point 11) : « Se déconnecter » ne garde rien du compte sur ce téléphone — ses écrans (et leurs codes
// PIN), leurs copies en mémoire, les trajets récents et suivis, l'agenda relayé, les données du widget, les rappels déjà
// programmés. Restent les réglages de l'appli elle-même (langue, police, couleurs, carte, notifications, bêta). En se
// reconnectant, tout revient du serveur. Avant, un autre compte connecté ensuite reprenait les écrans du précédent.
export const APP_KEYS_KEPT = [
  "lang_pref", "font_pref", "accent_pref", "accent_icons", "a11y_prefs", "app_icon", "tutorial_seen", "tips_seen",
  "install_hint_closed", "updates_auto", "updates_checked_at", "map_look", "map_prefs_v1", "map_offline", "labo_flags",
  "admin_view", "beta_admin_key", "beta_token", "news_seen", "seen_alerts_v2", "notif_prefs", "home_page",
  "phone_shortcuts_v1", "phone_home_v1", "board_opts_v1", "glide_params", "journey_margin", "trip_warn_prefs_v1",
  "home_bg_v1", // V14 : Réglages › Apparence › Fond de l'accueil (le plan lui-même, « home_plan_v1 », part avec le compte)
];
export async function forgetAccountData(ids: string[]) {
  const list = await myDevices().catch(() => [] as MyDevice[]);
  for (const id of new Set([...ids, ...list.map((x) => x.id), ...(deviceIdMem ? [deviceIdMem] : [])])) {
    await storage.secureRemove(`pin_${id}`).catch(quiet("api:1181"));
    delete pinMem[id];
  }
  deviceIdMem = null;
  freshId = false;
  const keys = await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]);
  await AsyncStorage.multiRemove(keys.filter((k) => !APP_KEYS_KEPT.includes(k))).catch(quiet("api:1187"));
  try {
    const N = await import("expo-notifications");
    await N.cancelAllScheduledNotificationsAsync();
  } catch {
    /* web, ou pas de permission */
  }
  queryClient.clear();
}

// ---------- adresses et lieux (8.0)
// L'ancienne Base Adresse (api-adresse.data.gouv.fr) a fermé : les adresses françaises passent par son successeur
// (Géoplateforme de l'IGN), et tout le reste — lieux connus, sommets, stations de ski, rues de village, l'étranger —
// par Photon (OpenStreetMap). Les deux en même temps ; les résultats proches de vous d'abord, la France et ses voisins
// avant le reste du monde. Sans clé.
export type AddressResult = Address & { id: string; street: string; kind?: "address" | "street" | "place" | "city"; cat?: string; cc?: string };

const NEAR_COUNTRIES = new Set(["FR", "MC", "CH", "IT", "BE", "LU", "DE", "ES", "AD"]);
let biasPoint: { lat: number; lon: number } | null = null;
// le point autour duquel on cherche d'abord (l'adresse de l'écran, un lieu choisi, votre position)
export function setSearchBias(p: { lat: number; lon: number } | null | undefined) {
  if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) biasPoint = { lat: p.lat, lon: p.lon };
}

function timeoutFetch(url: string, ms: number) {
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), ms);
  return fetch(url, ctl ? { signal: ctl.signal } : undefined).finally(() => clearTimeout(t));
}

function fromIgn(f: any): AddressResult {
  const p = f.properties;
  const kind = p.type === "housenumber" ? "address" : p.type === "street" ? "street" : p.type === "municipality" ? "city" : "place";
  return {
    id: `ign:${p.id ?? f.geometry.coordinates.join(",")}`,
    street: p.name,
    label: p.name,
    city: [p.postcode, p.city].filter(Boolean).join(" "),
    lon: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
    kind,
  };
}
async function searchIgn(q: string, near: { lat: number; lon: number } | null): Promise<AddressResult[]> {
  const bias = near ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}` : "";
  const res = await timeoutFetch(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=5&autocomplete=1${bias}`, 3500);
  if (!res.ok) return [];
  return ((await res.json()).features || []).filter((f: any) => (f.properties?.score ?? 1) > 0.35).map(fromIgn);
}

function fromPhoton(f: any): AddressResult & { cc: string } {
  const p = f.properties;
  const house = p.housenumber && p.street ? `${p.housenumber} ${p.street}` : null;
  const kind = p.type === "house" && house && !p.name ? "address" : p.type === "street" ? "street" : p.type === "city" || p.type === "district" || p.type === "locality" ? "city" : "place";
  const title = p.name || house || p.street || p.city || "";
  const where = [p.name && house ? house : null, p.postcode, p.city && p.city !== title ? p.city : null, p.countrycode && p.countrycode !== "FR" ? p.country : null].filter(Boolean).join(" ");
  return { id: `osm:${p.osm_type}${p.osm_id}`, street: title, label: title, city: where, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], kind, cc: p.countrycode || "" };
}
async function searchPhoton(q: string, near: { lat: number; lon: number } | null) {
  const bias = near ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}&location_bias_scale=0.3` : "";
  const res = await timeoutFetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr${bias}`, 4500);
  if (!res.ok) return [];
  return ((await res.json()).features || []).map(fromPhoton);
}

const normA = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// L'icône d'un lieu trouvé (9.0) : un sommet, un lac, un monument, une gare…
const FOUND_ICONS: Record<string, string> = {
  peak: "mountain", water: "waves", nature: "trees", monument: "landmark", station: "train-front", airport: "plane",
  school: "graduation-cap", health: "hospital", sport: "dumbbell", shop: "shopping-bag", food: "utensils",
  city: "building-2", street: "signpost", address: "house", place: "map-pin",
};
export const placeIcon = (a: { cat?: string; kind?: string }) => FOUND_ICONS[a.cat ?? ""] ?? (a.kind === "city" ? "building-2" : a.kind === "street" ? "signpost" : a.kind === "address" ? "house" : "map-pin");

// 9.0 : la recherche passe par le serveur (IGN adresses + IGN lieux + OpenStreetMap, classés ensemble : geo.py) ; si le
// serveur ne répond pas, l'ancienne recherche directe prend le relais
// V14, point 1 : `fast` demande au serveur de répondre au bout de 2 s avec ce qui est arrivé (voir geo_search)
export async function searchAddress(q: string, near?: { lat: number; lon: number } | null, fast = false): Promise<AddressResult[]> {
  const at = near ?? biasPoint;
  // Photon (OpenStreetMap) refuse parfois le serveur, hébergé chez Render avec beaucoup d'autres : le téléphone lui
  // demande donc aussi, en même temps, et passe ses réponses au serveur s'il le faut pour tout classer ensemble
  const mine = Promise.all([photonRaw(q, at, 0.3), photonRaw(q, at, 0.6, 9)]).catch(() => [[], []] as unknown[][]);
  try {
    const where = at ? `&lat=${at.lat.toFixed(4)}&lon=${at.lon.toFixed(4)}` : "";
    const r = await api<{ results: AddressResult[]; sources?: { osm: boolean } }>(`/geo/search?q=${encodeURIComponent(q.trim())}${where}&lang=${getLang()}${fast ? "&fast=1" : ""}`, { timeout: 8000 });
    if (r?.sources && !r.sources.osm) {
      const [nearF, knownF] = await mine;
      if (nearF.length || knownF.length) {
        const r2 = await api<{ results: AddressResult[] }>("/geo/search", {
          method: "POST",
          timeout: 8000,
          body: JSON.stringify({ q: q.trim(), lat: at?.lat ?? null, lon: at?.lon ?? null, lang: getLang(), near: nearF, known: knownF, ...(fast ? { fast: true } : {}) }),
        }).catch(() => null);
        if (r2?.results?.length) return r2.results;
      }
    }
    if (r?.results?.length) return r.results;
  } catch {}
  return searchAddressDirect(q, at);
}
// Les réponses brutes de Photon (pour le classement du serveur)
async function photonRaw(q: string, near: { lat: number; lon: number } | null, scale: number, zoom?: number): Promise<unknown[]> {
  const lg = ["fr", "en", "de", "it"].includes(getLang()) ? `&lang=${getLang()}` : "";
  const b = near ? `&lat=${near.lat.toFixed(4)}&lon=${near.lon.toFixed(4)}&location_bias_scale=${scale}` : "";
  const res = await timeoutFetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q.trim())}&limit=10${lg}${b}${zoom ? `&zoom=${zoom}` : ""}`, 5000);
  if (!res.ok) return [];
  const j = await res.json();
  return Array.isArray(j?.features) ? j.features.slice(0, 12) : [];
}
async function searchAddressDirect(q: string, near?: { lat: number; lon: number } | null): Promise<AddressResult[]> {
  const at = near ?? biasPoint;
  const [ign, osm] = await Promise.all([searchIgn(q, at).catch(() => [] as AddressResult[]), searchPhoton(q, at).catch(() => [] as (AddressResult & { cc: string })[])]);
  if (!ign.length && !osm.length) {
    // rien du tout : le réseau, ou une faute de frappe ; un dernier essai sans le numéro (« 8 rue charles banaudi »)
    const bare = q.replace(/^\s*\d+\s*(bis|ter)?\s*,?\s*/i, "");
    if (bare !== q && bare.length >= 3) return searchAddressDirect(bare, near);
    return [];
  }
  // la France et ses voisins d'abord ; loin (Canada, Belgique…) seulement s'il n'y a rien d'autre
  const osmL: AddressResult[] = osm;
  const nearby = osmL.filter((x) => NEAR_COUNTRIES.has(x.cc ?? ""));
  const others = osmL.filter((x) => !NEAR_COUNTRIES.has(x.cc ?? ""));
  const merged: AddressResult[] = [];
  const add = (a: AddressResult) => {
    // le même endroit trouvé deux fois (IGN et OpenStreetMap) : une seule ligne
    if (merged.some((o) => normA(o.label) === normA(a.label) && haversine(o.lat, o.lon, a.lat, a.lon) < 300)) return;
    merged.push(a);
  };
  const dist = (a: AddressResult) => (at ? haversine(at.lat, at.lon, a.lat, a.lon) : 0);
  // une adresse précise (numéro) d'abord, puis par distance
  const pool = [...ign, ...nearby].sort((a, b) => (a.kind === "address" ? 0 : 1) - (b.kind === "address" ? 0 : 1) || dist(a) - dist(b));
  // un numéro demandé : les résultats qui l'ont passent devant
  const num = /^\s*(\d+)/.exec(q)?.[1];
  if (num) pool.sort((a, b) => (a.label.startsWith(num) ? 0 : 1) - (b.label.startsWith(num) ? 0 : 1));
  pool.forEach(add);
  if (merged.length < 3) others.forEach(add);
  return merged.slice(0, 8).map(({ cc, ...a }: any) => a);
}

export async function reverseAddress(lat: number, lon: number): Promise<AddressResult> {
  try {
    const res = await timeoutFetch(`https://data.geopf.fr/geocodage/reverse?lon=${lon}&lat=${lat}&limit=1`, 3500);
    const j = await res.json();
    if (j.features?.length) return { ...fromIgn(j.features[0]), lat, lon };
  } catch {}
  try {
    const res = await timeoutFetch(`https://photon.komoot.io/reverse?lon=${lon}&lat=${lat}&lang=fr`, 4000);
    const j = await res.json();
    if (j.features?.length) {
      const { cc, ...a } = fromPhoton(j.features[0]);
      return { ...a, lat, lon };
    }
  } catch {}
  return { id: "me", street: "Ma position", label: "Ma position", city: "", lat, lon };
}

// ---------- carte (8.0) : les stations autour d'un point, avec leurs lignes
export type MapStop = { id: string; name: string; lat: number; lon: number; distance_m: number; modes: TransitMode[]; lines: Line[] };
// split (V14, UX-31) : la carte veut les arrêts de bus à part des stations ; les listes (Mes lieux) gardent un nom par lieu
export const fetchMapStops = (lat: number, lon: number, r: number, split = false) =>
  api<{ stations: MapStop[] }>(`/map/stops?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&r=${Math.round(r)}${split ? "&split=1" : ""}`, { timeout: 20000 });

export function weatherIcon(code?: number | null) {
  if (code == null) return "sun" as const;
  if (code === 0) return "sun" as const;
  if (code <= 2) return "cloud-sun" as const;
  if (code === 3) return "cloud" as const;
  if (code === 45 || code === 48) return "cloud-fog" as const;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "cloud-snow" as const;
  if (code >= 95) return "cloud-lightning" as const;
  return "cloud-rain" as const;
}


// ---------- partage avec la famille : plusieurs téléphones règlent le même objet
export async function joinDevice(code: string, name: string, pin = ""): Promise<Device> {
  const id = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(id)) throw new Error("Code à 6 caractères");
  if (pin) await setPin(id, pin);
  // l'écran déjà réglé sur ce téléphone reste dans « Mes écrans » (pas celui, vide, d'une première ouverture)
  const cur = queryClient.getQueryData<Device>(["device"]);
  if (cur?.profiles?.home?.station || cur?.profiles?.work?.station) await rememberDevice(await ensureDeviceId());
  const prev = deviceIdMem;
  deviceIdMem = id; // pour que le code PIN de cet objet parte avec la requête
  let d: Device;
  try {
    d = await api<Device>(`/devices/${id}/members`, { method: "POST", body: JSON.stringify({ name }) });
  } catch (e) {
    deviceIdMem = prev;
    throw e;
  }
  await rememberDevice(id);
  await activateDevice(id, d);
  return d;
}

// ---------- plusieurs objets (salon, chambre, bureau…) : la liste est gardée sur ce téléphone
// 10.0 : c'est la seule liste d'écrans de l'appli (accueil, Réglages, Mes écrans, Compte, mode tableau) ; un écran
// supprimé en sort partout (dropDevice), et le serveur dit lesquels l'ont été ailleurs (useScreenStates).
export type MyDevice = { id: string; name: string };
async function storedDevices(): Promise<MyDevice[]> {
  const raw = await storage.getItem("my_devices", "[]");
  try {
    const list = JSON.parse(String(raw));
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === "string") : [];
  } catch {
    return [];
  }
}
export async function myDevices(): Promise<MyDevice[]> {
  const list = await storedDevices();
  const cur = await ensureDeviceId();
  if (!list.some((x) => x.id === cur)) list.unshift({ id: cur, name: "Mon écran" });
  return list;
}
export async function saveMyDevices(list: MyDevice[]) {
  await storage.setItem("my_devices", JSON.stringify(list));
  queryClient.setQueryData(["myDevices"], list);
}
export async function rememberDevice(id: string, name?: string) {
  const list = await myDevices();
  const isNew = !list.some((x) => x.id === id);
  if (isNew) list.push({ id, name: name || `Écran ${list.length + 1}` });
  await saveMyDevices(list);
  if (isNew) linkToAccount(id, list.find((x) => x.id === id)?.name).catch(quiet("api:1410"));
}
// Connecté à un compte : chaque écran ajouté sur ce téléphone y est relié (on le retrouvera partout)
export async function linkToAccount(id: string, name?: string) {
  if (!(await getToken())) return null;
  const acc = await api(`/account/devices`, { method: "POST", body: JSON.stringify({ device_id: id, name: name ?? "" }), headers: { "X-Pin": await getPin(id) } });
  queryClient.setQueryData(["account"], acc);
  return acc;
}
export async function renameMyDevice(id: string, name: string) {
  await saveMyDevices((await myDevices()).map((x) => (x.id === id ? { ...x, name: name.trim() || x.name } : x)));
}
export async function forgetMyDevice(id: string) {
  await saveMyDevices((await myDevices()).filter((x) => x.id !== id));
}
async function activateDevice(id: string, d?: Device) {
  await storage.setItem("device_id", id);
  deviceIdMem = id;
  freshId = false;
  queryClient.setQueryData(["freshDevice"], false);
  queryClient.setQueryData(["deviceId"], id);
  if (d) {
    queryClient.setQueryData(["device"], d);
    await cacheDevice(d);
  } else {
    queryClient.removeQueries({ queryKey: ["device"] });
    await storage.removeItem("device_cache");
  }
  await storage.removeItem("dash_cache");
  queryClient.invalidateQueries();
}
// V14 (AUTH-01) : l'écran visé est lu AVANT de basculer, pour que l'accueil garde l'ancien jusqu'à l'arrivée du nouveau
// (avant, le cache était vidé d'abord : accueil vide le temps de la réponse, voire pour de bon sans réseau). Sans réponse
// (hors ligne, code PIN demandé) : comme avant, l'accueil le lit lui-même et demande le code s'il le faut.
async function peekDevice(id: string): Promise<Device | undefined> {
  try {
    const d = await api<Device>(`/devices/${id}`, { method: "POST" });
    return d?.device_id === id ? d : undefined;
  } catch {
    return undefined;
  }
}
export async function switchDevice(id: string) {
  await rememberDevice(id);
  const d = await peekDevice(id);
  await activateDevice(id, d);
  if (d) setSearchBias(homeAddress(d));
  syncTile().catch(quiet("api:1457"));
  markLastDevice(id);
}
// V11 suite (point 11) : le compte retient le dernier écran ouvert, pour le rouvrir en se connectant ailleurs
let lastMarked: string | null = null;
export function markLastDevice(id: string | null | undefined) {
  if (!id || id === lastMarked) return;
  lastMarked = id;
  getToken()
    .then((tk) => (tk ? api("/account", { method: "PUT", body: JSON.stringify({ last_device: id }) }) : null))
    .then((acc) => acc && queryClient.setQueryData(["account"], acc))
    .catch(() => {
      lastMarked = null;
    });
}
// Nouvel objet : un nouveau code, comme au premier lancement
export async function newDevice(name: string) {
  const id = Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
  await rememberDevice(id, name);
  await activateDevice(id);
  return id;
}
export function useMyDevices() {
  return useQuery({ queryKey: ["myDevices"], queryFn: myDevices, staleTime: Infinity });
}

// ---------- 10.0 : supprimer un écran, vraiment
// Ce téléphone l'oublie entièrement (liste, code PIN, caches, compte en mémoire) ; si c'était l'écran courant, le
// premier qui reste prend sa place, ou un nouveau code s'il n'en reste aucun. Renvoie le nouvel écran courant (ou null).
export async function dropDevice(id: string): Promise<string | null> {
  const list = (await storedDevices()).filter((x) => x.id !== id);
  await saveMyDevices(list);
  delete pinMem[id];
  await storage.secureRemove(`pin_${id}`).catch(quiet("api:1490"));
  queryClient.removeQueries({ queryKey: ["web-dash", id] });
  const acc = queryClient.getQueryData<{ devices: MyDevice[]; shared: MyDevice[] }>(["account"]);
  if (acc) queryClient.setQueryData(["account"], { ...acc, devices: acc.devices.filter((x) => x.id !== id), shared: acc.shared.filter((x) => x.id !== id) });
  if ((await ensureDeviceId()) !== id) return null;
  const next = list[0]?.id ?? Array.from({ length: 6 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
  if (!list[0]) {
    // V14 (AUTH-01) : plus aucun écran : retour sur Bienvenue, le nouveau code en attente (rien de créé sur le serveur)
    await storage.removeItem("device_id");
    await storage.removeItem("device_cache");
    await storage.removeItem("dash_cache");
    deviceIdMem = next;
    freshId = true;
    queryClient.removeQueries({ queryKey: ["device"] });
    queryClient.setQueryData(["deviceId"], next);
    queryClient.setQueryData(["freshDevice"], true);
    return next;
  }
  await activateDevice(next, await peekDevice(next));
  syncTile().catch(quiet("api:1509"));
  return next;
}
// Supprime l'écran sur le serveur (réglages, cases, photo, dessin, son, partages, comptes) puis partout dans l'appli.
// L'objet revient à l'écran d'association à sa prochaine connexion.
export async function deleteScreen(id: string): Promise<string | null> {
  try {
    await api(`/devices/${id}`, { method: "DELETE", headers: { "X-Pin": await getPin(id) } });
  } catch (e) {
    const st = (e as ApiError)?.status;
    if (st !== 404 && st !== 410) throw e; // déjà effacé, ou jamais connu du serveur : il ne reste qu'à l'oublier ici
  }
  return dropDevice(id);
}
// Ce qui disparaîtra avec l'écran (dit dans la feuille « Supprimer… »), et si ce téléphone a le droit de le faire
export type DeviceTraces = {
  places: number;
  lines: number;
  widgets: number;
  alarms: number;
  birthdays: number;
  photo: boolean;
  drawing: boolean;
  sound: boolean;
  members: number;
  shares: number;
  accounts: number;
  google: boolean;
  paired: boolean;
  online: boolean | null;
  minutes_ago: number | null;
  can_delete: boolean;
};
export async function fetchTraces(id: string) {
  return api<DeviceTraces>(`/devices/${id}/traces`, { headers: { "X-Pin": await getPin(id) } });
}
// État de chaque écran de la liste (« à jour », « hors ligne depuis… ») ; ceux supprimés ailleurs quittent la liste
export type ScreenState = {
  id: string;
  status: "ok" | "deleted" | "unknown" | "locked";
  last_seen?: string | null;
  online?: boolean | null;
  minutes_ago?: number | null;
  battery_level?: number | null;
  paired?: boolean;
};
export async function fetchScreenStates(): Promise<Record<string, ScreenState>> {
  const list = await myDevices();
  const pins: Record<string, string> = {};
  for (const d of list) {
    const p = await getPin(d.id);
    if (p) pins[d.id] = p;
  }
  const r = await api<{ screens: ScreenState[] }>("/screens/state", { method: "POST", body: JSON.stringify({ ids: list.map((d) => d.id), pins }) });
  const out: Record<string, ScreenState> = {};
  for (const x of r.screens) out[x.id] = x;
  for (const x of r.screens) if (x.status === "deleted") await dropDevice(x.id);
  return out;
}
export function useScreenStates() {
  const { data: list = [] } = useMyDevices();
  return useQuery({ queryKey: ["screenStates", list.map((d) => d.id).join(",")], queryFn: fetchScreenStates, staleTime: 60000, enabled: list.length > 0 });
}

export async function addMember(name: string) {
  const id = await ensureDeviceId();
  const d = await api<Device>(`/devices/${id}/members`, { method: "POST", body: JSON.stringify({ name }) });
  queryClient.setQueryData(["device"], d);
  return d;
}

export async function removeMember(name: string) {
  const id = await ensureDeviceId();
  const d = await api<Device>(`/devices/${id}/members/${encodeURIComponent(name)}`, { method: "DELETE" });
  queryClient.setQueryData(["device"], d);
  return d;
}

export function alertLabels(a: Alert) {
  return a.line_labels?.length ? a.line_labels.join(", ") : a.line_codes?.length ? `M${a.line_codes.join(", M")}` : "";
}


// ---------------------------------------------------------------- 4.0 : lieux et lignes de l'écran, sans rien perdre
// Chaque changement est une petite demande qui peut être renvoyée sans danger (le serveur la reconnaît). Elle part tout
// de suite ; si le serveur ne répond pas (réseau, serveur qui se réveille), elle attend dans une file gardée sur le
// téléphone et repart toute seule. L'écran de l'appli, lui, change immédiatement.
export type LineIn = {
  id: string;
  station: Station;
  line: Line;
  direction: string | null;
  both_directions: boolean;
  direction_group?: string[];
  walk_minutes?: number;
  place_id?: string | null;
  visible?: boolean;
};
export type LinePatch = Partial<Pick<LineIn, "direction" | "both_directions" | "direction_group" | "walk_minutes" | "visible">> & { place_id?: string };
type Op = { key: string; method: "PUT" | "POST" | "DELETE"; path: string; body?: unknown };
const OPS_KEY = "pending_ops_v1";
let ops: Op[] | null = null;
let flushing = false;
const listeners = new Set<(n: number) => void>();
const notify = () => listeners.forEach((f) => f(ops?.length ?? 0));
// V10 (relecture) : une seule lecture même si plusieurs appels arrivent ensemble (démarrage : envoi de la file, compteur,
// réglage touché) ; avant, chacun pouvait créer sa propre copie de la file — un réglage perdu ou envoyé deux fois
const readOps = singleFlight(async () => {
  let list: Op[] = [];
  try {
    const raw = await storage.getItem(OPS_KEY, "[]");
    const v = JSON.parse(String(raw));
    list = Array.isArray(v) ? (v as Op[]) : [];
  } catch {
    list = [];
  }
  if (!ops) ops = list;
  return ops;
});
async function loadOps(): Promise<Op[]> {
  if (ops) return ops;
  return readOps();
}
const saveOps = () => storage.setItem(OPS_KEY, JSON.stringify(ops ?? []));

export function pendingCount() {
  return ops?.length ?? 0;
}
export function usePendingWrites() {
  const [n, setN] = React.useState(ops?.length ?? 0);
  React.useEffect(() => {
    listeners.add(setN);
    loadOps().then((o) => setN(o.length));
    return () => {
      listeners.delete(setN);
    };
  }, []);
  return n;
}

// Envoie ce qui attend, dans l'ordre. Une demande refusée pour de bon (donnée invalide) est abandonnée ; une panne
// (réseau, serveur) arrête la file jusqu'au prochain essai.
export async function flushWrites(): Promise<boolean> {
  const q = await loadOps();
  if (flushing || !q.length) return !q.length;
  flushing = true;
  try {
    while (q.length) {
      const op = q[0];
      try {
        const d = await api<Device>(op.path, { method: op.method, body: op.body ? JSON.stringify(op.body) : undefined, timeout: 60000 });
        if (d && (d as any).device_id) {
          queryClient.setQueryData(["device"], d);
          await cacheDevice(d);
        }
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
          // refusée (ex. trop de lignes) : on l'abandonne et on relit l'objet tel qu'il est
          queryClient.invalidateQueries({ queryKey: ["device"] });
        } else if (isPinError(e) && pinTarget(op.path) && pinTarget(op.path) !== deviceIdMem) {
          // V10 : code PIN refusé pour un AUTRE écran que celui ouvert : personne ne peut le taper ici, on l'abandonne
          // (avant, elle restait en tête et bloquait pour toujours les réglages suivants)
        } else return false;
      }
      q.shift();
      await saveOps();
      notify();
    }
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    return true;
  } finally {
    flushing = false;
  }
}

async function enqueue(op: Op, optimistic?: (d: Device) => Device) {
  const q = await loadOps();
  const cur = queryClient.getQueryData<Device>(["device"]);
  if (cur && optimistic) {
    const next = optimistic(structuredCloneSafe(cur));
    queryClient.setQueryData(["device"], next);
    cacheDevice(next);
  }
  // la même demande déjà en attente (même ligne, même lieu) : seule la dernière compte
  const i = q.findIndex((o) => o.key === op.key && o.method === op.method);
  // (deux changements d'une même ligne à la suite — lieu puis visibilité… — se cumulent au lieu de s'écraser)
  if (i >= 0 && op.method === "PUT" && q[i].body && op.body && typeof q[i].body === "object") {
    const a = q[i].body as Record<string, any>;
    const b = op.body as Record<string, any>;
    const body = { ...a, ...b };
    if (a.profile && b.profile) body.profile = { ...a.profile, ...b.profile }; // V13 : deux réglages d'un même trajet
    q[i] = { ...op, body };
  }
  else if (i >= 0 && op.method !== "DELETE") q[i] = op;
  else q.push(op);
  await saveOps();
  notify();
  return flushWrites();
}
// V13, point 7 (toute l'appli hors ligne) : un réglage de l'objet changé sans réseau n'est plus annulé. Il reste à
// l'écran, est gardé sur le téléphone et part tout seul au retour du réseau, dans la même file que les lieux et les
// lignes (« Hors ligne · envoyé dès le retour du réseau »). Avant, l'appli relisait l'objet et remettait l'ancien
// réglage : glisser vers un autre écran sans réseau faisait revenir l'aperçu en arrière.
// Les gestes « à l'instant » (son d'essai, rafraîchir, pause de n minutes, code PIN…) ne sont pas gardés : ils
// n'auraient plus de sens une heure plus tard.
const NOW_ONLY = ["sound_test", "clean_now", "firmware_update", "new_pin", "pause_minutes", "night_skip_minutes", "show_qr"];
export const isOfflineError = (e: unknown) =>
  !isPinError(e) && (!(e instanceof ApiError) || e.status >= 500 || e.status === 408 || e.status === 429);
export async function queueDevice(body: Parameters<typeof updateDevice>[0]): Promise<Device | null> {
  try {
    return await updateDevice(body);
  } catch (e) {
    if (!isOfflineError(e) || NOW_ONLY.some((k) => k in body)) throw e;
    const id = await ensureDeviceId();
    const { profile_key, profile, ...top } = body;
    await enqueue({ key: profile_key ? `device:profile:${profile_key}` : "device", method: "PUT", path: `/devices/${id}`, body }, (d) => {
      const n = { ...d, ...(top as object) } as Device;
      if (profile_key && profile) n.profiles = { ...n.profiles, [profile_key]: { ...n.profiles[profile_key], ...profile } };
      return n;
    });
    return null;
  }
}
function structuredCloneSafe<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
const homeOf = (d: Device): Profile => d.profiles.home;

export async function savePlace(p: Place) {
  const id = await ensureDeviceId();
  const { id: pid, ...body } = p;
  return enqueue({ key: `place:${pid}`, method: "PUT", path: `/devices/${id}/places/${pid}`, body }, (d) => {
    const places = [...(d.places ?? [])];
    const i = places.findIndex((x) => x.id === pid);
    if (i >= 0) places[i] = p;
    else places.push(p);
    d.places = places;
    if (places[0]) homeOf(d).address = places[0].address;
    return d;
  });
}
export async function removePlace(pid: string) {
  const id = await ensureDeviceId();
  return enqueue({ key: `place:${pid}`, method: "DELETE", path: `/devices/${id}/places/${pid}` }, (d) => {
    d.places = (d.places ?? []).filter((x) => x.id !== pid);
    for (const x of homeOf(d).extras ?? []) if (x.place_id === pid) x.place_id = null;
    return d;
  });
}
export async function addLine(l: LineIn) {
  const id = await ensureDeviceId();
  return enqueue({ key: `line:${l.id}`, method: "POST", path: `/devices/${id}/lines`, body: { ...l, station: { ...l.station, walk_minutes: undefined } } }, (d) => {
    const p = homeOf(d);
    if (!p.station || !p.line || l.id === MAIN_STOP_ID) {
      Object.assign(p, { station: l.station, line: l.line, direction: l.both_directions ? null : l.direction, both_directions: l.both_directions, direction_group: l.direction_group ?? [], place_id: l.place_id ?? null });
    } else {
      const extras = [...(p.extras ?? [])];
      const x: ExtraStop = { id: l.id, station: l.station, line: l.line, direction: l.both_directions ? null : l.direction, both_directions: l.both_directions, walk_minutes: l.walk_minutes ?? 0, visible: l.visible ?? true, place_id: l.place_id ?? null, direction_group: l.direction_group ?? [] };
      const i = extras.findIndex((e) => e.id === l.id);
      if (i >= 0) extras[i] = x;
      else extras.push(x);
      p.extras = extras;
    }
    return d;
  });
}
export async function patchLine(lid: string, patch: LinePatch) {
  const id = await ensureDeviceId();
  return enqueue({ key: `line:${lid}:patch`, method: "PUT", path: `/devices/${id}/lines/${lid}`, body: patch }, (d) => {
    const p = homeOf(d);
    const place = patch.place_id === "" ? null : patch.place_id;
    if (lid === MAIN_STOP_ID) {
      if (patch.visible != null) p.main_visible = patch.visible;
      if (patch.place_id != null) p.place_id = place;
      if (patch.both_directions != null) p.both_directions = patch.both_directions;
      if (patch.direction !== undefined) p.direction = patch.direction;
    } else {
      const x = (p.extras ?? []).find((e) => e.id === lid);
      if (x) Object.assign(x, { ...patch, ...(patch.place_id != null ? { place_id: place } : {}) });
    }
    return d;
  });
}
export async function removeLine(lid: string) {
  const id = await ensureDeviceId();
  return enqueue({ key: `line:${lid}`, method: "DELETE", path: `/devices/${id}/lines/${lid}` }, (d) => {
    const p = homeOf(d);
    if (lid === MAIN_STOP_ID) {
      const [first, ...rest] = p.extras ?? [];
      if (first) Object.assign(p, { station: first.station, line: first.line, direction: first.direction, both_directions: first.both_directions, place_id: first.place_id ?? null, extras: rest });
      else Object.assign(p, { station: null, line: null, direction: null });
    } else p.extras = (p.extras ?? []).filter((e) => e.id !== lid);
    p.stop_order = (p.stop_order ?? []).filter((x) => x !== lid);
    return d;
  });
}
export async function orderLines(order: string[]) {
  const id = await ensureDeviceId();
  return enqueue({ key: "order", method: "PUT", path: `/devices/${id}/lines_order`, body: { order } }, (d) => {
    homeOf(d).stop_order = order;
    return d;
  });
}

// ---------------------------------------------------------------- recherche, lignes d'une station, itinéraire
export type SearchStation = { id: string; name: string; city: string; lat: number; lon: number; network: string; network_label: string; modes: TransitMode[]; lines: Line[]; distance_m: number | null };
export type SearchLine = Line & { name: string; network: string; network_label: string };
// V11 suite n°2 (fluidité) : une même recherche (même texte, même coin à ~100 m) ne repart pas au serveur pendant 5 min ;
// deux écrans qui demandent la même chose en même temps partagent la même réponse
type StationHits = { stations: SearchStation[]; lines: SearchLine[]; demo: boolean; partial?: boolean };
const searchMemo = new Map<string, { at: number; p: Promise<StationHits> }>();
/** V11 : pour les useQuery de recherche, redemander une liste partielle (au plus 5 fois, toutes les 2,5 s) */
export const searchRefetch = (q: { state: { data?: { partial?: boolean }; dataUpdateCount: number } }) =>
  q.state.data?.partial && q.state.dataUpdateCount < 6 ? 2500 : false;
export const searchStations = (q: string, lat?: number, lon?: number): Promise<StationHits> => {
  const where = lat != null && lon != null ? `&lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}` : "";
  const url = `/stations/search?q=${encodeURIComponent(q.trim())}${where}`;
  const hit = searchMemo.get(url);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.p;
  const p = api<StationHits>(url, { timeout: 30000 });
  searchMemo.set(url, { at: Date.now(), p });
  // une liste encore partielle (une source lente côté serveur) n'est pas gardée : la question suivante la complète
  p.then((r) => r?.partial && searchMemo.delete(url)).catch(() => searchMemo.delete(url));
  if (searchMemo.size > 80) searchMemo.delete(searchMemo.keys().next().value as string);
  return p;
};
export const stationLines = (stationId: string, lat?: number, lon?: number, name = "", at?: { lat: number; lon: number }) =>
  api<{ demo: boolean; station: Station }>(
    `/stations/lines?station_id=${encodeURIComponent(stationId)}${lat != null ? `&lat=${lat}&lon=${lon}` : ""}&name=${encodeURIComponent(name)}${at ? `&slat=${at.lat}&slon=${at.lon}` : ""}`,
    { timeout: 30000 },
  );
// Autour de moi (7.0) : les prochains passages des arrêts les plus proches du téléphone
export type AroundStation = { id: string; name: string; distance_m: number; walk_minutes: number; lines: { line: Line; directions: { destination: string; minutes: number[] }[] }[] };
export const fetchAround = (lat: number, lon: number) => api<{ demo: boolean; stations: AroundStation[] }>(`/around?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, { timeout: 30000 });
// V12.1 (Mes lieux) : la station d'avant, celle d'après et le terminus d'une ligne suivie, dans son sens
export type LineNeighbors = { prev?: string | null; next?: string | null; terminus?: string | null; station?: string };
export const lineNeighbors = (stationId: string, lineId: string, direction: string) =>
  api<LineNeighbors>(`/lines/neighbors?station_id=${encodeURIComponent(stationId)}&line_id=${encodeURIComponent(lineId)}&direction=${encodeURIComponent(direction)}`, { timeout: 20000 });
// V12 (point 29, Mes lieux) : le prochain passage prévu quand les départs à venir sont vides (plus tard, demain…)
export type NextPassage = { time?: string; date?: string; days?: number; minutes?: number; none?: boolean; unknown?: boolean; loading?: boolean };
export const lineNextPassage = (stationId: string, lineId: string, direction: string) =>
  api<NextPassage>(`/lines/next-passage?station_id=${encodeURIComponent(stationId)}&line_id=${encodeURIComponent(lineId)}&direction=${encodeURIComponent(direction)}`, { timeout: 30000 });
export const lineStations = (lineId: string) => api<{ stations: { id: string; name: string; lat: number; lon: number }[] }>(`/lines/stations?line_id=${encodeURIComponent(lineId)}`, { timeout: 30000 });
export type JourneyStop = { name: string; time: string; ts: number };
/** Où se placer dans la rame (9.0, métro et RER A/B d'Île-de-France) : la voiture (1 = en tête) la plus proche de la
 * correspondance ou de la sortie. */
export type RamePosition = { kind: "transfer" | "exit"; car: number; of: number; where: "f" | "m" | "b"; to?: string; via?: "escalator" | "lift" | "stairs" | "" };
export type JourneyLeg =
  | {
      kind: "ride";
      minutes: number;
      line: { code: string; color: string; text_color: string; mode: TransitMode };
      from: string;
      to: string;
      dep: string;
      arr: string;
      dep_ts?: number;
      arr_ts?: number;
      direction: string;
      stops: number;
      stop_list?: JourneyStop[];
      disruption?: string | null;
      path?: [number, number][] | null; // V13 (point 32) : le tracé pour la carte ([lon, lat])
      position?: RamePosition;
    }
  | { kind: "walk"; minutes: number; to?: string; path?: [number, number][] | null }
  | { kind: "wait"; minutes: number };
// V13 (point 32) : la ponctualité relevée par le serveur (backend/reliability.py). verdict null : moins de 5 jours relevés.
export type JourneySafe = {
  verdict: "sur" | "juste" | null;
  margin: number | null; // minutes
  safe_by_ts: number | null; // l'arrivée « sûre » (9 fois sur 10)
  days: number; // jours relevés
  series: number[]; // le retard de chaque jour, le plus ancien d'abord (premier trajet en transport)
  transfer: { at: string; rate: number; k: number; n: number; slack: number } | null; // correspondance ratée k fois sur n
};
export type Journey = {
  safe?: JourneySafe;
  dep: string;
  arr: string;
  dep_ts: number;
  arr_ts?: number;
  minutes: number;
  transfers: number;
  walk_minutes?: number;
  co2_g?: number | null;
  label?: string | null;
  disrupted?: boolean;
  legs: JourneyLeg[];
};
export type JourneyProfile = "best" | "fast" | "less_walk" | "less_transfers" | "accessible";
export type JourneyOpts = { at?: Date | null; arrive?: boolean; profile?: JourneyProfile; avoid?: string[] };
const isoLocal = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fetchJourney = (fromId: string, toId: string, fromName = "", toName = "", o: JourneyOpts = {}) =>
  api<{ journeys: Journey[]; demo: boolean; source: string; direct_only?: boolean; loading?: boolean }>(
    `/journey?from_id=${encodeURIComponent(fromId)}&to_id=${encodeURIComponent(toId)}&from_name=${encodeURIComponent(fromName)}&to_name=${encodeURIComponent(toName)}` +
      (o.at ? `&at=${encodeURIComponent(isoLocal(o.at))}` : "") +
      (o.arrive ? "&arrive=true" : "") +
      (o.profile && o.profile !== "best" ? `&profile=${o.profile}` : "") +
      (o.avoid?.length ? `&avoid=${o.avoid.join(",")}` : ""),
    { timeout: 30000 },
  );
export type DirectionGroup = { name: string; names: string[]; partial: string[] };
export const fetchDirections = (stationId: string, lineId: string, lat?: number, lon?: number) =>
  api<{ demo: boolean; directions: string[]; groups?: DirectionGroup[] }>(
    `/stations/directions?station_id=${encodeURIComponent(stationId)}&line_id=${encodeURIComponent(lineId)}${lat != null ? `&lat=${lat}&lon=${lon}` : ""}`,
    { timeout: 30000 },
  );
export const postPhoneAlarm = async (body: { at?: number | null; follow?: boolean; app?: string; skipped?: number | null }) => {
  const id = await ensureDeviceId();
  return api<{ ok: boolean; follow: boolean; phone_alarm: Device["phone_alarm"]; alarms: Alarm[] }>(`/devices/${id}/phone_alarm`, { method: "POST", body: JSON.stringify(body) });
};

// Séparation des cases (écrans Sur mesure ; l'écran Maison a la sienne, dans son éditeur)
// 8.0 : quatre façons de plus — relief (une ombre portée), pointillés, étiquettes (le nom dans un cadre arrondi), aéré
export type CardStyle = "discret" | "noir" | "cadre" | "pointille" | "relief" | "aere" | "etiquette" | "filets";
// 10.0 : les quatre séparations du plan en premier (main), les autres restent proposées dessous (« Autres styles »)
export const CARD_STYLES: { value: CardStyle; label: string; sub: string; main?: boolean }[] = [
  { value: "filets", label: "Filets fins", sub: "Un trait fin entre deux cases", main: true },
  { value: "cadre", label: "Cases arrondies", sub: "Chaque case dans son cadre arrondi", main: true },
  { value: "aere", label: "Espace seul", sub: "Ni trait ni cadre : de l’espace, simplement", main: true },
  { value: "noir", label: "Titres inversés", sub: "Le nom en blanc sur un bandeau noir", main: true },
  { value: "discret", label: "Traits", sub: "Le nom de la case, puis un trait fin" },
  { value: "relief", label: "Relief", sub: "Des cadres posés, avec une ombre" },
  { value: "pointille", label: "Pointillés", sub: "Des cadres légers, en pointillés" },
  { value: "etiquette", label: "Étiquettes", sub: "Le nom de la case dans une étiquette arrondie" },
];
export const cardStyleLabel = (v?: CardStyle | null) => CARD_STYLES.find((o) => o.value === v)?.label ?? "Traits";
// Les polices de l'objet (setScreenFont du programme), de la plus neutre à la plus marquée
// 13.0.1 (12/12, place dans le programme de l'objet) : 4 polices gardées ; Lucida, Journal, Élégante, Machine à écrire et
// Pixel sont retirées (un écran qui en avait une passe sur Helvetica, côté serveur et objet)
export const SCREEN_FONTS: { value: ScreenFont; label: string; sub: string }[] = [
  { value: "helvetica", label: "Helvetica", sub: "Nette et neutre" },
  { value: "moderne", label: "Moderne", sub: "Géométrique, aérée" },
  { value: "classique", label: "Classique", sub: "À empattements" },
  { value: "machine", label: "Tableau", sub: "Chasse fixe" },
];
export const fontLabel = (f?: string | null) => SCREEN_FONTS.find((x) => x.value === f)?.label ?? "Helvetica";
// 1 à 6 : le cran choisi, sinon l'ancien réglage (« Grande » = 5, « Normale » = 3)
export const textStep = (step?: number | null, size?: string | null) => (step && step >= 1 && step <= 6 ? step : size === "grand" ? 5 : 3);

// V10 (vitesse du premier lancement) : les arrêts proches d'une adresse, mode par mode. La même lecture sert à l'étape
// Station et au préchargement de l'étape Adresse : dès qu'une adresse est choisie, les cinq modes sont demandés en
// arrière-plan, et la liste est déjà là quand on touche « Continuer ».
export type NearbyResult = { demo: boolean; loading?: boolean; network_label?: string; stations: Station[] };
export const nearbyQuery = (lat: number, lon: number, m: TransitMode) => ({
  queryKey: ["nearby", lat, lon, m] as const,
  queryFn: () => api<NearbyResult>(`/stations/nearby?lat=${lat}&lon=${lon}&mode=${m}`, { timeout: 20000 }),
  staleTime: 10 * 60_000,
  retry: 1, // V11 : « Réessayer » arrive vite si le serveur ne répond pas (avant : plusieurs minutes de « Recherche des lignes… »)
});

