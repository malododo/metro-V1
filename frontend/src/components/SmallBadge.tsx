// V14 (lot 4 bis) : la petite pastille d'une ligne, à la taille voulue (sous le nom d'une gare, dans un tableau de
// trains, dans la tuile Horaires) : rond pour le métro, carré arrondi pour le RER et le train, rectangle pour le bus.
import React from "react";
import { View } from "react-native";

import type { Line } from "@/src/api";
import { Text } from "@/src/components/TText";
import { fonts, ink } from "@/src/theme";

export function SmallBadge({ line, size = 18 }: { line: Line; size?: number }) {
  const mode = line.mode ?? "metro";
  const long = line.code.length > 2;
  const radius = mode === "metro" ? size / 2 : mode === "bus" ? 3 : size * 0.26;
  return (
    <View
      style={{
        minWidth: size,
        height: size,
        paddingHorizontal: long || mode === "bus" ? Math.round(size * 0.22) : 0,
        borderRadius: radius,
        backgroundColor: line.color || ink.gray,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: size * (long ? 0.5 : 0.58), lineHeight: size * 0.75, includeFontPadding: false, color: line.text_color || ink.white }}>
        {line.code}
      </Text>
    </View>
  );
}
