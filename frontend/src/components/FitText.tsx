// V14 (UX-09) : une ligne de texte dans une tuile. Elle rétrécit un peu si besoin, puis passe à sa forme courte
// (src/fitText.ts) ; jamais de « … » au milieu d'un mot. Sa largeur doit venir de la tuile (colonne étirée ou flex: 1),
// pas du texte lui-même.
import React, { useState } from "react";
import { StyleSheet, type StyleProp, type TextStyle } from "react-native";

import { textScale } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { fitText } from "@/src/fitText";
import { t } from "@/src/i18n";

export function FitText({ text, short, style, min = 0.8, fixed, testID }: { text: string; short?: string[]; style: StyleProp<TextStyle>; min?: number; fixed?: boolean; testID?: string }) {
  const [w, setW] = useState(0);
  const size = (StyleSheet.flatten(style)?.fontSize ?? 15) * textScale();
  return (
    <Text
      testID={testID}
      allowFontScaling={fixed ? false : undefined}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={min}
      accessibilityLabel={t(text)}
      onLayout={(e) => {
        const n = Math.round(e.nativeEvent.layout.width);
        if (Math.abs(n - w) > 1) setW(n);
      }}
      style={style}
    >
      {fitText(t(text), w, size * min, short?.map((x) => t(x)))}
    </Text>
  );
}
