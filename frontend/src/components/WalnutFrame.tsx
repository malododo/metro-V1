// V10, point 9 : le cadre en noyer de l'objet. L'aperçu de l'écran est montré tel qu'il est au mur, partout où il
// apparaît en grand (accueil, Aspect de l'écran, Transport) : une seule teinte, pas de veinage.
import React from "react";
import { View, ViewStyle } from "react-native";

import { useTheme } from "@/src/theme";

export const WALNUT: ViewStyle = { backgroundColor: "#5A3E2B", borderRadius: 16, padding: 8, shadowColor: "#2B1D12", shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 5 }, elevation: 5 };

export function WalnutFrame({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const { scheme } = useTheme();
  return (
    <View style={WALNUT} testID={testID} nativeID="eink-preview" /* V14 (QA-04) : le robot de captures ne mesure pas l'intérieur de l'aperçu (dessin à taille fixe) */>
      <View style={{ opacity: scheme === "dark" ? 0.94 : 1 }}>{children}</View>
    </View>
  );
}
