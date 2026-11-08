// Text et TextInput de l'appli : comme ceux de React Native, mais chaque texte français passe par t() — toute l'appli
// est ainsi traduite, même les phrases écrites directement dans les pages. Les dessins de l'objet (Eink*) gardent le
// Text de React Native : l'écran au mur reste en français (ses polices n'ont que l'alphabet latin).
// (React 19 : `ref` est une prop comme les autres, elle passe telle quelle au composant de React Native.)
import React from "react";
import { Text as RNText, TextInput as RNTextInput } from "react-native";

import { t } from "@/src/i18n";

const tr = (c: React.ReactNode): React.ReactNode => (typeof c === "string" ? t(c) : c);

export function Text({ children, ...rest }: React.ComponentProps<typeof RNText>) {
  // Children.map garde des clés stables quand il y a plusieurs enfants (texte + éléments)
  return <RNText {...rest}>{typeof children === "string" ? t(children) : React.Children.map(children, tr)}</RNText>;
}

export function TextInput({ placeholder, ...rest }: React.ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...rest} placeholder={placeholder ? t(placeholder) : placeholder} />;
}
