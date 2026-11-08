// Vignette d'une disposition (modèles de « Sur mesure », écran Maison) : les cases dessinées en blocs teintés avec leur
// icône, sur la grille 4 × 4 de l'écran. Légère (pas de rendu de l'écran), nette à toutes les tailles.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { View } from "react-native";

import { Widget, WIDGET_META } from "@/src/api";
import { Text } from "@/src/components/TText";
import { fonts, useTheme } from "@/src/theme";

const tintA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export function LayoutThumb({ widgets, width, on }: { widgets: Widget[]; width: number; on?: boolean }) {
  const { colors } = useTheme();
  const height = Math.round(width * 0.6);
  const pad = 5;
  const cw = (width - 2 * pad) / 4;
  const ch = (height - 2 * pad) / 4;
  return (
    <View style={{ width, height, borderRadius: 12, backgroundColor: colors.einkBg, borderWidth: on ? 2 : 1, borderColor: on ? colors.brandPrimary : colors.border, overflow: "hidden" }}>
      {widgets.map((w) => {
        const meta = WIDGET_META[w.type];
        const tint = meta?.tint ?? "#8E8E93";
        const bw = w.w * cw - 4;
        const bh = w.h * ch - 4;
        return (
          <View
            key={w.id}
            style={{ position: "absolute", left: pad + w.x * cw + 2, top: pad + w.y * ch + 2, width: bw, height: bh, borderRadius: 7, backgroundColor: tintA(tint, 0.13), alignItems: "center", justifyContent: "center", gap: 2 }}
          >
            <Lucide name={(meta?.icon ?? "square") as any} size={Math.max(10, Math.min(20, bh * 0.42))} color={tint} />
            {bw > 64 && bh > 40 ? (
              <Text numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 10, color: tint, maxWidth: bw - 8 }}>
                {meta?.label ?? ""}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
