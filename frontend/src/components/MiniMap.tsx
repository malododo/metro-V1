// Choisir un lieu en confiance (10.0) : une mini-carte, les arrêts autour triés par temps de marche, et une phrase qui
// confirme (« Depuis 12 rue des Abbesses : Abbesses (12) à 2 min, Pigalle (2, 12) à 6 min »).
// La mini-carte est un morceau de plan fixe (les tuiles grises d'Esri, claires ou sombres, avec les noms des rues),
// l'épingle au centre, le cercle des 5 minutes à pied et les arrêts autour. On touche la carte : l'épingle s'y pose et
// la carte se recentre. Volontairement simple (des images, pas la carte vectorielle de src/map) : on peut en montrer
// une par résultat de recherche sans rien ralentir. Elle se passe de toute clé et de tout module natif.
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useMemo, useState } from "react";
import { GestureResponderEvent, LayoutChangeEvent, Pressable, View } from "react-native";

import { fetchMapStops, Line, MapStop, Pace, walkMinutes } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const TILE = 256;
const PI = Math.PI;
export type LatLon = { lat: number; lon: number };
export type MiniStop = { id: string; lat: number; lon: number; color: string };

// Mercator du web : (lat, lon) → pixels du monde au zoom z, et l'inverse
function world(lat: number, lon: number, z: number) {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * PI)) * n };
}
function unworld(x: number, y: number, z: number): LatLon {
  const n = TILE * 2 ** z;
  return { lon: (x / n) * 360 - 180, lat: (Math.atan(Math.sinh(PI * (1 - (2 * y) / n))) * 180) / PI };
}
const metersPerPx = (lat: number, z: number) => (156543.03392 * Math.cos((lat * PI) / 180)) / 2 ** z;

const tileUrl = (dark: boolean, labels: boolean, z: number, x: number, y: number) => {
  const local = (globalThis as any).__TILEBASE; // aperçus hors ligne (captures)
  if (local) return `${local}/${dark ? "esri_dark" : "esri_light"}${labels ? "_ref" : ""}/${z}/${x}/${y}.png`;
  return `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${dark ? "Dark" : "Light"}_Gray_${labels ? "Reference" : "Base"}/MapServer/tile/${z}/${y}/${x}`;
};

export function MiniMap({
  at,
  zoom = 15,
  height = 190,
  width,
  stops = [],
  onMove,
  labels = true,
  halo = true,
  radius = 22,
  hint,
  testID,
}: {
  at: LatLon;
  zoom?: number;
  height?: number;
  width?: number;
  stops?: MiniStop[];
  onMove?: (p: LatLon) => void;
  labels?: boolean;
  halo?: boolean;
  radius?: number;
  hint?: string;
  testID?: string;
}) {
  const s = useStyles();
  const { scheme, colors } = useTheme();
  const dark = scheme === "dark";
  const [measured, setMeasured] = useState<number | null>(null);
  const w = width ?? measured ?? 358;
  const h = height;
  const c = world(at.lat, at.lon, zoom);
  const left = c.x - w / 2;
  const top = c.y - h / 2;
  const n = 2 ** zoom;
  const tiles: React.ReactNode[] = [];
  for (const layer of labels ? [false, true] : [false])
    for (let ty = Math.max(0, Math.floor(top / TILE)); ty <= Math.min(n - 1, Math.floor((top + h) / TILE)); ty++)
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++)
        tiles.push(
          <Image
            key={`${layer ? "r" : "b"}${tx}/${ty}`}
            source={{ uri: tileUrl(dark, layer, zoom, ((tx % n) + n) % n, ty) }}
            cachePolicy="memory-disk"
            transition={0}
            style={{ position: "absolute", left: Math.floor(tx * TILE - left), top: Math.floor(ty * TILE - top), width: TILE + 1, height: TILE + 1 }}
          />,
        );
  // le cercle des 5 minutes à pied (400 m de chemin, un peu plus court à vol d'oiseau)
  const haloR = Math.min(h * 0.46, 310 / metersPerPx(at.lat, zoom));
  const onLayout = (e: LayoutChangeEvent) => {
    const x = Math.round(e.nativeEvent.layout.width);
    if (!width && x && x !== measured) setMeasured(x);
  };
  const press = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    if (onMove && Number.isFinite(locationX) && Number.isFinite(locationY)) onMove(unworld(left + locationX, top + locationY, zoom));
  };
  return (
    <Pressable onPress={onMove ? press : undefined} disabled={!onMove} onLayout={onLayout} testID={testID} style={[s.map, { height: h, width: width ?? "100%", borderRadius: radius, backgroundColor: dark ? "#1B1C1E" : "#ECEBE7" }]}>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }}>
        {tiles}
        {halo ? <View style={[s.halo, { left: w / 2 - haloR, top: h / 2 - haloR, width: haloR * 2, height: haloR * 2, borderRadius: haloR, backgroundColor: colors.brandPrimary + "14", borderColor: colors.brandPrimary + "55" }]} /> : null}
        {stops.map((st) => {
          const p = world(st.lat, st.lon, zoom);
          const x = p.x - left, y = p.y - top;
          if (x < 4 || y < 4 || x > w - 4 || y > h - 4) return null;
          return <View key={st.id} style={[s.stop, { left: x - 6, top: y - 6, borderColor: st.color === "#FFFFFF" ? colors.onSurface : st.color, backgroundColor: dark ? "#111" : "#FFF" }]} />;
        })}
        <View style={[s.pin, { left: w / 2 - 9, top: h / 2 - 9, backgroundColor: colors.error }]} />
      </View>
      {hint ? (
        <View pointerEvents="none" style={[s.hint, { backgroundColor: dark ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.92)" }]}>
          <Text style={s.hintText} numberOfLines={1}>{hint}</Text>
        </View>
      ) : null}
      {labels ? (
        <View pointerEvents="none" style={s.attr}>
          <Text style={[s.attrText, { color: dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.45)" }]}>© Esri</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

// ---------------------------------------------------------------- arrêts autour, triés par temps de marche
export type AroundStop = { id: string; name: string; lat: number; lon: number; distance_m: number; walk: number; heavy: boolean; lines: Line[] };
const norm = (x: string) => x.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s*\(.*\)$/, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Les arrêts à pied autour d'un point : un par nom (lignes réunies), triés par temps de marche ; les stations
 * (métro, RER, train, tram) restent dans la liste même un peu plus loin qu'un arrêt de bus. */
export function aroundList(stations: MapStop[], pace: Pace = "normal", max = 4): AroundStop[] {
  const byName = new Map<string, AroundStop>();
  for (const st of [...stations].sort((a, b) => a.distance_m - b.distance_m)) {
    if (!st.lines?.length) continue;
    const k = norm(st.name);
    const have = byName.get(k);
    if (have) {
      for (const l of st.lines) if (!have.lines.some((x) => x.code === l.code && x.mode === l.mode)) have.lines.push(l);
      have.heavy = have.heavy || st.modes.some((m) => m !== "bus");
      continue;
    }
    byName.set(k, { id: st.id, name: st.name, lat: st.lat, lon: st.lon, distance_m: st.distance_m, walk: walkMinutes(st.distance_m, pace), heavy: st.modes.some((m) => m !== "bus"), lines: [...st.lines] });
  }
  const all = [...byName.values()].sort((a, b) => a.walk - b.walk || a.distance_m - b.distance_m);
  const pick = all.slice(0, Math.max(1, max - 1));
  for (const x of all) {
    if (pick.length >= max) break;
    if (!pick.includes(x) && (x.heavy || pick.filter((p) => p.heavy).length >= 2) && x.walk <= 15) pick.push(x);
  }
  for (const x of all) if (pick.length < max && !pick.includes(x)) pick.push(x);
  // métro et RER d'abord dans la pastille, puis le reste
  const rank = (l: Line) => ({ metro: 0, rer: 1, train: 2, tram: 3, bus: 4 })[l.mode ?? "bus"] ?? 5;
  return pick.sort((a, b) => a.walk - b.walk || a.distance_m - b.distance_m).map((x) => ({ ...x, lines: [...x.lines].sort((a, b) => rank(a) - rank(b)) }));
}

export function useStopsAround(at: LatLon | null, pace: Pace = "normal") {
  const q = useQuery({
    queryKey: ["stops-around", at ? at.lat.toFixed(4) : "", at ? at.lon.toFixed(4) : ""],
    enabled: !!at,
    queryFn: () => fetchMapStops(at!.lat, at!.lon, 700),
    staleTime: 3600000,
  });
  const list = useMemo(() => aroundList(q.data?.stations ?? [], pace), [q.data, pace]);
  return { list, loading: q.isLoading && !!at, error: q.isError };
}

/** « Depuis 12 rue des Abbesses : Abbesses (12) à 2 min, Pigalle (2, 12) à 6 min » (traduite). */
export function confirmSentence(label: string, list: AroundStop[]): string {
  if (!list.length) return t(`Depuis ${label} : aucun arrêt à moins de 10 min à pied.`);
  const parts = list.slice(0, 3).map((x) => t(`${x.name} (${x.lines.slice(0, 3).map((l) => l.code).join(", ")}) à ${x.walk} min`));
  return t(`Depuis ${label} : ${parts.join(", ")}`);
}

/** La liste « Arrêts autour, à pied » et la phrase de confirmation. */
export function StopsAround({ label, list, loading, testID }: { label: string; list: AroundStop[]; loading: boolean; testID?: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <View testID={testID}>
      <Text style={s.head}>{t("Arrêts autour, à pied")}</Text>
      <View style={[s.card, { backgroundColor: g.card }]}>
        {loading ? <Text style={s.empty}>{t("Recherche des arrêts autour…")}</Text> : null}
        {!loading && !list.length ? <Text style={s.empty}>{t("Aucun arrêt à moins de 10 min à pied.")}</Text> : null}
        {list.map((x, i) => (
          <View key={x.id} style={[s.row, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.border }]} testID={`around-${i}`}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.name} numberOfLines={1}>{x.name}</Text>
              <View style={s.badges}>
                {x.lines.slice(0, 5).map((l) => (
                  <LineBadge key={`${l.mode}-${l.code}`} line={l} />
                ))}
              </View>
            </View>
            <Text style={s.walk}>{`${x.walk} min`}</Text>
          </View>
        ))}
      </View>
      {!loading ? (
        <View style={[s.confirm, { backgroundColor: colors.success + "1A" }]} testID="place-confirm">
          <Lucide name="circle-check" size={16} color={colors.success} />
          <Text style={s.confirmText}>{confirmSentence(label, list)}</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  map: { overflow: "hidden" },
  halo: { position: "absolute", borderWidth: 1 },
  stop: { position: "absolute", width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  pin: { position: "absolute", width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 3 },
  hint: { position: "absolute", left: 10, bottom: 10, paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: "center" },
  hintText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  attr: { position: "absolute", right: 8, bottom: 4 },
  attrText: { fontFamily: fonts.regular, fontSize: 9 },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  card: { borderRadius: 22, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11, minHeight: 60 },
  name: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  walk: { fontFamily: fonts.medium, fontSize: 16, color: c.muted, fontVariant: ["tabular-nums"] },
  empty: { padding: 16, fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  confirm: { marginTop: 12, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, flexDirection: "row", gap: 10, alignItems: "flex-start" },
  confirmText: { flex: 1, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.onSurface },
}));
