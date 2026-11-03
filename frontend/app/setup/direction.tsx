import Lucide from "@react-native-vector-icons/lucide";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { api, Line, MAX_EXTRAS, updateDevice, useDevice } from "@/src/api";
import { LineBadge, PrimaryButton, SelectionCircle, SetupScaffold, Toggle } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { fonts, makeStyles, useTheme } from "@/src/theme";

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
    queryFn: () =>
      api<{ demo: boolean; directions: string[] }>(
        `/stations/directions?station_id=${encodeURIComponent(station!.id)}&line_id=${encodeURIComponent(line!.id)}`,
      ),
  });

  if (!station || !line) return <Redirect href="/" />;
  const dirs = q.data?.directions ?? [];

  const next = async () => {
    draft.line = line;
    draft.both_directions = both;
    draft.direction = both ? null : direction;
    if (!draft.extra) {
      router.push("/setup/walking");
      return;
    }
    // Arrêt supplémentaire : on l'ajoute au profil et on revient au tableau de bord
    const current = device.data?.profiles[draft.profileKey]?.extras ?? [];
    if (current.length >= MAX_EXTRAS || saving) return;
    setSaving(true);
    try {
      await updateDevice({
        profile_key: draft.profileKey,
        profile: {
          extras: [
            ...current,
            {
              id: `x${Date.now().toString(36)}`,
              station: { ...station, walk_minutes: undefined },
              line,
              direction: both ? null : direction,
              both_directions: both,
              walk_minutes: 0,
            },
          ],
        },
      });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      if (router.canDismiss()) router.dismissAll();
      router.replace("/dashboard");
    } catch {
      // l'utilisateur peut simplement réessayer
    } finally {
      setSaving(false);
    }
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
          {dirs.map((d, i) => {
            const active = !both && d === direction;
            return (
              <Pressable
                key={d}
                testID={`direction-option-${i}`}
                onPress={() => {
                  setBoth(false);
                  setDirection(d);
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
                <Text style={s.terminus} numberOfLines={2}>
                  {d}
                </Text>
                <SelectionCircle selected={active} />
              </Pressable>
            );
          })}
        </View>

        <View style={s.bothRow}>
          <Text style={s.bothLabel}>Les deux directions</Text>
          <Toggle testID="direction-both-toggle" value={both} onChange={setBoth} />
        </View>
      </ScrollView>
    </SetupScaffold>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 24 },
  selectedStation: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  lineRow: { flexDirection: "row", gap: 5 },
  stationName: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  option: {
    minHeight: 112,
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  terminus: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24, color: c.onSurface },
  bothRow: { height: 56, paddingHorizontal: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bothLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  empty: { paddingVertical: 24, alignItems: "center" },
  emptyText: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, textAlign: "center" },
}));
