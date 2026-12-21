// V12.1 (point 12, maquette « Après : un lieu ») : le haut de la page d'un lieu. La VRAIE carte de l'appli (le même
// moteur et le même style que la grande carte : lignes, stations, noms des quartiers), d'un bord à l'autre et jusque
// sous la barre du haut, avec le cercle de marche autour du lieu. Elle se fond dans la page en bas (dégradé), et le lieu
// (son icône, son nom, son adresse) est posé sur ce fondu. La carte ne bouge pas sous le doigt (la page défile) ; la
// toucher ouvre la grande carte autour du lieu. Sans moteur natif (vieil APK) : la carte en images, même mise en page.
import { DUR, EASE } from "@/src/motion";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";

import { reduceMotionNow } from "@/src/a11y";
import { LinearGradient } from "expo-linear-gradient";

import { MiniMap } from "@/src/components/MiniMap";
import { VectorMap } from "@/src/components/VectorMap";
import { getLang } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { useTheme, ink } from "@/src/theme";

export const PLACE_MAP_H = 380;
const ZOOM = 16.4;
const WALK_M = 150; // le cercle de marche : environ 2 minutes à pied autour du lieu (la taille de la maquette)

// mètres par point à l'écran, pour le moteur (tuiles de 512 points ; la caméra est à ZOOM - 1, comme la grande carte)
const mPerPt = (lat: number) => (40075016 * Math.cos((lat * Math.PI) / 180)) / (512 * Math.pow(2, ZOOM - 1));

export function PlaceMapHeader({ at, page, onOpen, children, testID = "place-map" }: { at: { lat: number; lon: number }; page: string; onOpen?: () => void; children?: React.ReactNode; testID?: string }) {
  const { scheme, colors } = useTheme();
  const [look] = useMapLook();
  const [fail, setFail] = useState(false);
  const [w, setW] = useState(0);
  // V12.5.9 (Malo : « quand on ouvre un lieu, la carte apparaît bizarrement ») : la carte n'est lancée qu'une fois la
  // page arrivée (0,35 s : elle ne glisse plus avec la page) ; jusque-là et pendant qu'elle dessine ses tuiles, un fond
  // uni couleur de carte est posé dessus, puis il s'efface en douceur (la carte elle-même n'est jamais fondue : la
  // transparence animée de la vue du moteur scintille)
  const [mounted, setMounted] = useState(reduceMotionNow());
  const veil = useRef(new Animated.Value(1)).current;
  const lifted = useRef(false);
  const lift = () => {
    if (lifted.current) return;
    lifted.current = true;
    Animated.timing(veil, { toValue: 0, delay: 120, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start();
  };
  useEffect(() => {
    const a = setTimeout(() => setMounted(true), 350);
    const b = setTimeout(lift, 2200); // au plus tard
    return () => (clearTimeout(a), clearTimeout(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const r = WALK_M / mPerPt(at.lat);
  const cy = PLACE_MAP_H * 0.42;
  return (
    <View style={{ height: PLACE_MAP_H }} onLayout={(e) => setW(e.nativeEvent.layout.width)} testID={testID}>
      {/* la carte ne prend pas le doigt : la page défile par-dessus */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -PLACE_MAP_H * 0.16 }]}>
        {fail ? (
          <MiniMap at={at} zoom={16} height={PLACE_MAP_H * 1.16} radius={0} labels halo={false} network />
        ) : !mounted ? null : (
          <VectorMap
            onReady={lift}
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
      {fail ? null : <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: -PLACE_MAP_H * 0.16, backgroundColor: scheme === "dark" ? ink.night : "#EFEDE8", opacity: veil }]} />}
      {/* le cercle de marche, centré sur le lieu */}
      <View pointerEvents="none" style={{ position: "absolute", left: (w || 0) / 2 - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: colors.brandPrimary + "1F", borderWidth: 1.5, borderColor: colors.brandPrimary + "BF", opacity: w ? 1 : 0 }} />
      {/* en haut, un voile pour lire la barre ; en bas, la carte se fond dans la page */}
      <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.38)", "rgba(0,0,0,0)"]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: 120 }} />
      <LinearGradient pointerEvents="none" colors={[page + "00", page + "D1", page]} locations={[0, 0.55, 1]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 170 }} />
      {onOpen ? <Pressable testID={`${testID}-open`} onPress={onOpen} style={[StyleSheet.absoluteFill, { bottom: 110 }]} accessibilityLabel="Ouvrir la carte" /> : null}
      <View style={styles.hero}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { position: "absolute", left: 16, right: 16, bottom: 6 },
});
