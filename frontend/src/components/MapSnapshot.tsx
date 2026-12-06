// V12 (point 1, maquette « Le raccourci Carte : la même carte que la grande ») : la carte du raccourci est une photo
// prise par le vrai moteur de carte, avec le vrai style (le fond, les lignes, les stations de la grande carte, au même
// endroit). La photo est faite une fois, gardée sur le téléphone, et refaite seulement si le lieu, le thème (clair,
// sombre) ou la taille du raccourci changent : l'accueil reste instantané. Le point bleu du lieu au centre (choisi le 6 décembre).
// Pendant la toute première fois (le temps que la carte se dessine), c'est la vraie carte elle-même qu'on voit.
// Sans moteur natif (navigateur, ancien APK) : la petite carte en images d'avant (MiniMap).
import { Image } from "expo-image";
import React, { useEffect, useRef, useState } from "react";
import { LayoutChangeEvent, Platform, StyleSheet, View } from "react-native";

import { MiniMap } from "@/src/components/MiniMap";
import { getLang } from "@/src/i18n";
import type { VectorMapHandle } from "@/src/map/bridge";
import { useMapLook } from "@/src/map/LayersSheet";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { VectorMap } from "@/src/components/VectorMap";
import { useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

let FS: any = null;
try {
  FS = require("expo-file-system");
} catch {
  FS = null;
}

const ZOOM = 15;
const KEY = "map_snap_v1";

// le fichier gardé (dans les documents de l'appli : il ne part pas quand le téléphone fait le ménage du cache)
function keep(src: string, name: string): string | null {
  try {
    if (!FS?.File || !FS?.Paths) return src;
    const from = new FS.File(src.startsWith("file:") ? src : `file://${src}`);
    const to = new FS.File(FS.Paths.document, name);
    if (to.exists) to.delete();
    from.copy(to);
    return to.uri;
  } catch {
    return src.startsWith("file:") ? src : `file://${src}`;
  }
}
function exists(uri: string) {
  try {
    if (!FS?.File) return true;
    return new FS.File(uri).exists;
  } catch {
    return false;
  }
}

export function MapSnapshot({ at, height }: { at: { lat: number; lon: number }; height: number }) {
  const { scheme, colors } = useTheme();
  const [look] = useMapLook();
  const [w, setW] = useState(0);
  const [uri, setUri] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [noSnap, setNoSnap] = useState(false);
  const map = useRef<VectorMapHandle>(null);
  const id = `${at.lat.toFixed(4)},${at.lon.toFixed(4)}:${scheme}:${look.type}:${Math.round(w)}x${Math.round(height)}`;

  // la photo déjà faite pour ce lieu, ce thème et cette taille ?
  useEffect(() => {
    if (!w) return;
    let live = true;
    setChecked(false);
    storage.getItem(KEY, "").then((raw) => {
      if (!live) return;
      try {
        const d = raw ? JSON.parse(String(raw)) : null;
        setUri(d && d.id === id && d.uri && exists(d.uri) ? d.uri : null);
      } catch {
        setUri(null);
      }
      setChecked(true);
    });
    return () => {
      live = false;
    };
  }, [id, w]);

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);

  // la carte est prête : on lui laisse le temps de dessiner ses tuiles et ses lignes, puis on la prend en photo
  const onReady = () => {
    setTimeout(async () => {
      const raw = await map.current?.snap?.();
      // V13 : le moteur ne sait pas faire de photo : la petite carte en images, et non une vraie carte gardée en vie sur
      // l'accueil (elle dessinait encore sous la grande carte et lui prenait de la place)
      if (!raw) return setNoSnap(true);
      const kept = keep(raw, `qh-raccourci-carte-${scheme}.png`);
      if (!kept) return;
      storage.setItem(KEY, JSON.stringify({ id, uri: kept }));
      setUri(`${kept}?v=${Date.now()}`);
    }, 2600);
  };

  if (Platform.OS === "web" || !nativeMapAvailable || noSnap) {
    return <MiniMap at={at} zoom={ZOOM} height={height} radius={0} labels halo={false} network />;
  }
  return (
    <View style={{ height, width: "100%" }} onLayout={onLayout}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="none" />
      ) : checked && w ? (
        <VectorMap
          ref={map}
          testID="shortcut-map"
          initial={at}
          initialZoom={ZOOM}
          dark={scheme === "dark"}
          lang={getLang()}
          look={look}
          stops={[]}
          selected={null}
          me={null}
          pin={null}
          onReady={onReady}
        />
      ) : null}
      {/* le point du lieu, en bleu (à la couleur de l'appli) avec son halo, comme la maquette */}
      <View pointerEvents="none" style={styles.dotWrap}>
        <View style={[styles.halo, { backgroundColor: colors.brandPrimary + "33" }]} />
        <View style={[styles.dot, { backgroundColor: colors.brandPrimary }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dotWrap: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 40, height: 40, borderRadius: 20 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 3 },
});
