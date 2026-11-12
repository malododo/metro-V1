// Carte interactive (8.0), dessinée par l'appli : des tuiles en gris clair (ou sombre) d'Esri (« Canvas », sans clé ;
// CARTO demande désormais une clé),
// qu'on fait glisser d'un doigt, qu'on zoome en pinçant ou d'un double toucher, et des repères (arrêts, lieux, vous).
// Marche pareil sur Android et dans l'appli web (iPhone) : pas de module natif, pas de compte Google.
//
// Le principe : la vue « posée » (centre et zoom) dessine les tuiles une fois ; pendant un geste, on ne change qu'une
// transformation (déplacement + échelle) du calque des tuiles — rien n'est recalculé —, puis au lâcher la nouvelle vue
// est posée en une seule fois (sans à-coup). Les repères, eux, gardent leur taille pendant le pincement.
import { Image } from "expo-image";
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { GestureResponderEvent, LayoutChangeEvent, PanResponder, Platform, Pressable, Text, View } from "react-native";

const TILE = 256;
export const MIN_ZOOM = 4;
export const MAX_ZOOM = 18.5;
const TILE_MAX = 16; // le fond « Canvas » s'arrête au niveau 16 : au-delà, ses tuiles sont agrandies
const PI = Math.PI;

export type LatLon = { lat: number; lon: number };
export type MapMarker = { id: string; lat: number; lon: number; render: (selected: boolean, zoom: number) => React.ReactNode; z?: number; w?: number; h?: number; anchor?: "center" | "bottom" };
export type Region = { center: LatLon; zoom: number; radiusM: number };
export type TileMapHandle = { flyTo: (p: LatLon, zoom?: number) => void; region: () => Region };

// Mercator du web : (lat, lon) → pixels du monde au zoom z, et l'inverse
export function project(lat: number, lon: number, z: number) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * PI)) * n };
}
export function unproject(x: number, y: number, z: number): LatLon {
  const n = TILE * 2 ** z;
  return { lon: (x / n) * 360 - 180, lat: (Math.atan(Math.sinh(PI * (1 - (2 * y) / n))) * 180) / PI };
}
// mètres par pixel à une latitude et un zoom
const mpp = (lat: number, z: number) => (156543.03392 * Math.cos((lat * PI) / 180)) / 2 ** z;

const tileUrl = (dark: boolean, z: number, x: number, y: number) =>
  (globalThis as any).__TILEBASE // aperçus hors ligne (captures)
    ? `${(globalThis as any).__TILEBASE}/${dark ? "esri_dark" : "esri_light"}/${z}/${x}/${y}.png`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${dark ? "Dark" : "Light"}_Gray_Base/MapServer/tile/${z}/${y}/${x}`;

type View_ = { cx: number; cy: number; z: number }; // centre en pixels du monde au zoom z
type Gx = { k: number; tx: number; ty: number }; // transformation du geste en cours

// Les tuiles d'un niveau, posées pour la vue
function tilesFor(v: View_, w: number, h: number, zi: number, dark: boolean, key: string) {
  const s = 2 ** (v.z - zi);
  const cx = v.cx / s, cy = v.cy / s; // centre en pixels du monde au niveau zi
  const n = 2 ** zi;
  const x0 = Math.floor((cx - w / 2 / s) / TILE), x1 = Math.floor((cx + w / 2 / s) / TILE);
  const y0 = Math.max(0, Math.floor((cy - h / 2 / s) / TILE)), y1 = Math.min(n - 1, Math.floor((cy + h / 2 / s) / TILE));
  const size = TILE * s;
  const out: React.ReactNode[] = [];
  for (let ty = y0; ty <= y1; ty++)
    for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % n) + n) % n;
      const left = Math.floor(tx * size - v.cx + w / 2), top = Math.floor(ty * size - v.cy + h / 2);
      out.push(
        <Image
          key={`${key}${zi}/${tx}/${ty}`}
          source={{ uri: tileUrl(dark, zi, wx, ty) }}
          cachePolicy="memory-disk"
          transition={key === "f" ? 120 : 0}
          style={{ position: "absolute", left, top, width: Math.ceil(size) + 1, height: Math.ceil(size) + 1 }}
        />,
      );
    }
  return out;
}

export const TileMap = forwardRef<TileMapHandle, {
  initial: LatLon;
  initialZoom?: number;
  dark?: boolean;
  markers?: MapMarker[];
  selected?: string | null;
  onRegion?: (r: Region) => void;
  onMarkerPress?: (id: string) => void;
  onPress?: (p: LatLon) => void;
  onLongPress?: (p: LatLon) => void;
  onGesture?: () => void;
  bg: string;
  testID?: string;
}>(function TileMap({ initial, initialZoom = 15, dark = false, markers = [], selected, onRegion, onMarkerPress, onPress, onLongPress, onGesture, bg, testID }, ref) {
  // l'aperçu statique (captures) n'a pas de mise en page : une taille donnée d'avance
  const [size, setSize] = useState<{ w: number; h: number }>(() => (globalThis as any).__MAPSIZE ?? { w: 0, h: 0 });
  const [view, setView] = useState<View_>(() => {
    const p = project(initial.lat, initial.lon, initialZoom);
    return { cx: p.x, cy: p.y, z: initialZoom };
  });
  const [gx, setGx] = useState<Gx>({ k: 1, tx: 0, ty: 0 });
  const live = useRef({ view, gx, size, onRegion, onPress, onLongPress, onGesture });
  live.current = { view, gx, size, onRegion, onPress, onLongPress, onGesture };
  const anim = useRef<number | null>(null);

  const region = useCallback((v: View_ = live.current.view): Region => {
    const c = unproject(v.cx, v.cy, v.z);
    const { w, h } = live.current.size;
    return { center: c, zoom: v.z, radiusM: (Math.max(w, h) / 2) * mpp(c.lat, v.z) };
  }, []);

  // la vue posée change : on prévient (recherche des arrêts autour)
  useEffect(() => {
    if (size.w) onRegion?.(region(view));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, size.w]);

  const stop = () => {
    if (anim.current != null) cancelAnimationFrame(anim.current);
    anim.current = null;
  };
  // pose la vue d'après le geste : centre et zoom recalculés, transformation remise à zéro (même rendu)
  const commit = (g: Gx = live.current.gx) => {
    const v = live.current.view;
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z + Math.log2(g.k)));
    const k = 2 ** (z - v.z);
    const cx = (v.cx - g.tx / g.k) * k, cy = (v.cy - g.ty / g.k) * k;
    setView({ cx, cy, z });
    setGx({ k: 1, tx: 0, ty: 0 });
  };
  // vol animé vers un point (recherche, « ma position »)
  const flyTo = (p: LatLon, zoom?: number) => {
    stop();
    const v = live.current.view;
    const z1 = zoom ?? v.z;
    const from = { ...v };
    const t0 = Date.now(), dur = 520;
    const a = project(p.lat, p.lon, from.z);
    const step = () => {
      const u = Math.min(1, (Date.now() - t0) / dur);
      const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2; // douce au départ et à l'arrivée
      const z = from.z + (z1 - from.z) * e;
      const k = 2 ** (z - from.z);
      const cx = (from.cx + (a.x - from.cx) * e) * k, cy = (from.cy + (a.y - from.cy) * e) * k;
      setView({ cx, cy, z });
      if (u < 1) anim.current = requestAnimationFrame(step);
      else anim.current = null;
    };
    anim.current = requestAnimationFrame(step);
  };
  useImperativeHandle(ref, () => ({ flyTo, region: () => region() }));

  // ------------------------------------------------------------ gestes : un doigt glisse, deux pincent
  const origin = useRef({ x: 0, y: 0 }); // coin de la carte dans la fenêtre (pageX → coordonnées de la carte)
  const host = useRef<React.ComponentRef<typeof View>>(null);
  const g = useRef({ base: { k: 1, tx: 0, ty: 0 } as Gx, P0: { x: 0, y: 0 }, d0: 0, n: 0, t0: 0, moved: false, lastTap: 0, long: null as any, raf: 0, pending: null as Gx | null });
  const touchesOf = (e: GestureResponderEvent) => {
    const ts = (e.nativeEvent.touches?.length ? e.nativeEvent.touches : [e.nativeEvent]) as any[];
    return ts.map((t) => ({ x: t.pageX - origin.current.x, y: t.pageY - origin.current.y, px: t.pageX, py: t.pageY }));
  };
  const focal = (ts: { px: number; py: number }[]) => ({ x: ts.reduce((a, t) => a + t.px, 0) / ts.length, y: ts.reduce((a, t) => a + t.py, 0) / ts.length });
  const dist = (ts: { px: number; py: number }[]) => (ts.length < 2 ? 0 : Math.hypot(ts[0].px - ts[1].px, ts[0].py - ts[1].py));
    const rebase = (ts: { px: number; py: number }[]) => {
    const st = g.current;
    const { w, h } = live.current.size;
    const c = { x: w / 2, y: h / 2 };
    const b = live.current.gx;
    const f = focal(ts);
    const fx = f.x - origin.current.x, fy = f.y - origin.current.y;
    st.base = b;
    st.P0 = { x: c.x + (fx - c.x - b.tx) / b.k, y: c.y + (fy - c.y - b.ty) / b.k };
    st.d0 = dist(ts);
    st.n = ts.length;
  };
  const apply = (next: Gx) => {
    const st = g.current;
    st.pending = next;
    if (!st.raf)
      st.raf = requestAnimationFrame(() => {
        st.raf = 0;
        if (st.pending) setGx(st.pending);
      });
  };
  const zoomAt = (fx: number, fy: number, dz: number) => {
    // zoom animé autour d'un point de la carte (double toucher, molette)
    stop();
    const { w, h } = live.current.size;
    const c = { x: w / 2, y: h / 2 };
    const v = live.current.view;
    const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z + dz));
    const K = 2 ** (target - v.z);
    const t0 = Date.now(), dur = 260;
    const step = () => {
      const u = Math.min(1, (Date.now() - t0) / dur);
      const e = 1 - (1 - u) ** 3;
      const k = 1 + (K - 1) * e;
      const P = { x: fx, y: fy }; // le point sous le doigt reste en place
      const gxx = { k, tx: fx - c.x - k * (P.x - c.x), ty: fy - c.y - k * (P.y - c.y) };
      if (u < 1) {
        setGx(gxx);
        anim.current = requestAnimationFrame(step);
      } else {
        anim.current = null;
        commit(gxx);
      }
    };
    anim.current = requestAnimationFrame(step);
  };
  const toLatLon = (fx: number, fy: number): LatLon => {
    const { w, h } = live.current.size;
    const v = live.current.view;
    return unproject(v.cx + fx - w / 2, v.cy + fy - h / 2, v.z);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: (e, s) => Math.abs(s.dx) + Math.abs(s.dy) > 6 || (e.nativeEvent.touches?.length ?? 0) > 1,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          stop();
          const st = g.current;
          const ts = touchesOf(e);
          rebase(ts);
          st.t0 = Date.now();
          st.moved = false;
          clearTimeout(st.long);
          const fx = ts[0].x, fy = ts[0].y;
          st.long = setTimeout(() => {
            if (!st.moved && st.n === 1) {
              st.moved = true; // plus de toucher simple après un appui long
              live.current.onLongPress?.(toLatLon(fx, fy));
            }
          }, 520);
        },
        onPanResponderMove: (e, s) => {
          const st = g.current;
          const ts = touchesOf(e);
          if (ts.length !== st.n) rebase(ts);
          if (!st.moved && Math.abs(s.dx) + Math.abs(s.dy) > 6) {
            st.moved = true;
            clearTimeout(st.long);
            live.current.onGesture?.();
          }
          if (!st.moved && ts.length < 2) return;
          const { w, h } = live.current.size;
          const c = { x: w / 2, y: h / 2 };
          const f = focal(ts);
          const fx = f.x - origin.current.x, fy = f.y - origin.current.y;
          let k = st.base.k;
          if (ts.length >= 2 && st.d0 > 10) k = st.base.k * (dist(ts) / st.d0);
          const z = live.current.view.z;
          k = Math.max(2 ** (MIN_ZOOM - z), Math.min(2 ** (MAX_ZOOM - z), k));
          apply({ k, tx: fx - c.x - k * (st.P0.x - c.x), ty: fy - c.y - k * (st.P0.y - c.y) });
        },
        onPanResponderRelease: (e, s) => {
          const st = g.current;
          clearTimeout(st.long);
          if (st.raf) {
            cancelAnimationFrame(st.raf);
            st.raf = 0;
          }
          const cur = st.pending ?? live.current.gx;
          st.pending = null;
          if (!st.moved) {
            // un toucher : double → zoom avant à cet endroit ; simple → onPress (après le délai du double)
            const ts = touchesOf(e);
            const fx = ts[0]?.x ?? 0, fy = ts[0]?.y ?? 0;
            const now = Date.now();
            if (now - st.lastTap < 280) {
              st.lastTap = 0;
              zoomAt(fx, fy, 1);
            } else {
              st.lastTap = now;
              const p = toLatLon(fx, fy);
              setTimeout(() => {
                if (st.lastTap === now) live.current.onPress?.(p);
              }, 290);
            }
            return;
          }
          const speed = Math.hypot(s.vx, s.vy);
          if (st.n === 1 && speed > 0.25) {
            // lancé : la carte file encore un peu, puis ralentit
            let vx = s.vx * 16, vy = s.vy * 16; // px par image
            let g0 = cur;
            const step = () => {
              vx *= 0.92;
              vy *= 0.92;
              g0 = { ...g0, tx: g0.tx + vx, ty: g0.ty + vy };
              if (Math.hypot(vx, vy) > 0.6) {
                setGx(g0);
                anim.current = requestAnimationFrame(step);
              } else {
                anim.current = null;
                commit(g0);
              }
            };
            anim.current = requestAnimationFrame(step);
          } else commit(cur);
        },
        onPanResponderTerminate: () => commit(g.current.pending ?? live.current.gx),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // molette (ordinateur) : zoom autour du pointeur
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = host.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(ev.clientX - r.left, ev.clientY - r.top, ev.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w]);
  useEffect(() => () => stop(), []);

  const { w, h } = size;
  const zi = Math.max(0, Math.min(TILE_MAX, Math.round(view.z)));
  const tiles = useMemo(
    () => (w ? [...(zi > MIN_ZOOM ? tilesFor(view, w, h, zi - 1, dark, "b") : []), ...tilesFor(view, w, h, zi, dark, "f")] : []),
    [view, w, h, zi, dark],
  );
  // repères : placés d'après la vue et le geste (ils ne grossissent pas quand on pince)
  const c = { x: w / 2, y: h / 2 };
  const pins = w
    ? markers
        .map((m) => {
          const p = project(m.lat, m.lon, view.z);
          const P = { x: p.x - view.cx + c.x, y: p.y - view.cy + c.y };
          const sx = c.x + gx.k * (P.x - c.x) + gx.tx, sy = c.y + gx.k * (P.y - c.y) + gx.ty;
          return { m, sx, sy };
        })
        .filter(({ sx, sy }) => sx > -60 && sy > -60 && sx < w + 60 && sy < h + 60)
        .sort((a, b) => (a.m.z ?? 0) - (b.m.z ?? 0) || (a.m.id === selected ? 1 : 0) - (b.m.id === selected ? 1 : 0))
    : [];
  const zoomNow = view.z + Math.log2(gx.k);

  return (
    <View
      ref={host}
      testID={testID}
      style={{ flex: 1, overflow: "hidden", backgroundColor: bg }}
      onLayout={(e: LayoutChangeEvent) => {
        setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
        // le coin de la carte dans la fenêtre : les doigts sont repérés en coordonnées de page
        host.current?.measureInWindow?.((x: number, y: number) => (origin.current = { x, y }));
      }}
      {...pan.panHandlers}
    >
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: w, height: h, transform: [{ translateX: gx.tx }, { translateY: gx.ty }, { scale: gx.k }] }}>
        {tiles}
      </View>
      {pins.map(({ m, sx, sy }) => {
        const mw = m.w ?? 28, mh = m.h ?? 28;
        return (
          <Pressable
            key={m.id}
            onPress={() => onMarkerPress?.(m.id)}
            hitSlop={8}
            style={{ position: "absolute", left: sx - mw / 2, top: m.anchor === "bottom" ? sy - mh : sy - mh / 2, width: mw, height: mh, alignItems: "center", justifyContent: m.anchor === "bottom" ? "flex-end" : "center" }}
          >
            {m.render(m.id === selected, zoomNow)}
          </Pressable>
        );
      })}
      <Text pointerEvents="none" style={{ position: "absolute", left: 8, bottom: 4, fontSize: 9.5, color: dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)" }}>
        © Esri, HERE, Garmin, OpenStreetMap
      </Text>
    </View>
  );
});
