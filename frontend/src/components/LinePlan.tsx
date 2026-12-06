// V12.1 (point 12, maquette « Mes lieux, refait », ton choix) : en haut de chaque lieu, un fin plan de ligne en fondu par
// ligne suivie, dans le sens suivi : la station d'avant (pâle), la tienne en gras, celle d'après (plus marquée), des
// petits chevrons de ta station vers la suivante, et le terminus écrit au bout. Les voisines viennent du serveur
// (/lines/neighbors, gardées une semaine) ; sans elles, le plan ne montre que ta station et le terminus.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { lineNeighbors } from "@/src/api";
import type { ScreenLine } from "@/src/components/LineSheet";
import { Text } from "@/src/components/TText";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const ROW = 38; // V12 (point 21, A · Affiné) : le plan fait 46 points (6 + 38 + 2) au lieu de 50

function PlanRow({ l, w, index }: { l: ScreenLine; w: number; index: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const q = useQuery({
    queryKey: ["neighbors", l.station.id, l.line.id, l.direction ?? ""],
    queryFn: () => lineNeighbors(l.station.id, l.line.id, l.direction ?? ""),
    staleTime: 7 * 86400000,
    gcTime: 7 * 86400000,
    retry: 0,
  });
  const nb = l.both ? null : q.data;
  const color = l.line.color?.startsWith("#") ? l.line.color : `#${l.line.color || "8E8E93"}`;
  const y = 14;
  const xPrev = w * 0.2;
  const xHere = w * 0.47;
  const xNext = w * 0.74;
  const gid = `fade-${index}-${l.id}`.replace(/[^A-Za-z0-9_-]/g, "");
  const terminus = l.both ? null : (nb?.terminus || l.direction);
  return (
    <View style={{ height: ROW }}>
      <Svg width={w} height={ROW}>
        <Defs>
          {/* le fondu : la ligne naît et s'efface sur les bords */}
          <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.16" stopColor={color} stopOpacity={0.55} />
            <Stop offset="0.5" stopColor={color} stopOpacity={1} />
            <Stop offset="0.86" stopColor={color} stopOpacity={0.7} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={y - 2} width={w} height={4} rx={2} fill={`url(#${gid})`} />
        {/* les chevrons, de ta station vers la suivante (dans le sens suivi) */}
        {!l.both
          ? [0.3, 0.5, 0.7].map((f) => {
              const cx = xHere + (xNext - xHere) * f;
              return <Path key={f} d={`M ${cx - 2} ${y - 3} L ${cx + 1.5} ${y} L ${cx - 2} ${y + 3}`} stroke="#FFFFFF" strokeWidth={1.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />;
            })
          : null}
        {nb?.prev ? <Circle cx={xPrev} cy={y} r={3.5} fill={colors.surface} stroke={color} strokeOpacity={0.5} strokeWidth={1.6} /> : null}
        {nb?.next ? <Circle cx={xNext} cy={y} r={4.5} fill={colors.surface} stroke={color} strokeWidth={2.2} /> : null}
        <Circle cx={xHere} cy={y} r={6.5} fill={colors.surface} stroke={colors.onSurface} strokeWidth={2.6} />
      </Svg>
      {nb?.prev ? <Text style={[s.lab, s.prev, { left: xPrev - 60, width: 120 }]} numberOfLines={1}>{nb.prev}</Text> : null}
      <Text style={[s.lab, s.here, { left: xHere - 70, width: 140 }]} numberOfLines={1}>{l.station.name}</Text>
      {nb?.next ? <Text style={[s.lab, s.next, { left: xNext - 55, width: 110 }]} numberOfLines={1}>{nb.next}</Text> : null}
      {terminus ? (
        <View style={[s.term, { backgroundColor: color }]}>
          <Text style={[s.termText, { color: l.line.text_color?.startsWith("#") ? l.line.text_color : "#FFFFFF" }]} numberOfLines={1}>{`${terminus} ›`}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Le bandeau du haut d'une carte de lieu : une rangée de plan par ligne suivie (trois au plus). */
export function LinePlan({ lines, testID }: { lines: ScreenLine[]; testID?: string }) {
  const [w, setW] = useState(0);
  if (!lines.length) return null;
  return (
    <View testID={testID} style={{ paddingTop: 6, paddingBottom: 2 }} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
      {w ? lines.slice(0, 3).map((l, i) => <PlanRow key={l.id} l={l} w={w} index={i} />) : <View style={{ height: ROW * Math.min(3, lines.length) }} />}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  lab: { position: "absolute", top: 20, textAlign: "center", fontFamily: fonts.regular, fontSize: 11 },
  prev: { color: c.muted, opacity: 0.75 },
  here: { fontFamily: fonts.bold, fontSize: 12, color: c.onSurface },
  next: { fontFamily: fonts.medium, color: c.onSurface, opacity: 0.85 },
  term: { position: "absolute", right: 10, top: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1.5, maxWidth: "36%" },
  termText: { fontFamily: fonts.semibold, fontSize: 10.5 },
}));
