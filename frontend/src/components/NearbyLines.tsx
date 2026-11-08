// « À proximité » : toutes les lignes autour de chez vous (métro, RER, bus), à ajouter d'un geste.
// Plusieurs métros, plusieurs RER ou plusieurs bus : aucune limite par mode. Un toucher, puis la direction.
import Lucide from "@react-native-vector-icons/lucide";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { api, ExtraStop, Line, MAX_EXTRAS, Profile, Station, TRANSIT_MODES, walkMinutes } from "@/src/api";
import { Group } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { LineBadge } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Candidate = { station: Station; line: Line };
const BOTH = "__both__";

export function NearbyLines({ profile, onAdd }: { profile: Profile; onAdd: (x: ExtraStop) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [more, setMore] = useState(false);
  const [pick, setPick] = useState<Candidate | null>(null);
  const home = profile.address ?? profile.station;
  const results = useQueries({
    queries: TRANSIT_MODES.map((mode) => ({
      queryKey: ["nearby", home?.lat, home?.lon, mode],
      enabled: !!home,
      staleTime: 6 * 3600 * 1000,
      queryFn: () => api<{ demo: boolean; stations: Station[] }>(`/stations/nearby?lat=${home!.lat}&lon=${home!.lon}&mode=${mode}`),
    })),
  });
  const dirs = useQuery({
    queryKey: ["directions", pick?.station.id, pick?.line.id],
    enabled: !!pick,
    staleTime: 24 * 3600 * 1000,
    queryFn: () =>
      api<{ demo: boolean; directions: string[] }>(
        `/stations/directions?station_id=${encodeURIComponent(pick!.station.id)}&line_id=${encodeURIComponent(pick!.line.id)}`,
      ),
  });

  // lignes déjà sur la liste : on ne les propose pas
  const have = new Set<string>([
    `${profile.station?.id}|${profile.line?.id}`,
    ...(profile.extras ?? []).map((x) => `${x.station.id}|${x.line.id}`),
  ]);
  const cands: Candidate[] = [];
  for (const r of results as { data?: { stations: Station[] } }[])
    for (const st of r.data?.stations ?? [])
      for (const line of st.lines)
        if (!have.has(`${st.id}|${line.id}`) && !cands.some((c) => c.line.id === line.id)) cands.push({ station: st, line });
  cands.sort((a, b) => a.station.distance_m - b.station.distance_m);
  const full = (profile.extras?.length ?? 0) >= MAX_EXTRAS;
  const shown = cands.slice(0, more ? 12 : 5);
  const loading = results.some((r: { isLoading: boolean }) => r.isLoading);
  if (!home || (!loading && !cands.length)) return null;

  const add = (direction: string) => {
    if (!pick) return;
    const both = direction === BOTH;
    onAdd({
      id: `x${Date.now().toString(36)}`,
      station: { ...pick.station, walk_minutes: undefined },
      line: pick.line,
      direction: both ? null : direction,
      both_directions: both,
      walk_minutes: 0,
    });
    setPick(null);
  };

  return (
    <>
      <Group title="À proximité" footer={full ? `${MAX_EXTRAS + 1} lignes au plus : retirez-en une pour en ajouter.` : "Touchez + pour ajouter une ligne, puis choisissez la direction."}>
        {loading && !cands.length ? <Text style={s.loading}>Recherche des lignes autour de chez vous…</Text> : null}
        {shown.map((c) => (
          <Pressable
            key={`${c.station.id}|${c.line.id}`}
            testID={`nearby-${c.line.id}`}
            disabled={full}
            onPress={() => setPick(c)}
            style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }, full && { opacity: 0.4 }]}
          >
            <LineBadge line={c.line} />
            <View style={{ flex: 1 }}>
              <Text style={s.name} numberOfLines={1}>
                {c.station.name}
              </Text>
              <Text style={s.sub}>{walkMinutes(c.station.distance_m, profile.pace)} min à pied</Text>
            </View>
            <Lucide name="circle-plus" size={24} color={colors.brandPrimary} />
          </Pressable>
        ))}
        {cands.length > 5 ? (
          <Pressable testID="nearby-more" onPress={() => setMore(!more)} style={s.row}>
            <Text style={s.more}>{more ? "Moins" : `${cands.length - 5} autres lignes`}</Text>
          </Pressable>
        ) : null}
      </Group>
      <OptionSheet<string>
        testID="nearby-direction-sheet"
        visible={!!pick}
        title={dirs.isLoading ? "Directions…" : `${pick?.line.code ?? ""} · ${pick?.station.name ?? ""}`}
        value=""
        options={[...(dirs.data?.directions ?? []).map((d: string) => ({ value: d, label: `→ ${d}` })), { value: BOTH, label: "Les deux directions" }]}
        onClose={() => setPick(null)}
        onSelect={add}
      />
    </>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  name: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  more: { fontFamily: fonts.regular, fontSize: 16, color: c.brandPrimary },
  loading: { padding: 16, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
}));
