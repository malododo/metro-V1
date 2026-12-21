// V14 (point 2, maquettes « l'entête avec le bas en arc de cercle » et « Mon écran et Mes transports », validées le 13/12)
// Le fond des deux bandeaux de l'accueil (le bleu de Mes transports, la couleur de Mon écran) : le même dégradé et le
// même grand rond clair qu'avant, mais le bas suit un grand cercle (1,55 fois la largeur de l'écran, donc le même angle
// sur tous les téléphones).
// - Mes transports (flat = 0) : l'arc est au plus bas au milieu, caché sous la carte, et remonte vers les côtés ;
//   le bleu descend d'environ 27 points le long de la carte (voir arcOverlap).
// - Mon écran (flat = demi-largeur de la pilule) : le bas reste plat sous la pilule ; seuls les deux coins, là où la
//   couleur part du bord de l'écran, prennent le même arc.
import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { ink } from "@/src/theme";

// V14 (15/12, maquette « les angles du bas moins arrondis », Malo : 2,4) : un cercle de 2,4 fois la largeur (avant 1,55) :
// le bas est plus plat, les côtés tombent moins
export const ARC_RATIO = 1.2; // le rayon du cercle : 1,2 × la largeur
export const ARC_ALONG_CARD = 27; // Mes transports : le bleu descend de 27 points le long des côtés de la carte
const SIDE = 16; // la marge de la page : le bord de la carte (et de la pilule) est à 16 points du bord de l'écran

/** de combien l'arc remonte, à `dx` points du milieu (par rapport à son point le plus bas) */
export const arcRise = (w: number, dx: number) => {
  const r = ARC_RATIO * w;
  return r - Math.sqrt(Math.max(0, r * r - dx * dx));
};

/** Mes transports : de combien la première carte remonte sur le bandeau (pour que le bleu la longe de 27 points) */
export const arcOverlap = (w: number) => Math.round(ARC_ALONG_CARD + arcRise(w, w / 2 - SIDE));

export function ArcBand({ width, height, top, bottom, flat = false, glow, plan, id }: {
  width: number;
  height: number;
  top: string;
  bottom: string;
  /** Mon écran : le bas plat sous la pilule, l'arc seulement aux deux coins */
  flat?: boolean;
  glow?: { cx: number; cy: number; r: number; color: string };
  /** V14 (« le plan de métro en fond du bleu ») : le plan des lignes, en blanc très léger, à la place du rond clair */
  plan?: { others: string; strong: string; dots: { x: number; y: number }[]; alpha: number; strongAlpha: number } | null;
  id: string;
}) {
  if (width <= 0 || height <= 0) return null;
  const w = width;
  const h = height;
  const r = ARC_RATIO * w;
  const f = flat ? w / 2 - SIDE : 0; // la demi-largeur du plat
  const low = h + arcRise(w, f); // le point le plus bas du cercle (sous le bandeau quand le bas est plat)
  const edge = Math.min(h, low - arcRise(w, w / 2)); // où l'arc touche les bords de l'écran
  const d = flat
    ? `M0 0 H${w} V${edge} A${r} ${r} 0 0 1 ${w / 2 + f} ${h} H${w / 2 - f} A${r} ${r} 0 0 1 0 ${edge} Z`
    : `M0 0 H${w} V${edge} A${r} ${r} 0 0 1 0 ${edge} Z`;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      <Svg width={w} height={h}>
        <Defs>
          <LinearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2={String(h)} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={top} />
            <Stop offset="1" stopColor={bottom} />
          </LinearGradient>
          <ClipPath id={`${id}-c`}>
            <Path d={d} />
          </ClipPath>
        </Defs>
        <G clipPath={`url(#${id}-c)`}>
          <Rect x="0" y="0" width={w} height={h} fill={`url(#${id}-g)`} />
          {plan ? (
            <>
              {plan.others ? <Path d={plan.others} stroke={ink.white} strokeOpacity={plan.alpha} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
              {plan.strong ? <Path d={plan.strong} stroke={ink.white} strokeOpacity={plan.strongAlpha} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
              {plan.dots.map((p, i) => (
                <Circle key={i} cx={p.x} cy={p.y} r={3} fill={ink.white} fillOpacity={Math.min(1, plan.strongAlpha + 0.18)} />
              ))}
            </>
          ) : glow ? (
            <Circle cx={glow.cx} cy={glow.cy} r={glow.r} fill={glow.color} />
          ) : null}
        </G>
      </Svg>
    </View>
  );
}
