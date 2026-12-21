// V14 (UX-09) : une ligne de texte dans une tuile. Elle rétrécit un peu si besoin, puis passe à sa forme courte
// (src/fitText.ts) ; jamais de « … » au milieu d'un mot. Sa largeur doit venir de la tuile (colonne étirée ou flex: 1),
// pas du texte lui-même.
import React, { useState } from "react";
import { StyleSheet, type StyleProp, type TextStyle } from "react-native";

import { textScale } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { fitScale, fitText } from "@/src/fitText";
import { t } from "@/src/i18n";
import { fonts } from "@/src/theme";

export function FitText({ text, short, style, min = 0.8, fixed, testID }: { text: string; short?: string[]; style: StyleProp<TextStyle>; min?: number; fixed?: boolean; testID?: string }) {
  const [w, setW] = useState(0);
  const f = StyleSheet.flatten(style);
  const heavy = f?.fontFamily === fonts.bold || f?.fontFamily === fonts.semibold ? 1.08 : 1; // le gras est plus large
  const size = (f?.fontSize ?? 15) * textScale() * heavy;
  const shown = fitText(t(text), w, size * min, short?.map((x) => t(x)));
  return (
    <Text
      testID={testID}
      allowFontScaling={fixed ? false : undefined}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={fitScale(shown, w, size, min)}
      accessibilityLabel={t(text)}
      onLayout={(e) => {
        const n = Math.round(e.nativeEvent.layout.width);
        if (Math.abs(n - w) > 1) setW(n);
      }}
      style={style}
    >
      {shown}
    </Text>
  );
}
