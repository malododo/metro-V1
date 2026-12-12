// Mission P1.4 (12/12) : les calculs du « Nouveau moment » (Programme), sans dépendance, pour être testés.
export const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
};

/** La durée d'un moment : « 4 h 30 », « 45 min », « 8 h » ; un moment qui passe minuit compte jusqu'au lendemain.
 *  Début = fin : null — le serveur ne l'allume jamais (transit.in_window), ce n'est pas « 24 h ». */
export function slotDuration(a: string, b: string): string | null {
  const d = (toMin(b) - toMin(a) + 1440) % 1440;
  if (!d) return null;
  const h = Math.floor(d / 60);
  const m = d % 60;
  return h ? (m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`) : `${m} min`;
}

/** Les minutes proposées par la petite roue : les quarts d'heure, plus la minute déjà enregistrée si ce n'en est pas un
 *  (un ancien moment à 08:53 garde 08:53 et la roue le montre, au lieu d'afficher « 00 » ou « 45 »). */
export function minuteChoices(mm: number): number[] {
  const q = [0, 15, 30, 45];
  return mm % 15 ? [...q, mm].sort((x, y) => x - y) : q;
}
