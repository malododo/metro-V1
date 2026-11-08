// Text et TextInput de l'appli : comme ceux de React Native, mais chaque texte français passe par t() — toute l'appli
// est ainsi traduite, même les phrases écrites directement dans les pages. Les dessins de l'objet (Eink*) gardent le
// Text de React Native : l'écran au mur reste en français (ses polices n'ont que l'alphabet latin).
import React from "react";
import { Text as RNText, TextInput as RNTextInput, TextInputProps, TextProps } from "react-native";

import { t } from "@/src/i18n";

const tr = (c: React.ReactNode): React.ReactNode => (typeof c === "string" ? t(c) : c);

export const Text = React.forwardRef<RNText, TextProps>(function Text(props, ref) {
  const { children, ...rest } = props;
  if (Array.isArray(children)) return React.createElement(RNText, { ...rest, ref }, ...children.map(tr));
  return React.createElement(RNText, { ...rest, ref }, tr(children));
});

export const TextInput = React.forwardRef<RNTextInput, TextInputProps>(function TextInput(props, ref) {
  return React.createElement(RNTextInput, { ...props, ref, placeholder: props.placeholder ? t(props.placeholder) : props.placeholder });
});
