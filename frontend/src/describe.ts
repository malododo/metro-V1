// « Une case décrite avec ses mots » (9.0, l'idée vient de Nothing OS) : on écrit « mon trajet du mardi et la météo de
// la salle de sport », et l'appli compose les cases. Tout se fait sur le téléphone, sans IA ni réseau : des mots-clés
// (en français d'abord, avec l'anglais, l'espagnol, l'italien et l'allemand les plus courants), vos lieux (Domicile,
// Travail, Salle de sport… et leurs synonymes : « chez moi », « le bureau », « la gym »), vos lignes (« le 13 »,
// « RER A », « bus 95 »), les jours (« le mardi », « en semaine », « le week-end ») et les moments (« le matin »).
// Chaque morceau de phrase (séparé par « et », une virgule, « puis ») donne une case ; ce qu'on n'a pas compris est dit.
// 10.0 : la même lecture compose aussi un widget du téléphone (describeWidget, en bas du fichier ; testé par
// scripts/test-describe.js).
import type { ExtraStop, Place, WeatherMode, WidgetType } from "@/src/api";

export type DescribeCtx = {
  places: Place[];
  extras: ExtraStop[];
  main?: {
    station?: { name: string } | null;
    line?: { code: string; mode?: string; color?: string; text_color?: string } | null;
    place_id?: string | null; // 10.0 : le lieu d'où part le trajet principal (pour le retour du widget « Composé »)
  } | null;
  cities: { timezone: string; city: string }[];
};
export type Proposal = {
  type: WidgetType;
  settings: Record<string, any>;
  w: number;
  h: number;
  details: string[]; // « Salle de sport », « heure par heure », « le mardi »
  from: string; // le morceau de phrase d'origine
};
export type DescribeResult = { tiles: Proposal[]; missed: string[] };

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`]/g, " ")
    .replace(/œ/g, "oe")
    .replace(/[^a-z0-9\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const has = (s: string, words: string[]) => words.some((w) => new RegExp(`(^| )${w}( |$)`).test(s));

// V11 suite, point 9 : ce qui reste d'un morceau de phrase une fois retirés les mots qui ne désignent rien de précis
// (« mon », « le matin », « métro »…) : « rer a cergy », « 95 vers montparnasse » ; vide pour « mon métro du matin »
const VAGUE = new Set(["mon", "ma", "mes", "le", "la", "les", "l", "un", "une", "de", "du", "des", "d", "a", "au", "aux", "en", "et", "pour", "sur", "avec", "my", "the", "of", "at", "to", "in", "for", "mi", "il", "lo", "el", "mein", "meine",
  "metro", "metros", "trajet", "trajets", "transport", "transports", "ligne", "lignes", "depart", "departs", "prochain", "prochains", "passages", "commute", "journey", "trip", "departures", "line",
  "matin", "soir", "midi", "nuit", "semaine", "week", "end", "weekend", "aujourd", "hui", "demain", "maintenant", "jour", "journee", "morning", "evening", "today", "tomorrow", "now",
  "grand", "gros", "format", "fond", "noir", "sombre", "big", "large", "dark", "black", "tres", "quand", "partir", "heure", "quelle"]);
export function specificQuery(part: string): string {
  let q = part;
  for (const ws of [...DAY_WORDS, ...MOMENTS.map((x) => x.words), TIME_WORDS]) for (const w of ws) q = q.replace(new RegExp(`(^| )${w}(?= |$)`, "g"), " ");
  const words = q.split(/\s+/).filter(Boolean);
  // « rer a », « ligne 4 », « bus 95 », « tram t3 » : le code de la ligne reste (même d'une lettre, après rer/train)
  const keep: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = words[i - 1];
    if (/^(rer|train|transilien|bus|tram|metro|ligne|line)$/.test(w)) {
      if (w !== "metro" && w !== "ligne" && w !== "line") keep.push(w);
      continue;
    }
    if (prev && ((/^(rer|train|transilien)$/.test(prev) && /^([a-z]|\d{1,3})$/.test(w)) || (/^(ligne|line|metro|bus|tram)$/.test(prev) && /^t?\d{1,3}[a-z]?$/.test(w)))) {
      keep.push(w);
      continue;
    }
    if (VAGUE.has(w)) continue;
    keep.push(w);
  }
  const out = keep.join(" ").trim();
  return /[a-z0-9]{2,}/.test(out) || /^(rer|train|transilien) [a-z]$/.test(out) ? out : "";
}

/** « rer a cergy » → { code: "A", mode: "rer", place: "cergy", dir: false } ; « 95 vers montparnasse » → code 95, dir. */
export function parseLineQuery(q: string): { code: string | null; mode: string | null; place: string; dir: boolean } {
  const m = q.match(/(?:^| )(rer|train|transilien|bus|tram)? ?\b(t?\d{1,3}[a-z]?|[a-e]|[h-u])\b/);
  let code: string | null = null;
  let mode: string | null = null;
  let rest = q;
  if (m && (m[1] || /\d/.test(m[2]))) {
    code = m[2].toUpperCase();
    mode = m[1] === "transilien" ? "train" : m[1] ?? null;
    rest = q.replace(m[0], " ");
  }
  const dir = /(^| )(vers|direction|dir|to|towards)( |$)/.test(rest);
  rest = rest.replace(/(^| )(vers|direction|dir|to|towards|rer|train|transilien|bus|tram)(?= |$)/g, " ").replace(/\s+/g, " ").trim();
  return { code, mode, place: rest, dir };
}

// ---- les jours (0 = lundi) et les moments
const DAY_WORDS: string[][] = [
  ["lundi", "lundis", "monday", "mondays", "lunes", "lunedi", "montag", "montags"],
  ["mardi", "mardis", "tuesday", "tuesdays", "martes", "martedi", "dienstag", "dienstags"],
  ["mercredi", "mercredis", "wednesday", "wednesdays", "miercoles", "mercoledi", "mittwoch", "mittwochs"],
  ["jeudi", "jeudis", "thursday", "thursdays", "jueves", "giovedi", "donnerstag", "donnerstags"],
  ["vendredi", "vendredis", "friday", "fridays", "viernes", "venerdi", "freitag", "freitags"],
  ["samedi", "samedis", "saturday", "saturdays", "sabado", "sabato", "samstag", "samstags"],
  ["dimanche", "dimanches", "sunday", "sundays", "domingo", "domenica", "sonntag", "sonntags"],
];
export const DAY_SHORT = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];
// des mots de temps, jamais des lieux (pour « la météo du jour », « la météo de la semaine »…)
const TIME_WORDS = ["heure par heure", "maintenant", "aujourd hui", "demain", "la journee", "journee", "jour", "du jour", "matin", "soir", "midi", "apres-midi", "apres midi", "nuit",
  "semaine", "en semaine", "la semaine", "week-end", "week end", "weekend", "today", "tomorrow", "now", "hoy", "manana", "oggi", "domani", "heute", "morgen"];
const DAY_LONG = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

function findDays(s: string): number[] | null {
  if (has(s, ["en semaine", "jours de semaine", "les jours de semaine", "weekdays", "on weekdays", "entre semana", "werktags"])) return [0, 1, 2, 3, 4];
  if (has(s, ["week-end", "week end", "weekend", "le we", "fin de semaine", "fine settimana", "wochenende"])) return [5, 6];
  if (has(s, ["tous les jours", "chaque jour", "every day", "todos los dias", "ogni giorno", "jeden tag"])) return null;
  const out = DAY_WORDS.map((ws, i) => (has(s, ws) ? i : -1)).filter((i) => i >= 0);
  return out.length ? out : null;
}
export function daysLabel(days?: number[] | null): string | null {
  if (!days?.length || days.length === 7) return null;
  const k = [...days].sort().join(",");
  if (k === "0,1,2,3,4") return "en semaine";
  if (k === "5,6") return "le week-end";
  if (days.length === 1) return `le ${DAY_LONG[days[0]]}`;
  return [...days].sort().map((d) => DAY_SHORT[d]).join(" ");
}
const MOMENTS: { words: string[]; hours: [number, number]; label: string }[] = [
  { words: ["le matin", "du matin", "ce matin", "matins", "in the morning", "morning", "por la manana", "mattina", "morgens"], hours: [5, 12], label: "le matin" },
  { words: ["l apres-midi", "l apres midi", "apres-midi", "afternoon", "por la tarde", "pomeriggio", "nachmittags"], hours: [12, 18], label: "l’après-midi" },
  { words: ["le soir", "du soir", "ce soir", "soirs", "in the evening", "evening", "por la noche", "sera", "abends"], hours: [17, 23], label: "le soir" },
];
export function hoursLabel(h?: number[] | null): string | null {
  if (!h || h.length !== 2) return null;
  return MOMENTS.find((m) => m.hours[0] === h[0] && m.hours[1] === h[1])?.label ?? `${h[0]} h – ${h[1]} h`;
}

// ---- les lieux : leur nom, et des synonymes selon leur icône
const PLACE_SYN: Record<string, string[]> = {
  house: ["maison", "la maison", "domicile", "chez moi", "home", "casa", "zuhause", "a la maison"],
  briefcase: ["travail", "boulot", "taf", "bureau", "le bureau", "work", "office", "trabajo", "oficina", "lavoro", "ufficio", "arbeit", "buro"],
  dumbbell: ["salle de sport", "sport", "la salle", "gym", "fitness", "muscu", "musculation", "gimnasio", "palestra", "fitnessstudio"],
  school: ["ecole", "l ecole", "fac", "la fac", "universite", "lycee", "college", "school", "escuela", "scuola", "schule", "uni"],
  "tree-palm": ["vacances", "maison de vacances", "campagne", "holiday home"],
  users: ["famille", "parents", "amis", "family", "familia", "famiglia", "familie"],
  heart: ["copine", "copain", "cheri", "cherie", "partner"],
  baby: ["creche", "nounou", "nursery", "kita"],
  tent: ["camping"],
  "building-2": ["immeuble", "residence"],
};
function findPlace(s: string, places: Place[]): Place | null {
  let best: { p: Place; score: number } | null = null;
  for (const p of places) {
    const n = norm(p.name);
    let score = 0;
    if (n && s.includes(n)) score = 10 + n.length;
    else if (has(s, PLACE_SYN[p.icon] ?? [])) score = 5;
    else {
      // « la salle » pour « Salle de sport » : un mot du nom, assez long, suffit
      const words = n.split(" ").filter((x) => x.length >= 5);
      if (words.some((w) => has(s, [w]))) score = 3;
    }
    if (score && (!best || score > best.score)) best = { p, score };
  }
  return best?.p ?? null;
}

const modeWord = (m?: string) => (m === "rer" ? "RER " : m === "bus" ? "Bus " : m === "tram" ? "Tram " : m === "metro" ? "Ligne " : m === "train" ? "Train " : "");

// ---- les lignes : « ligne 4 », « le 13 », « RER A », « bus 95 », « M14 », « T3a »
function findLine(s: string, ctx: DescribeCtx): { stop: string; label: string } | null {
  const all: { stop: string; code: string; station: string; mode?: string }[] = [];
  if (ctx.main?.line && ctx.main.station) all.push({ stop: "main", code: ctx.main.line.code, station: ctx.main.station.name, mode: ctx.main.line.mode });
  for (const x of ctx.extras) all.push({ stop: x.id, code: x.line.code, station: x.station.name, mode: x.line.mode });
  for (const a of all) {
    const c = norm(a.code);
    if (!c) continue;
    const pats = [`ligne ${c}`, `le ${c}`, `la ${c}`, `rer ${c}`, `bus ${c}`, `tram ${c}`, `metro ${c}`, `m${c}`, `m ${c}`, `t${c}`, `line ${c}`, `linea ${c}`, `linie ${c}`];
    if (has(s, pats) || (c.length >= 2 && has(s, [c]))) return { stop: a.stop, label: `${modeWord(a.mode)}${a.code} · ${a.station}` };
  }
  for (const a of all) {
    const st = norm(a.station);
    if (st.length >= 4 && s.includes(st)) return { stop: a.stop, label: `${a.code} · ${a.station}` };
  }
  return null;
}

// ---- les sortes de cases, des plus précises aux plus larges
const KINDS: { type: WidgetType; words: string[] }[] = [
  { type: "countdown", words: ["compte a rebours", "jours avant", "combien de jours", "j-", "countdown", "days until", "cuenta atras", "conto alla rovescia", "countdown bis"] },
  { type: "leave", words: ["quand partir", "partir dans", "heure de partir", "heure de depart", "a quelle heure partir", "when to leave", "cuando salir", "quando partire", "wann los"] },
  { type: "velib", words: ["velib", "velo", "velos", "bike", "bikes", "bicicleta", "bici", "fahrrad"] },
  { type: "weather", words: ["meteo", "temps qu il fait", "temperature", "pluie", "parapluie", "weather", "forecast", "tiempo", "clima", "wetter", "neige", "soleil demain"] },
  { type: "alerts", words: ["trafic", "info trafic", "perturbation", "perturbations", "travaux", "greve", "greves", "incident", "incidents", "traffic", "disruptions", "disruption", "trafico", "averias", "storungen", "storung"] },
  { type: "chores", words: ["poubelle", "poubelles", "menage", "plantes", "arroser", "linge", "corvees", "taches menageres", "chores", "tareas del hogar"] },
  { type: "agenda", words: ["agenda", "rendez-vous", "rendez vous", "rdv", "reunion", "reunions", "evenements", "calendar events", "events", "appointments", "citas", "appuntamenti", "termine"] },
  { type: "birthday", words: ["anniversaire", "anniversaires", "anniv", "birthday", "birthdays", "cumpleanos", "compleanno", "geburtstag", "geburtstage"] },
  { type: "holiday", words: ["ferie", "feries", "jour ferie", "jours feries", "vacances scolaires", "holidays", "bank holiday", "festivos", "feiertage", "ferien"] },
  { type: "month", words: ["mois", "calendrier", "month", "calendar", "mese", "monat", "kalender"] },
  { type: "sky", words: ["lever du soleil", "coucher du soleil", "lune", "ciel", "sunrise", "sunset", "moon", "luna", "mond"] },
  { type: "quote", words: ["pensee", "citation", "phrase du jour", "quote", "cita", "citazione", "zitat"] },
  { type: "air", words: ["qualite de l air", "air", "pollen", "pollens", "pollution", "air quality", "calidad del aire", "luftqualitat"] },
  { type: "mail", words: ["mail", "mails", "e-mail", "e-mails", "email", "emails", "courriel", "courriels", "gmail", "correo", "posta"] },
  { type: "messages", words: ["message", "messages", "sms", "whatsapp", "telegram", "signal", "texto", "textos", "mensajes", "messaggi", "nachrichten"] },
  { type: "todo", words: ["a faire", "todo", "to-do", "to do", "liste", "courses", "taches", "tache", "pense-bete", "lista", "einkaufsliste", "aufgaben"] },
  { type: "clock", words: ["heure a", "heure de", "l heure", "horloge", "clock", "time in", "hora en", "ora a", "uhrzeit"] },
  { type: "transit", words: ["trajet", "trajets", "transport", "transports", "metro", "rer", "bus", "tram", "train", "ligne", "lignes", "depart", "departs", "prochain", "prochains", "passages", "commute", "journey", "trip", "departures", "tren", "autobus", "linea", "abfahrt", "abfahrten", "u-bahn", "s-bahn"] },
];
const SIZE: Partial<Record<WidgetType, [number, number]>> = {
  transit: [4, 2], next: [2, 2], leave: [2, 1], weather: [2, 2], alerts: [4, 1], agenda: [2, 2], birthday: [2, 1], countdown: [2, 1],
  month: [2, 2], sky: [2, 1], quote: [4, 1], air: [2, 1], holiday: [2, 1], todo: [2, 2], mail: [2, 2], messages: [2, 2], chores: [2, 2], clock: [2, 1], velib: [2, 1],
};

function weatherMode(s: string): { mode: WeatherMode; label: string } {
  if (has(s, ["heure par heure", "par heure", "hourly", "hour by hour", "por horas", "ora per ora", "stundlich"])) return { mode: "hourly", label: "heure par heure" };
  if (has(s, ["matinapresmidi", "demi-journees"])) return { mode: "halves", label: "matin et après-midi" };
  if (has(s, ["journee", "aujourd hui", "du jour", "min max", "today", "hoy", "oggi", "heute"])) return { mode: "day", label: "la journée" };
  return { mode: "now", label: "maintenant" };
}

/** Ce que dit une phrase, en cases. `geocode` (facultatif) trouve une ville pour « la météo à Nice ». */
export async function describeTiles(text: string, ctx: DescribeCtx, geocode?: (q: string) => Promise<{ lat: number; lon: number; name: string } | null>): Promise<DescribeResult> {
  // la ponctuation sépare les morceaux, avant d'être effacée par norm()
  const s = norm(text.replace(/[,;:+&.!?\n]/g, " et ")).replace(/matin et (l )?apres-?midi/g, "matinapresmidi");
  // les morceaux : « et », virgules, « puis », « avec », « + »
  const parts = s
    .split(/(?:^| )(?:et|puis|and|y|e|und)(?= |$)/)
    .map((x) => x.trim())
    .filter(Boolean);
  // les jours ou le moment dits seuls (« le mardi : … ») valent pour toutes les cases
  let gDays: number[] | null = null;
  let gHours: [number, number] | null = null;
  const tiles: Proposal[] = [];
  const missed: string[] = [];
  for (const part of parts) {
    const days = findDays(part);
    const moment = MOMENTS.find((m) => has(part, m.words));
    // V11 suite, point 9 : « le 4 à Châtelet », « 95 vers Montparnasse » : un numéro de ligne en tête, c'est un départ
    const lineFirst = /^(?:le |la |ligne |line )?t?\d{1,3}[ab]?(?: |$)/.test(part) && !/(?:^| )(?:jours?|min|minutes?|h|heures?)(?: |$)/.test(part);
    const kind = KINDS.find((k) => has(part, k.words)) ?? (findLine(part, ctx) || lineFirst ? KINDS.find((k) => k.type === "transit") : undefined);
    if (!kind) {
      const pl = findPlace(part, ctx.places);
      const last = tiles[tiles.length - 1];
      if (days || moment) {
        gDays = days ?? gDays;
        gHours = moment?.hours ?? gHours;
      } else if (pl && last?.type === "weather" && last.settings.lat == null) {
        // un lieu seul (« …et de la salle de sport ») après une case météo : il la précise
        Object.assign(last.settings, { lat: pl.address.lat, lon: pl.address.lon, city: pl.name });
        last.details.unshift(pl.name);
      } else if (part.length > 2 && !/^(un|une|le|la|les|mon|ma|mes|the|my|aussi|also)$/.test(part)) missed.push(part);
      continue;
    }
    let type: WidgetType = kind.type;
    const settings: Record<string, any> = {};
    const details: string[] = [];
    const place = findPlace(part, ctx.places);
    if (type === "weather") {
      const wm = weatherMode(part);
      settings.mode = wm.mode;
      if (place) {
        Object.assign(settings, { lat: place.address.lat, lon: place.address.lon, city: place.name });
        details.push(place.name);
      } else if (geocode) {
        // « la météo à Nice », « météo de Lyon » : la ville, cherchée
        const m = part.match(/(?:meteo|temps|temperature|pluie|weather|tiempo|wetter)\s+(?:a|au|aux|de|du|des|en|sur|pour|in|at|for|en|in)\s+(.+)$/);
        let q = m?.[1] ?? "";
        for (const ws of [...DAY_WORDS, ...MOMENTS.map((x) => x.words), TIME_WORDS]) for (const w of ws) q = q.replace(new RegExp(`(^| )${w}(?= |$)`, "g"), " ");
        q = q.replace(/\s+/g, " ").trim();
        if (q.length >= 3 && !/^(la|le|les|l|du|de|des|ce|cette|mon|ma|mes)$/.test(q)) {
          const g = await geocode(q).catch(() => null);
          if (g) {
            Object.assign(settings, { lat: g.lat, lon: g.lon, city: g.name });
            details.push(g.name);
          }
        }
      }
      details.push(wm.label);
    } else if (type === "transit" || type === "leave") {
      const line = findLine(part, ctx);
      const ofPlace = place ? ctx.extras.find((x) => x.place_id === place.id) : null;
      if (line) {
        type = type === "leave" ? "leave" : "next";
        settings.stop = line.stop;
        details.push(line.label);
      } else if (ofPlace) {
        type = type === "leave" ? "leave" : "next";
        settings.stop = ofPlace.id;
        details.push(`${modeWord(ofPlace.line.mode)}${ofPlace.line.code} · ${place!.name}`);
      } else if (place) {
        details.push(place.name);
      } else {
        // V11 suite, point 9 : une ligne ou une gare nommée qu'on ne suit pas (« RER A Cergy ») : on la cherchera dans tout
        // le réseau ; jamais une autre ligne prise à sa place
        const q = specificQuery(part);
        if (q) settings.query = q;
      }
      if (type === "transit") settings.count = 2;
    } else if (type === "clock") {
      const c = ctx.cities.find((x) => norm(x.city).length >= 3 && part.includes(norm(x.city)));
      if (c) {
        Object.assign(settings, { timezone: c.timezone, city: c.city });
        details.push(c.city);
      }
      settings.show_date = has(part, ["date", "jour", "day"]);
    } else if (type === "countdown") {
      const m = part.match(/(?:avant|jusqu a|until|before|hasta|bis)\s+(?:le |la |les |l |mon |ma |mes |the |el |la )?(.+)$/);
      const title = (m?.[1] ?? "").replace(/\b(compte a rebours|jours)\b/g, "").trim();
      if (title) {
        settings.title = title.charAt(0).toUpperCase() + title.slice(1);
        details.push(settings.title);
      }
    } else if (type === "holiday") {
      settings.zone = has(part, ["zone a"]) ? "A" : has(part, ["zone b"]) ? "B" : "C";
    } else if (type === "todo" || type === "chores") {
      settings.items = [];
    } else if (type === "alerts") {
      settings.scope = has(part, ["station", "ma station", "gare"]) ? "station" : "line";
    }
    if (tiles.some((t) => t.type === type && JSON.stringify(t.settings) === JSON.stringify({ ...settings, ...(days ? { days } : {}), ...(moment ? { hours: moment.hours } : {}) }))) continue;
    const [w, h] = SIZE[type] ?? [2, 2];
    const d = days ?? null;
    const hr = moment?.hours ?? null;
    if (d) settings.days = d;
    if (hr) settings.hours = hr;
    tiles.push({ type, settings, w, h, details, from: part });
  }
  // les jours dits à part : pour toutes les cases qui n'en ont pas
  for (const t of tiles) {
    if (gDays && !t.settings.days) t.settings.days = gDays;
    if (gHours && !t.settings.hours) t.settings.hours = gHours;
    const dl = daysLabel(t.settings.days);
    const hl = hoursLabel(t.settings.hours);
    if (dl) t.details.push(dl);
    if (hl) t.details.push(hl);
  }
  return { tiles: tiles.slice(0, 6), missed };
}

/** Où poser des cases sur la grille 4 × 4 : chacune à la première place libre, en rapetissant si besoin. */
export function placeTiles(existing: { x: number; y: number; w: number; h: number }[], tiles: Proposal[], cols = 4, rows = 4) {
  const taken = new Set<string>();
  const mark = (r: { x: number; y: number; w: number; h: number }) => {
    for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.h; y++) taken.add(`${x},${y}`);
  };
  existing.forEach(mark);
  const free = (r: { x: number; y: number; w: number; h: number }) => {
    if (r.x + r.w > cols || r.y + r.h > rows) return false;
    for (let x = r.x; x < r.x + r.w; x++) for (let y = r.y; y < r.y + r.h; y++) if (taken.has(`${x},${y}`)) return false;
    return true;
  };
  const out: ({ x: number; y: number; w: number; h: number } | null)[] = [];
  for (const t of tiles) {
    const sizes: [number, number][] = [[t.w, t.h], [Math.min(t.w, 2), t.h], [t.w, 1], [2, 1], [1, 1]];
    let spot: { x: number; y: number; w: number; h: number } | null = null;
    for (const [w, h] of sizes) {
      for (let y = 0; y + h <= rows && !spot; y++) for (let x = 0; x + w <= cols && !spot; x++) if (free({ x, y, w, h })) spot = { x, y, w, h };
      if (spot) break;
    }
    if (spot) mark(spot);
    out.push(spot);
  }
  return out;
}

// ---- 10.0 : un widget du téléphone décrit avec ses mots (« mon métro du matin et la météo de la salle de sport »).
// Même lecture de la phrase que pour les cases de l'objet (describeTiles), puis on garde ce qu'un widget sait montrer :
// une ligne (avec son moment de la journée et ses jours), la météo d'un lieu, l'agenda, l'info trafic, les anniversaires.
// Le reste (l'heure à Tokyo, la lune…) est dit, pas inventé. Rien ne part sur le réseau, sauf la ville cherchée par
// `geocode` pour « la météo à Nice ».
export type WLine = { code: string; color: string; text_color: string; mode?: string };
export type TransitPart = {
  kind: "transit";
  stop: string; // "main" ou l'id d'un arrêt ajouté
  station: string;
  line: WLine | null;
  hours?: [number, number] | null; // « le matin » : 5 h – 12 h
  days?: number[] | null; // 0 = lundi
  back?: string | null; // l'arrêt du retour, montré en dehors de ces heures (ou de ces jours)
  leave?: boolean; // « quand partir » : l'heure à laquelle partir d'abord
};
export type WidgetPart =
  | TransitPart
  | { kind: "weather"; lat: number | null; lon: number | null; place: string | null; mode: WeatherMode }
  | { kind: "agenda" }
  | { kind: "alerts" }
  | { kind: "birthday" };
export type WidgetChip = { kind: "line" | "moment" | "days" | "weather" | "agenda" | "alerts" | "birthday" | "big" | "dark"; label: string; line?: WLine | null };
// V11 suite, point 10 : « en grand », « sur fond noir » — le widget suit aussi l'apparence demandée dans la phrase
export type WidgetRecipe = { id: string; text: string; parts: WidgetPart[]; created: number; big?: boolean; dark?: boolean };
export type WidgetUnderstanding = {
  parts: WidgetPart[];
  chips: WidgetChip[];
  missed: string[]; // des mots qu'on n'a pas compris
  notInWidget: string[]; // compris, mais pas (encore) dans un widget : « l'heure à Tokyo »
  tooMany: string[]; // au-delà de trois cases, le widget serait illisible
  noStop: boolean; // « mon métro », mais aucun trajet n'est réglé
  ask: string[]; // V11 suite, point 9 : une ligne ou une gare nommée qu'on ne suit pas : à chercher dans tout le réseau
  big: boolean; // « en grand » : le premier départ en très gros
  dark: boolean; // « sur fond noir » : le widget en sombre, quel que soit le téléphone
};

// « en grand », « gros », « grand format » ; « fond noir », « en noir », « sombre » (et en anglais)
const BIG_RE = /\b(?:en (?:tr[eè]s )?(?:grand|gros)|grand format|gros caract[eè]res|big|large)\b/i;
const DARK_RE = /\b(?:(?:sur )?(?:un )?fond noir|en noir|sombre|dark|black)\b/i;
const LOOK_WORDS = /^(?:en|sur|un|fond|noir|grand|gros|tr[eè]s|format|caract[eè]res|sombre|big|large|dark|black|on|a|in)$/i;
export const WIDGET_MAX_CELLS = 3;

type StopRef = { id: string; station: string; line: WLine; place: string | null };
function allStops(ctx: DescribeCtx): StopRef[] {
  const home = ctx.places.find((p) => p.icon === "house")?.id ?? ctx.places[0]?.id ?? null;
  const out: StopRef[] = [];
  const m = ctx.main;
  if (m?.station && m.line)
    out.push({ id: "main", station: m.station.name, line: { code: m.line.code, color: m.line.color ?? "#1C1C1E", text_color: m.line.text_color ?? "#FFFFFF", mode: m.line.mode }, place: m.place_id ?? home });
  for (const x of ctx.extras) out.push({ id: x.id, station: x.station.name, line: { code: x.line.code, color: x.line.color, text_color: x.line.text_color, mode: x.line.mode }, place: x.place_id ?? home });
  return out;
}

/** « le matin · 5 h – 12 h » : le nom du moment et ses heures. */
export function momentChip(h?: number[] | null): string | null {
  const name = hoursLabel(h);
  if (!name || !h) return null;
  const span = `${h[0]} h – ${h[1]} h`;
  return name === span ? span : `${name} · ${span}`;
}

export async function describeWidget(
  text: string,
  ctx: DescribeCtx,
  geocode?: (q: string) => Promise<{ lat: number; lon: number; name: string } | null>,
): Promise<WidgetUnderstanding> {
  const r = await describeTiles(text, ctx, geocode);
  const stops = allStops(ctx);
  const parts: WidgetPart[] = [];
  const chips: WidgetChip[] = [];
  const notInWidget: string[] = [];
  const tooMany: string[] = [];
  let noStop = false;
  const ask: string[] = [];
  const cells = () => parts.filter((p) => p.kind !== "alerts").length;
  for (const tl of r.tiles) {
    const s = tl.settings;
    let part: WidgetPart;
    if (tl.type === "next" || tl.type === "transit" || tl.type === "leave") {
      // V11 suite, point 9 : une ligne nommée qu'on ne suit pas n'est jamais remplacée par la première de vos lignes
      if (!s.stop && s.query) {
        if (!ask.includes(s.query)) ask.push(s.query);
        continue;
      }
      const st = stops.find((x) => x.id === s.stop) ?? stops[0];
      if (!st) {
        noStop = true;
        continue;
      }
      if (parts.some((p) => p.kind === "transit" && p.stop === st.id)) continue;
      const hours = (s.hours as [number, number] | undefined) ?? null;
      const days = (s.days as number[] | undefined) ?? null;
      // en dehors de ses heures, le widget montre le retour : un arrêt d'un autre lieu (la maison le matin → le travail le soir)
      const back = hours || days ? (stops.find((x) => x.id !== st.id && x.place && x.place !== st.place)?.id ?? null) : null;
      part = { kind: "transit", stop: st.id, station: st.station, line: st.line, hours, days, back, leave: tl.type === "leave" };
    } else if (tl.type === "weather") {
      if (parts.some((p) => p.kind === "weather")) continue;
      part = { kind: "weather", lat: s.lat ?? null, lon: s.lon ?? null, place: s.city ?? null, mode: (s.mode as WeatherMode) ?? "now" };
    } else if (tl.type === "agenda" || tl.type === "alerts" || tl.type === "birthday") {
      const kind = tl.type;
      if (parts.some((p) => p.kind === kind)) continue;
      part = { kind };
    } else {
      notInWidget.push(tl.from);
      continue;
    }
    if (part.kind !== "alerts" && cells() >= WIDGET_MAX_CELLS) {
      tooMany.push(tl.from);
      continue;
    }
    parts.push(part);
  }
  // ce que l'appli a compris, en pastilles, dans l'ordre de la phrase
  for (const p of parts) {
    if (p.kind === "transit") {
      chips.push({ kind: "line", label: p.station, line: p.line });
      const mc = momentChip(p.hours);
      if (mc) chips.push({ kind: "moment", label: mc });
      const dl = daysLabel(p.days);
      if (dl) chips.push({ kind: "days", label: dl });
    } else if (p.kind === "weather") chips.push({ kind: "weather", label: p.place ?? "Météo" });
    else if (p.kind === "agenda") chips.push({ kind: "agenda", label: "Agenda" });
    else if (p.kind === "alerts") chips.push({ kind: "alerts", label: "Info trafic" });
    else chips.push({ kind: "birthday", label: "Anniversaires" });
  }
  const big = BIG_RE.test(text);
  const dark = DARK_RE.test(text);
  if (big) chips.push({ kind: "big", label: "En grand" });
  if (dark) chips.push({ kind: "dark", label: "Fond noir" });
  // ces mots-là sont compris : on ne les dit plus « pas compris »
  const missed = big || dark ? r.missed.filter((x) => !x.split(/\s+/).every((w) => LOOK_WORDS.test(w))) : r.missed;
  return { parts, chips, missed, notInWidget, tooMany, noStop, big, dark, ask };
}

/** L'arrêt à montrer, selon l'heure : celui de la phrase, ou le retour en dehors de ses heures et de ses jours. */
export function activeStop(p: TransitPart, at = new Date()): { stop: string; away: boolean } {
  const h = at.getHours();
  const day = (at.getDay() + 6) % 7; // 0 = lundi
  const inHours = !p.hours || (p.hours[0] <= p.hours[1] ? h >= p.hours[0] && h < p.hours[1] : h >= p.hours[0] || h < p.hours[1]);
  const inDays = !p.days?.length || p.days.includes(day);
  if (inHours && inDays) return { stop: p.stop, away: false };
  return { stop: p.back ?? p.stop, away: !!p.back };
}
