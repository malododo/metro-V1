// V11 (Q06) : la carte NATIVE (MapLibre Native pour Android, sans page web). La même carte que la page MapLibre
// (src/map/mapHtml.ts) : le même style (src/map/style.ts, passé tel quel au moteur natif), les mêmes couches dans le même
// ordre, les mêmes données (src/map/engine.ts : réseau entier, bus par carreaux, Vélib', arrêts de la région, rames) et
// les mêmes gestes (toucher une station ou un groupe d'arrêts, appui long pour l'épingle, la station choisie qui reste
// visible au-dessus de la fiche et ses lignes qui ressortent, retour à la vue d'avant en fermant la fiche).
// Le doigt, le zoom et le défilement passent directement par le téléphone : la fluidité de Google Maps ou de Plans.
// Utilisée seulement si l'APK contient le moteur natif (nativeMapAvailable) et que le Labo ne demande pas l'ancienne.
import React, { forwardRef, startTransition, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AppState, Platform, StyleSheet, Text, View } from "react-native";

import { BACKEND } from "@/src/api";
import type { LatLon, Region, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";
import { EMPTY, MapEngine, SourceId } from "@/src/map/engine";
import { styleMessage } from "@/src/map/page";
import { ATTRIBUTION, DEPTHS, VEIL } from "@/src/map/style";
import { ringProps } from "@/src/map/stationKind";
import { RamesLayer, type RameCenter } from "@/src/map/RamesLayer";
import { useTheme } from "@/src/theme";
import { tuneMaps } from "@/modules/app-icon";
import { getPinch, loadGlide } from "@/src/map/glide";
import { noteMapFrame } from "@/src/map/perf";
import { mapBackend, mapFrames, setGlide } from "@/modules/app-icon";
import { useLabo } from "@/src/labo";
import type * as MLT from "@maplibre/maplibre-react-native";
import { noteQuiet } from "@/src/quiet";

// le moteur natif n'est dans l'APK qu'à partir de la V11 : sans lui, l'appli garde la carte web
let ML: any = null;
if (Platform.OS !== "web") {
  try {
    ML = require("@maplibre/maplibre-react-native");
  } catch {
    ML = null;
  }
}
export const nativeMapAvailable = !!(ML && ML.Map && ML.Camera && ML.GeoJSONSource && ML.Layer);

// les sources que l'appli remplit (les autres viennent du style : fond, satellite, images de secours)
const APP_SOURCES = ["qh-net", "qh-netx", "qh-netbus", "qh-shape", "qh-bus", "qh-pole", "qh-velib", "qh-sel", "qh-mov", "qh-veil"] as const;
// V12 (point 2) : rien n'est rechargé pendant le geste ni juste après : on attend que la carte soit immobile 0,3 s
const IDLE_MS = 300;
// V12 (point 2) : un élan comme Google Maps (réglages du moteur, voir modules/app-icon : tuneMaps) — le lancé glisse
// plus longtemps et plus doucement (300 ms de base au lieu de 150), part dès un geste plus lent, et le zoom à deux
// doigts continue un peu après le lâcher
// V12.0.6 : encore un peu plus de glisse, comme Plans et Google Maps : 380 ms de base, et l'élan part dès un geste plus
// lent (500)
const FLING_BASE_MS = 380;
const FLING_THRESHOLD = 500;
// V13 : notre fond de carte d'Île-de-France (serveur : /api/map/base) — demandé une fois par lancement de l'appli
type BaseInfo = { available: boolean; version: number | null; bounds: number[] };
let baseInfo: BaseInfo | null = null;
let baseAsk: Promise<BaseInfo | null> | null = null;
function askBase(): Promise<BaseInfo | null> {
  if (!baseAsk)
    baseAsk = fetch(`${BACKEND}/api/map/base.json`)
      .then((r) => r.json())
      .then((j) => (baseInfo = j && j.available ? (j as BaseInfo) : null))
      .catch(() => null);
  return baseAsk;
}
// V13 : l'APK V13 (celui qui sait compter les images de la carte) dessine la carte en Vulkan
// (APK V13 bis : les deux moteurs sont dans l'APK, celui du lancement se lit avec mapBackend)
const VULKAN = Platform.OS === "android" && (mapBackend() ? /VULKAN/i.test(mapBackend()![0]) : mapFrames() != null);
// V13 : ce que l'essai « Carte allégée » retire du fond
const LITE_OFF = ["landcover-wood", "landcover-grass", "landcover-other", "park-outline", "park-trees", "wood-trees", "landuse", "water-outline",
  "aeroway-area", "aeroway-runway", "building", "building-3d", "rail", "boundary", "road-path", "road-minor-case", "road-sec-case", "road-pri-case",
  "road-mw-case", "road-minor", "water-name-line", "road-name", "poi", "housenumber", "place-minor", "place-village", "qh-r-shadow"];
// V11 suite (point 15) : les rames ont leur propre source, redessinée seule (src/map/RamesLayer.tsx)
const RAMES_SRC = "qh-rames";
const RAME_TAP = ["qh-r-car", "qh-r-case", "qh-r3-body", "qh-r3-roof"];
type AppSource = (typeof APP_SOURCES)[number];
const ST_LAYERS = ["qh-hub", "qh-st", "qh-hub-x", "qh-st-x", "qh-hub-i", "qh-st-i", "qh-hub-i-x", "qh-st-i-x"];
const TAP = [...ST_LAYERS, "qh-bus", "qh-bus-i", "qh-bus-cluster"];
// les arbres ronds des parcs (Cartoon, Nuit douce) : les mêmes dessins que la page, faits d'avance (assets/map)
const TREES: Record<string, number> = {
  "qh-tree-7CC46A-4E8E3E": require("../../assets/map/qh-tree-7CC46A-4E8E3E.png"),
  "qh-tree-2E5B3B-18331F": require("../../assets/map/qh-tree-2E5B3B-18331F.png"),
};

// V14 (Malo, 13/12 : « le point où je dois aller bouge bizarrement quand je secoue la carte, il n'est pas fixe ») :
// l'épingle d'arrivée était une vue Android posée sur la carte, replacée après chaque image du geste (d'où son retard).
// Elle est maintenant dessinée par le moteur de la carte, comme ma position : deux silhouettes « SDF » (le liseré blanc,
// puis le corps teinté à la couleur de l'appli) et le rond blanc ; elle reste collée à son point.
const PIN_IMAGES = {
  "qh-pin-out": { source: require("../../assets/map/qh-pin-out.png"), sdf: true },
  "qh-pin-in": { source: require("../../assets/map/qh-pin-in.png"), sdf: true },
};

// V14 (UX-31) : les icônes des stations, des bus et des pôles (dessin : src/map/iconArt.ts) ; l'anneau d'un pôle est une
// silhouette « SDF », que la carte teinte à la couleur de chaque ligne
const STATION_IMAGES = {
  "qh-i-metro": require("../../assets/map/qh-i-metro.png"),
  "qh-i-rer": require("../../assets/map/qh-i-rer.png"),
  "qh-i-tram": require("../../assets/map/qh-i-tram.png"),
  "qh-i-train": require("../../assets/map/qh-i-train.png"),
  "qh-i-bus": require("../../assets/map/qh-i-bus.png"),
  "qh-i-pole": require("../../assets/map/qh-i-pole.png"),
  "qh-i-ring-1": { source: require("../../assets/map/qh-i-ring-1.png"), sdf: true },
  "qh-i-ring-2": { source: require("../../assets/map/qh-i-ring-2.png"), sdf: true },
  "qh-i-ring-3": { source: require("../../assets/map/qh-i-ring-3.png"), sdf: true },
  "qh-i-ring-4": { source: require("../../assets/map/qh-i-ring-4.png"), sdf: true },
  "qh-i-ring-5": { source: require("../../assets/map/qh-i-ring-5.png"), sdf: true },
  "qh-i-ring-6": { source: require("../../assets/map/qh-i-ring-6.png"), sdf: true },
};

const metersPerPx = (lat: number, z: number) => (40075016 * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, z));
const dM = (a: number[], b: number[]) => {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
};
// les bornes renvoyées par le moteur : [ouest, sud, est, nord] ou [[ouest, sud], [est, nord]] selon la version
function bbox(b: any): [number, number, number, number] | null {
  if (!b) return null;
  if (Array.isArray(b) && b.length === 4 && typeof b[0] === "number") return b as any;
  if (Array.isArray(b) && b.length === 2 && Array.isArray(b[0])) {
    const xs = [b[0][0], b[1][0]];
    const ys = [b[0][1], b[1][1]];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  if (b.ne && b.sw) return [b.sw[0], b.sw[1], b.ne[0], b.ne[1]];
  return null;
}

export const NativeMap = forwardRef<VectorMapHandle, VectorMapProps>(function NativeMap(p, ref) {
  const { colors } = useTheme();
  const acc = colors.brandPrimary;
  const mapRef = useRef<any>(null);
  const cam = useRef<any>(null);
  const busRef = useRef<any>(null);
  const size = useRef({ w: 0, h: 0 });
  const [labo] = useLabo();
  const bench = p.bench;
  // l'autre affichage (TextureView) : seulement avec l'ancien moteur OpenGL ; l'APK V13 (compteur natif présent) dessine
  // en Vulkan, qui passe par sa propre surface
  const texture = Platform.OS === "android" && !VULKAN && (bench ? !!bench.texture : labo.map_texture === true);
  const lite = bench ? !!bench.lite : labo.map_lite === true;
  // V13 : Labo › Ancien élan, changé carte ouverte : réglé tout de suite
  useEffect(() => {
    setGlide(labo.engine_fling !== true);
    tuneMaps(FLING_BASE_MS, FLING_THRESHOLD);
  }, [labo.engine_fling]);
  const noBase = !!bench?.noBase;
  const [ourInfo, setOurInfo] = useState<BaseInfo | null>(baseInfo);
  useEffect(() => {
    if (!baseInfo) askBase().then((b) => b && setOurInfo(b));
  }, []);
  // le fond OptiGo : demandé (Labo ou banc d'essai), prêt sur le serveur, et la carte s'ouvre dans sa zone
  const inBase = (b: BaseInfo | null) =>
    !!b && p.initial.lon >= b.bounds[0] && p.initial.lon <= b.bounds[2] && p.initial.lat >= b.bounds[1] && p.initial.lat <= b.bounds[3];
  const ourBase = (bench ? !!bench.ourBase : labo.map_base === true) && inBase(ourInfo);
  const noApp = !!bench?.noApp;
  const reg = useRef<Region>({ center: p.initial, zoom: p.initialZoom, radiusM: 800 });
  const cb = useRef(p);
  cb.current = p;
  const [ready, setReady] = useState(false);
  // V11 suite (points 15-16) : ce que montre l'écran (lu par les rames à chaque image, sans redessiner la carte), un
  // geste en cours, et « de près » (les voitures en volume dès le zoom 16,5)
  const busy = useRef(false);
  const area = useRef<{ box: [number, number, number, number] | null; zoom: number }>({ box: null, zoom: p.initialZoom - 1 });
  const [close, setClose] = useState(p.initialZoom - 1 >= 16.5);
  const closeRef = useRef(close);
  closeRef.current = close;
  const [raster, setRaster] = useState(false);
  const [data, setData] = useState<Record<SourceId, any>>({ "qh-net": EMPTY, "qh-netx": EMPTY, "qh-pole": EMPTY, "qh-netbus": EMPTY, "qh-bus": EMPTY, "qh-velib": EMPTY, "qh-mov": EMPTY });

  // ------------------------------------------------------------ le style : le même que la page, partagé en deux
  const msg = useMemo(() => styleMessage({ look: p.look, dark: p.dark, lang: p.lang, satHere: p.satHere }), [p.look, p.dark, p.lang, p.satHere]);
  const { base, appLayers, ramesLayers } = useMemo(() => {
    const st: any = JSON.parse(JSON.stringify(msg.style));
    const isApp = (l: any) => (APP_SOURCES as readonly string[]).includes(l.source) || l.source === RAMES_SRC;
    // en secours (le fond vectoriel ne vient pas) : le fond en images d'Esri, comme la page
    if (raster)
      st.layers.forEach((l: any) => {
        if (l.source === "omt") l.layout = { ...(l.layout || {}), visibility: "none" };
        if (l.id === "esri" || l.id === "esri-ref") l.layout = { ...(l.layout || {}), visibility: "visible" };
      });
    // V13 (essai de fluidité, Labo › « Carte allégée ») : le fond sans ses détails (bâtiments, petites rues, noms
    // de rues, lieux, contours…) : on voit si c'est son poids qui ralentit la carte
    if (ourBase && ourInfo && st.sources?.omt)
      st.sources.omt = {
        type: "vector",
        tiles: [`${BACKEND}/api/map/base/{z}/{x}/{y}.pbf?v=${ourInfo.version ?? 0}`],
        minzoom: 0,
        maxzoom: 14,
        bounds: ourInfo.bounds,
        attribution: st.sources.omt.attribution,
      };
    if (lite || noBase)
      st.layers.forEach((l: any) => {
        if ((lite && LITE_OFF.includes(l.id)) || (noBase && l.source === "omt")) l.layout = { ...(l.layout || {}), visibility: "none" };
      });
    const layers: any[] = st.layers;
    // chaque couche de l'appli se pose juste sous la couche du style qui la suivait (même ordre que la page)
    const app = layers
      .map((l, i) => ({ l, i }))
      .filter((x) => isApp(x.l))
      .map(({ l, i }) => {
        let before: string | undefined;
        for (let j = i + 1; j < layers.length; j++)
          if (!isApp(layers[j])) {
            before = layers[j].id;
            break;
          }
        return { ...l, beforeId: before };
      });
    const sources = { ...st.sources };
    APP_SOURCES.forEach((k) => delete sources[k]);
    delete sources[RAMES_SRC];
    return { base: { ...st, sources, layers: layers.filter((l) => !isApp(l)) }, appLayers: app.filter((l) => l.source !== RAMES_SRC), ramesLayers: app.filter((l) => l.source === RAMES_SRC) };
  }, [msg, raster, lite, noBase, ourBase, ourInfo?.version]);
  const srcOpts = (msg.style as any).sources as Record<string, any>;

  // ------------------------------------------------------------ les données (réseau, bus, Vélib', arrêts, rames)
  const engine = useMemo(
    () =>
      new MapEngine(
        `${BACKEND}/api`,
        // V11 suite (point 16) : la même donnée renvoyée ne redessine rien
        (id, fc) => setData((d) => (d[id] === fc ? d : { ...d, [id]: fc })),
        (n) => cb.current.onNear?.(n),
      ),
    [],
  );
  useEffect(() => {
    engine.warm(p.initial.lat, p.initial.lon);
    return () => engine.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);
  useEffect(() => engine.setNet(msg.net), [engine, msg.net]);
  // V12 : les lignes et les stations en tuiles vectorielles (fabriquées par GitHub, servies telles quelles par le serveur) :
  // le moteur de carte du téléphone les dessine lui-même, pendant le geste. Sans tuiles (serveur ancien, hors ligne au
  // premier lancement), la carte garde l'ancienne façon (le réseau envoyé à la carte).
  const [tiles, setTiles] = useState<number | null>(null);
  useEffect(() => {
    let on = true;
    if (!ML.VectorSource) return;
    fetch(`${BACKEND}/api/map/tiles.json`)
      .then((r) => r.json())
      .then((j) => {
        if (on && j?.available && j.version) {
          setTiles(j.version);
          engine.setTiles(true);
        }
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [engine]);
  useEffect(() => engine.setStops(p.stops), [engine, p.stops]);
  useEffect(() => {
    if (p.trains) engine.trains(p.trains, acc);
  }, [engine, p.trains, acc]);

  // ------------------------------------------------------------ la station choisie : ses lignes ressortent
  const sel = p.selected;
  // V12 suite : le rond de la station choisie se pose sur la station dessinée le long du tracé (les stations sont
  // dessinées sur leurs lignes, à quelques dizaines de mètres de leur vraie position : deux ronds différents sinon)
  const selKey = sel ? `${sel.lat},${sel.lon}` : "";
  const [snap, setSnap] = useState<{ key: string; at: number[] } | null>(null);
  useEffect(() => {
    if (!sel || sel.exact) return; // la place dessinée est déjà connue (touchée, ou donnée par le serveur)
    let on = true;
    let found = false;
    const find = async () => {
      try {
        const pt: any = await mapRef.current?.project?.([sel.lon, sel.lat]);
        const x = Array.isArray(pt) ? pt[0] : pt?.x;
        const y = Array.isArray(pt) ? pt[1] : pt?.y;
        if (x == null || !mapRef.current?.queryRenderedFeatures) return;
        const feats = (await mapRef.current.queryRenderedFeatures([[x - 80, y - 80], [x + 80, y + 80]], { layers: ST_LAYERS })) ?? [];
        const nm = (v: any) => String(v ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
        let best: number[] | null = null;
        let bd = 400; // au plus 400 m entre la vraie position et le dessin
        for (const f of feats) {
          const c = f.geometry?.coordinates;
          const pr = f.properties ?? {};
          if (!c) continue;
          const near = nm(pr.name).length > 4 && nm(sel.name).includes(nm(pr.name)) && dM(c, [sel.lon, sel.lat]) < 200; // « Paris Gare de Lyon Hall 1 - 2 »
          const same = near || (pr.lat0 != null && Math.abs(pr.lat0 - sel.lat) < 2e-4 && Math.abs(pr.lon0 - sel.lon) < 2e-4) || (!!sel.name && nm(pr.name) === nm(sel.name));
          const d = dM(c, [sel.lon, sel.lat]);
          if (same && d < bd) {
            bd = d;
            best = c;
          }
        }
        if (on && best) {
          found = true;
          setSnap({ key: selKey, at: best });
        }
      } catch (err) { noteQuiet("NativeMap:nm", err); }
    };
    find();
    // après le mouvement de la carte vers la station ; depuis la recherche, il peut traverser la France (V14 : deux ronds
    // côte à côte à Hôtel de Ville de Bordeaux et à Gare de Lyon quand on cherchait trop tôt)
    let left = 30; // toutes les 1,2 s jusqu'à ce que la station dessinée soit là (36 s au plus)
    const t2 = setTimeout(find, 500);
    const again = setInterval(() => (found || --left < 0 ? clearInterval(again) : void find()), 1200);
    return () => {
      on = false;
      clearTimeout(t2);
      clearInterval(again);
    };
  }, [selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const selAt = sel ? (snap?.key === selKey ? snap.at : [sel.lon, sel.lat]) : null;
  const selFc = useMemo(
    () => (sel && selAt ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: selAt }, properties: { color: sel.color || acc, ...(sel.icon ? { icon: sel.icon, ...ringProps(sel.ring ?? []) } : {}) } }] } : EMPTY),
    [selAt?.[0], selAt?.[1], sel?.color, sel?.icon, (sel?.ring ?? []).join(","), acc], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hl = sel?.hl && sel.hl.length ? sel.hl : null;
  const pinFc = useMemo(
    () => (p.pin ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [p.pin.lon, p.pin.lat] }, properties: {} }] } : EMPTY),
    [p.pin?.lat, p.pin?.lon], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const meFc = useMemo(
    () => (p.me ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [p.me.lon, p.me.lat] }, properties: {} }] } : EMPTY),
    [p.me?.lat, p.me?.lon], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const selBack = useRef<{ center: number[]; zoom: number } | null>(null);
  const wasSel = useRef(false);
  useEffect(() => {
    const had = wasSel.current;
    wasSel.current = !!sel;
    if (!sel) {
      if (had && selBack.current) {
        const b = selBack.current;
        selBack.current = null;
        cam.current?.easeTo({ center: b.center, zoom: b.zoom, duration: 350, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
      }
      return;
    }
    if (!sel.hide || !mapRef.current?.project) return;
    // V11 (C08) : la station reste visible au-dessus de la fiche ; la carte ne bouge que si elle serait cachée
    Promise.resolve(mapRef.current.project([sel.lon, sel.lat]))
      .then((pt: any) => {
        const x = Array.isArray(pt) ? pt[0] : pt?.x;
        const y = Array.isArray(pt) ? pt[1] : pt?.y;
        const { w, h } = size.current;
        if (y > h - sel.hide! - 30 || y < 90 || x < 20 || x > w - 20) {
          if (!had || !selBack.current) selBack.current = { center: [reg.current.center.lon, reg.current.center.lat], zoom: reg.current.zoom - 1 };
          cam.current?.easeTo({ center: [sel.lon, sel.lat], duration: 350, padding: { top: 0, right: 0, bottom: sel.hide, left: 0 } });
        }
      })
      .catch(() => undefined);
  }, [sel?.lat, sel?.lon, sel?.hide]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ V11 suite (point 15) : carte inclinée, rame suivie, vue embarquée
  const rv = p.rames;
  const riding = !!rv?.ride && !!rv?.sel;
  const following = !!rv?.follow && !!rv?.sel && !riding;
  useEffect(() => {
    if (riding) return; // la vue embarquée pose elle-même sa caméra
    cam.current?.easeTo({ pitch: p.tilt ? 60 : 0, ...(p.tilt ? {} : { bearing: 0 }), duration: 650 });
  }, [p.tilt, riding]); // eslint-disable-line react-hooks/exhaustive-deps
  const onRameCenter = (c: RameCenter) => {
    if (busy.current) return; // le doigt d'abord
    if (riding) {
      // derrière la rame, un peu au-dessus : elle part vers le haut de l'écran
      const { h } = size.current;
      cam.current?.easeTo({ center: [c.lon, c.lat], zoom: 18.3, pitch: 68, bearing: c.bearing, duration: 380, padding: { top: Math.round(h * 0.42), right: 0, bottom: 0, left: 0 } });
    } else if (following) cam.current?.easeTo({ center: [c.lon, c.lat], duration: 380 });
  };
  useEffect(() => {
    if (!riding) cam.current?.easeTo({ padding: { top: 0, right: 0, bottom: 0, left: 0 }, ...(p.tilt ? {} : { pitch: 0, bearing: 0 }), duration: 500 });
  }, [riding]); // eslint-disable-line react-hooks/exhaustive-deps

  // « Sous la ville » : chaque ligne descendue à sa profondeur (k : 0 à la rue, 1 vraie profondeur), les rues voilées
  const deep = p.depth;
  const layerFor0 = (l: any) => {
    const id: string = l.id.replace(/-x$/, "");
    if (id.startsWith("qh-deep")) {
      const d = Number(id.split("-").pop());
      const dy = deep ? d * 9 * deep.k : 0;
      const paint = { ...(l.paint || {}) };
      if (paint["line-translate"]) paint["line-translate"] = [0, dy];
      if (paint["circle-translate"]) paint["circle-translate"] = [0, dy];
      return { layout: { ...(l.layout || {}), visibility: deep ? "visible" : "none" }, paint };
    }
    if (deep && (id === "qh-line" || id === "qh-line-case" || id === "qh-st" || id === "qh-hub" || id === "qh-st-i" || id === "qh-hub-i" || id.startsWith("qh-ring"))) return { layout: { ...(l.layout || {}), visibility: "none" }, paint: l.paint || {} };
    return { layout: l.layout, paint: lineOpacity(id, l.paint || {}) };
  };

  // ------------------------------------------------------------ « va là »
  useImperativeHandle(
    ref,
    () => ({
      // V11 suite n°2 : les tracés de la ville visée se chargent pendant le vol (pas à l'arrivée)
      flyTo: (pt: LatLon, zoom?: number) => (engine.prepare(pt.lat, pt.lon), cam.current?.flyTo({ center: [pt.lon, pt.lat], ...(zoom != null ? { zoom: zoom - 1 } : {}), duration: 1100 })),
      region: () => reg.current,
      rotateTo: (bearing: number, at?: LatLon) => cam.current?.easeTo({ bearing, ...(at ? { center: [at.lon, at.lat] } : {}), duration: 300 }),
      easeTo: (o: { lat: number; lon: number; zoom: number; ms: number }) =>
        // ms 0 : posée tout de suite (le banc d'essai fait avancer la carte image par image, comme un doigt)
        o.ms <= 0 && cam.current?.jumpTo ? cam.current.jumpTo({ center: [o.lon, o.lat], zoom: o.zoom }) : cam.current?.easeTo({ center: [o.lon, o.lat], zoom: o.zoom, duration: o.ms }),
      snap: async () => {
        try {
          // MapLibre React Native 11 : createStaticMapImage ; les versions d'avant : takeSnap
          const m0 = mapRef.current;
          const uri = m0?.createStaticMapImage ? await m0.createStaticMapImage({ output: "file" }) : await m0?.takeSnap?.(true);
          return typeof uri === "string" && uri ? uri : null;
        } catch {
          return null;
        }
      },
    }),
    [],
  );

  // ------------------------------------------------------------ le fond vectoriel ne vient pas : images en secours
  const loaded = useRef(false);
  // V14 (Malo, 13/12 : « Plan » choisi mais la carte grise) : un fond vectoriel lent à venir (réseau faible, serveur
  // d'OpenFreeMap lent) faisait passer la carte aux images grises d'Esri POUR TOUJOURS — la carte restant ouverte en
  // arrière-plan, seul un redémarrage de l'appli rendait le fond choisi. Maintenant, en secours, on réessaie le vrai fond
  // au bout de 30 s (et dès que l'appli revient au premier plan), une seule fois de plus : on garde alors le fond choisi.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // le chronomètre ne sert qu'au premier essai : « chargement fini » peut ne jamais venir (une seule tuile qui manque
    // suffit), et un nouveau chronomètre referait passer au gris une carte dont le fond est bien là
    if (attempt > 0) return;
    const t = setTimeout(() => {
      if (!loaded.current) setRaster(true);
    }, 12000);
    return () => clearTimeout(t);
  }, [attempt]);
  useEffect(() => {
    if (!raster) return;
    const retry = () => {
      setRaster(false);
      setAttempt((n) => n + 1);
    };
    const t = setTimeout(retry, 30000);
    const sub = AppState.addEventListener("change", (st) => st === "active" && retry());
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, [raster]);

  // ------------------------------------------------------------ gestes
  const idle = useRef<any>(null);
  const toApp = useRef<any>(null); // V13 (10/12) : l'appli (la page Carte) prévenue un peu après la carte elle-même
  const byFinger = useRef(false); // le mouvement vient du doigt (sinon : caméra de l'appli, rame suivie…)
  useEffect(() => () => (clearTimeout(idle.current), clearTimeout(toApp.current)), []);
  const onRegionWillChange = (e: any) => {
    const ev = e?.nativeEvent ?? e;
    clearTimeout(idle.current); // la carte repart : ce qui attendait l'immobilité attendra encore
    clearTimeout(toApp.current);
    if (ev?.userInteraction) {
      byFinger.current = true;
      busy.current = true;
      selBack.current = null;
      engine.gesture(true);
      cb.current.onGesture?.();
    }
  };
  const onRegionDidChange = (e: any) => {
    const ev = e?.nativeEvent ?? e;
    const c = ev?.center;
    clearTimeout(idle.current);
    if (!c) {
      engine.gesture(false);
      busy.current = false;
      return;
    }
    const lon = Array.isArray(c) ? c[0] : c.lng ?? c.lon;
    const lat = Array.isArray(c) ? c[1] : c.lat;
    const z = Number(ev.zoom ?? reg.current.zoom - 1);
    const b = bbox(ev.bounds) ?? [lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01];
    const radius = dM([lon, lat], [b[2], b[3]]);
    // tout de suite : ce que l'écran montre (lu sans rien redessiner) ; le reste, une fois la carte immobile 0,3 s
    reg.current = { center: { lat, lon }, zoom: z + 1, radiusM: Math.min(radius, 60000) };
    area.current = { box: b, zoom: z };
    const wait = byFinger.current ? IDLE_MS : 0; // une caméra posée par l'appli (rame suivie, « va là ») : tout de suite, comme avant
    idle.current = setTimeout(() => {
      byFinger.current = false;
      engine.gesture(false);
      busy.current = false;
      // V13 (10/12, point 1 du plan : « le petit accroc quand la carte s'arrête ») : tout partait dans la même image —
      // la vue de la carte, puis la page Carte entière redessinée (arrêts, rames, feuille). Maintenant la carte d'abord ;
      // la page 140 ms plus tard, en tâche de fond (startTransition : React peut s'interrompre pour laisser passer une image).
      engine.view({ lat, lon, z, w: b[0], s: b[1], e: b[2], n: b[3], radius });
      const r = reg.current;
      clearTimeout(toApp.current);
      toApp.current = setTimeout(
        () =>
          startTransition(() => {
            if (z >= 16.5 !== closeRef.current) setClose(z >= 16.5);
            cb.current.onRegion?.(r);
          }),
        wait ? 140 : 0,
      );
    }, wait);
  };
  const onPress = async (e: any) => {
    const ev = e?.nativeEvent ?? e;
    const ll = ev?.lngLat ?? ev?.coordinates ?? ev?.geometry?.coordinates;
    const pt = ev?.point;
    if (!ll) return;
    const lon = Array.isArray(ll) ? ll[0] : ll.lng ?? ll.lon;
    const lat = Array.isArray(ll) ? ll[1] : ll.lat;
    const x = Array.isArray(pt) ? pt[0] : pt?.x;
    const y = Array.isArray(pt) ? pt[1] : pt?.y;
    const z = reg.current.zoom - 1;
    // V11 suite (point 15) : une rame touchée (avant les stations) : sa fiche
    if (cb.current.rames && cb.current.onRamePress && x != null && mapRef.current?.queryRenderedFeatures) {
      try {
        const rf = (await mapRef.current.queryRenderedFeatures([[x - 16, y - 16], [x + 16, y + 16]], { layers: RAME_TAP })) ?? [];
        const id = rf.find((f: any) => f?.properties?.id)?.properties?.id;
        if (id) {
          cb.current.onRamePress(String(id));
          return;
        }
      } catch (err) { noteQuiet("NativeMap:onPress", err); }
    }
    // V11 (C07) : de loin, une grande station se touche facilement (zone de toucher plus grande)
    const r = z < 11 ? 22 : 14;
    let feats: any[] = [];
    try {
      if (x != null && mapRef.current?.queryRenderedFeatures)
        feats = (await mapRef.current.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: TAP })) ?? [];
    } catch {
      feats = [];
    }
    if (feats.length) {
      const mpp = metersPerPx(lat, z);
      let best: any = null;
      let bd = 1e12;
      for (const f of feats) {
        const c = f.geometry?.coordinates;
        if (!c) continue;
        const dpx = dM(c, [lon, lat]) / mpp;
        const big = f.properties?.kind === "st" ? (f.properties.hub ? 90 : 60) : 0;
        const d = dpx * dpx - big;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      const pr = best?.properties ?? {};
      if (pr.cluster) {
        try {
          const zz = await busRef.current?.getClusterExpansionZoom(pr.cluster_id);
          if (zz != null) cam.current?.easeTo({ center: best.geometry.coordinates, zoom: zz + 0.3, duration: 400 });
        } catch (err) { noteQuiet("NativeMap:onPress", err); }
        return;
      }
      if (pr.id) {
        let lines: any[] = [];
        try {
          lines = pr.lines ? (typeof pr.lines === "string" ? JSON.parse(pr.lines) : pr.lines) : [];
        } catch (err) { noteQuiet("NativeMap:onPress", err); }
        const c2 = best.geometry.coordinates;
        // V11 (D25) : la station est dessinée sur ses tracés ; on garde sa vraie position pour la suite
        cb.current.onStopPress?.(pr.id, { id: pr.id, name: pr.name, lat: pr.lat0 != null ? pr.lat0 : c2[1], lon: pr.lon0 != null ? pr.lon0 : c2[0], lines, drawn: { lat: c2[1], lon: c2[0] } });
        return;
      }
    }
    cb.current.onPress?.({ lat, lon });
  };
  // V14 (lot 12, 23/12, 14 h 45 : « ça a figé et ça a choisi une localisation ») : après un pincement, le doigt resté posé
  // peut reprendre la carte (PinchGlide.kt lui fait un geste neuf) ; s'il s'arrête, Android y voit un appui long et l'appli
  // posait un point. On reconnaît ce doigt-là : la carte vient de lâcher un pincement (geste annulé à deux doigts), et le
  // « nouveau » doigt porte le numéro du doigt resté posé, là où il devait reprendre. Un vrai appui long marche comme avant.
  const fingers = useRef<{ two: Record<string, [number, number]> | null; cut: { at: number; pos: Record<string, [number, number]> } | null; late: boolean }>({ two: null, cut: null, late: false });
  const noteFingers = (e: any) => {
    const ts: any[] = e?.nativeEvent?.touches ?? [];
    if (ts.length === 2) fingers.current.two = Object.fromEntries(ts.map((x) => [String(x.identifier), [x.pageX, x.pageY]]));
  };
  const onTouchStart = (e: any) => {
    const f = fingers.current;
    const ts: any[] = e?.nativeEvent?.touches ?? [];
    if (ts.length === 1) {
      const id = String(ts[0].identifier);
      const p = f.cut && Date.now() - f.cut.at < 5000 ? f.cut.pos[id] : null;
      // un doigt posé pour de vrai porte toujours le numéro 0 ; le doigt resté posé peut aussi l'avoir : il reprend alors la
      // carte juste après avoir glissé de « regrab » points, ni plus près ni beaucoup plus loin
      const far = p ? Math.hypot(ts[0].pageX - p[0], ts[0].pageY - p[1]) - getPinch().regrab : 0;
      f.late = !!p && (id !== "0" || (far > -6 && far < 20));
      f.cut = null;
      f.two = null;
    }
    noteFingers(e);
  };
  const onTouchEnd = (e: any) => {
    if ((e?.nativeEvent?.touches ?? []).length < 2) fingers.current.two = null;
  };
  const onTouchCancel = () => {
    const f = fingers.current;
    f.cut = f.two ? { at: Date.now(), pos: f.two } : null;
    f.two = null;
  };

  const onLongPress = (e: any) => {
    if (fingers.current.late) return;
    const ev = e?.nativeEvent ?? e;
    const ll = ev?.lngLat ?? ev?.coordinates ?? ev?.geometry?.coordinates;
    if (!ll) return;
    cb.current.onLongPress?.({ lat: Array.isArray(ll) ? ll[1] : ll.lat, lon: Array.isArray(ll) ? ll[0] : ll.lng ?? ll.lon });
  };

  const iso = p.rames?.line ?? null;
  const lineOpacity = (id0: string, paint: any, id = id0.replace(/-x$/, "")) =>
    iso && (id === "qh-line" || id === "qh-line-case")
      ? { ...paint, "line-opacity": ["case", ["==", ["get", "id"], iso], 1, id === "qh-line" ? 0.16 : 0] }
      : iso && (id === "qh-st" || id === "qh-hub")
        ? { ...paint, "circle-opacity": ["case", ["in", iso, ["get", "lines"]], 1, 0.22], "circle-stroke-opacity": ["case", ["in", iso, ["get", "lines"]], 1, 0.22] }
        : iso && (id === "qh-st-i" || id === "qh-hub-i" || id.startsWith("qh-ring"))
          ? { ...paint, "icon-opacity": ["case", ["in", iso, ["get", "lines"]], 1, 0.22] }
        : (id === "qh-line" || id === "qh-line-case") && hl
      ? { ...paint, "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.5, 0, 7.5, ["case", ["in", ["concat", ["get", "mode"], ":", ["upcase", ["get", "code"]]], ["literal", hl]], 1, 0.22]] }
      : paint;
  // V11 suite (point 16) : les réglages de chaque couche calculés une fois par changement réel (profondeur, ligne isolée,
  // station choisie) ; entre deux, les mêmes objets : le moteur natif ne reçoit rien de nouveau à chaque geste
  const layerProps = useMemo(() => {
    const m: Record<string, { layout: any; paint: any }> = {};
    for (const l of appLayers) m[l.id] = layerFor0(l);
    return m;
  }, [appLayers, deep?.k, deep?.hideStreets, !!deep, iso, (hl ?? []).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const layerFor = (l: any) => layerProps[l.id] ?? { layout: l.layout, paint: l.paint || {} };
  const veil = useMemo(() => (deep ? VEIL(deep.hideStreets ? 0.95 : 0.62) : EMPTY), [!!deep, deep?.hideStreets]); // eslint-disable-line react-hooks/exhaustive-deps
  const sourceData: Record<AppSource, any> = { ...data, "qh-sel": selFc, "qh-shape": (p.shape as any) || EMPTY, "qh-veil": veil };
  if (!nativeMapAvailable) return null;
  // les composants typés (vérifiés par la compilation) ; la couche reçoit le style tel quel (types dynamiques)
  const { Map, Camera, GeoJSONSource, VectorSource, Images } = ML as typeof MLT;
  const Layer = ML.Layer as React.ComponentType<any>;
  const opts = (id: string) => {
    const s = srcOpts[id] || {};
    const o: any = {};
    for (const k of ["cluster", "clusterRadius", "clusterMaxZoom", "tolerance", "buffer", "lineMetrics", "maxzoom"]) if (s[k] != null) o[k] = s[k];
    return o;
  };

  return (
    <View
      style={{ flex: 1, backgroundColor: msg.bg }}
      testID={p.testID}
      onTouchStart={onTouchStart}
      onTouchMove={noteFingers}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchCancel}
      onLayout={(e) => {
        size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
    >
      <Map
        ref={mapRef}
        key={texture ? "tex" : "surf"} /* l'affichage ne change pas sur une carte déjà là : elle est recréée */
        style={StyleSheet.absoluteFill}
        // V13 (élan saccadé alors que l'appli tourne à 120 i/s) : la carte dessine au rythme de l'écran, jusqu'à 120,
        // et pas moins que l'appli autour d'elle ; sur Android c'est un plafond, que l'écran borne de toute façon
        preferredFramesPerSecond={120}
        androidView={texture ? "texture" : "surface"}
        onDidFinishRenderingMapFully={p.onFull ? () => cb.current.onFull?.() : undefined}
        onDidFinishRenderingFrame={labo.fps || bench ? noteMapFrame : undefined}
        mapStyle={base}
        attribution={false}
        logo={false}
        compass={!!p.rotate}
        touchRotate={!!p.rotate}
        // (V14, 13/12 : essai retiré — couper l'inclinaison hors 3D ne changeait rien à la secousse du zoom à deux doigts,
        // qui vient du moteur de la carte : voir le plan V14)
        touchPitch
        onPress={onPress}
        onLongPress={onLongPress}
        onRegionWillChange={onRegionWillChange}
        onRegionDidChange={onRegionDidChange}
        onDidFinishLoadingStyle={() => {
          if (!ready) {
            setReady(true);
            cb.current.onReady?.();
            // la première vue : comme la page, l'appli reçoit tout de suite centre, zoom et rayon
            Promise.resolve(mapRef.current?.getViewState?.())
              .then((vs: any) => vs && onRegionDidChange({ nativeEvent: vs }))
              .catch(() => undefined);
          }
          engine.refill();
          // V12 (point 2) : l'élan réglé dès que le style est là (le « chargement fini » de la carte peut ne jamais venir
          // si une tuile manque), puis une seconde fois un peu après, le temps que la vue soit posée dans l'écran
          setGlide(labo.engine_fling !== true); // V13 : l'élan calculé par l'appli (APK V13), sauf Labo › Ancien élan
          loadGlide(); // V13 : ses réglages (Labo › Réglage de l'élan)
          tuneMaps(FLING_BASE_MS, FLING_THRESHOLD);
          setTimeout(() => tuneMaps(FLING_BASE_MS, FLING_THRESHOLD), 1500);
        }}
        onDidFinishLoadingMap={() => {
          loaded.current = true;
          setGlide(labo.engine_fling !== true);
          tuneMaps(FLING_BASE_MS, FLING_THRESHOLD);
        }}
        onDidFailLoadingMap={() => {
          if (!loaded.current) setRaster(true);
        }}
      >
        <Camera ref={cam} initialViewState={{ center: [p.initial.lon, p.initial.lat], zoom: p.initialZoom - 1 }} minZoom={2} maxZoom={19} />
        <Images images={{ ...TREES, ...PIN_IMAGES, ...STATION_IMAGES } as any} />
        {(noApp ? [] : APP_SOURCES).map((id) => {
          const vec = id === "qh-net" && tiles != null;
          const kids = appLayers
            // V12 (point 2) : les 30 couches « Sous la ville » n'existent que quand on l'ouvre (avant : toujours là, cachées)
            .filter((l) => l.source === id && (deep || !l.id.startsWith("qh-deep")))
            .map((l) => (
              <Layer
                key={l.id}
                id={l.id}
                type={l.type}
                source={id}
                {...(vec ? { "source-layer": "net" } : {})}
                {...(l.beforeId ? { beforeId: l.beforeId } : {})}
                {...(l.filter ? { filter: l.filter } : {})}
                {...(l.minzoom != null ? { minzoom: l.minzoom } : {})}
                {...(l.maxzoom != null ? { maxzoom: l.maxzoom } : {})}
                {...(layerFor(l).layout ? { layout: layerFor(l).layout } : {})}
                paint={layerFor(l).paint}
              />
            ));
          return vec ? (
            <VectorSource key="qh-net-tuiles" id={id} tiles={[`${BACKEND}/api/map/tiles/{z}/{x}/{y}.pbf?v=${tiles}`]} minzoom={6} maxzoom={14}>
              {kids}
            </VectorSource>
          ) : (
            <GeoJSONSource key={id} id={id} ref={id === "qh-bus" ? busRef : undefined} data={sourceData[id]} {...opts(id)}>
              {kids}
            </GeoJSONSource>
          );
        })}
        {noApp ? null : <RamesLayer ML={ML} layers={ramesLayers} net={data["qh-net"]} view={rv} solid={!!p.tilt || riding || close} area={area} busy={busy} onCenter={onRameCenter} />}
        {/* V12 (carte encore plus fluide) : ma position dessinée par le moteur de carte lui-même (deux cercles), et
            non plus une vue Android posée sur la carte, qui respirait en boucle et se recalculait à chaque image du geste */}
        {p.me ? (
          <GeoJSONSource id="qh-me" data={meFc as any}>
            <Layer id="qh-me-halo" type="circle" source="qh-me" paint={{ "circle-radius": 17, "circle-color": acc, "circle-opacity": 0.2, "circle-pitch-alignment": "map" }} />
            <Layer id="qh-me-dot" type="circle" source="qh-me" paint={{ "circle-radius": 8.5, "circle-color": acc, "circle-stroke-width": 3, "circle-stroke-color": "#FFFFFF" }} />
          </GeoJSONSource>
        ) : null}
        {p.pin ? (
          <GeoJSONSource id="qh-pin" data={pinFc as any}>
            <Layer id="qh-pin-out" type="symbol" source="qh-pin" layout={{ "icon-image": "qh-pin-out", "icon-anchor": "bottom", "icon-offset": [0, 3.5], "icon-allow-overlap": true, "icon-ignore-placement": true }} paint={{ "icon-color": "#FFFFFF" }} />
            <Layer id="qh-pin-in" type="symbol" source="qh-pin" layout={{ "icon-image": "qh-pin-in", "icon-anchor": "bottom", "icon-offset": [0, 3.5], "icon-allow-overlap": true, "icon-ignore-placement": true }} paint={{ "icon-color": p.pinColor || acc }} />
            <Layer id="qh-pin-dot" type="circle" source="qh-pin" paint={{ "circle-radius": 5.2, "circle-color": "#FFFFFF", "circle-translate": [0, -28.5] }} />
          </GeoJSONSource>
        ) : null}
      </Map>
      <Text pointerEvents="none" style={[s.attr, p.attrBottom ? { bottom: 4 + p.attrBottom } : null, { color: msg.dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)" }]} numberOfLines={1}>
        {raster ? ATTRIBUTION.raster : msg.sat ? ATTRIBUTION.satellite : ATTRIBUTION.vector}
      </Text>
    </View>
  );
});

// l'épingle de l'appui long, qui tombe en rebondissant (comme la page)
const s = StyleSheet.create({
  attr: { position: "absolute", left: 8, bottom: 4, fontSize: 10, lineHeight: 14 },
});
