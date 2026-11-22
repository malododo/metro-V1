// 10.0 (Labo, « Affluence estimée ») : « Plutôt chargé », et les voitures les plus calmes. Il n'y a pas de comptage en
// direct des voyageurs pour la plupart des lignes : c'est une estimation d'après l'heure, le jour et le type de ligne
// (les heures de pointe du matin et du soir en semaine, l'après-midi du samedi), dite comme telle dans l'appli.
// Calcul pur (sans import), testé par scripts/test-labo.mjs.
export type Crowd = { level: 0 | 1 | 2 | 3; label: string; cars: string | null };
export const CROWD_LABELS = ["Calme", "Fréquentation normale", "Plutôt chargé", "Très chargé"] as const;

const between = (m: number, a: string, b: string) => {
  const [ah, am] = a.split(":").map(Number);
  const [bh, bm] = b.split(":").map(Number);
  return m >= ah * 60 + am && m < bh * 60 + bm;
};

/** L'affluence attendue d'un départ (horodatage en secondes, heure locale du téléphone) sur une ligne de ce mode. */
export function crowding(mode: string, ts: number, holiday = false): Crowd {
  const d = new Date(ts * 1000);
  const m = d.getHours() * 60 + d.getMinutes();
  const day = d.getDay(); // 0 dimanche … 6 samedi
  let level: 0 | 1 | 2 | 3 = 0;
  if (day >= 1 && day <= 5 && !holiday) {
    if (between(m, "7:30", "9:30") || between(m, "17:00", "19:30")) level = 3;
    else if (between(m, "7:00", "7:30") || between(m, "9:30", "10:00") || between(m, "16:30", "17:00") || between(m, "19:30", "20:00")) level = 2;
    else if (between(m, "6:00", "7:00") || between(m, "10:00", "16:30") || between(m, "20:00", "22:00")) level = 1;
  } else if (day === 6) {
    if (between(m, "14:00", "19:00")) level = 2;
    else if (between(m, "10:00", "14:00") || between(m, "19:00", "23:00")) level = 1;
  } else if (between(m, "14:00", "19:00")) level = 1;
  // bus et tram : moins de monde à bord aux mêmes heures (et pas de voitures à choisir)
  const rail = /^(metro|rer|train|transilien|ter)$/.test(mode);
  if (!rail && level > 0) level = (level - 1) as 0 | 1 | 2;
  return { level, label: CROWD_LABELS[level], cars: rail && level >= 2 ? "Plus calmes : les voitures de tête et de queue" : null };
}
