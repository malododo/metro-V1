// /reglages/carte-bouger — V14 (point 6, maquette gardée le 13/12) : Réglages › Carte › Bouger la carte. Tourner à deux
// doigts et l'élan quand on lance la carte ; l'aperçu en haut montre le geste (« Deux doigts : tourner »).
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { MapPreview } from "@/src/components/MapPreview";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { getGlide, loadGlide } from "@/src/map/glide";
import { useMapPrefs } from "@/src/map/mapPrefs";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";

export default function CarteBouger() {
  const [prefs, setPrefs] = useMapPrefs();
  const [glide, setGlide] = useState(getGlide());
  const { colors } = useTheme();
  useEffect(() => {
    loadGlide().then(setGlide);
  }, []);
  return (
    <SubPage title={t("Bouger la carte")} back={t("Carte")} testID="reglages-carte-bouger">
      <View style={{ marginTop: 14 }}>
        <MapPreview>
          {prefs.rotate ? (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
              <View style={{ position: "absolute", width: 120, height: 120, borderRadius: radii.round, borderWidth: 2, borderStyle: "dashed", borderColor: colors.brandPrimary }} />
              <View style={{ backgroundColor: ink.white, borderRadius: radii.round, paddingHorizontal: 12, paddingVertical: 5 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: ink.night }}>{t("Deux doigts : tourner")}</Text>
              </View>
            </View>
          ) : null}
        </MapPreview>
      </View>
      <Group>
        <ToggleRow icon="rotate-cw" tint={TINT.gray} label={t("Tourner avec deux doigts")} value={prefs.rotate} onChange={(v) => setPrefs({ ...prefs, rotate: v })} testID="carte-rotate" />
        <Row icon="hand" tint={TINT.pink} label={t("Élan quand on lance la carte")} value={t(glide.mode === "android" ? "Façon Google" : "Façon Apple")} onPress={() => router.push("/reglages/elan" as any)} testID="carte-elan" />
      </Group>
    </SubPage>
  );
}
