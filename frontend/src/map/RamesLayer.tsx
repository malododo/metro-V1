// V11 suite (points 15 et 16) : les rames en direct, dans leur propre source de la carte native. Ce petit composant se
// redessine seul (pas toute la carte). V11 suite, point 3 : 2 fois par seconde (4 de très près, 10 pour une rame suivie),
// et rien pendant un geste. Une seule source, une seule passe.
import React, { useEffect, useMemo, useRef, useState } from "react";

import type { RamesView } from "@/src/map/bridge";
import { EMPTY } from "@/src/map/engine";
import { lineGeo, rameFeatures } from "@/src/map/rames";

export type RameCenter = { lon: number; lat: number; bearing: number };

export function RamesLayer({
  ML,
  layers,
  net,
  view,
  solid,
  area,
  busy,
  onCenter,
}: {
  ML: any;
  layers: any[];
  net: any;
  view: RamesView | null | undefined;
  solid: boolean; // les voitures en volume
  area: React.MutableRefObject<{ box: [number, number, number, number] | null; zoom: number }>; // ce que montre l'écran (zoom MapLibre)
  busy: React.MutableRefObject<boolean>; // un geste en cours
  onCenter?: (c: RameCenter) => void; // la rame choisie, pour la suivre (au plus 3 fois par seconde)
}) {
  const geo = useMemo(() => lineGeo(net), [net]);
  const [fc, setFc] = useState<any>(EMPTY);
  const cfg = useRef({ view, solid, onCenter });
  cfg.current = { view, solid, onCenter };
  const on = !!view && view.feed.rames.length > 0;

  useEffect(() => {
    if (!on) {
      setFc(EMPTY);
      return;
    }
    let raf = 0;
    let last = 0;
    let lastCenter = 0;
    let alive = true;
    const frame = (t: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(frame);
      const c = cfg.current;
      if (!c.view) return;
      const { box, zoom } = area.current;
      // V11 suite, point 3 : pendant un geste, rien (le doigt d'abord) ; sinon 2 fois par seconde, 4 de très près, et 10
      // pour une rame suivie (la caméra la suit) — au lieu de 60 : la carte n'a plus à tout redécouper sans arrêt
      if (busy.current) return;
      const every = c.view.follow || c.view.ride ? 100 : zoom >= 16 ? 250 : 500;
      if (t - last < every) return;
      last = t;
      if (zoom < 12.5) {
        // de trop loin : pas de rames (une seule fois)
        setFc((old: any) => (old.features.length ? EMPTY : old));
        return;
      }
      const now = Date.now() / 1000 + c.view.skew;
      // de loin, les volumes seraient des miettes : à plat ; de près, à la vraie largeur ; entre les deux, un peu élargis
      const widthM = zoom >= 17 ? 2.9 : zoom >= 15.5 ? 5 : 9;
      const pad = box ? Math.max(0.004, (box[2] - box[0]) * 0.25) : 0;
      const b = box ? ([box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad] as [number, number, number, number]) : null;
      const { fc: out, centers } = rameFeatures(c.view.feed.rames, geo, now, { solid: c.solid, widthM, sel: c.view.sel, line: c.view.line, box: b });
      if (c.solid) for (const f of out.features) if (f.properties.part === "box" || f.properties.part === "win") f.properties.h = widthM > 3 ? widthM * 1.25 : 3.3;
      setFc(out);
      if (c.view.sel && c.onCenter && t - lastCenter > 330 && centers[c.view.sel]) {
        lastCenter = t;
        c.onCenter(centers[c.view.sel]);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [on, geo, busy, area]);

  const { GeoJSONSource } = ML;
  const Layer = ML.Layer as React.ComponentType<any>;
  return (
    <GeoJSONSource id="qh-rames" data={fc} buffer={32} tolerance={0.2}>
      {layers.map((l) => (
        <Layer
          key={l.id}
          id={l.id}
          type={l.type}
          source="qh-rames"
          {...(l.beforeId ? { beforeId: l.beforeId } : {})}
          {...(l.filter ? { filter: l.filter } : {})}
          {...(l.minzoom != null ? { minzoom: l.minzoom } : {})}
          {...(l.layout ? { layout: l.layout } : {})}
          paint={l.paint || {}}
        />
      ))}
    </GeoJSONSource>
  );
}
