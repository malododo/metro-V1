// V12.1 (point 12, maquette « Après : un lieu ») : le haut de la page d'un lieu. La VRAIE carte de l'appli (le même
// moteur et le même style que la grande carte : lignes, stations, noms des quartiers), d'un bord à l'autre et jusque
// sous la barre du haut, avec le cercle de marche autour du lieu. Elle se fond dans la page en bas (dégradé), et le lieu
// (son icône, son nom, son adresse) est posé sur ce fondu. La carte ne bouge pas sous le doigt (la page défile) ; la
// toucher ouvre la grande carte autour du lieu. Sans moteur natif (vieil APK) : la carte en images, même mise en page.
import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { MiniMap } from "@/src/components/MiniMap";
import { VectorMap } from "@/src/components/VectorMap";
import { getLang } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { useTheme } from "@/src/theme";

export const PLACE_MAP_H = 380;
const ZOOM = 16.4;
const WALK_M = 320; // le cercle : un peu moins de 5 minutes à pied

// mètres par point à l'écran, pour le moteur (tuiles de 512 points ; la caméra est à ZOOM - 1, comme la grande carte)
const mPerPt = (lat: number) => (40075016 * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, ZOOM - 1));

export function PlaceMapHeader({ at, page, onOpen, children, testID = "place-map" }: { at: { lat: number; lon: number }; page: string; onOpen?: () => void; children?: React.ReactNode; testID?: string }) {
  const { scheme, colors } = useTheme();
  const [look] = useMapLook();
  const [fail, setFail] = useState(false);
  const [w, setW] = useState(0);
  const r = WALK_M / mPerPt(at.lat);
  const cy = PLACE_MAP_H * 0.42;
  return (
    <View style={{ height: PLACE_MAP_H }} onLayout={(e) => setW(e.nativeEvent.layout.width)} testID={testID}>
      {/* la carte ne prend pas le doigt : la page défile par-dessus */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -PLACE_MAP_H * 0.16 }]}>
        {fail ? (
          <MiniMap at={at} zoom={16} height={PLACE_MAP_H * 1.16} radius={0} labels halo={false} network />
        ) : (
          <VectorMap
            initial={at}
            initialZoom={ZOOM}
            dark={scheme === "dark"}
            lang={getLang()}
            look={{ ...look, show: { ...look.show, velib: false } }}
            stops={[]}
            selected={null}
            me={null}
            pin={at}
            pinColor={colors.brandPrimary}
            onFail={() => setFail(true)}
            testID={`${testID}-vector`}
          />
        )}
      </View>
      {w ? (
        <Svg pointerEvents="none" width={w} height={PLACE_MAP_H} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id="pm-top" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000000" stopOpacity={0.38} />
              <Stop offset="1" stopColor="#000000" stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id="pm-bottom" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={page} stopOpacity={0} />
              <Stop offset="0.55" stopColor={page} stopOpacity={0.82} />
              <Stop offset="1" stopColor={page} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          {/* le cercle de marche, centré sur le lieu */}
          <Rect x={w / 2 - r} y={cy - r} width={r * 2} height={r * 2} rx={r} fill={colors.brandPrimary} fillOpacity={0.12} stroke={colors.brandPrimary} strokeOpacity={0.75} strokeWidth={1.5} />
          <Rect x={0} y={0} width={w} height={120} fill="url(#pm-top)" />
          <Rect x={0} y={PLACE_MAP_H - 170} width={w} height={170} fill="url(#pm-bottom)" />
        </Svg>
      ) : null}
      {onOpen ? <Pressable testID={`${testID}-open`} onPress={onOpen} style={[StyleSheet.absoluteFill, { bottom: 110 }]} accessibilityLabel="Ouvrir la carte" /> : null}
      <View style={styles.hero}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { position: "absolute", left: 16, right: 16, bottom: 6 },
});
