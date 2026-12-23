// V14 (vidéo de Malo du 23/12 : la petite carte du trajet reste vide plus d'une seconde) : le trajet dessiné tout de suite par
// l'appli, au même cadrage et aux mêmes épaisseurs que la vraie carte (src/map/style.ts, « qh-shape »). La photo de la carte
// arrive ensuite en fondu par-dessus : les rues apparaissent sous un tracé qui ne bouge pas.
import React from "react";
import Svg, { Circle, G, Path } from "react-native-svg";

import { lineFeatures } from "@/src/journey/common";
import { ink } from "@/src/theme";

type LL = { lat: number; lon: number };
const SIN = (lat: number) => Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);

/** La place d'un point dans la vue (mêmes calculs que la carte : tuiles de 256 px). */
export function projector(center: LL, zoom: number, w: number, h: number) {
  const k = 256 * Math.pow(2, zoom);
  const x = (lon: number) => ((lon + 180) / 360) * k;
  const y = (lat: number) => (0.5 - Math.log((1 + SIN(lat)) / (1 - SIN(lat))) / (4 * Math.PI)) * k;
  const x0 = x(center.lon) - w / 2;
  const y0 = y(center.lat) - h / 2;
  return (lon: number, lat: number): [number, number] => [x(lon) - x0, y(lat) - y0];
}

/** Un tracé en chemin, sans les points à moins d'un pixel et demi du précédent (le dernier est gardé). */
export function pathOf(coords: [number, number][], at: (lon: number, lat: number) => [number, number]): string {
  let last: [number, number] | null = null;
  let d = "";
  coords.forEach((c, i) => {
    const p = at(c[0], c[1]);
    if (last && i < coords.length - 1 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1.5) return;
    d += `${last ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    last = p;
  });
  return d;
}

export function RouteSketch({ shape, a, b, center, zoom, width, height, accent }: { shape: object | null; a: LL | null; b: LL | null; center: LL; zoom: number; width: number; height: number; accent: string }) {
  const at = projector(center, zoom, width, height);
  const lin = (v0: number, v1: number) => v0 + (v1 - v0) * Math.max(0, Math.min(1, (zoom - 1 - 10) / 6));
  const legs = shape ? lineFeatures(shape).map((f: any) => ({ d: pathOf(f.geometry.coordinates, at), walk: !!f.properties.walk, color: (f.properties.color as string) || ink.blue })) : [];
  const stops = ((shape as any)?.features ?? []).filter((f: any) => f.geometry?.type === "Point").map((f: any) => ({ p: at(f.geometry.coordinates[0], f.geometry.coordinates[1]), color: (f.properties?.color as string) || ink.blue }));
  const pa = a ? at(a.lon, a.lat) : null;
  const pb = b ? at(b.lon, b.lat) : null;
  const walk = lin(3, 6);
  return (
    <Svg width={width} height={height} style={{ position: "absolute", top: 0, left: "50%", marginLeft: -width / 2 }} pointerEvents="none">
      {legs.filter((l) => !l.walk).map((l, i) => <Path key={`c${i}`} d={l.d} stroke={ink.white} strokeWidth={lin(7, 14)} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
      {legs.filter((l) => !l.walk).map((l, i) => <Path key={`l${i}`} d={l.d} stroke={l.color} strokeWidth={lin(4, 9)} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}
      {legs.filter((l) => l.walk).map((l, i) => <Path key={`w${i}`} d={l.d} stroke={l.color} strokeWidth={walk} strokeDasharray={[walk * 0.1, walk * 1.8]} strokeLinecap="round" fill="none" />)}
      {stops.map((x: any, i: number) => <Circle key={`s${i}`} cx={x.p[0]} cy={x.p[1]} r={lin(3.5, 7) + lin(2, 3.5) / 2} fill={ink.white} stroke={x.color} strokeWidth={lin(2, 3.5)} />)}
      {pa ? (
        <G>
          <Circle cx={pa[0]} cy={pa[1]} r={17} fill={accent} opacity={0.2} />
          <Circle cx={pa[0]} cy={pa[1]} r={10} fill={accent} stroke={ink.white} strokeWidth={3} />
        </G>
      ) : null}
      {pb ? (
        <G transform={`translate(${pb[0].toFixed(1)}, ${pb[1].toFixed(1)})`}>
          <Path d="M0 2 C-3 -7 -14 -15 -14 -28 A14 14 0 0 1 14 -28 C14 -15 3 -7 0 2 Z" fill={accent} stroke={ink.white} strokeWidth={2.5} strokeLinejoin="round" />
          <Circle cx={0} cy={-28.5} r={5.2} fill={ink.white} />
        </G>
      ) : null}
    </Svg>
  );
}
