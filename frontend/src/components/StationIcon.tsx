// V14 (UX-31, maquettes M1, I2 et P3) : l'icône d'une station, d'une gare, d'un pôle ou d'un arrêt de bus dans l'appli,
// la même que sur la carte (src/map/iconArt.ts) : lettre ou dessin blanc sur un rond, liseré blanc ; un pôle a son anneau
// aux couleurs de ses lignes. `scale` : 1 = la taille de la carte (24 points, 22 pour le bus, 38 pour un pôle).
import React from "react";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Text } from "@/src/components/TText";
import type { StationKind } from "@/src/map/stationKind";
import { fonts, radii, ink } from "@/src/theme";

export const NAVY = "#1B2A5C";
export const BUS_BLUE = ink.blue;
const BOX = "M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z";
const TRAIN = [BOX, "M4 11h16", "M12 3v8", "m8 19-2 3", "m18 22-2-3", "M8 15h.01", "M16 15h.01"];
const BUS = [BOX, "M4 11h16", "M8 15h.01", "M16 15h.01", "M6 19v2", "M18 21v-2"];

function Glyph({ bus, size }: { bus?: boolean; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {(bus ? BUS : TRAIN).map((d) => (
        <Path key={d} d={d} stroke={ink.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}
/** Un morceau de l'anneau : de `a` à `b` (en tours, depuis le haut), rayon 16,5, épaisseur 5, dans un carré de 38. */
function arc(a: number, b: number) {
  const p = (t: number) => `${(19 + 16.5 * Math.sin(t * 2 * Math.PI)).toFixed(2)} ${(19 - 16.5 * Math.cos(t * 2 * Math.PI)).toFixed(2)}`;
  return `M${p(a)}A16.5 16.5 0 ${b - a > 0.5 ? 1 : 0} 1 ${p(b)}`;
}

export function StationIcon({ kind, ring = [], scale = 1 }: { kind: StationKind; ring?: string[]; scale?: number }) {
  const shadow = { shadowColor: ink.black, shadowOpacity: 0.3, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 } as const;
  const center = { alignItems: "center", justifyContent: "center" } as const;
  if (kind === "pole") {
    const S = 38 * scale;
    const n = ring.length;
    return (
      <View style={[{ width: S, height: S, borderRadius: S / 2, backgroundColor: ink.white }, center, shadow]}>
        <Svg width={S} height={S} viewBox="0 0 38 38" style={{ position: "absolute" }} fill="none">
          {ring.map((c, i) => (
            <Path key={c} d={n === 1 ? arc(0, 0.9999) : arc(i / n + 0.0055, (i + 1) / n - 0.0055)} stroke={c} strokeWidth={5} />
          ))}
        </Svg>
        <View style={[{ width: 24 * scale, height: 24 * scale, borderRadius: radii.round * scale, backgroundColor: NAVY }, center]}>
          <Glyph size={15 * scale} />
        </View>
      </View>
    );
  }
  const S = (kind === "bus" ? 22 : 24) * scale;
  return (
    <View style={[{ width: S, height: S, borderRadius: S / 2, backgroundColor: kind === "bus" ? BUS_BLUE : NAVY, borderWidth: 2 * scale, borderColor: ink.white }, center, shadow]}>
      {kind === "bus" || kind === "train" ? (
        <Glyph bus={kind === "bus"} size={(kind === "bus" ? 12 : 13) * scale} />
      ) : (
        <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontWeight: "800", fontSize: 13 * scale, lineHeight: 16 * scale, includeFontPadding: false, color: ink.white }}>
          {kind === "metro" ? "M" : kind === "rer" ? "R" : "T"}
        </Text>
      )}
    </View>
  );
}
