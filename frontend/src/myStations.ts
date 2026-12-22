// V14 (HOR-02, maquette F1 validée le 20/12) : « Gares et stations » de Fiches horaires. Les gares et les stations
// qu'on a ajoutées, gardées sur ce téléphone, dans l'ordre d'ajout. Une gare (des trains ou des RER) ouvre son tableau
// des départs et des arrivées ; une station de métro, de tram ou de bus ouvre ses prochains passages, ligne par ligne.
// V14 (HOR-05, maquettes A1 à A5) : la tuile Horaires de l'accueil montre la gare choisie ici (ou la première gare).
import { onPrefs } from "@/src/prefsBus";
import { useEffect, useState } from "react";

import type { Line } from "@/src/api";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

export type MyStation = { id: string; name: string; lat?: number; lon?: number; lines: Line[] };

/** Une gare : au moins une ligne de train ou de RER. */
export const isGare = (st: { lines?: Line[] } | null | undefined) => !!st && (st.lines ?? []).some((l) => l.mode === "train" || l.mode === "rer");

const KEY = "my_stations_v1";
const TILE_KEY = "timetable_tile_gare_v1";
export const MAX_MY_STATIONS = 12;

function clean(list: unknown): MyStation[] {
  if (!Array.isArray(list)) return [];
  const out: MyStation[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== "string" || !o.id || typeof o.name !== "string" || out.some((y) => y.id === o.id)) continue;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const lines = Array.isArray(o.lines) ? (o.lines as Line[]).filter((l) => l && typeof l.id === "string" && typeof l.code === "string") : [];
    out.push({ id: o.id, name: o.name, lat: num(o.lat), lon: num(o.lon), lines });
  }
  return out.slice(0, MAX_MY_STATIONS);
}

let mem: MyStation[] | null = null;
let loading: Promise<MyStation[]> | null = null;
const subs = new Set<(v: MyStation[]) => void>();
function load() {
  if (mem) return Promise.resolve(mem);
  loading ??= storage
    .getItem(KEY, "")
    .then((raw) => {
      let v: MyStation[] = [];
      try {
        if (raw) v = clean(JSON.parse(String(raw)));
      } catch (err) { noteQuiet("myStations:load", err); }
      mem ??= v;
      subs.forEach((f) => f(mem!));
      return mem;
    })
    .catch(() => (mem ??= []));
  return loading;
}
onPrefs([KEY], () => {
  mem = null;
  loading = null;
  load().catch(() => undefined);
});
function write(v: MyStation[]) {
  mem = clean(v);
  subs.forEach((f) => f(mem!));
  storage.setItem(KEY, JSON.stringify(mem)).catch(() => undefined);
}

/** Les gares et stations ajoutées ; `ready` : la liste est lue (avant, elle est vide). */
export function useMyStations() {
  const [list, setList] = useState<MyStation[]>(mem ?? []);
  const [ready, setReady] = useState(!!mem);
  useEffect(() => {
    const f = (v: MyStation[]) => {
      setList(v);
      setReady(true);
    };
    subs.add(f);
    load().then(f).catch(() => undefined);
    return () => {
      subs.delete(f);
    };
  }, []);
  return {
    list,
    ready,
    has: (id: string) => list.some((x) => x.id === id),
    /** Ajoutée en bas de la liste ; déjà là : ses lignes sont remises à jour, elle garde sa place. */
    add: (st: MyStation) => {
      const cur = mem ?? list;
      write(cur.some((x) => x.id === st.id) ? cur.map((x) => (x.id === st.id ? { ...x, ...st, lines: st.lines.length ? st.lines : x.lines } : x)) : [...cur, st]);
    },
    remove: (id: string) => write((mem ?? list).filter((x) => x.id !== id)),
  };
}

// ---- la gare de la tuile Horaires (l'identifiant d'une gare de la liste ; vide = la première gare)
let tileMem: string | null | undefined;
const tileSubs = new Set<(v: string | null) => void>();
const readTile = () =>
  storage.getItem(TILE_KEY, "").then((raw) => {
    tileMem = typeof raw === "string" && raw ? raw : null;
    tileSubs.forEach((f) => f(tileMem!));
  });
onPrefs([TILE_KEY], () => void readTile().catch(() => undefined));
export function useTileGare(): [string | null, (id: string | null) => void] {
  const [v, setV] = useState<string | null>(tileMem ?? null);
  useEffect(() => {
    tileSubs.add(setV);
    if (tileMem === undefined) readTile().catch(() => undefined);
    return () => {
      tileSubs.delete(setV);
    };
  }, []);
  const save = (id: string | null) => {
    tileMem = id;
    tileSubs.forEach((f) => f(id));
    storage.setItem(TILE_KEY, id ?? "").catch(() => undefined);
  };
  return [v, save];
}

/** La gare de la tuile : celle choisie si elle est encore dans la liste, sinon la première gare de la liste. */
export function tileGareOf(list: MyStation[], chosen: string | null): MyStation | null {
  const gares = list.filter(isGare);
  return gares.find((x) => x.id === chosen) ?? gares[0] ?? null;
}
