// Le pont entre l'appli et la page de la carte (9.0) : l'appli envoie les stations, la sélection, votre position,
// l'épingle et les « va là » ; la carte renvoie sa vue, les touchers et « prête ». Les envois faits avant que la carte
// soit prête sont gardés et rejoués ; une seule copie de chaque état est envoyée (rien ne repart s'il n'a pas changé).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type LatLon = { lat: number; lon: number };
export type Region = { center: LatLon; zoom: number; radiusM: number };
export type VectorStop = { id: string; lat: number; lon: number; name: string; color: string; big: boolean; modes: string };
export type VectorMapHandle = { flyTo: (p: LatLon, zoom?: number) => void; region: () => Region };
export type VectorMapProps = {
  initial: LatLon;
  initialZoom: number;
  dark: boolean;
  lang: string;
  bg: string;
  stops: VectorStop[];
  mode: string;
  selected: string | null;
  me: LatLon | null;
  pin: LatLon | null;
  pinColor?: string;
  onRegion?: (r: Region) => void;
  onStopPress?: (id: string) => void;
  onPress?: (at: LatLon) => void;
  onLongPress?: (at: LatLon) => void;
  onGesture?: () => void;
  onReady?: () => void;
  onFail?: (why: string) => void;
  testID?: string;
};

export function useMapBridge(p: VectorMapProps, send: (json: string) => void) {
  const [ready, setReady] = useState(false);
  const reg = useRef<Region>({ center: p.initial, zoom: p.initialZoom, radiusM: 800 });
  const cb = useRef(p);
  cb.current = p;
  const sendRef = useRef(send);
  sendRef.current = send;
  const out = useCallback((m: object) => sendRef.current(JSON.stringify(m)), []);

  const receive = useCallback((raw: string) => {
    let m: any;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const c = cb.current;
    if (m.type === "ready") {
      setReady(true);
      c.onReady?.();
    } else if (m.type === "region") {
      reg.current = { center: { lat: m.lat, lon: m.lon }, zoom: m.zoom, radiusM: m.radius };
      c.onRegion?.(reg.current);
    } else if (m.type === "stop") c.onStopPress?.(m.id);
    else if (m.type === "press") c.onPress?.({ lat: m.lat, lon: m.lon });
    else if (m.type === "long") c.onLongPress?.({ lat: m.lat, lon: m.lon });
    else if (m.type === "gesture") c.onGesture?.();
    else if (m.type === "error") c.onFail?.(String(m.why || "error"));
  }, []);

  // chaque état part quand il change (et de nouveau quand la page se recharge : changement de thème)
  const stopsJson = useMemo(() => JSON.stringify(p.stops.map((s) => ({ ...s, lat: +s.lat.toFixed(6), lon: +s.lon.toFixed(6) }))), [p.stops]);
  useEffect(() => {
    if (ready) sendRef.current(`{"type":"stops","list":${stopsJson}}`);
  }, [ready, stopsJson]);
  useEffect(() => {
    if (ready) out({ type: "mode", mode: p.mode });
  }, [ready, p.mode, out]);
  useEffect(() => {
    if (ready) out({ type: "sel", id: p.selected });
  }, [ready, p.selected, out]);
  useEffect(() => {
    if (ready) out({ type: "me", p: p.me });
  }, [ready, p.me, out]);
  useEffect(() => {
    if (ready) out({ type: "pin", p: p.pin, color: p.pinColor });
  }, [ready, p.pin, p.pinColor, out]);
  useEffect(() => setReady(false), [p.dark]);

  const pending = useRef<{ p: LatLon; zoom?: number } | null>(null);
  useEffect(() => {
    if (ready && pending.current) {
      out({ type: "fly", ...pending.current });
      pending.current = null;
    }
  }, [ready, out]);
  const handle = useMemo<VectorMapHandle>(
    () => ({
      flyTo: (pt, zoom) => {
        if (!ready) pending.current = { p: pt, zoom };
        else out({ type: "fly", p: pt, zoom });
      },
      region: () => reg.current,
    }),
    [ready, out],
  );
  return { ready, receive, handle };
}
