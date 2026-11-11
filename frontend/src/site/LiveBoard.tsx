// Le site (8.0) : « Départs, maintenant ». Sans compte ni appli : une station (ou « Autour de moi »), et les prochains
// passages s'affichent ici, ligne par ligne et sens par sens, remis à jour toutes les 30 secondes. Quelques grandes
// villes à essayer d'un toucher — partout où l'appli fonctionne.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { AroundStation, fetchAround, searchStations, SearchStation } from "@/src/api";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Spot = { label: string; lat: number; lon: number };
const TRY: Spot[] = [
  { label: "Paris · Châtelet", lat: 48.859, lon: 2.347 },
  { label: "Lyon · Bellecour", lat: 45.7578, lon: 4.832 },
  { label: "Toulouse · Capitole", lat: 43.6045, lon: 1.444 },
  { label: "Bordeaux · Quinconces", lat: 44.8447, lon: -0.5736 },
  { label: "Lille · Rihour", lat: 50.6366, lon: 3.0614 },
  { label: "Strasbourg · Homme de Fer", lat: 48.5839, lon: 7.7455 },
  { label: "Nantes · Commerce", lat: 47.2131, lon: -1.5596 },
  { label: "Marseille · Vieux-Port", lat: 43.2951, lon: 5.3744 },
];

function StationBlock({ st }: { st: AroundStation }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.st, { backgroundColor: colors.surface }]}>
      <View style={s.stHead}>
        <Text style={s.stName} numberOfLines={1}>{st.name}</Text>
        <Text style={s.stWalk}>
          <Lucide name="footprints" size={13} color={colors.muted} /> {st.walk_minutes} min
        </Text>
      </View>
      {st.lines.slice(0, 4).map(({ line, directions }) => (
        <View key={line.id} style={s.lineRow}>
          <LineBadge line={line} />
          <View style={{ flex: 1, gap: 6 }}>
            {directions.slice(0, 2).map((d) => (
              <View key={d.destination} style={s.dirRow}>
                <Text style={s.dir} numberOfLines={1}>{d.destination}</Text>
                <Text style={s.mins}>
                  {d.minutes.length ? d.minutes.slice(0, 2).map((m) => (m <= 0 ? "À quai" : `${m}`)).join(" · ") : "—"}
                  {d.minutes.length && d.minutes[0] > 0 ? <Text style={s.minUnit}> min</Text> : null}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

export function LiveBoard() {
  const s = useStyles();
  const { colors } = useTheme();
  const [spot, setSpot] = useState<Spot>(TRY[0]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchStation[]>([]);
  const [finding, setFinding] = useState(false);
  const [locErr, setLocErr] = useState<string | null>(null);
  const seq = useRef(0);
  const live = useQuery({
    queryKey: ["site-around", spot.lat.toFixed(4), spot.lon.toFixed(4)],
    queryFn: () => fetchAround(spot.lat, spot.lon),
    refetchInterval: 30000,
    staleTime: 20000,
    retry: 1,
  });
  // recherche à la frappe (300 ms de répit), la dernière réponse seulement
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    const n = ++seq.current;
    const h = setTimeout(() => {
      searchStations(term)
        .then((r) => n === seq.current && setHits(r.stations.slice(0, 6)))
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(h);
  }, [q]);
  const locate = () => {
    const geo = (globalThis as any).navigator?.geolocation;
    if (!geo) return setLocErr("La position n’est pas disponible dans ce navigateur.");
    setFinding(true);
    setLocErr(null);
    geo.getCurrentPosition(
      (p: any) => {
        setFinding(false);
        setSpot({ label: "Autour de moi", lat: p.coords.latitude, lon: p.coords.longitude });
      },
      () => {
        setFinding(false);
        setLocErr("Position refusée : cherchez plutôt une station.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };
  const stations = (live.data?.stations ?? []).filter((x) => x.lines.length).slice(0, 4);

  return (
    <View style={[s.box, { backgroundColor: colors.surfaceSecondary }]} testID="site-live">
      <View style={s.searchRow}>
        <View style={[s.search, { backgroundColor: colors.surface }]}>
          <Lucide name="search" size={18} color={colors.muted} />
          <TextInput
            testID="site-live-search"
            value={q}
            onChangeText={setQ}
            placeholder="Chercher une station"
            placeholderTextColor={colors.muted}
            style={s.input}
            autoCorrect={false}
          />
          {q ? (
            <Pressable onPress={() => setQ("")} hitSlop={8}>
              <Lucide name="x" size={16} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable testID="site-live-locate" onPress={locate} style={[s.locate, { backgroundColor: colors.brandPrimary }]}>
          {finding ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Lucide name="locate-fixed" size={18} color="#FFFFFF" />}
        </Pressable>
      </View>
      {hits.length ? (
        <View style={[s.hits, { backgroundColor: colors.surface }]}>
          {hits.map((h, i) => (
            <Pressable
              key={h.id}
              testID={`site-live-hit-${i}`}
              onPress={() => {
                setSpot({ label: h.name, lat: h.lat, lon: h.lon });
                setQ("");
                setHits([]);
              }}
              style={[s.hit, i ? { borderTopWidth: 0.5, borderTopColor: colors.border } : null]}
            >
              <View style={{ flexDirection: "row", gap: 4 }}>
                {h.lines.slice(0, 3).map((l) => (
                  <LineBadge key={l.id} line={l} />
                ))}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.hitName} numberOfLines={1}>{h.name}</Text>
                <Text style={s.hitCity} numberOfLines={1}>{h.city || h.network_label}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {TRY.map((t) => {
          const on = t.label === spot.label;
          return (
            <Pressable key={t.label} onPress={() => setSpot(t)} style={[s.chip, { backgroundColor: on ? colors.onSurface : colors.surface }]}>
              <Text style={[s.chipText, { color: on ? colors.surface : colors.onSurface }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {locErr ? <Text style={[s.note, { color: colors.error }]}>{locErr}</Text> : null}
      <View style={s.liveHead}>
        <View style={[s.dot, { backgroundColor: live.isError ? colors.muted : "#34C759" }]} />
        <Text style={s.liveTitle} numberOfLines={1}>{spot.label}</Text>
        {live.isFetching ? <ActivityIndicator size="small" color={colors.muted} /> : null}
      </View>
      {live.isLoading ? (
        <Text style={s.note}>Le serveur se réveille parfois en quelques secondes…</Text>
      ) : live.isError ? (
        <Text style={s.note}>Pas de réponse pour l’instant. Nouvel essai dans un instant.</Text>
      ) : !stations.length ? (
        <Text style={s.note}>Pas de départ dans les prochaines minutes ici.</Text>
      ) : (
        <View style={s.grid}>
          {stations.map((st) => (
            <View key={st.id} style={s.cell}>
              <StationBlock st={st} />
            </View>
          ))}
        </View>
      )}
      {live.data?.demo ? <Text style={s.note}>Exemple : les horaires en direct reviennent dès que le serveur y a accès.</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { borderRadius: 28, padding: 18, gap: 14, marginTop: 10 },
  searchRow: { flexDirection: "row", gap: 10 },
  search: { flex: 1, height: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface, outlineStyle: "none" } as any,
  locate: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  hits: { borderRadius: 18, overflow: "hidden" },
  hit: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  hitName: { fontFamily: fonts.semibold, fontSize: 15.5, color: c.onSurface },
  hitCity: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: "center" },
  chipText: { fontFamily: fonts.semibold, fontSize: 14 },
  liveHead: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  liveTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  note: { fontFamily: fonts.regular, fontSize: 14.5, lineHeight: 20, color: c.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cell: { flexGrow: 1, flexBasis: 300 },
  st: { borderRadius: 20, padding: 16, gap: 12 },
  stHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  stName: { flex: 1, fontFamily: fonts.bold, fontSize: 17, color: c.onSurface },
  stWalk: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  lineRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  dirRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  dir: { flex: 1, fontFamily: fonts.regular, fontSize: 14.5, color: c.onSurface },
  mins: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface },
  minUnit: { fontFamily: fonts.medium, fontSize: 12, color: c.muted },
}));
