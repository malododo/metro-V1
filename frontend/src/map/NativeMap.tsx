// V11 (Q06) : la carte NATIVE (MapLibre Native pour Android, sans page web). La même carte que la page MapLibre
// (src/map/mapHtml.ts) : le même style (src/map/style.ts, passé tel quel au moteur natif), les mêmes couches dans le même
// ordre, les mêmes données (src/map/engine.ts : réseau entier, bus par carreaux, Vélib', arrêts de la région, rames) et
// les mêmes gestes (toucher une station ou un groupe d'arrêts, appui long pour l'épingle, la station choisie qui reste
// visible au-dessus de la fiche et ses lignes qui ressortent, retour à la vue d'avant en fermant la fiche).
// Le doigt, le zoom et le défilement passent directement par le téléphone : la fluidité de Google Maps ou de Plans.
// Utilisée seulement si l'APK contient le moteur natif (nativeMapAvailable) et que le Labo ne demande pas l'ancienne.
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { BACKEND } from "@/src/api";
import type { LatLon, Region, VectorMapHandle, VectorMapProps } from "@/src/map/bridge";
import { EMPTY, MapEngine, SourceId } from "@/src/map/engine";
import { styleMessage } from "@/src/map/page";
import { ATTRIBUTION } from "@/src/map/style";
import { useTheme } from "@/src/theme";
import type * as MLT from "@maplibre/maplibre-react-native";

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
const APP_SOURCES = ["qh-net", "qh-netbus", "qh-shape", "qh-bus", "qh-velib", "qh-sel", "qh-mov"] as const;
type AppSource = (typeof APP_SOURCES)[number];
const TAP = ["qh-hub", "qh-st", "qh-bus", "qh-bus-cluster"];
// les arbres ronds des parcs (Cartoon, Nuit douce) : les mêmes dessins que la page, faits d'avance (assets/map)
const TREES: Record<string, number> = {
  "qh-tree-7CC46A-4E8E3E": require("../../assets/map/qh-tree-7CC46A-4E8E3E@2x.png"),
  "qh-tree-2E5B3B-18331F": require("../../assets/map/qh-tree-2E5B3B-18331F@2x.png"),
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
  const reg = useRef<Region>({ center: p.initial, zoom: p.initialZoom, radiusM: 800 });
  const cb = useRef(p);
  cb.current = p;
  const [ready, setReady] = useState(false);
  const [raster, setRaster] = useState(false);
  const [data, setData] = useState<Record<SourceId, any>>({ "qh-net": EMPTY, "qh-netbus": EMPTY, "qh-bus": EMPTY, "qh-velib": EMPTY, "qh-mov": EMPTY });

  // ------------------------------------------------------------ le style : le même que la page, partagé en deux
  const msg = useMemo(() => styleMessage({ look: p.look, dark: p.dark, lang: p.lang, satHere: p.satHere }), [p.look, p.dark, p.lang, p.satHere]);
  const { base, appLayers } = useMemo(() => {
    const st: any = JSON.parse(JSON.stringify(msg.style));
    const isApp = (l: any) => (APP_SOURCES as readonly string[]).includes(l.source);
    // en secours (le fond vectoriel ne vient pas) : le fond en images d'Esri, comme la page
    if (raster)
      st.layers.forEach((l: any) => {
        if (l.source === "omt") l.layout = { ...(l.layout || {}), visibility: "none" };
        if (l.id === "esri" || l.id === "esri-ref") l.layout = { ...(l.layout || {}), visibility: "visible" };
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
    return { base: { ...st, sources, layers: layers.filter((l) => !isApp(l)) }, appLayers: app };
  }, [msg, raster]);
  const srcOpts = (msg.style as any).sources as Record<string, any>;

  // ------------------------------------------------------------ les données (réseau, bus, Vélib', arrêts, rames)
  const engine = useMemo(
    () =>
      new MapEngine(
        `${BACKEND}/api`,
        (id, fc) => setData((d) => ({ ...d, [id]: fc })),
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
  useEffect(() => engine.setStops(p.stops), [engine, p.stops]);
  useEffect(() => {
    if (p.trains) engine.trains(p.trains, acc);
  }, [engine, p.trains, acc]);

  // ------------------------------------------------------------ la station choisie : ses lignes ressortent
  const sel = p.selected;
  const selFc = useMemo(
    () => (sel ? { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [sel.lon, sel.lat] }, properties: { color: sel.color || acc } }] } : EMPTY),
    [sel?.lat, sel?.lon, sel?.color, acc], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const hl = sel?.hl && sel.hl.length ? sel.hl : null;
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

  // ------------------------------------------------------------ « va là »
  useImperativeHandle(
    ref,
    () => ({
      flyTo: (pt: LatLon, zoom?: number) => cam.current?.flyTo({ center: [pt.lon, pt.lat], ...(zoom != null ? { zoom: zoom - 1 } : {}), duration: 1100 }),
      region: () => reg.current,
    }),
    [],
  );

  // ------------------------------------------------------------ le fond vectoriel ne vient pas : images en secours
  const loaded = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!loaded.current) setRaster(true);
    }, 12000);
    return () => clearTimeout(t);
  }, []);

  // ------------------------------------------------------------ gestes
  const onRegionWillChange = (e: any) => {
    const ev = e?.nativeEvent ?? e;
    if (ev?.userInteraction) {
      selBack.current = null;
      engine.gesture(true);
      cb.current.onGesture?.();
    }
  };
  const onRegionDidChange = (e: any) => {
    const ev = e?.nativeEvent ?? e;
    engine.gesture(false);
    const c = ev?.center;
    if (!c) return;
    const lon = Array.isArray(c) ? c[0] : c.lng ?? c.lon;
    const lat = Array.isArray(c) ? c[1] : c.lat;
    const z = Number(ev.zoom ?? reg.current.zoom - 1);
    const b = bbox(ev.bounds) ?? [lon - 0.01, lat - 0.01, lon + 0.01, lat + 0.01];
    const radius = dM([lon, lat], [b[2], b[3]]);
    reg.current = { center: { lat, lon }, zoom: z + 1, radiusM: Math.min(radius, 60000) };
    cb.current.onRegion?.(reg.current);
    engine.view({ lat, lon, z, w: b[0], s: b[1], e: b[2], n: b[3], radius });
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
        } catch {}
        return;
      }
      if (pr.id) {
        let lines: any[] = [];
        try {
          lines = pr.lines ? (typeof pr.lines === "string" ? JSON.parse(pr.lines) : pr.lines) : [];
        } catch {}
        const c2 = best.geometry.coordinates;
        // V11 (D25) : la station est dessinée sur ses tracés ; on garde sa vraie position pour la suite
        cb.current.onStopPress?.(pr.id, { id: pr.id, name: pr.name, lat: pr.lat0 != null ? pr.lat0 : c2[1], lon: pr.lon0 != null ? pr.lon0 : c2[0], lines });
        return;
      }
    }
    cb.current.onPress?.({ lat, lon });
  };
  const onLongPress = (e: any) => {
    const ev = e?.nativeEvent ?? e;
    const ll = ev?.lngLat ?? ev?.coordinates ?? ev?.geometry?.coordinates;
    if (!ll) return;
    cb.current.onLongPress?.({ lat: Array.isArray(ll) ? ll[1] : ll.lat, lon: Array.isArray(ll) ? ll[0] : ll.lng ?? ll.lon });
  };

  if (!nativeMapAvailable) return null;
  // les composants typés (vérifiés par la compilation) ; la couche reçoit le style tel quel (types dynamiques)
  const { Map, Camera, GeoJSONSource, Images, Marker } = ML as typeof MLT;
  const Layer = ML.Layer as React.ComponentType<any>;
  const lineOpacity = (id: string, paint: any) =>
    (id === "qh-line" || id === "qh-line-case") && hl
      ? { ...paint, "line-opacity": ["interpolate", ["linear"], ["zoom"], 6.5, 0, 7.5, ["case", ["in", ["concat", ["get", "mode"], ":", ["upcase", ["get", "code"]]], ["literal", hl]], 1, 0.22]] }
      : paint;
  const sourceData: Record<AppSource, any> = { ...data, "qh-sel": selFc, "qh-shape": (p.shape as any) || EMPTY };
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
      onLayout={(e) => {
        size.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
      }}
    >
      <Map
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={base}
        attribution={false}
        logo={false}
        compass={false}
        touchRotate={false}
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
        }}
        onDidFinishLoadingMap={() => {
          loaded.current = true;
        }}
        onDidFailLoadingMap={() => {
          if (!loaded.current) setRaster(true);
        }}
      >
        <Camera ref={cam} initialViewState={{ center: [p.initial.lon, p.initial.lat], zoom: p.initialZoom - 1 }} minZoom={2} maxZoom={19} />
        <Images images={TREES} />
        {APP_SOURCES.map((id) => (
          <GeoJSONSource key={id} id={id} ref={id === "qh-bus" ? busRef : undefined} data={sourceData[id]} {...opts(id)}>
            {appLayers
              .filter((l) => l.source === id)
              .map((l) => (
                <Layer
                  key={l.id}
                  id={l.id}
                  type={l.type}
                  source={id}
                  {...(l.beforeId ? { beforeId: l.beforeId } : {})}
                  {...(l.filter ? { filter: l.filter } : {})}
                  {...(l.minzoom != null ? { minzoom: l.minzoom } : {})}
                  {...(l.maxzoom != null ? { maxzoom: l.maxzoom } : {})}
                  {...(l.layout ? { layout: l.layout } : {})}
                  paint={lineOpacity(l.id, l.paint || {})}
                />
              ))}
          </GeoJSONSource>
        ))}
        {p.me ? (
          <Marker lngLat={[p.me.lon, p.me.lat]} anchor="center">
            <MeDot color={acc} />
          </Marker>
        ) : null}
        {p.pin ? (
          <Marker lngLat={[p.pin.lon, p.pin.lat]} anchor="bottom">
            <Pin color={p.pinColor || acc} />
          </Marker>
        ) : null}
      </Map>
      <Text pointerEvents="none" style={[s.attr, { color: msg.dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)" }]} numberOfLines={1}>
        {raster ? ATTRIBUTION.raster : msg.sat ? ATTRIBUTION.satellite : ATTRIBUTION.vector}
      </Text>
    </View>
  );
});

// la position : un point à la couleur de l'appli, avec son halo qui respire (comme la page)
function MeDot({ color }: { color: string }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <View style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        style={{
          position: "absolute",
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: color + "38",
          opacity: a.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.4] }) }],
        }}
      />
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: color, borderWidth: 3, borderColor: "#FFFFFF", elevation: 3, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } }} />
    </View>
  );
}

// l'épingle de l'appui long, qui tombe en rebondissant (comme la page)
function Pin({ color }: { color: string }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, damping: 9, stiffness: 180, mass: 0.7, useNativeDriver: true }).start();
  }, [a]);
  return (
    <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [-26, 0] }) }, { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
      <Svg width={34} height={46} viewBox="0 0 34 46">
        <Path d="M17 45c0 0 15-15.5 15-27A15 15 0 0 0 2 18c0 11.5 15 27 15 27z" fill={color} stroke="#fff" strokeWidth={3} />
        <Circle cx={17} cy={18} r={5.2} fill="#fff" />
      </Svg>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  attr: { position: "absolute", left: 8, bottom: 4, fontSize: 10, lineHeight: 14 },
});
