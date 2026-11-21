// Mode Transport : la liste de vos métros, RER et bus (autant que vous voulez de chaque). Les N premiers (N = 1, 2 ou 3) sont sur l'écran,
// les autres attendent « en réserve ». En mode « Modifier », des flèches changent l'ordre (donc ce qui est affiché).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { ExtraStop, MAIN_STOP_ID, MAX_EXTRAS, MODE_LABEL, Profile, TransitEntry } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

export type StopRow = {
  id: string;
  name: string;
  line: ExtraStop["line"];
  direction: string | null;
  main: boolean;
  minutes?: number | null;
};

// Liste ordonnée des arrêts du profil (ordre choisi, puis les nouveaux à la fin)
export function stopRows(p: Profile | undefined, transit?: TransitEntry[]): StopRow[] {
  if (!p?.station || !p.line) return [];
  const live = Object.fromEntries((transit ?? []).map((e) => [e.id, e.state === "ok" ? e.minutes : null]));
  const rows: StopRow[] = [
    { id: MAIN_STOP_ID, name: p.station.name, line: p.line, direction: p.both_directions ? null : p.direction, main: true, minutes: live[MAIN_STOP_ID] },
    ...(p.extras ?? []).map((x) => ({
      id: x.id,
      name: x.station.name,
      line: x.line,
      direction: x.both_directions ? null : x.direction,
      main: false,
      minutes: live[x.id],
    })),
  ];
  const rank = new Map((p.stop_order ?? []).map((id, i) => [id, i]));
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (rank.get(a.r.id) ?? 1000 + a.i) - (rank.get(b.r.id) ?? 1000 + b.i))
    .map((x) => x.r);
}

export function StopsCard({
  profile,
  transit,
  count,
  onPatch,
  onAdd,
  onEditMain,
}: {
  profile: Profile;
  transit?: TransitEntry[];
  count: number; // nombre de transports sur l'écran
  onPatch: (patch: Partial<Profile>) => void;
  onAdd: () => void;
  onEditMain: () => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const rows = stopRows(profile, transit);
  const [editing, setEditing] = useState(false);
  const extras = profile.extras ?? [];

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onPatch({ stop_order: next.map((r) => r.id) });
  };
  const remove = (id: string) =>
    onPatch({ extras: extras.filter((x) => x.id !== id), stop_order: rows.map((r) => r.id).filter((x) => x !== id) });

  const row = (r: StopRow, i: number) => {
    const onScreen = i < count;
    return (
      <View key={r.id} style={[s.row, s.divider, !onScreen && !editing && { opacity: 0.5 }]} testID={r.main ? "stop-main" : `extra-${r.id}`}>
        {editing ? (
          <View style={s.order}>
            <PressableScale testID={`stop-up-${r.id}`} disabled={i === 0} onPress={() => move(i, -1)} hitSlop={6} style={s.arrow}>
              <Lucide name="chevron-up" size={16} color={i === 0 ? colors.border : colors.muted} />
            </PressableScale>
            <PressableScale testID={`stop-down-${r.id}`} disabled={i === rows.length - 1} onPress={() => move(i, 1)} hitSlop={6} style={s.arrow}>
              <Lucide name="chevron-down" size={16} color={i === rows.length - 1 ? colors.border : colors.muted} />
            </PressableScale>
          </View>
        ) : null}
        <PressableScale testID={r.main ? "journey-settings-row" : `extra-open-${r.id}`} style={s.body} onPress={r.main ? onEditMain : () => undefined} disabled={!r.main}>
          <LineBadge line={r.line} />
          <View style={{ flex: 1 }}>
            <Text style={s.name} numberOfLines={1}>
              {r.name}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {MODE_LABEL[r.line.mode ?? "metro"]} · {r.direction ? `→ ${r.direction}` : "les deux directions"}
            </Text>
          </View>
          {!editing && r.minutes != null ? (
            <Text style={s.minutes} testID={`stop-minutes-${r.id}`}>
              {r.minutes}
              <Text style={s.sub}> min</Text>
            </Text>
          ) : null}
        </PressableScale>
        {editing && !r.main ? (
          <PressableScale testID={`extra-remove-${r.id}`} onPress={() => remove(r.id)} hitSlop={10} style={s.trash}>
            <Lucide name="trash-2" size={17} color={colors.error} />
          </PressableScale>
        ) : null}
      </View>
    );
  };

  return (
    <View style={[s.card, { backgroundColor: g.card }]} testID="extras-card">
      <View style={s.head}>
        <Text style={s.headText} testID="stops-summary">
          Sur l’écran
        </Text>
        {rows.length > 1 ? (
          <PressableScale testID="stops-edit" onPress={() => setEditing(!editing)} hitSlop={8}>
            <Text style={s.edit}>{editing ? "OK" : "Modifier l’ordre"}</Text>
          </PressableScale>
        ) : null}
      </View>
      {rows.slice(0, count).map((r, i) => row(r, i))}
      {rows.length > count ? (
        <View style={s.head}>
          <Text style={s.headText}>En réserve · montez-les pour les afficher</Text>
        </View>
      ) : null}
      {rows.slice(count).map((r, k) => row(r, count + k))}
      <PressableScale testID="add-extra-row" style={[s.add, extras.length >= MAX_EXTRAS && { opacity: 0.4 }]} onPress={onAdd} disabled={extras.length >= MAX_EXTRAS}>
        <Lucide name="plus" size={18} color={colors.brandPrimary} />
        <Text style={s.addText}>Chercher une autre ligne</Text>
      </PressableScale>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  head: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  edit: { fontFamily: fonts.semibold, fontSize: 15, color: c.brandPrimary },
  row: { minHeight: 64, paddingLeft: 16, paddingRight: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  order: { width: 30, alignItems: "center", gap: 2, marginLeft: -8 },
  arrow: { width: 28, height: 22, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  name: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  minutes: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface },
  trash: { width: 32, height: 40, alignItems: "center", justifyContent: "center" },
  add: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  addText: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
}));
