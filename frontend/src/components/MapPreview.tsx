// V14 (point 6, maquette « Réglages de la carte, plus légers », gardée le 13/12) : l'aperçu de la carte en haut de
// Réglages › Carte et de ses pages (Ce qu'on voit, Bouger la carte). C'est la vraie carte, avec le fond, les lignes, le
// détail, les rues et le mode sombre choisis, autour de chez toi. Comme le raccourci Carte (MapSnapshot), on la montre en
// photo : la vraie carte dessine sur sa propre surface, qui ne suivrait pas la page quand elle défile. À chaque réglage
// changé, une nouvelle carte se dessine sous la photo d'avant, puis sa photo la remplace en fondu (≈ 1,5 s).
// Sans moteur natif (navigateur, ancien APK) : la petite carte en images (MiniMap).
import { Image } from "expo-image";
import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, useColorScheme, View } from "react-native";

import { homeAddress, useDevice } from "@/src/api";
import { MiniMap } from "@/src/components/MiniMap";
import { VectorMap } from "@/src/components/VectorMap";
import { getLang } from "@/src/i18n";
import type { VectorMapHandle } from "@/src/map/bridge";
import { useMapLook } from "@/src/map/LayersSheet";
import { useMapPrefs } from "@/src/map/mapPrefs";
import { ATTRIBUTION } from "@/src/map/style";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { radii } from "@/src/theme";

const PARIS = { lat: 48.8606, lon: 2.3477 }; // Châtelet, si l'on n'a pas encore d'adresse
const ZOOM = 14.2;
const ATTR = 10; // la même petite taille que sur la grande carte
// V14 (vidéo du 23/12) : les photos déjà faites, gardées tant que l'appli est ouverte : revenir sur la page la montre tout de suite
const SHOTS = new Map<string, string>();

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
  const key = JSON.stringify([look.type, look.show, look.detail, look.streets, look.b3d, look.rames == null || look.rames.length > 0, dark, at.lat.toFixed(4), at.lon.toFixed(4), height, getLang()]);
  const [width, setWidth] = useState(0);
  const [photo, setPhoto] = useState<{ key: string; uri: string } | null>(() => (SHOTS.has(key) ? { key, uri: SHOTS.get(key)! } : null));
  // la photo vraiment à l'écran : la carte vivante reste dessous jusque-là (retirée avant, elle laissait un trou gris)
  const [seen, setSeen] = useState<string | null>(() => (SHOTS.has(key) ? key : null));
  const seenT = useRef<any>(null);
  const map = useRef<VectorMapHandle>(null);
  const t = useRef<any>(null);
  const cur = useRef(key);
  cur.current = key;
  const src = useMemo(() => (photo ? { uri: photo.uri } : null), [photo?.uri]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => (clearTimeout(t.current), clearTimeout(seenT.current)), []);
  // un réglage remis comme avant : sa photo est déjà faite
  useEffect(() => {
    const uri = SHOTS.get(key);
    if (uri) setPhoto((p) => (p?.key === key ? p : { key, uri }));
  }, [key]);
  const shown = () => {
    const k = photo?.key;
    clearTimeout(seenT.current);
    if (k) seenT.current = setTimeout(() => setSeen(k), 320); // le temps du fondu
  };
  const lost = () => {
    if (photo) SHOTS.delete(photo.key); // le téléphone a fait le ménage : on la refait
    setPhoto(null);
    setSeen(null);
  };
  const onReady = () => {
    const k = key;
    clearTimeout(t.current);
    t.current = setTimeout(async () => {
      const raw = await Promise.resolve(map.current?.snap?.()).catch(() => null);
      if (!raw || cur.current !== k) return;
      const uri = `${raw.startsWith("file:") ? raw : `file://${raw}`}?v=${Date.now()}`;
      if (SHOTS.size > 8) SHOTS.delete(SHOTS.keys().next().value as string);
      SHOTS.set(k, uri);
      setPhoto({ key: k, uri });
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
  const making = seen !== key;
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
      {src ? <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory" transition={250} recyclingKey={src.uri} onDisplay={shown} onError={lost} /> : null}
      {/* les auteurs de la carte restent écrits sur la photo aussi */}
      {src ? <Text allowFontScaling={false} numberOfLines={1} style={[styles.attr, { color: dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.5)" }]}>{look.type === "satellite" ? ATTRIBUTION.satellite : ATTRIBUTION.vector}</Text> : null}
      {/* rien ne se touche : c'est un aperçu */}
      <View style={StyleSheet.absoluteFill} pointerEvents="box-only" />
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  box: { width: "100%", borderRadius: radii.tile, overflow: "hidden", marginBottom: 6 },
  attr: { position: "absolute", left: 8, bottom: 4, fontSize: ATTR, lineHeight: 14 },
});
