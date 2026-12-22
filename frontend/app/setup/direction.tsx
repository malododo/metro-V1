import Lucide from "@react-native-vector-icons/lucide";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { addLine, DirectionGroup, fetchDirections, Line, MAX_EXTRAS, useDevice } from "@/src/api";
import { t } from "@/src/i18n";
import { LineBadge, PrimaryButton, SelectionCircle, SetupScaffold, Toggle } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export default function DirectionStep() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const station = draft.station;
  const [line, setLine] = useState<Line | null>(draft.line ?? station?.lines[0] ?? null);
  const [direction, setDirection] = useState<string | null>(draft.direction);
  const [both, setBoth] = useState(draft.both_directions);
  const [saving, setSaving] = useState(false);
  const device = useDevice();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["directions", station?.id, line?.id],
    enabled: !!station && !!line,
    queryFn: () => fetchDirections(station!.id, line!.id, station!.lat, station!.lon, station!.name),
  });
  // 4.0 : un choix par sens (la 12 : deux, pas trois) ; « Jules Joffrin » s'ajoute au sens « Mairie d'Aubervilliers »
  const [branch, setBranch] = useState<string | null>(null);

  if (!station || !line) return <Redirect href="/" />;
  const groups: DirectionGroup[] = q.data?.groups ?? (q.data?.directions ?? []).map((n) => ({ name: n, names: [n], partial: [] }));
  const group = groups.find((g) => g.name === direction) ?? null;

  const chosenDirection = both ? null : branch ?? direction;
  const chosenGroup = both ? [] : branch ? [branch] : group?.names ?? (direction ? [direction] : []);
  const next = async () => {
    draft.line = line;
    draft.both_directions = both;
    draft.direction = chosenDirection;
    draft.direction_group = chosenGroup;
    if (!draft.extra) {
      router.push("/setup/walking");
      return;
    }
    // Ligne ajoutée à l'écran : enregistrée tout de suite sur le téléphone, envoyée au serveur (et renvoyée s'il ne
    // répond pas) — on ne perd plus rien, même avec un réseau lent
    const current = device.data?.profiles.home?.extras ?? [];
    if (!draft.lineId && current.length >= MAX_EXTRAS && device.data?.profiles.home?.station) return;
    if (saving) return;
    setSaving(true);
    addLine({
      id: draft.lineId ?? `x${Date.now().toString(36)}`,
      station: { ...station, walk_minutes: undefined },
      line,
      direction: chosenDirection,
      both_directions: both,
      direction_group: chosenGroup,
      walk_minutes: 0,
      place_id: draft.placeId,
    }).catch(() => undefined);
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    if (router.canDismiss()) router.dismissAll();
    router.replace("/departs");
    setSaving(false);
  };

  return (
    <SetupScaffold
      testID="direction-screen"
      step={3}
      title="Votre direction"
      description="Dans quel sens allez-vous ?"
      footer={
        <PrimaryButton
          testID="direction-continue-button"
          label={draft.extra ? "Ajouter à l'écran" : "Continuer"}
          disabled={(!both && !direction) || saving}
          onPress={next}
        />
      }
    >
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.selectedStation}>
          <View style={s.lineRow}>
            {station.lines.map((l) => (
              <Pressable
                key={l.id}
                testID={`direction-line-${l.code}`}
                hitSlop={6}
                disabled={station.lines.length < 2}
                onPress={() => {
                  setLine(l);
                  setDirection(null);
                }}
              >
                <LineBadge line={l} dim={l.id !== line.id} />
              </Pressable>
            ))}
          </View>
          <Text style={s.stationName} numberOfLines={1}>
            {station.name}
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ marginTop: 24 }} /> : null}
          {q.isError ? (
            <Pressable testID="direction-retry-button" onPress={() => q.refetch()} style={s.empty}>
              <Text style={s.emptyText}>Directions indisponibles. Touchez pour réessayer.</Text>
            </Pressable>
          ) : null}
          {groups.map((g, i) => {
            const d = g.name;
            const active = !both && d === direction;
            return (
              <Pressable
                key={d}
                testID={`direction-option-${i}`}
                onPress={() => {
                  setBoth(false);
                  setDirection(d);
                  setBranch(null);
                }}
                style={[
                  s.option,
                  active
                    ? { backgroundColor: colors.selectedCard, borderColor: colors.brandPrimary }
                    : { backgroundColor: colors.surfaceSecondary, borderColor: colors.surfaceSecondary },
                  both && { opacity: 0.5 },
                ]}
              >
                <Lucide
                  name={i === 0 ? "arrow-right" : "arrow-left"}
                  size={24}
                  color={active ? colors.brandPrimary : colors.onSurface}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.terminus} numberOfLines={2}>
                    {d}
                  </Text>
                  {g.partial.length ? (
                    <Text style={s.partial} numberOfLines={2}>
                      {t("Aussi les trains vers")} {g.partial.join(", ")}
                    </Text>
                  ) : null}
                  {active && g.partial.length ? (
                    // branches (RER A, ligne 13…) : on peut ne garder qu'un terminus
                    <View style={s.branches}>
                      {[null, ...g.names].map((b) => {
                        const on = branch === b;
                        return (
                          <Pressable key={b ?? "all"} onPress={() => setBranch(b)} style={[s.branch, { backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]} hitSlop={4}>
                            <Text style={[s.branchText, { color: on ? colors.onBrandPrimary : colors.onSurface }]} numberOfLines={1}>
                              {b ? `${t("Seulement")} ${b}` : t("Tous")}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
                <SelectionCircle selected={active} />
              </Pressable>
            );
          })}
        </View>

        <View style={s.bothRow}>
          <Text style={s.bothLabel}>Les deux directions</Text>
          <Toggle label="Les deux directions" testID="direction-both-toggle" value={both} onChange={setBoth} />
        </View>
      </ScrollView>
    </SetupScaffold>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 24 },
  selectedStation: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  lineRow: { flexDirection: "row", gap: 5 },
  stationName: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  option: {
    minHeight: 112,
    borderRadius: radii.card,
    borderWidth: 1.5,
    padding: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  terminus: { fontFamily: fonts.semibold, fontSize: fs.body, lineHeight: 24, color: c.onSurface },
  partial: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted },
  branches: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  branch: { paddingHorizontal: 10, height: 28, borderRadius: radii.round, justifyContent: "center", maxWidth: 220 },
  branchText: { fontFamily: fonts.medium, fontSize: fs.small },
  bothRow: { height: 56, paddingHorizontal: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bothLabel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  empty: { paddingVertical: 24, alignItems: "center" },
  emptyText: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, textAlign: "center" },
}));
