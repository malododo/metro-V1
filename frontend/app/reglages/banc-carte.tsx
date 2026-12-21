// V13 (fluidité de la carte) : Labo › « Mesurer la fluidité de la carte ». La carte se déplace et zoome toute seule sur le
// même parcours dans Paris, une fois par réglage (normale, fond allégé, sans fond, sans nos couches, autre affichage) ;
// chaque fois on compte les images que la carte dessine elle-même (src/map/perf.ts). Les résultats s'affichent ici et
// partent au serveur (POST /api/perf) : on compare avant et après chaque mise à jour, sur le vrai téléphone.
import Constants from "expo-constants";
import { router } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { mapDiag, mapFrames } from "@/modules/app-icon";
import { BACKEND, ensureDeviceId } from "@/src/api";
import { Text } from "@/src/components/TText";
import { getLang, t } from "@/src/i18n";
import { internalOnly } from "@/src/internal";
import type { MapBench, VectorMapHandle } from "@/src/map/bridge";
import { useMapLook } from "@/src/map/LayersSheet";
import { NativeMap } from "@/src/map/NativeMap";
import { startMapMeasure, stopMapMeasure } from "@/src/map/perf";
import { fonts, useTheme } from "@/src/theme";

type Step = { key: string; label: string; bench: MapBench };
const STEPS: Step[] = [
  { key: "normale", label: "Carte normale", bench: {} },
  { key: "allegee", label: "Fond allégé", bench: { lite: true } },
  { key: "optigo", label: "Fond OptiGo", bench: { ourBase: true } },
  { key: "sans-fond", label: "Sans fond de carte", bench: { noBase: true } },
  { key: "sans-lignes", label: "Sans nos lignes ni stations", bench: { noApp: true } },
  // l'autre affichage (TextureView) : seulement avec l'ancien moteur OpenGL (l'APK V13 dessine en Vulkan)
  ...(Platform.OS === "android" && !mapFrames() ? [{ key: "texture", label: "Autre affichage", bench: { texture: true } }] : []),
];
// le parcours : des déplacements et des zooms dans Paris, comme un doigt qui lance et zoome (zoom du moteur de carte)
const ROUTE = [
  { lat: 48.8586, lon: 2.347, zoom: 12.6 },
  { lat: 48.8421, lon: 2.3219, zoom: 13.4 },
  { lat: 48.8532, lon: 2.3691, zoom: 12.2 },
  { lat: 48.8809, lon: 2.3553, zoom: 13.8 },
  { lat: 48.8586, lon: 2.347, zoom: 11.6 },
  { lat: 48.8763, lon: 2.3254, zoom: 13.2 },
  { lat: 48.8483, lon: 2.3959, zoom: 12.8 },
  { lat: 48.8586, lon: 2.347, zoom: 13.0 },
];
const MOVE_MS = 900;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Result = { key: string; label: string; fps: number; med: number; p95: number; worst: number; slow: number; frames: number; js: number; hz: number; src: string };

export default internalOnly(BancCarte);

function BancCarte() {
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const [look] = useMapLook();
  const map = useRef<VectorMapHandle>(null);
  const [bench, setBench] = useState<MapBench>({});
  const [phase, setPhase] = useState<string>(t("Préparation de la carte…"));
  const [results, setResults] = useState<Result[]>([]);
  const [sent, setSent] = useState<boolean | null>(null);
  const alive = useRef(true);

  // la carte avance image par image, comme sous un doigt : à chaque image de l'appli, la caméra est posée un peu plus
  // loin sur le parcours (une courbe douce entre deux points). Avant : un déplacement animé par point, que le moteur
  // pouvait sauter d'un coup (et alors presque aucune image à compter)
  const ride = () =>
    new Promise<void>((done) => {
      const t0 = Date.now();
      const total = (ROUTE.length - 1) * MOVE_MS;
      const step = () => {
        if (!alive.current) return done();
        const t = Math.min(total, Date.now() - t0);
        const i = Math.min(ROUTE.length - 2, Math.floor(t / MOVE_MS));
        const k0 = (t - i * MOVE_MS) / MOVE_MS;
        const k = k0 * k0 * (3 - 2 * k0);
        const a = ROUTE[i];
        const b = ROUTE[i + 1];
        map.current?.easeTo?.({ lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k, zoom: a.zoom + (b.zoom - a.zoom) * k, ms: 0 });
        if (t >= total) return done();
        requestAnimationFrame(step);
      };
      map.current?.easeTo?.({ ...ROUTE[0], ms: 0 });
      requestAnimationFrame(step);
    });

  useEffect(() => {
    alive.current = true;
    (async () => {
      await wait(2500); // le style et les premières tuiles
      setPhase(t("Chargement du parcours…"));
      await ride(); // un tour à blanc : les tuiles du parcours sont dans le cache pour toutes les mesures
      const out: Result[] = [];
      for (const st of STEPS) {
        if (!alive.current) return;
        setBench(st.bench);
        setPhase(`${t(st.label)}…`);
        await wait(st.bench.texture ? 3500 : 1500); // la carte recréée (autre affichage) ou le style changé
        await ride(); // encore un tour pour ce réglage (ses tuiles et ses symboles)
        // les images de l'appli pendant la mesure (si elles chutent aussi, ce n'est pas que la carte)
        let js = 0;
        let raf = 0;
        const tick = () => {
          js++;
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        startMapMeasure();
        const t0 = Date.now();
        await ride();
        const ms = Date.now() - t0;
        const r = stopMapMeasure(ms);
        cancelAnimationFrame(raf);
        out.push({ key: st.key, label: st.label, ...r, js: Math.round((js * 1000) / ms) });
        setResults([...out]);
      }
      setBench({});
      setPhase(t("Terminé"));
      const c: any = Platform.constants || {};
      try {
        const res = await fetch(`${BACKEND}/api/perf`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            device: await ensureDeviceId(),
            model: [c.Brand, c.Model].filter(Boolean).join(" ") || Platform.OS,
            os: `${Platform.OS} ${c.Release ?? Platform.Version ?? ""}`.trim(),
            version: Constants.expoConfig?.version ?? "",
            diag: (mapDiag() ?? "pas de rapport natif").slice(0, 1500),
            results: out,
          }),
        });
        setSent(res.ok);
      } catch {
        setSent(false);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const done = phase === t("Terminé");
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }} testID="banc-carte">
      <View style={{ flex: 1 }} pointerEvents="none">
        <NativeMap
          ref={map}
          initial={{ lat: 48.8586, lon: 2.347 }}
          initialZoom={13.6}
          dark={scheme === "dark"}
          lang={getLang()}
          look={look}
          stops={[]}
          selected={null}
          me={null}
          pin={null}
          bench={bench}
        />
      </View>
      <View style={[s.card, { top: insets.top + 8, backgroundColor: "rgba(0,0,0,0.78)" }]}>
        <Text style={s.title}>{done ? t("Fluidité de la carte") : phase}</Text>
        <ScrollView style={{ maxHeight: 320 }}>
          {results.map((r) => (
            <View key={r.key} style={s.row}>
              <Text style={s.label} numberOfLines={1}>{t(r.label)}</Text>
              <Text style={[s.num, { color: r.fps >= 55 ? "#34C759" : r.fps >= 35 ? "#FFCC00" : "#FF453A" }]}>{`${r.fps} i/s`}</Text>
              <Text style={s.small}>{`${r.med}/${r.p95} ms`}</Text>
            </View>
          ))}
        </ScrollView>
        {done && mapDiag() ? <Text style={[s.note, { fontSize: 11 }]} numberOfLines={6}>{mapDiag()}</Text> : null}
        {done ? (
          <Text style={s.note}>
            {sent ? t("Résultats envoyés. Merci !") : sent === false ? t("Résultats non envoyés (pas de réseau ?)") : ""}
          </Text>
        ) : (
          <Text style={s.note}>{t("Ne touchez pas l’écran : la carte bouge toute seule, environ une minute.")}</Text>
        )}
        {done ? (
          <Pressable testID="banc-close" onPress={() => router.back()} style={s.btn} hitSlop={8}>
            <Text style={s.btnText}>{t("Fermer")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { position: "absolute", left: 12, right: 12, borderRadius: 18, padding: 14 },
  title: { fontFamily: fonts.semibold, fontSize: 16, color: "#FFFFFF", marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  label: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: "#FFFFFF" },
  num: { fontFamily: fonts.semibold, fontSize: 15, fontVariant: ["tabular-nums"] },
  small: { width: 92, textAlign: "right", fontFamily: fonts.regular, fontSize: 12, color: "#C7C7CC", fontVariant: ["tabular-nums"] },
  note: { fontFamily: fonts.regular, fontSize: 13, color: "#C7C7CC", marginTop: 6 },
  btn: { marginTop: 10, height: 44, borderRadius: 22, backgroundColor: "#0A84FF", alignItems: "center", justifyContent: "center" },
  btnText: { fontFamily: fonts.semibold, fontSize: 16, color: "#FFFFFF" },
});
