// Vignette de l'écran e-ink : rend ses enfants dans l'espace de dessin de l'aperçu (345 × 207) puis les met à l'échelle.
import React, { useState } from "react";
import { View } from "react-native";

import { DESIGN_H, DESIGN_W } from "@/src/components/EinkClock";
import { EinkInvert, makeStyles, useTheme } from "@/src/theme";

// ------------------------------------------------------------------ vignette e-ink (mise à l'échelle)
// width connue d'avance : la vignette se dessine dès la première image (pas d'attente de la mise en page)
export function MiniCanvas({ children, dark, testID, bare, width, radius }: { children: React.ReactNode; dark?: boolean; testID?: string; bare?: boolean; width?: number; radius?: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [measured, setW] = useState(0);
  const w = width ?? measured;
  const k = w / DESIGN_W;
  return (
    <View
      testID={testID}
      // V13 (09/12, Malo : « l'intérieur du cadre est mal refait, les angles pas comme les vrais ») : dans le cadre en
      // noyer, l'écran a les mêmes coins que le grand aperçu (rayon donné par le cadre) et plus de trait gris autour
      style={[s.mini, radius != null && { borderRadius: radius, borderWidth: 0 }, dark && { backgroundColor: colors.einkInk, borderColor: colors.einkInk }]}
      onLayout={width ? undefined : (e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)}
    >
      {w > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            width: DESIGN_W,
            height: DESIGN_H,
            padding: bare ? 0 : 15,
            left: (w - DESIGN_W) / 2,
            top: (w / (800 / 480) - DESIGN_H) / 2,
            transform: [{ scale: radius != null ? (w + 2) / DESIGN_W : k }], // dans un cadre : déborde d'un point, sans liseré
          }}
        >
          <EinkInvert value={!!dark}>{children}</EinkInvert>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  mini: {
    width: "100%",
    aspectRatio: 800 / 480,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.einkBg,
    overflow: "hidden",
  },
}));
