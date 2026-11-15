// Text et TextInput de l'appli : comme ceux de React Native, mais chaque texte français passe par t() — toute l'appli
// est ainsi traduite, même les phrases écrites directement dans les pages. Les dessins de l'objet (Eink*) gardent le
// Text de React Native : l'écran au mur reste en français (ses polices n'ont que l'alphabet latin).
// 10.0 : « Gros texte dans l'appli » (Réglages du téléphone › Accessibilité, src/a11y.ts) agrandit chaque taille de
// texte (et son interligne) d'un même facteur, en plus de la taille choisie dans les réglages du téléphone.
// (React 19 : `ref` est une prop comme les autres, elle passe telle quelle au composant de React Native.)
import React, { useSyncExternalStore } from "react";
import { StyleSheet, Text as RNText, TextInput as RNTextInput } from "react-native";

import { subscribeA11y, textScale } from "@/src/a11y";
import { t } from "@/src/i18n";

const tr = (c: React.ReactNode): React.ReactNode => (typeof c === "string" ? t(c) : c);

// La taille du texte multipliée par le facteur du gros texte (rien ne change quand il est coupé)
function scaled<S>(style: S, k: number): S {
  if (k === 1 || !style) return style;
  const f = StyleSheet.flatten(style as any) as { fontSize?: number; lineHeight?: number } | undefined;
  const fs = typeof f?.fontSize === "number" ? f.fontSize : null;
  const lh = typeof f?.lineHeight === "number" ? f.lineHeight : null;
  if (fs == null && lh == null) return style;
  return [style, { ...(fs != null ? { fontSize: fs * k } : null), ...(lh != null ? { lineHeight: lh * k } : null) }] as unknown as S;
}

export function Text({ children, style, ...rest }: React.ComponentProps<typeof RNText>) {
  const k = useSyncExternalStore(subscribeA11y, textScale, textScale);
  // Children.map garde des clés stables quand il y a plusieurs enfants (texte + éléments)
  return (
    <RNText {...rest} style={scaled(style, k)}>
      {typeof children === "string" ? t(children) : React.Children.map(children, tr)}
    </RNText>
  );
}

export function TextInput({ placeholder, style, ...rest }: React.ComponentProps<typeof RNTextInput>) {
  const k = useSyncExternalStore(subscribeA11y, textScale, textScale);
  return <RNTextInput {...rest} style={scaled(style, k)} placeholder={placeholder ? t(placeholder) : placeholder} />;
}
