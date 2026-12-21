// Aperçus des widgets du téléphone, dessinés comme sur l'écran d'accueil (mêmes contenus que src/widget/QuaiWidget.tsx,
// à la vraie taille d'un widget de 2 ou 4 cases), avec vos données quand l'appli les a, sinon un exemple.
import React from "react";
import { Text, View } from "react-native";

import type { WidgetData } from "@/src/widget/QuaiWidget";
import { fonts } from "@/src/theme";

const INK = "#000000";

const T = ({ s, size, color = INK, weight = "regular", style, lines = 1 }: { s: string; size: number; color?: string; weight?: "regular" | "medium" | "semibold" | "bold"; style?: any; lines?: number }) => (
  <Text numberOfLines={lines} style={[{ fontFamily: fonts[weight], fontSize: size, color, fontVariant: ["tabular-nums"] }, style]}>
    {s}
  </Text>
);

// Taille de police pour qu'un texte en gras tienne sur une largeur (chiffres à chasse fixe : ~0,62 em chacun)
const fitSize = (s: string, width: number, max: number) => Math.max(12, Math.min(max, Math.floor(width / (s.length * 0.62))));

const card = (w: number, h: number, dark = false) => ({
  width: w,
  height: h,
  borderRadius: 22,
  padding: 14,
  backgroundColor: dark ? "#111113" : "#FFFFFF",
  shadowColor: "#000",
  shadowOpacity: 0.12,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 4 },
  elevation: 4,
});

// Compte à rebours (widget natif) : fond noir, les minutes qui défilent
export function CountdownPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  return (
    <View style={[card(w, h, true), { justifyContent: "center", gap: 2 }]}>
      <T s={`${d.line?.code ?? ""} · ${d.station ?? ""}`} size={13} color="rgba(255,255,255,0.7)" />
      <T s="4:32" size={fitSize("4:32", w - 28, 38)} color="#FFFFFF" weight="bold" />
      <T s={d.times[1] ? `puis ${d.times[1]}` : " "} size={13} color="rgba(255,255,255,0.7)" />
    </View>
  );
}

// Taille d'un widget sur l'écran d'accueil (4 colonnes) pour une largeur disponible
export function widgetSize(avail: number, cols: number, rows: number) {
  const gap = 14;
  const cell = (avail - 3 * gap) / 4;
  return { w: Math.round(cols * cell + (cols - 1) * gap), h: rows === 1 ? 76 : 168 };
}
