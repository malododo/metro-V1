// Text et TextInput de l'appli : comme ceux de React Native, mais chaque texte français passe par t() — toute l'appli
// est ainsi traduite, même les phrases écrites directement dans les pages. Les dessins de l'objet (Eink*) gardent le
// Text de React Native : l'écran au mur reste en français (ses polices n'ont que l'alphabet latin).
import React from "react";
import { Text as RNText, TextInput as RNTextInput, TextInputProps, TextProps } from "react-native";

import { t } from "@/src/i18n";

const tr = (c: React.ReactNode): React.ReactNode => (typeof c === "string" ? t(c) : c);

export const Text = React.forwardRef<RNText, TextProps>(function Text({ children, ...rest }, ref) {
  // Children.map garde des clés stables quand il y a plusieurs enfants (texte + éléments)
  return (
    <RNText ref={ref} {...rest}>
      {typeof children === "string" ? t(children) : React.Children.map(children, tr)}
    </RNText>
  );
});

export const TextInput = React.forwardRef<RNTextInput, TextInputProps>(function TextInput({ placeholder, ...rest }, ref) {
  return <RNTextInput ref={ref} {...rest} placeholder={placeholder ? t(placeholder) : placeholder} />;
});
