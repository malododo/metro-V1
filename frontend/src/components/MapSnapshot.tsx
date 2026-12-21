// V12 (point 1, maquette « Le raccourci Carte : la même carte que la grande ») : la carte du raccourci est une photo
// prise par le vrai moteur de carte, avec le vrai style (le fond, les lignes, les stations de la grande carte, au même
// endroit). La photo est faite une fois, gardée sur le téléphone, et refaite seulement si le lieu, le thème (clair,
// sombre) ou la taille du raccourci changent : l'accueil reste instantané. Le point bleu du lieu au centre (choisi le 6 décembre).
// Pendant la toute première fois (le temps que la carte se dessine), c'est la vraie carte elle-même qu'on voit.
// Sans moteur natif (navigateur, ancien APK) : la petite carte en images d'avant (MiniMap).
import { Image } from "expo-image";
import React, { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";

import { MiniMap } from "@/src/components/MiniMap";
import { getLang } from "@/src/i18n";
import type { VectorMapHandle } from "@/src/map/bridge";
import { useMapLook } from "@/src/map/LayersSheet";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { VectorMap } from "@/src/components/VectorMap";
import { useTheme, radii, ink } from "@/src/theme";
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

// V12.5.9 (bug signalé le 8/12 : « il réaffiche de temps en temps cette carte » et « la transition grésille quand on
// change la taille ») : pendant que le raccourci change de taille, sa largeur change à chaque image ; chaque largeur
// relançait une carte et une photo (le grésillement), et une photo ratée en pleine animation faisait passer pour de bon
// à la petite carte grise d'avant. Maintenant : la largeur n'est prise qu'une fois stable ; la dernière photo reste
// affichée (étirée) pendant qu'on refait la nouvelle, cachée dessous ; une photo par taille et par thème est gardée
// (changer de taille et revenir est instantané) ; une photo ratée est retentée, et la petite carte grise ne sert plus
// que s'il n'y a jamais eu de photo.
type Snaps = Record<string, string>;
const MAX_SNAPS = 6;
async function readSnaps(): Promise<Snaps> {
  try {
    const raw = await storage.getItem(KEY, "");
    const d = raw ? JSON.parse(String(raw)) : null;
    if (!d) return {};
    if (d.id && d.uri) return { [d.id]: d.uri }; // l'ancien format : une seule photo
    return typeof d === "object" ? (d as Snaps) : {};
  } catch {
    return {};
  }
}
const lastShown: Record<string, string> = {}; // la dernière photo montrée de chaque lieu (et thème), quelle que soit sa taille

// V13 (10/12, point 30 du plan : « le même grésillement sur la carte ») : en changeant la taille du raccourci, la largeur
// changeait, donc la photo aussi : une vraie carte (qui dessine sur sa propre surface, sans suivre l'animation) était
// montée sous la photo, puis une nouvelle photo apparaissait en fondu — d'où le grésillement. Maintenant une seule photo,
// à la largeur de l'écran : le raccourci, de n'importe quelle largeur, en montre le milieu (même hauteur, même zoom, le
// lieu au centre). Changer de taille ne fait plus que recadrer la même image : rien à recharger.
export function MapSnapshot({ at, height }: { at: { lat: number; lon: number }; height: number }) {
  const { scheme, colors } = useTheme();
  const [look] = useMapLook();
  const { width: screenW } = useWindowDimensions();
  const [snapW] = useState(() => Math.round(screenW)); // la largeur de la photo, fixée une fois
  const w = snapW;
  const [uri, setUri] = useState<string | null>(null); // la photo de cette taille
  const loc = `${at.lat.toFixed(4)},${at.lon.toFixed(4)}:${scheme}:${look.type}`;
  const [shown, setShown] = useState<string | null>(lastShown[loc] ?? null); // ce qu'on voit pendant qu'on la fait
  const [checked, setChecked] = useState(false);
  const [noSnap, setNoSnap] = useState(false);
  const map = useRef<VectorMapHandle>(null);
  const wait = useRef<any>(null);
  const snapT = useRef<any>(null);
  const ready = useRef(false); // la carte vivante (cachée) a fini de se charger
  const tries = useRef(0);
  const id = `${at.lat.toFixed(4)},${at.lon.toFixed(4)}:${scheme}:${look.type}:${Math.round(w)}x${Math.round(height)}`;
  const cur = useRef({ id, w, height, loc, scheme });
  cur.current = { id, w, height, loc, scheme };

  // la photo : prise sur la carte vivante (cachée sous la dernière photo), toujours pour la taille du moment
  const doSnap = async () => {
    const c = cur.current;
    const raw = await Promise.resolve(map.current?.snap?.()).catch(() => null);
    if (cur.current.id !== c.id) return schedule(1200); // la taille a encore changé : une nouvelle photo, plus tard
    if (!raw) {
      // une photo ratée est retentée ; la petite carte grise seulement s'il n'y a aucune photo du tout
      if (tries.current++ < 2) return schedule(1800);
      if (!lastShown[c.loc]) setNoSnap(true);
      return;
    }
    const kept = keep(raw, `qh-raccourci-carte-${c.scheme}-${Math.round(c.w)}x${Math.round(c.height)}.png`);
    if (!kept) return;
    const all = await readSnaps();
    const next: Snaps = { ...all, [c.id]: kept };
    const ids = Object.keys(next);
    for (const k of ids.slice(0, Math.max(0, ids.length - MAX_SNAPS))) delete next[k];
    storage.setItem(KEY, JSON.stringify(next));
    const v = `${kept}?v=${Date.now()}`;
    lastShown[c.loc] = v;
    setUri(v);
    setShown(v);
  };
  const schedule = (delay: number) => {
    clearTimeout(snapT.current);
    snapT.current = setTimeout(() => void doSnap(), delay);
  };

  // la photo déjà faite pour ce lieu, ce thème et cette taille ? (V12.5.9 : la carte vivante n'est jamais démontée puis
  // remontée d'une taille à l'autre — c'était le plantage en changeant la taille : elle reste, et reprend sa photo)
  useEffect(() => {
    if (!w) return;
    let live = true;
    setNoSnap(false);
    tries.current = 0;
    readSnaps().then((all) => {
      if (!live) return;
      const got = all[id] && exists(all[id]) ? all[id] : null;
      setUri(got);
      if (got) {
        lastShown[loc] = got;
        setShown(got);
        clearTimeout(snapT.current);
      } else {
        // une photo de ce lieu à une autre taille (gardée d'avant) : montrée, étirée, le temps de faire la bonne
        const other = Object.entries(all).find(([k, u]) => k.startsWith(`${loc}:`) && exists(u));
        setShown(lastShown[loc] ?? other?.[1] ?? null);
        if (ready.current) schedule(1200);
      }
      setChecked(true);
    });
    return () => {
      live = false;
    };
  }, [id, w]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => (clearTimeout(wait.current), clearTimeout(snapT.current)), []);

  // la carte est prête : on lui laisse le temps de dessiner ses tuiles et ses lignes, puis on la prend en photo
  const onReady = () => {
    ready.current = true;
    schedule(2600);
  };

  if (Platform.OS === "web" || !nativeMapAvailable || (noSnap && !shown)) {
    return <MiniMap at={at} zoom={ZOOM} height={height} radius={0} labels halo={false} network />;
  }
  const making = !uri && checked && !!w && !noSnap;
  // la carte vivante démontée : il faudra attendre qu'elle soit de nouveau prête
  if (!making) ready.current = false;
  return (
    <View style={{ height, width: "100%", overflow: "hidden", alignItems: "center" }}>
      {/* la photo se fait dessous, à la largeur de l'écran, la carte vivante cachée par la dernière photo (si on en a une) */}
      {making ? (
        <View style={{ position: "absolute", top: 0, width: snapW, height }}>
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
        </View>
      ) : null}
      {uri || shown ? <Image source={{ uri: (uri ?? shown) as string }} style={{ position: "absolute", top: 0, width: snapW, height }} contentFit="cover" cachePolicy="none" transition={0} /> : null}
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
  halo: { position: "absolute", width: 40, height: 40, borderRadius: radii.round },
  dot: { width: 18, height: 18, borderRadius: radii.round, borderWidth: 3, borderColor: ink.white, shadowColor: ink.black, shadowOpacity: 0.25, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 3 },
});
