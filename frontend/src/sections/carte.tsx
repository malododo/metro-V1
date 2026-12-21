// Réglages du téléphone › Carte (10.0) : « Précharger ma région ». Les fonds de carte de la région (zoom 6 à 13, et le
// zoom 14 autour de chez soi, qui sert aussi pour tous les zooms plus proches), le réseau entier (lignes et stations) et les
// polices sont rangés sur ce téléphone : la carte les lit d'abord (src/map/mapHtml.ts), zoom et dézoom sans attendre le
// serveur, même sans réseau. Le travail est fait par une petite page invisible (src/map/preload.ts) ouverte ici, à la même
// adresse que la carte, donc avec la même réserve. Au plus 150 Mo ; « Seulement en Wi-Fi » ; mise à jour quand on ouvre
// cette page si la dernière date de plus d'une semaine.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { WebView } from "react-native-webview";

import { BACKEND, homeAddress, useDevice } from "@/src/api";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { locale, t } from "@/src/i18n";
import { PRELOAD_BASE, preloadHtml } from "@/src/map/preload";
import { nativeMapAvailable } from "@/src/map/NativeMap";
import { nativePreload, OfflineZone } from "@/src/map/nativePreload";
import { fonts, useTheme, fs, radii } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

const KEY = "map_offline";
type Saved = { on: boolean; wifi: boolean; zone?: OfflineZone; at?: number; bytes?: number; items?: number };
const WEEK = 7 * 86400000;
const mb = (b?: number) => `${Math.max(0, Math.round((b ?? 0) / 1048576))} Mo`;

export default function MapSettings() {
  const { colors } = useTheme();
  const dev = useDevice().data;
  const home = homeAddress(dev ?? null);
  const [s, setS] = useState<Saved>({ on: false, wifi: true });
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const web = useRef<React.ComponentRef<typeof WebView> | null>(null);
  const save = (n: Saved) => (setS(n), storage.setItem(KEY, JSON.stringify(n)));
  useEffect(() => {
    storage.getItem(KEY, "").then((raw) => {
      try {
        if (raw) setS({ ...s, ...JSON.parse(raw) });
      } catch (err) { noteQuiet("carte:useEffect", err); }
      setLoaded(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const html = useMemo(
    () => (home ? preloadHtml({ api: `${BACKEND}/api`, lat: home.lat, lon: home.lon, wifiOnly: s.wifi }) : null),
    // la page n'est refaite que si le lieu ou « Seulement en Wi-Fi » change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [home?.lat, home?.lon, s.wifi],
  );
  // V11 (Q06) : avec la carte native, le préchargement passe par ses paquets hors ligne (mêmes messages) ; la page web
  // cachée ne sert plus qu'à un téléphone dont l'APK n'a pas le moteur natif
  const useNative = nativeMapAvailable;
  const onMsgRef = useRef<(raw: string) => void>(() => undefined);
  const nat = useMemo(
    () => (useNative && home && loaded ? nativePreload({ api: `${BACKEND}/api`, lat: home.lat, lon: home.lon, wifiOnly: s.wifi, zone: s.zone ?? "region" }, (m) => onMsgRef.current(JSON.stringify(m))) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [useNative, loaded, home?.lat, home?.lon, s.wifi, s.zone],
  );
  const send = (m: object) => (nat ? nat.send(m as any) : web.current?.injectJavaScript(`window.qh(${JSON.stringify(m)});true;`));
  const onMsg = (raw: string) => {
    let m: { type: string; done?: number; total?: number; at?: number; bytes?: number; items?: number; why?: string; capped?: boolean };
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (m.type === "ready") {
      send({ type: "stat" });
      if (s.on && (!s.at || Date.now() - s.at > WEEK)) send({ type: "start" });
    } else if (m.type === "progress") setProg({ done: m.done ?? 0, total: m.total ?? 0 });
    else if (m.type === "stat") save({ ...s, bytes: m.bytes, items: m.items });
    else if (m.type === "done") {
      setProg(null);
      setNote(m.capped ? t("Limite de 150 Mo atteinte : le reste se rangera au fil de vos trajets.") : null);
      save({ ...s, at: m.at });
    } else if (m.type === "wait") setNote(t("En attente du Wi-Fi."));
    else if (m.type === "error") (setProg(null), setNote(t("Le préchargement n’a pas abouti. Réessayez plus tard.")));
  };
  onMsgRef.current = onMsg;
  const pct = prog && prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
  const when = s.at ? new Date(s.at).toLocaleString(locale(), { weekday: "long" }) : null;
  const native = Platform.OS !== "web";

  return (
    <SubPage title="Carte hors ligne" back="Réglages" testID="settings-map">
      {/* V11 (maquettes des réglages) : la carte hors ligne, sous les horaires ; une ligne par réglage, sans explication */}
      <Group title="Carte hors ligne">
        <ToggleRow
          testID="map-offline"
          icon="download"
          tint={TINT.blue}
          label={home ? `${t("Précharger")} ${home.city || home.label}` : "Précharger ma région"}
          value={s.on}
          onChange={(on) => {
            if (!native || !home) return;
            save({ ...s, on });
            setNote(null);
            if (on) send({ type: "start" });
            else send({ type: "stop" });
          }}
        />
        {prog ? <Row testID="map-offline-progress" icon="loader" tint={TINT.teal} label="Téléchargement" value={`${pct} %`} chevron={false} /> : null}
        {/* V13, point 7 : la zone gardée ; en changer refait le téléchargement */}
        <MenuRow<OfflineZone>
          testID="map-offline-zone"
          icon="map"
          tint={TINT.teal}
          label="Zone"
          value={s.zone ?? "region"}
          options={[
            { value: "lieux", label: t("Autour de mes lieux") },
            { value: "ville", label: t("Ma ville") },
            { value: "region", label: t("Toute la région") },
          ]}
          onChange={(zone) => {
            save({ ...s, zone, at: s.on ? undefined : s.at });
            setNote(null);
          }}
        />
        <ToggleRow testID="map-offline-wifi" icon="wifi" tint={TINT.green} label="Seulement en Wi-Fi" value={s.wifi} onChange={(wifi) => save({ ...s, wifi })} />
        {s.on && when && !prog ? <Row testID="map-offline-at" icon="refresh-cw" tint={TINT.gray} label="Mise à jour" value={when} chevron={false} onPress={() => send({ type: "start" })} /> : null}
        <Row testID="map-offline-size" icon="hard-drive" tint={TINT.gray} label="Espace utilisé" value={mb(s.bytes)} chevron={false} />
      </Group>
      {prog ? (
        <View style={{ height: 6, borderRadius: radii.round, backgroundColor: colors.border ?? "#E5E5EA", marginHorizontal: 20, marginTop: 2, marginBottom: 18 }}>
          <View style={{ width: `${pct}%`, height: 6, borderRadius: radii.round, backgroundColor: TINT.blue }} />
        </View>
      ) : null}
      {!native || !home ? <Text style={{ fontFamily: fonts.regular, fontSize: fs.text, color: colors.muted, marginHorizontal: 20, marginBottom: 14 }}>{t(!native ? "Sur le téléphone seulement." : "Choisissez d’abord votre domicile.")}</Text> : null}
      {note ? <Text style={{ fontFamily: fonts.regular, fontSize: fs.text, color: colors.muted, marginHorizontal: 20, marginBottom: 14 }}>{note}</Text> : null}
      {/* V14 (UX-04, maquette 3) : « Supprimer » seulement s'il y a une carte à supprimer */}
      {(s.bytes ?? 0) > 0 || s.at || prog ? (
        <Group>
          <Row
            testID="map-offline-clear"
            label="Supprimer la carte hors ligne"
            danger
            chevron={false}
            onPress={() => (send({ type: "clear" }), save({ ...s, on: false, at: undefined, bytes: 0 }), setProg(null))}
          />
        </Group>
      ) : null}
      {native && loaded && html && !nat ? (
        <View style={{ width: 1, height: 1, opacity: 0, position: "absolute" }} pointerEvents="none">
          <WebView
            ref={web}
            source={{ html, baseUrl: PRELOAD_BASE }}
            originWhitelist={["*"]}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled
            onMessage={(e: { nativeEvent: { data: string } }) => onMsg(e.nativeEvent.data)}
          />
        </View>
      ) : null}
    </SubPage>
  );
}
