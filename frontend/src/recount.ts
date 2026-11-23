// V10, point 7 — les minutes recomptées dans le téléphone, comme l'objet le fait entre deux synchros.
// Le serveur envoie, pour chaque ligne suivie, les heures de passage elles-mêmes (« epochs », jusqu'à 10) avec le temps de
// marche (backend/transit.py, summarize_departures). Sans réseau, ou entre deux lectures, l'appli refait ici exactement
// le même calcul : les minutes, « Partir dans », « Puis … », les cases de l'écran et l'heure restent justes tant qu'il
// reste des passages connus. Quand ils sont tous passés, la ligne n'a plus de minute (« - »), jamais un chiffre faux.
// Calcul pur (aucun import), testé dans scripts/test-bugs.mjs.

type Entry = {
  id?: string;
  state?: string;
  minutes?: number | null;
  time?: string | null;
  leave?: number | null;
  following?: string[];
  skipped?: string | null;
  far?: boolean;
  leave_at?: string | null;
  epochs?: number[];
  walk?: number;
  use_walk?: boolean;
  [k: string]: unknown;
};

// « 8:05 » (comme le serveur, sans zéro devant l'heure) à l'heure de la ville de l'objet (décalage UTC envoyé avec l'heure)
export function hhmmAt(epoch: number, utcOffset: number): string {
  const d = new Date((epoch + utcOffset) * 1000);
  return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

// Même calcul que le serveur : minutes entières jusqu'au passage, à la seconde près
const minutesUntil = (ep: number, now: number) => Math.max(0, Math.floor((ep - now) / 60));

/** Une ligne recomptée à l'instant `now` (secondes). Sans heures de passage : inchangée. `follow` : combien de
 *  passages suivants garder (par défaut, autant qu'avant). */
export function recountEntry<T extends Entry>(e: T, now: number, utcOffset: number, follow?: number): T {
  if (!e || (e.state ?? "ok") !== "ok" || !Array.isArray(e.epochs) || !e.epochs.length) return e;
  const deps = e.epochs.filter((ep) => typeof ep === "number" && ep >= now);
  if (!deps.length) return { ...e, state: "no_service", minutes: null, time: null, leave: null, following: [], skipped: null, far: false, leave_at: null };
  const walk = Number(e.walk ?? 0) || 0;
  const useWalk = !!e.use_walk;
  let idx = 0;
  if (useWalk) {
    const found = deps.findIndex((ep) => minutesUntil(ep, now) >= walk);
    idx = found < 0 ? deps.length - 1 : found;
  }
  const m = minutesUntil(deps[idx], now);
  const n = follow ?? (e.following ?? []).length;
  return {
    ...e,
    minutes: m,
    time: hhmmAt(deps[idx], utcOffset),
    leave: e.leave == null ? null : Math.max(0, m - walk),
    following: deps.slice(idx + 1, idx + 1 + n).map((ep) => hhmmAt(ep, utcOffset)),
    skipped: idx > 0 ? hhmmAt(deps[idx - 1], utcOffset) : null,
    far: m >= 100,
    leave_at: useWalk && m >= 100 ? hhmmAt(deps[idx] - walk * 60, utcOffset) : null,
  };
}

type View = {
  clock?: { epoch?: number; utc_offset?: number; time?: string; [k: string]: unknown } | null;
  transit?: Entry[];
  next_minutes?: number | null;
  next_time?: string | null;
  leave_in_minutes?: number | null;
  following?: string[];
  following_all?: string[];
  skipped?: string | null;
  departures_count?: number;
  widgets?: { type: string; data?: any; [k: string]: unknown }[];
  [k: string]: unknown;
};

/** Tout l'écran recompté à l'instant `now` (secondes) : les lignes, le départ principal, les cases et l'heure. */
export function recountView<V extends View>(v: V, now: number): V {
  if (!v || !v.clock || typeof v.clock.epoch !== "number") return v;
  const off = Number(v.clock.utc_offset ?? 0) || 0;
  const transit = (v.transit ?? []).map((e) => recountEntry(e, now, off));
  const byId = (id?: string) => transit.find((e) => e.id === (id || "main"));
  const out: V = { ...v, transit, clock: { ...v.clock, epoch: now, time: hhmmAt(now, off) } };
  const main = byId("main");
  if (main && Array.isArray(main.epochs) && main.epochs.length) {
    const all = recountEntry(main, now, off, Math.max((v.following_all ?? []).length, (main.following ?? []).length));
    out.next_minutes = all.minutes ?? undefined;
    out.next_time = all.time ?? undefined;
    if (v.leave_in_minutes != null) out.leave_in_minutes = all.leave ?? null;
    out.following_all = all.following ?? [];
    out.following = (all.following ?? []).slice(0, v.departures_count ?? (v.following ?? []).length);
    out.skipped = all.skipped ?? null;
  }
  if (Array.isArray(v.widgets)) {
    out.widgets = v.widgets.map((w) => {
      const d = w.data;
      if (!d || typeof d !== "object") return w;
      if (w.type === "next" && Array.isArray(d.epochs)) return { ...w, data: recountEntry(d, now, off) };
      if (w.type === "transit" && Array.isArray(d.entries)) return { ...w, data: { ...d, entries: d.entries.map((e: Entry) => recountEntry(e, now, off)) } };
      const e = byId(d.stop);
      if (!e || !Array.isArray(e.epochs)) return w;
      if (w.type === "leave" && d.minutes != null) return { ...w, data: { ...d, minutes: e.leave ?? null } };
      if (w.type === "following" && Array.isArray(d.times)) {
        const r = recountEntry(e, now, off, d.times.length);
        return { ...w, data: { ...d, times: r.following ?? [] } };
      }
      return w;
    });
  }
  return out;
}
