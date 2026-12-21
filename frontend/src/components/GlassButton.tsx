// V14 (NAV-03, maquettes 14 à 16 validées le 20/12) : le bouton rond en verre d'iOS 26 et 27, en haut des sous-pages.
// Le retour n'est plus « ‹ Réglages » : une bulle ronde avec le chevron seul (son nom reste dit au lecteur d'écran).
// La même bulle porte les actions d'en haut à droite (le filtre des trains d'une gare).
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Platform, Pressable, StyleProp, ViewStyle } from "react-native";

import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { fonts, useTheme, fs, ink } from "@/src/theme";

export const GLASS_SIZE = 44;

export function GlassButton({
  icon,
  onPress,
  label,
  testID,
  tint,
  style,
  size = 21,
  text,
  children,
}: {
  icon?: string;
  onPress: () => void;
  label: string;
  testID?: string;
  /** la couleur du dessin : par défaut celle du texte, et pour le retour celle de l'appli (20/12, Malo) */
  tint?: string;
  style?: StyleProp<ViewStyle>;
  size?: number;
  /** une pilule avec un mot (« Modifier ») à la place du rond */
  text?: string;
  children?: React.ReactNode;
}) {
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        haptic("select");
        onPress();
      }}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        {
          width: text ? undefined : GLASS_SIZE,
          paddingHorizontal: text ? 16 : 0,
          height: GLASS_SIZE,
          borderRadius: GLASS_SIZE / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: dark ? ink.nightCard : ink.white,
          borderWidth: Platform.OS === "ios" ? 0.5 : 0.75,
          borderColor: dark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.06)",
          shadowColor: ink.black,
          shadowOpacity: dark ? 0.35 : 0.12,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
          elevation: 3,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
        style,
      ]}
    >
      {children ??
        (text ? (
          <Text style={{ fontFamily: fonts.semibold, fontSize: fs.body, color: tint ?? colors.onSurface }} numberOfLines={1}>
            {text}
          </Text>
        ) : icon ? (
          <Lucide name={icon as any} size={size} color={tint ?? (icon === "chevron-left" ? colors.brandPrimary : colors.onSurface)} />
        ) : null)}
    </Pressable>
  );
}
