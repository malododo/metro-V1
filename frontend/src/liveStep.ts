// 10.0 (Labo, « Trajet en direct ») : où en est-on du trajet lancé par « Partir », en une notification. Calcul pur (sans
// import), testé par scripts/test-live-trip.mjs : avant de partir, dans une ligne (« Descendez dans 2 arrêts »), à un
// changement, puis arrivé. `key` change seulement quand l'étape change : la notification n'est remplacée (et le
// téléphone ne vibre) qu'à ce moment-là. `tr` traduit les gabarits (« Descendez dans {0} arrêts »).
export type LiveStop = { name: string; ts: number };
export type LiveLeg = { code: string; from: string; to: string; direction: string; dep_ts: number; arr_ts: number; car?: string | null; stops: LiveStop[] };
export type LiveTrip = { to: string; dep_ts: number; arr_ts: number; legs: LiveLeg[] };
export type LiveStep = { key: string; title: string; body: string; done: boolean; alert: boolean };

const hm = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const minsTo = (ts: number, now: number) => Math.max(0, Math.ceil((ts - now) / 60));
const fill = (s: string, ...v: (string | number)[]) => s.replace(/\{(\d)\}/g, (_, i) => String(v[Number(i)] ?? ""));

export function liveStep(trip: LiveTrip, now: number, tr: (s: string) => string = (s) => s): LiveStep {
  const T = (s: string, ...v: (string | number)[]) => fill(tr(s), ...v);
  const legs = trip.legs.filter((l) => l.dep_ts && l.arr_ts);
  if (now >= trip.arr_ts) return { key: "arrived", title: T("Vous êtes arrivé"), body: trip.to, done: true, alert: true };
  const first = legs[0];
  if (!first) return { key: "walk", title: T("En route vers {0}", trip.to), body: T("Arrivée vers {0}", hm(trip.arr_ts)), done: false, alert: false };

  // avant de monter dans la première ligne : partir, puis rejoindre le quai
  if (now < first.dep_ts) {
    const head = T("{0} → {1}", first.code, first.direction);
    if (now < trip.dep_ts) {
      const m = minsTo(trip.dep_ts, now);
      return { key: "before", title: m ? T("Partez dans {0} min", m) : T("Partez maintenant"), body: `${head} · ${first.from} ${hm(first.dep_ts)}`, done: false, alert: false };
    }
    return { key: "to-platform", title: T("{0} à {1}", head, first.from), body: [T("Départ dans {0} min", minsTo(first.dep_ts, now)), first.car].filter(Boolean).join(" · "), done: false, alert: true };
  }

  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    const next = legs[i + 1];
    if (now < l.arr_ts) {
      // dans la ligne : les arrêts qui restent jusqu'à la descente (sans la liste : les minutes)
      const left = l.stops.filter((s) => s.ts > now).length;
      const body = T("{0} → {1} · {2} à {3}", l.code, l.direction, l.to, hm(l.arr_ts));
      if (!l.stops.length) return { key: `ride-${i}`, title: T("Descendez à {0} dans {1} min", l.to, minsTo(l.arr_ts, now)), body, done: false, alert: false };
      if (left <= 1) return { key: `ride-${i}-last`, title: T("Descendez au prochain arrêt : {0}", l.to), body, done: false, alert: true };
      return { key: `ride-${i}-${left}`, title: T("Descendez dans {0} arrêts", left), body, done: false, alert: left === 2 };
    }
    if (next && now < next.dep_ts) {
      const body = [T("{0} → {1}, départ dans {2} min", next.code, next.direction, minsTo(next.dep_ts, now)), next.car].filter(Boolean).join(" · ");
      return { key: `change-${i}`, title: T("Changement à {0}", l.to), body, done: false, alert: true };
    }
  }
  // descendu de la dernière ligne : la marche jusqu'à l'arrivée
  return { key: "last-walk", title: T("Plus que la marche"), body: T("Arrivée à {0} vers {1}", trip.to, hm(trip.arr_ts)), done: false, alert: false };
}
