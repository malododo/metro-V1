// V13, point 7 : le petit bandeau des pages (Réglages, Mon écran…) quand l'appli n'a pas de réseau. La page s'ouvre
// avec ce qui est gardé sur le téléphone ; ce qui doit partir vers l'objet attend le retour du réseau.
import React from "react";
import { View } from "react-native";

import { probeNet, usePendingWrites } from "@/src/api";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { useNetDown } from "@/src/netState";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";

export function OfflineStrip({ inset = 0 }: { inset?: number }) {
  const down = useNetDown();
  const pending = usePendingWrites();
  const { colors } = useTheme();
  React.useEffect(() => {
    probeNet();
  }, []);
  if (!down) return null;
  return (
    <View
      testID="offline-strip"
      style={{ flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 7, marginHorizontal: inset, marginTop: 2, marginBottom: 12, paddingVertical: 6, paddingHorizontal: 11, borderRadius: radii.tile, backgroundColor: "rgba(255,149,0,0.13)" }}
    >
      <View style={{ width: 7, height: 7, borderRadius: radii.round, backgroundColor: ink.orange }} />
      <Text style={{ fontFamily: fonts.medium, fontSize: fs.small, color: colors.onSurface }} numberOfLines={1}>
        {pending ? t("Hors ligne · envoyé dès le retour du réseau") : t("Hors ligne")}
      </Text>
    </View>
  );
}
