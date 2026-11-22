// Jours du calendrier (calcul pur, testé dans scripts/test-bugs.mjs). V10 (relecture) : « demain » calculé en ajoutant
// 24 h tombait deux jours plus loin la veille du passage à l'heure d'été, après 23 h (la journée suivante n'a que 23 h).
export function addDays(d: Date, n: number): Date {
  const x = new Date(d.getTime());
  x.setDate(x.getDate() + n);
  return x;
}
export const tomorrow = (from = new Date()) => addDays(from, 1);
