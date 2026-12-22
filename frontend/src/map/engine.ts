// V11 (Q06) : ce que la page de carte (src/map/mapHtml.ts) fait pour remplir la carte, repris pour la carte native
// (src/map/NativeMap.tsx), avec les mêmes règles et les mêmes adresses du serveur (donc les mêmes caches) :
//   - le réseau lourd entier (métro, RER, train, tram) d'un coup, gardé, jamais remplacé par une version partielle ;
//     les stations venues de l'appli que le réseau n'a pas ; redemandé seulement à plus de 30 km ;
//   - les lignes de bus par carreaux fixes de la finesse voulue (tant qu'il en manque, le dessin d'avant reste) ;
//   - les Vélib' de près ; les arrêts de la région gardés sur le téléphone (« near ») ;
//   - les rames en mouvement (Labo), qui glissent le long du tracé de leur ligne.
// Rien ne se fait pendant un geste : tout attend la fin du mouvement (view).
import { poleFeatures } from "@/src/map/stationKind";
import { NET_LEVELS } from "@/src/map/mapHtml";
import { diskGet, diskPut, diskDelete } from "@/src/map/diskCache";
import {
  drawnAt,
  netExtras,
  netExtrasSig,
  netPoints,
  NetPts,
  netReplace,
  netUseStored,
  NetHeld,
  stopsCovers,
  StopsDump,
  StopsEntry,
  stopsFind,
  stopsIndexAdd,
  stopsNear,
  stopsStale,
  stopsUrl,
  STOPS_ZOOM,
} from "@/src/map/rules";
import type { MovingTrain, NearStops, VectorStop } from "@/src/map/bridge";
import { noteQuiet } from "@/src/quiet";

type Feat = { type: "Feature"; geometry: any; properties: any };
type FC = { type: "FeatureCollection"; features: Feat[] };
export type SourceId = "qh-net" | "qh-netx" | "qh-pole" | "qh-netbus" | "qh-bus" | "qh-velib" | "qh-mov";
export const EMPTY: FC = { type: "FeatureCollection", features: [] };
type View = { lat: number; lon: number; z: number; w: number; s: number; e: number; n: number; radius: number };
type Level = keyof typeof NET_LEVELS;
type Cell = { key: string; level: Level; x: number; y: number; n: number };
type CellHeld = { busy?: boolean; data?: Feat[]; retry?: number; use: number; c: Cell };
type Part = { pts: number[][]; cum: number[]; len: number };
type Mov = { part: number; from: number; to: number; t0: number; ms: number; color: string; label: string; g: Part[] };

const dist = (a: number[], b: number[]) => {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  const dx = (b[0] - a[0]) * 111320 * k;
  const dy = (b[1] - a[1]) * 110540;
  return Math.sqrt(dx * dx + dy * dy);
};
const tileX = (lon: number, n: number) => Math.floor(((lon + 180) / 360) * n);
const tileY = (lat: number, n: number) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};
const tileLat = (y: number, n: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
const norm = (x: string) =>
  String(x || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export class MapEngine {
  private api: string;
  private emit: (id: SourceId, fc: FC) => void;
  private onNear: (n: NearStops) => void;
  private net = { modes: [] as string[], velib: false };
  private v: View | null = null;
  private appStops: VectorStop[] = [];
  private whole: Record<string, NetHeld> = {};
  private wholeAt: { lat: number; lon: number } | null = null;
  private wholeVer = 0;
  private wholeSig = "";
  private wholeIdsSig = "";
  private wholeIds: Record<string, 1> = {};
  private wholePts: NetPts = {};
  private cells: Record<string, CellHeld> = {};
  private cellUse = 0;
  private netVer = 0;
  private netSig = "";
  private inflight = 0;
  private waiting: Cell[] = [];
  private velib = { key: "", at: 0, data: null as FC | null };
  private stopsIx: StopsEntry[] | null = null;
  private stopsDump: { e: StopsEntry; d: StopsDump } | null = null;
  private stopsBusy = false;
  private stopsMiss: Record<string, number> = {};
  private lineGeo: Record<string, Part[] | null> = {};
  private movs: Record<string, Mov> = {};
  private gest = false;
  private raf: any = null;
  private timers: any[] = [];
  private dead = false;

  constructor(api: string, emit: (id: SourceId, fc: FC) => void, onNear: (n: NearStops) => void) {
    this.api = api;
    this.emit = emit;
    this.onNear = onNear;
  }

  dispose() {
    this.dead = true;
    this.timers.forEach((t) => clearTimeout(t));
    if (this.raf) cancelAnimationFrame(this.raf);
  }
  private later(f: () => void, ms: number) {
    const t = setTimeout(() => !this.dead && f(), ms);
    this.timers.push(t);
    if (this.timers.length > 50) this.timers = this.timers.slice(-30);
  }

  /** dès l'ouverture : le réseau du lieu et les arrêts de la région, avant même que la carte soit prête */
  warm(lat: number, lon: number) {
    diskGet("qh-net-stamps").then((t) => {
      try {
        if (t && !this.stampsMem) this.stampsMem = JSON.parse(t);
      } catch (err) { noteQuiet("engine:warm", err); }
    });
    this.loadIndex();
    this.wholeNet({ lat, lon });
    this.stopsWarm(lat, lon);
  }
  /** V11 suite n°2 : la carte va vers ce point (recherche, « ma position ») : ses tracés se chargent tout de suite */
  prepare(lat: number, lon: number) {
    const hit = (this.index ?? []).filter((x) => Array.isArray(x.bbox) && x.bbox[0] <= lon && x.bbox[2] >= lon && x.bbox[1] <= lat && x.bbox[3] >= lat);
    if (hit.length) hit.forEach((x) => this.loadNet(this.netUrl(x.lat, x.lon)));
    else this.wholeNet({ lat, lon });
  }
  setNet(net: { modes: string[]; velib: boolean }) {
    const changed = JSON.stringify(net) !== JSON.stringify(this.net);
    this.net = net;
    if (changed) {
      this.netSig = "";
      this.refresh();
      this.pushVelib();
    }
  }
  // V11 suite, point 3 : les arrêts de l'appli ne repartent vers la carte que s'ils ont changé, et jamais pendant un geste
  // (avant : à chaque fin de geste, tout le réseau — près de 900 Ko — était renvoyé et redécoupé)
  private stopsSig = "";
  private busSig = "";
  private netAfterGesture = false;
  setStops(list: VectorStop[]) {
    const sig = list.map((s) => s.id).join(",");
    if (sig === this.stopsSig) return;
    this.stopsSig = sig;
    this.appStops = list;
    if (this.gest) {
      this.netAfterGesture = true;
      return;
    }
    this.pushBus();
    this.pushNet();
  }
  gesture(on: boolean) {
    this.gest = on;
    // V13 (10/12, point 1 du plan : « le petit accroc quand la carte s'arrête ») : ce qui attendait la fin du geste
    // n'est plus envoyé dans la même image que la vue (view, juste après) : les tracés d'abord, les bus 120 ms plus tard
    if (!on && this.netAfterGesture) {
      this.netAfterGesture = false;
      this.later(() => !this.gest && this.pushNet(), 16);
      this.later(() => !this.gest && this.pushBus(), 120);
    }
    if (!on && Object.keys(this.movs).length) this.tick();
  }
  /** la vue après un mouvement (zoom de MapLibre, tuiles de 512). V12 (point 2) : une chose à la fois — d'abord les
   *  tracés, puis les bus, les Vélib', les arrêts — chacune à 90 ms de la précédente, et abandonnée si la carte repart. */
  private viewSeq = 0;
  view(v: View) {
    this.v = v;
    const tok = ++this.viewSeq;
    const steps: (() => void)[] = [
      () => {
        this.wholeNet();
        this.pushNet();
      },
      () => {
        const lv = this.levelOf(v.z + 1);
        if (lv && this.busOn()) this.viewCells(lv).forEach((c) => this.fetchCell(c));
      },
      () => this.velibNet(),
      () => this.stopsView(),
    ];
    steps.forEach((f, i) => {
      if (i === 0) f();
      else this.later(() => tok === this.viewSeq && !this.gest && f(), i * 90);
    });
  }
  /** tout reposer (style rechargé) */
  refill() {
    this.wholeSig = "";
    this.extraSig = "";
    this.poleSig = "";
    this.netSig = "";
    this.busSig = "";
    this.pushNet();
    this.pushBus();
    this.pushVelib();
    this.pushMov();
  }
  stationNamed(name: string): number[] | null {
    const n = norm(name);
    if (!n) return null;
    for (const k of Object.keys(this.whole))
      for (const f of this.whole[k].data) {
        if (f.properties.kind !== "st") continue;
        const x = norm(f.properties.name);
        if (x === n || x.startsWith(n) || n.startsWith(x)) return f.geometry.coordinates;
      }
    return null;
  }

  // ------------------------------------------------------------ réseau lourd entier
  private refresh() {
    if (!this.v) return;
    this.wholeNet();
    const lv = this.levelOf(this.v.z + 1);
    if (lv && this.busOn()) this.viewCells(lv).forEach((c) => this.fetchCell(c));
    this.pushNet();
    this.velibNet();
  }
  // V11 suite n°2 (fluidité) : les villes à métro ou tram (/map/networks), leur zone ; chacune a UNE adresse (son centre),
  // donc une seule réserve sur le téléphone, retrouvée d'où qu'on arrive. Leurs tracés se chargent dès que la vue touche
  // leur zone (pas seulement à 30 km du centre, une fois la carte arrêtée), plusieurs à la fois, et sont gardés d'avance.
  private index: { id: string; lat: number; lon: number; bbox: number[] }[] | null = null;
  private indexBusy = false;
  private busyUrls: Record<string, 1> = {};
  private urlKey: Record<string, string> = {};
  private prefetched = false;
  private netUrl(lat: number, lon: number) {
    return `${this.api}/map/network?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`;
  }
  private async loadIndex() {
    if (this.index || this.indexBusy) return;
    this.indexBusy = true;
    const u = `${this.api}/map/networks`;
    const take = (t: string | null) => {
      try {
        const d = t ? JSON.parse(t) : null;
        if (Array.isArray(d?.networks) && d.networks.length) this.index = d.networks;
      } catch (err) { noteQuiet("engine:take", err); }
    };
    take(await diskGet(u));
    if (this.index) this.refresh();
    try {
      const t = await (await fetch(u)).text();
      take(t);
      if (this.index) diskPut(u, t);
    } catch (err) { noteQuiet("engine:take", err); }
    this.indexBusy = false;
    if (this.index) this.refresh();
  }
  /** les villes dont la zone touche la vue (un peu agrandie), de la plus proche à la plus loin */
  private wanted(): { lat: number; lon: number }[] {
    const v = this.v;
    if (!v || !this.index) return [];
    const padX = (v.e - v.w) * 0.35;
    const padY = (v.n - v.s) * 0.35;
    const w = v.w - padX, e = v.e + padX, s = v.s - padY, n = v.n + padY;
    return this.index
      .filter((x) => Array.isArray(x.bbox) && x.bbox[0] <= e && x.bbox[2] >= w && x.bbox[1] <= n && x.bbox[3] >= s)
      .sort((a, b) => dist([a.lon, a.lat], [v.lon, v.lat]) - dist([b.lon, b.lat], [v.lon, v.lat]))
      .slice(0, 4);
  }
  private async wholeNet(at?: { lat: number; lon: number }) {
    if (!this.index) this.loadIndex();
    const list = at ? [] : this.wanted();
    if (list.length) {
      list.forEach((x) => this.loadNet(this.netUrl(x.lat, x.lon)));
      if (!this.prefetched) this.later(() => this.prefetch(), 4000);
      return;
    }
    // ailleurs (un réseau sans métro ni tram) : comme avant, le réseau au centre de la vue, redemandé à plus de 30 km
    const p = at ?? (this.v ? { lat: this.v.lat, lon: this.v.lon } : null);
    if (!p) return;
    if (this.wholeAt && dist([this.wholeAt.lon, this.wholeAt.lat], [p.lon, p.lat]) < 30000) return;
    this.wholeAt = p;
    this.loadNet(this.netUrl(p.lat, p.lon), () => (this.wholeAt = null));
  }
  /** un réseau : d'abord la réserve du téléphone (tout de suite), puis le serveur */
  private async loadNet(nu: string, failed?: () => void) {
    const known = this.urlKey[nu];
    if (known && this.whole[known]?.full) {
      this.whole[known].use = Date.now();
      return;
    }
    if (this.busyUrls[nu]) return;
    this.busyUrls[nu] = 1;
    const take = (d: any) => {
      const k = (d.networks || []).join(",") || "?";
      this.urlKey[nu] = k;
      return k;
    };
    let fresh = false;
    const t0 = await diskGet(nu);
    if (t0 && !this.dead) {
      try {
        const d = JSON.parse(t0);
        const k = take(d);
        if (netUseStored(this.whole[k], d)) {
          this.whole[k] = { data: d.features, use: Date.now(), old: true, full: true };
          this.wholeVer++;
          this.trim();
          this.pushNet();
        }
        fresh = Date.now() - (this.stamps()[nu] ?? 0) < 12 * 3600000;
      } catch (err) { noteQuiet("engine:take", err); }
    }
    if (fresh) {
      delete this.busyUrls[nu];
      return;
    }
    try {
      const r = await fetch(nu);
      const text = await r.text();
      const d = JSON.parse(text);
      if (!d.loading) {
        diskPut(nu, text);
        this.stamp(nu);
      }
      const k = take(d);
      if (netReplace(this.whole[k], d)) {
        this.whole[k] = { data: d.features || [], use: Date.now(), full: !d.loading };
        this.wholeVer++;
        this.trim();
        this.pushNet();
      } else if (this.whole[k]) this.whole[k].use = Date.now();
      delete this.busyUrls[nu];
      if (d.loading)
        this.later(() => {
          failed?.();
          this.refresh();
        }, 5000);
    } catch {
      this.later(() => {
        delete this.busyUrls[nu];
        failed?.();
      }, 8000);
    }
  }
  /** au plus 6 réseaux en mémoire ; jamais ceux que la vue touche */
  private trim() {
    const keep = new Set(this.wanted().map((x) => this.urlKey[this.netUrl(x.lat, x.lon)]).filter(Boolean));
    const ks = Object.keys(this.whole).filter((k) => !keep.has(k));
    while (Object.keys(this.whole).length > 6 && ks.length) {
      ks.sort((a, b) => (this.whole[a].use ?? 0) - (this.whole[b].use ?? 0));
      delete this.whole[ks.shift()!];
    }
  }
  // quand chaque réseau a été gardé sur le téléphone
  private stampsMem: Record<string, number> | null = null;
  private stamps(): Record<string, number> {
    return this.stampsMem ?? {};
  }
  private stamp(nu: string) {
    const m = { ...this.stamps(), [nu]: Date.now() };
    this.stampsMem = m;
    diskPut("qh-net-stamps", JSON.stringify(m));
  }
  /** les autres villes à métro ou tram, gardées sur le téléphone une à une, sans gêner (une fois par semaine : les tracés
   *  changent rarement, et la ville regardée se rafraîchit d’elle-même toutes les 12 h) */
  /** V12 : les lignes dessinées par les tuiles (le moteur de carte natif les lit lui-même) : plus de téléchargement
   *  d'avance des grandes villes ; le réseau de la vue reste chargé pour la bulle Lignes et les rames en direct */
  tiles = false;
  setTiles(on: boolean) {
    this.tiles = on;
  }
  private async prefetch() {
    if (this.prefetched || !this.index || this.dead || this.tiles) return;
    this.prefetched = true;
    const v = this.v;
    const list = [...this.index].sort((a, b) => (v ? dist([a.lon, a.lat], [v.lon, v.lat]) - dist([b.lon, b.lat], [v.lon, v.lat]) : 0));
    for (const x of list) {
      if (this.dead) return;
      const nu = this.netUrl(x.lat, x.lon);
      if (Date.now() - (this.stamps()[nu] ?? 0) < 7 * 24 * 3600000 || this.busyUrls[nu]) continue;
      while (this.gest && !this.dead) await new Promise((r) => setTimeout(r, 500));
      try {
        const text = await (await fetch(nu)).text();
        // V11 (fluidité) : sans décoder tout le réseau (près de 1 Mo, une saccade) : seul « loading » compte ici
        const tail = text.slice(-400);
        if (text.length > 200 && tail.includes('"loading":false') && text.startsWith("{")) {
          diskPut(nu, text);
          this.stamp(nu);
        }
      } catch (err) { noteQuiet("engine:prefetch", err); }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  private extraSig = "";
  private poleSig = "";
  /** 16/12 : vrai si le réseau de la vue est chargé (sinon shownKeys rend les autres réseaux gardés en mémoire) */
  private viewHasNet = false;
  /** V11 (fluidité) : les réseaux que la vue touche ; les autres restent en mémoire mais ne chargent pas la carte */
  private shownKeys(): string[] {
    const all = Object.keys(this.whole).sort();
    if (!this.index || !this.v) return all;
    const on = new Set(this.wanted().map((x) => this.urlKey[this.netUrl(x.lat, x.lon)]).filter(Boolean));
    if (this.wholeAt) {
      const k = this.urlKey[this.netUrl(this.wholeAt.lat, this.wholeAt.lon)];
      if (k) on.add(k);
    }
    const out = all.filter((k) => on.has(k));
    this.viewHasNet = out.length > 0;
    return out.length ? out : all;
  }
  /** V14 (MAP-04) : la place dessinée d'une station, d'après le réseau de la vue (sans interroger la carte) */
  drawnAt(st: { lat: number; lon: number; name?: string }): number[] | null {
    return drawnAt(this.shownKeys().flatMap((k) => this.whole[k].data), st);
  }
  private pushNet() {
    const wk = this.shownKeys();
    const ws = wk.join(";") + "#" + this.wholeVer;
    if (ws !== this.wholeIdsSig) {
      this.wholeIdsSig = ws;
      this.wholeIds = {};
      wk.forEach((k) => this.whole[k].data.forEach((f) => f.properties.kind === "st" && (this.wholeIds[f.properties.id] = 1)));
      this.wholePts = netPoints(wk.flatMap((k) => this.whole[k].data));
    }
    if (ws !== this.wholeSig) {
      this.wholeSig = ws;
      const feats: Feat[] = [];
      const seen: Record<string, 1> = {};
      // V11 (D29) : un réseau encore partiel montre ses stations, pas ses tracés (jamais de lignes coupées)
      wk.forEach((k) => {
        const part = !this.whole[k].full;
        this.whole[k].data.forEach((f) => {
          if (f.properties.kind === "st") {
            if (seen[f.properties.id]) return;
            seen[f.properties.id] = 1;
          } else if (part) return;
          feats.push(f);
        });
      });
      this.emit("qh-net", { type: "FeatureCollection", features: feats });
    }
    // les grandes stations de l'appli absentes du réseau : leur propre petite source
    // V12.0.3 : avec les tuiles, les stations sont déjà dessinées : tant que le réseau de la vue n'est pas là (pour
    // comparer), aucune station en plus (sinon deux ronds pour une même station)
    // 16/12 (Malo, Masséna à Lyon : deux ronds pour une station) : avec les tuiles, on ne compare qu'au réseau de la VUE.
    // Avant, s'il n'était pas encore là, on comparait aux réseaux gardés d'ailleurs (Paris) : aucune station de Lyon n'y
    // était, et chaque station de Lyon reprenait un second rond à sa vraie position, à côté de celui des tuiles.
    const extra = this.tiles && (!wk.length || !this.viewHasNet) ? [] : netExtras(this.appStops, this.wholeIds, this.wholePts);
    const xs = netExtrasSig(extra);
    if (xs !== this.extraSig) {
      this.extraSig = xs;
      this.emit("qh-netx", {
        type: "FeatureCollection",
        features: extra.map((s) => {
          const heavy = (s.modes || "").split(",").filter((m) => m && m !== "bus");
          return { type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { kind: "st", id: s.id, name: s.name, color: s.color, hub: s.hub ? 1 : 0, heavy: heavy.join(","), modes: s.modes, lines: "", idf: s.idf ? 1 : 0 } } as Feat;
        }),
      });
    }
    // V14 (UX-31, P3) : les anneaux des pôles, à la place de leurs stations
    const ps = ws + "|" + xs;
    if (ps !== this.poleSig) {
      this.poleSig = ps;
      this.emit("qh-pole", { type: "FeatureCollection", features: poleFeatures(wk.flatMap((k) => this.whole[k].data), extra) as any });
    }
    this.pushBusLines();
  }

  // ------------------------------------------------------------ lignes de bus par carreaux
  private busOn() {
    return this.net.modes.includes("bus");
  }
  private levelOf(az: number): Level | null {
    const L = NET_LEVELS;
    return az >= L.fine.from ? "fine" : az >= L.mid.from ? "mid" : az >= L.coarse.from ? "coarse" : null;
  }
  private viewCells(level: Level): Cell[] {
    const v = this.v!;
    const tz = NET_LEVELS[level].cell;
    const n = Math.pow(2, tz);
    const x0 = tileX(v.w, n);
    const x1 = tileX(v.e, n);
    const y0 = tileY(v.n, n);
    const y1 = tileY(v.s, n);
    const out: Cell[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (out.length < 24) out.push({ key: `${level}/${x}/${y}`, level, x, y, n });
    return out;
  }
  private cellUrl(c: Cell) {
    const lat = (tileLat(c.y, c.n) + tileLat(c.y + 1, c.n)) / 2;
    const lon = ((c.x + 0.5) / c.n) * 360 - 180;
    const half = (40075016 * Math.cos((lat * Math.PI) / 180)) / c.n / 2;
    return `${this.api}/map/lines?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&r=${Math.round(half * 1.08)}&z=${NET_LEVELS[c.level].z}&modes=bus&stations=0`;
  }
  private fetchCell(c: Cell) {
    const k = c.key + "|bus";
    const hit = this.cells[k];
    if (hit && (hit.busy || (hit.data && !(hit.retry && Date.now() > hit.retry)) || (!hit.data && Date.now() < (hit.retry ?? 0)))) return;
    this.cells[k] = { busy: true, use: ++this.cellUse, c };
    if (this.inflight >= 4) {
      this.waiting.push(c);
      return;
    }
    this.inflight++;
    fetch(this.cellUrl(c))
      .then((r) => {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      })
      .then((d) => {
        if (d.loading && !(d.features || []).length) {
          this.cells[k] = { retry: Date.now() + 4000, use: this.cellUse, c };
          this.later(() => this.refresh(), 4200);
          return;
        }
        this.cells[k] = { data: d.features || [], use: ++this.cellUse, c };
        this.netVer++;
        if (d.loading) this.cells[k].retry = Date.now() + 5000;
        this.pushNet();
      })
      .catch(() => {
        this.cells[k] = { retry: Date.now() + 15000, use: this.cellUse, c };
      })
      .then(() => {
        this.inflight--;
        const nx = this.waiting.shift();
        if (nx) {
          delete this.cells[nx.key + "|bus"];
          this.fetchCell(nx);
        }
      });
    const keys = Object.keys(this.cells);
    if (keys.length > 140)
      keys
        .sort((a, b) => this.cells[a].use - this.cells[b].use)
        .slice(0, keys.length - 120)
        .forEach((x) => {
          if (!this.cells[x].busy) delete this.cells[x];
        });
  }
  private pushBusLines() {
    if (!this.busOn()) {
      if (this.netSig !== "off") {
        this.netSig = "off";
        this.emit("qh-netbus", EMPTY);
      }
      return;
    }
    if (!this.v) return;
    const lv = this.levelOf(this.v.z + 1);
    const use: string[] = [];
    let missing = false;
    if (lv)
      this.viewCells(lv).forEach((c) => {
        const h = this.cells[c.key + "|bus"];
        if (h && h.data) {
          h.use = ++this.cellUse;
          use.push(c.key + "|bus");
        } else if (!h || h.busy) missing = true;
      });
    // V11 (D29) : tant qu'une case de la vue arrive encore, on garde le dessin d'avant
    if (lv && missing && this.netSig && this.netSig !== "off") return;
    if (lv && missing) {
      const v = this.v;
      Object.keys(this.cells).forEach((k) => {
        const h = this.cells[k];
        if (!h.data || h.c.level === lv) return;
        const c = h.c;
        const w = (c.x / c.n) * 360 - 180;
        const e = ((c.x + 1) / c.n) * 360 - 180;
        const nn = tileLat(c.y, c.n);
        const s = tileLat(c.y + 1, c.n);
        if (e >= v.w && w <= v.e && nn >= v.s && s <= v.n) use.push(k);
      });
    }
    const sig = use.sort().join(";") + "#" + this.netVer;
    if (sig === this.netSig) return;
    this.netSig = sig;
    const feats: Feat[] = [];
    use.forEach((k) => this.cells[k].data!.forEach((f) => f.properties.kind === "line" && feats.push(f)));
    this.emit("qh-netbus", { type: "FeatureCollection", features: feats });
  }

  // ------------------------------------------------------------ arrêts de bus de l'appli (couche regroupée)
  private pushBus() {
    // V14 (UX-31, 21/12) : l'arrêt de bus du même nom qu'une station a de nouveau son point : une petite icône de bus, qui
    // ne se confond plus avec la station (le 16/12, deux ronds pareils à Masséna)
    const list = this.appStops.filter((s) => !s.big);
    const sig = list.map((s) => s.id).join(",");
    if (sig === this.busSig) return;
    this.busSig = sig;
    this.emit("qh-bus", {
      type: "FeatureCollection",
      features: list.map((s) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { id: s.id, name: s.name, color: s.color } })),
    });
  }

  // ------------------------------------------------------------ Vélib'
  private velibNet() {
    if (!this.net.velib || !this.v) return;
    if (this.v.z + 1 < 14.2) return;
    const r = Math.min(4000, Math.max(600, this.v.radius * 1.3));
    const key = `${this.v.lat.toFixed(3)},${this.v.lon.toFixed(3)},${Math.round(r / 500)}`;
    if (key === this.velib.key && Date.now() - this.velib.at < 60000) return;
    this.velib.key = key;
    this.velib.at = Date.now();
    fetch(`${this.api}/map/velib?lat=${this.v.lat.toFixed(5)}&lon=${this.v.lon.toFixed(5)}&r=${Math.round(r)}`)
      .then((x) => x.json())
      .then((d) => {
        this.velib.data = d;
        this.pushVelib();
      })
      .catch(() => {
        this.velib.at = 0;
      });
  }
  private pushVelib() {
    this.emit("qh-velib", this.net.velib && this.velib.data ? this.velib.data : EMPTY);
  }

  // ------------------------------------------------------------ arrêts de la région gardés sur le téléphone
  private static IX = "qh-stops-index";
  private async stopsIndex(): Promise<StopsEntry[]> {
    if (this.stopsIx) return this.stopsIx;
    const t = await diskGet(MapEngine.IX);
    try {
      this.stopsIx = t ? JSON.parse(t) : [];
    } catch {
      this.stopsIx = [];
    }
    if (!Array.isArray(this.stopsIx)) this.stopsIx = [];
    return this.stopsIx!;
  }
  private stopsView() {
    const v = this.v;
    if (!v || v.z + 1 < STOPS_ZOOM) return;
    const d = this.stopsDump?.d;
    if (d && stopsCovers(d.nets?.[0]?.bbox, v.lat, v.lon)) {
      this.onNear({ lat: v.lat, lon: v.lon, covered: !!d.complete, list: stopsNear(d, v.lat, v.lon, Math.min(3000, v.radius * 1.15)) as any });
      if (stopsStale(this.stopsDump!.e, Date.now()) && !this.stopsBusy) {
        this.stopsBusy = true;
        this.stopsFetch(v.lat, v.lon, true);
      }
      return;
    }
    const cell = v.lat.toFixed(1) + "," + v.lon.toFixed(1);
    if (this.stopsMiss[cell] && Date.now() < this.stopsMiss[cell]) return;
    if (this.stopsBusy) return;
    this.stopsBusy = true;
    this.stopsFromDisk(v.lat, v.lon)
      .then((hit) => {
        if (hit) {
          this.stopsDump = hit;
          this.stopsBusy = false;
          this.stopsView();
          return;
        }
        return this.stopsFetch(v.lat, v.lon, false);
      })
      .catch(() => {
        this.stopsBusy = false;
        this.stopsMiss[cell] = Date.now() + 60000;
      });
  }
  private async stopsFromDisk(lat: number, lon: number) {
    const ix = await this.stopsIndex();
    const e = stopsFind(ix, lat, lon);
    if (!e) return null;
    const t = await diskGet(e.u);
    if (!t) return null;
    const d = JSON.parse(t);
    return d && d.st ? { e, d } : null;
  }
  private stopsWarm(lat: number, lon: number) {
    if (this.stopsDump || this.stopsBusy) return;
    this.stopsBusy = true;
    this.stopsFromDisk(lat, lon)
      .then((hit) => {
        if (hit) {
          this.stopsDump = hit;
          this.stopsBusy = false;
          this.stopsView();
          return;
        }
        return this.stopsFetch(lat, lon, true);
      })
      .catch(() => {
        this.stopsBusy = false;
      });
  }
  private async stopsFetch(lat: number, lon: number, bg: boolean) {
    const u = stopsUrl(this.api, lat, lon);
    const cell = lat.toFixed(1) + "," + lon.toFixed(1);
    try {
      const r = await fetch(u);
      if (!r.ok) throw new Error("http " + r.status);
      const text = await r.text();
      const d: StopsDump = JSON.parse(text);
      if (!d || !d.st || !d.nets) throw new Error("fichier vide");
      const e: StopsEntry = { u, k: d.nets.map((n) => n.id).join(","), b: d.nets[0]?.bbox ?? null, t: Date.now() };
      if (!stopsCovers(e.b, lat, lon)) this.stopsMiss[cell] = Date.now() + 600000;
      this.stopsDump = { e, d };
      this.stopsBusy = false;
      this.stopsView();
      const ix = await this.stopsIndex();
      diskPut(u, text);
      const res = stopsIndexAdd(ix, e);
      this.stopsIx = res.ix;
      res.drop.forEach((x) => diskDelete(x));
      diskPut(MapEngine.IX, JSON.stringify(this.stopsIx));
    } catch {
      this.stopsBusy = false;
      if (!bg) this.stopsMiss[cell] = Date.now() + 60000;
    }
  }

  // ------------------------------------------------------------ rames en mouvement (Labo)
  private lineParts(fc: any): Part[] {
    const parts: Part[] = [];
    (fc.features || []).forEach((f: any) => {
      const g = f.geometry;
      const cs = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
      cs.forEach((pts: number[][]) => {
        const d = [0];
        for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + dist(pts[i - 1], pts[i]));
        if (pts.length > 1) parts.push({ pts, cum: d, len: d[d.length - 1] });
      });
    });
    return parts;
  }
  private at(part: Part, d: number) {
    d = Math.max(0, Math.min(part.len, d));
    const c = part.cum;
    let i = 1;
    while (i < c.length - 1 && c[i] < d) i++;
    const a = part.pts[i - 1];
    const b = part.pts[i];
    const t = (d - c[i - 1]) / Math.max(1e-6, c[i] - c[i - 1]);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  private snap(parts: Part[], p: { lat: number; lon: number }) {
    let best: { dd: number; part: number; d: number } | null = null;
    parts.forEach((part, pi) => {
      for (let i = 1; i < part.pts.length; i++) {
        const a = part.pts[i - 1];
        const b = part.pts[i];
        const k = Math.cos((p.lat * Math.PI) / 180);
        const ax = (a[0] - p.lon) * k;
        const ay = a[1] - p.lat;
        const bx = (b[0] - p.lon) * k;
        const by = b[1] - p.lat;
        const vx = bx - ax;
        const vy = by - ay;
        const L = vx * vx + vy * vy;
        const t = L ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L)) : 0;
        const x = ax + vx * t;
        const y = ay + vy * t;
        const dd = x * x + y * y;
        if (!best || dd < best.dd) best = { dd, part: pi, d: part.cum[i - 1] + (part.cum[i] - part.cum[i - 1]) * t };
      }
    });
    return best as { dd: number; part: number; d: number } | null;
  }
  private upstream(g: Part[], m: MovingTrain) {
    const s = this.snap(g, m.st!);
    if (!s) return null;
    const T = this.stationNamed(m.dest ?? "");
    if (!T) return null;
    const t = this.snap(g, { lon: T[0], lat: T[1] });
    if (!t || t.part !== s.part || Math.abs(t.d - s.d) < 50) return null;
    const sign = t.d > s.d ? -1 : 1;
    const part = g[s.part];
    return { part: s.part, d: Math.max(0, Math.min(part.len, s.d + sign * Math.max(0, m.back || 0))) };
  }
  trains(list: MovingTrain[], accent: string) {
    const keep: Record<string, 1> = {};
    (list || []).forEach((m) => {
      keep[m.id] = 1;
      const g = this.lineGeo[m.line];
      if (!g) {
        if (g !== null) {
          this.lineGeo[m.line] = null;
          fetch(`${this.api}/map/line/${encodeURIComponent(m.line)}?z=13`)
            .then((r) => r.json())
            .then((fc) => {
              this.lineGeo[m.line] = this.lineParts(fc);
              this.trains(list, accent);
            })
            .catch(() => {
              delete this.lineGeo[m.line];
            });
        }
        return;
      }
      if (!g.length) return;
      const tgt = m.st ? this.upstream(g, m) : m.p ? this.snap(g, m.p) : { part: 0, d: (m.frac || 0) * g[0].len };
      if (!tgt) return;
      const mv = this.movs[m.id];
      if (!mv || mv.part !== tgt.part) this.movs[m.id] = { part: tgt.part, from: tgt.d, to: tgt.d, t0: 0, ms: 0, color: m.color || accent, label: m.label || "", g };
      else {
        const now = Date.now();
        const d = mv.ms ? mv.from + (mv.to - mv.from) * Math.min(1, (now - mv.t0) / mv.ms) : mv.to;
        mv.from = d;
        mv.to = tgt.d;
        mv.t0 = now;
        mv.ms = Math.max(0, m.ms == null ? 1200 : m.ms);
        mv.color = m.color || mv.color;
        mv.label = m.label || mv.label;
      }
    });
    Object.keys(this.movs).forEach((k) => {
      if (!keep[k]) delete this.movs[k];
    });
    this.tick();
  }
  private lastMov = 0;
  private tick() {
    if (this.raf || this.dead) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = null;
      if (this.gest) return; // pendant le geste, rien ; repris à la fin (gesture(false))
      const now = Date.now();
      // V13 : au plus 30 fois par seconde (chaque envoi refait toute la source dans le moteur de carte)
      if (now - this.lastMov < 30) {
        this.tick();
        return;
      }
      this.lastMov = now;
      this.pushMov(now);
      if (Object.values(this.movs).some((m) => m.ms && now - m.t0 < m.ms)) this.tick();
    });
  }
  private pushMov(now = Date.now()) {
    this.emit("qh-mov", {
      type: "FeatureCollection",
      features: Object.keys(this.movs).map((k) => {
        const m = this.movs[k];
        const t = m.ms ? Math.min(1, (now - m.t0) / m.ms) : 1;
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        return { type: "Feature", geometry: { type: "Point", coordinates: this.at(m.g[m.part], m.from + (m.to - m.from) * e) }, properties: { id: k, color: m.color, label: m.label } };
      }),
    });
  }
}
