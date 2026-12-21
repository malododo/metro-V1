// V14 (point 6, maquette « Réglages de la carte, plus légers », gardée le 13/12) : l'aperçu de la carte en haut de
// Réglages › Carte et de ses pages (Ce qu'on voit, Bouger la carte). C'est la vraie carte, avec le fond, les lignes, le
// détail, les rues et le mode sombre choisis, autour de chez toi. Comme le raccourci Carte (MapSnapshot), on la montre en
// photo : la vraie carte dessine sur sa propre surface, qui ne suivrait pas la page quand elle défile. À chaque réglage
// changé, une nouvelle carte se dessine sous la photo d'avant, puis sa photo la remplace en fondu (≈ 1,5 s).
// Sans moteur natif (navigateur, ancien APK) : la petite carte en images (MiniMap).
import { Image } from "expo-image";
import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, useColorScheme, View } from "react-native";

import { homeAddress, useDevice } from "@/src/api";
import { MiniMap } from "@/src/components/MiniMap";
import { VectorMap } from "@/src/components/VectorMap";
import { getLang } from "@/src/i18n";
import type { VectorMapHandle } from "@/src/map/bridge";
import { useMapLook } from "@/src/map/LayersSheet";
import { useMapPrefs } from "@/src/map/mapPrefs";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { radii } from "@/src/theme";

const PARIS = { lat: 48.8606, lon: 2.3477 }; // Châtelet, si l'on n'a pas encore d'adresse
const ZOOM = 14.2;

// V14 (MAP-08, vidéo du 20/12 à 11 h 53 : la petite carte disparaît puis revient en fondu à chaque toucher d'une ligne de
// la page) : un toucher redessine la page ; la photo recevait alors une nouvelle source (un nouvel objet) sans cache, que
// l'image rechargeait, fondu compris. Maintenant l'aperçu ne se redessine que si ses propres réglages changent (memo), la
// source de la photo est la même tant que la photo est la même, et elle reste en mémoire.
export const MapPreview = memo(function MapPreview({ height = 180, children }: { height?: number; children?: React.ReactNode }) {
  const [look] = useMapLook();
  const [prefs] = useMapPrefs();
  const scheme = useColorScheme();
  const dev = useDevice().data;
  const home = homeAddress(dev ?? null);
  const at = home ? { lat: home.lat, lon: home.lon } : PARIS;
  const dark = prefs.dark === "on" || (prefs.dark === "auto" && scheme === "dark");
  // ce qui change le dessin : le fond, les lignes, le détail, les rues, la 3D, les rames, le mode sombre, le lieu
  const key = JSON.stringify([look.type, look.show, look.detail, look.streets, look.b3d, look.rames == null || look.rames.length > 0, dark, at.lat.toFixed(4), at.lon.toFixed(4)]);
  const [width, setWidth] = useState(0);
  const [photo, setPhoto] = useState<{ key: string; uri: string } | null>(null);
  const map = useRef<VectorMapHandle>(null);
  const t = useRef<any>(null);
  const cur = useRef(key);
  cur.current = key;
  const src = useMemo(() => (photo ? { uri: photo.uri } : null), [photo?.uri]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(t.current), []);
  const onReady = () => {
    const k = key;
    clearTimeout(t.current);
    t.current = setTimeout(async () => {
      const raw = await Promise.resolve(map.current?.snap?.()).catch(() => null);
      if (!raw || cur.current !== k) return;
      setPhoto({ key: k, uri: `${raw.startsWith("file:") ? raw : `file://${raw}`}?v=${Date.now()}` });
    }, 1400);
  };
  if (Platform.OS === "web" || !nativeMapAvailable) {
    return (
      <View style={[styles.box, { height }]} testID="map-preview">
        <MiniMap at={at} zoom={14} height={height} radius={0} labels halo={false} network />
        {children}
      </View>
    );
  }
  const making = photo?.key !== key;
  return (
    <View style={[styles.box, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} testID="map-preview">
      {making && width ? (
        <View style={{ position: "absolute", left: 0, top: 0, width, height }}>
          <VectorMap
            key={key}
            ref={map}
            initial={at}
            initialZoom={ZOOM}
            dark={dark}
            lang={getLang()}
            look={look}
            stops={[]}
            selected={null}
            me={null}
            pin={null}
            onReady={onReady}
          />
        </View>
      ) : null}
      {src ? <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" transition={250} recyclingKey={src.uri} /> : null}
      {/* rien ne se touche : c'est un aperçu */}
      <View style={StyleSheet.absoluteFill} pointerEvents="box-only" />
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  box: { width: "100%", borderRadius: radii.tile, overflow: "hidden", marginBottom: 6 },
});
