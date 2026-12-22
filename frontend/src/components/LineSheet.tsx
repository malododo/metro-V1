// Une ligne de l'écran : sa direction, son lieu de départ, le temps de marche, l'afficher ou non, la retirer.
// Tout est enregistré tout de suite sur le téléphone puis envoyé au serveur (et renvoyé s'il ne répond pas).
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { delayText, Device, DirectionGroup, ExtraStop, fetchDirections, Line, MAIN_STOP_ID, patchLine, Place, removeLine, Station, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuRow, Row, Separator, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useLabo } from "@/src/labo";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export type ScreenLine = {
  id: string;
  station: Station;
  line: Line;
  direction: string | null;
  both: boolean;
  walk: number; // minutes (0 : calculées)
  placeId: string | null;
  visible: boolean;
};

// Toutes les lignes de l'écran, dans l'ordre choisi (le trajet principal compris)
export function screenLines(d?: Device | null): ScreenLine[] {
  const p = d?.profiles?.home;
  if (!p?.station || !p.line) return [];
  const rows: ScreenLine[] = [
    { id: MAIN_STOP_ID, station: p.station, line: p.line, direction: p.both_directions ? null : p.direction, both: p.both_directions, walk: p.walk_adjust ? Math.max(1, (p.walk_auto ?? 0) + p.walk_adjust) : 0, placeId: p.place_id ?? null, visible: p.main_visible !== false },
    ...(p.extras ?? []).map((x: ExtraStop) => ({ id: x.id, station: x.station, line: x.line, direction: x.both_directions ? null : x.direction, both: x.both_directions, walk: x.walk_minutes, placeId: x.place_id ?? null, visible: x.visible !== false })),
  ];
  const rank = new Map((p.stop_order ?? []).map((id, i) => [id, i]));
  return rows.map((r, i) => ({ r, i })).sort((a, b) => (rank.get(a.r.id) ?? 1000 + a.i) - (rank.get(b.r.id) ?? 1000 + b.i)).map((x) => x.r);
}

const WALK_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30];

export function LineSheet({ line: opened, places, onClose }: { line: ScreenLine | null; places: Place[]; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const { data: dev } = useDevice();
  const { v } = useMetro();
  const [labo] = useLabo();
  // la ligne telle qu'elle est maintenant (et pas telle qu'à l'ouverture) : « Depuis », la marche… changent sous les yeux
  const line = opened ? (screenLines(dev).find((l) => l.id === opened.id) ?? opened) : null;
  // V12 (point 30) : les deux sens de la ligne à cette station, pour la bande des directions
  const dq = useQuery({
    queryKey: ["directions", line?.station.id, line?.line.id],
    enabled: !!line,
    staleTime: 3600_000,
    queryFn: () => fetchDirections(line!.station.id, line!.line.id, line!.station.lat, line!.station.lon, line!.station.name),
  });
  if (!line) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  // la marche mesurée par le serveur, depuis le lieu de départ de la ligne (« Trop loin à pied » au-delà de 2,5 km)
  const entry = (v?.transit ?? []).find((e) => e.id === line.id);
  const margin = dev?.profiles?.home?.margin ?? 0;
  const place = places.find((p) => p.id === line.placeId);
  const measuredMin = entry?.walk_total != null ? Math.max(1, entry.walk_total - margin) : null;
  const measured = entry?.too_far ? t("Trop loin à pied") : measuredMin != null ? `${measuredMin} min` : t("Calculé");
  const groups: DirectionGroup[] = (dq.data?.groups ?? (dq.data?.directions ?? []).map((n) => ({ name: n, names: [n], partial: [] }))).slice(0, 2);
  const onDir = (gr: DirectionGroup) => {
    if (!line.both && line.direction && gr.names.includes(line.direction)) return;
    patchLine(line.id, { direction: gr.name, both_directions: false, direction_group: gr.names }).catch(() => undefined);
  };
  // les 3 prochains passages : les minutes et l'heure (d'après les heures de passage envoyées par le serveur)
  const now = Date.now() / 1000;
  const next = [...new Set(((entry as any)?.epochs ?? []) as number[])].filter((x) => x >= now - 30).slice(0, 3);

  const header = (
    <View style={s.head}>
      <View style={s.bigBadge}>
        <View style={{ transform: [{ scale: 1.45 }] }}>
          <LineBadge line={line.line} />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.station} numberOfLines={1}>{line.station.name}</Text>
        <Text style={s.sub} numberOfLines={1}>{`${t(MODE_LABEL[line.line.mode ?? "metro"] ?? "Ligne")} ${line.line.code}`}</Text>
      </View>
      <Pressable testID="line-sheet-close" onPress={onClose} hitSlop={10} accessibilityLabel={t("Fermer")} style={[s.close, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name="x" size={16} color={colors.muted} />
      </Pressable>
    </View>
  );

  return (
    <Sheet visible title={line.station.name} header={header} grouped onClose={onClose} testID="line-sheet">
      <View style={s.body}>
      {/* la bande des directions : un toucher pour changer de sens (maquette : collée sous le nom, 14 points) */}
      {groups.length >= 2 ? (
        <View style={[s.seg, { backgroundColor: scheme === "dark" ? ink.nightCard : "#E1E1E6" }]} testID="line-directions">
          {groups.map((gr) => {
            const on = !line.both && !!line.direction && (gr.names.includes(line.direction) || gr.name === line.direction);
            return (
              <Pressable key={gr.name} testID={`line-dir-${gr.name}`} onPress={() => onDir(gr)} style={[s.segItem, on && [s.segOn, { backgroundColor: g.card }]]}>
                <Text style={[s.segText, on && s.segTextOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{`→ ${gr.name}`}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <Text style={s.gh}>{t("Prochains passages")}</Text>
      <View style={[s.card, { backgroundColor: g.card }]}>
        <View style={s.times} testID="line-next">
          {next.length ? (
            next.map((x, i) => {
              const d = new Date(x * 1000);
              return (
                <View key={i} style={s.time}>
                  {/* le premier passage en plus grand, comme la maquette */}
                  <Text style={[s.timeMin, i === 0 && s.timeFirst]} numberOfLines={1}>
                    {Math.max(0, Math.floor((x - now) / 60))}
                    <Text style={s.timeUnit}> min</Text>
                  </Text>
                  <Text style={s.timeClock}>{`${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`}</Text>
                </View>
              );
            })
          ) : (
            <Text style={s.noTimes}>{t("Pas de passage pour le moment")}</Text>
          )}
        </View>
      </View>

      <Text style={s.gh}>{t("Réglages")}</Text>
      <Card bg={g.card}>
        <MenuRow
          testID="line-place"
          icon="map-pin"
          tint={TINT.teal}
          label="Depuis"
          value={line.placeId ?? ""}
          options={[{ value: "", label: t("Aucun lieu") }, ...places.map((p) => ({ value: p.id, label: p.name }))]}
          onChange={(v) => patchLine(line.id, { place_id: v })}
        />
        <MenuRow
          testID="line-walk"
          icon="footprints"
          tint={TINT.purple}
          label="Temps de marche"
          sub={line.walk ? undefined : place ? `${t("Calculé depuis")} ${place.name}` : t("Calculé d’après la distance")}
          value={line.walk}
          valueLabel={line.walk ? `${line.walk} min` : measured}
          options={WALK_OPTIONS.map((m) => ({ value: m, label: m ? `${m} min` : t("Calculé d’après la distance"), sub: m ? undefined : measured }))}
          onChange={(v) => patchLine(line.id, { walk_minutes: v })}
        />
        <ToggleRow testID="line-visible" icon="monitor" tint={TINT.blue} label="Sur l’écran" sub={line.visible ? undefined : "Gardée en réserve"} value={line.visible} onChange={(v) => patchLine(line.id, { visible: v })} />
      </Card>
      {/* 10.0 (Labo, « Prévision du retard ») : le retard habituel de ce créneau, d'après les passages des dernières semaines */}
      {labo.delay_forecast && entry?.delay_hint ? (
        <Group footer="Labo · Estimé d’après les passages en direct notés à cette heure, ces dernières semaines.">
          <Row testID="line-delay" icon="hourglass" tint={TINT.orange} label="Retard habituel" sub={delayText(entry) ?? undefined} value={`${entry.delay_hint.minutes} min`} chevron={false} />
        </Group>
      ) : null}
      {/* 10.0 : la fiche horaire de cette ligne à cette station (semaine, samedi, dimanche) */}
      <View style={{ height: 18 }} />
      <Card bg={g.card}>
        <Row testID="line-timetable" icon="table-2" tint={TINT.teal} label="Fiche horaire" onPress={() => (onClose(), router.push(`/horaires?line=${encodeURIComponent(line.id)}` as any))} />
      </Card>
      <Pressable
        testID="line-remove"
        style={({ pressed }) => [s.remove, { backgroundColor: pressed ? colors.surfaceTertiary : g.card }]}
        onPress={() =>
          iosAlert(t("Retirer cette ligne ?"), `${line.line.code} · ${line.station.name}`, [
            { text: t("Annuler"), style: "cancel" },
            { text: t("Retirer"), style: "destructive", onPress: () => { removeLine(line.id).catch(() => undefined); onClose(); } },
          ])
        }
      >
        <Text style={[s.removeText, { color: colors.error }]}>{t("Retirer cette ligne")}</Text>
      </Pressable>
      <Text style={s.noteText}>{t("Enregistré sur le téléphone, envoyé à l’écran dès que possible.")}</Text>
      </View>
    </Sheet>
  );
}

// une carte blanche de réglages, ses lignes séparées par un trait (comme Group, sans sa grande marge au-dessus)
function Card({ bg, children }: { bg: string; children: React.ReactNode }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ backgroundColor: bg, borderRadius: radii.card, overflow: "hidden" }}>
      {items.map((c, i) => (
        <React.Fragment key={i}>
          {i ? <Separator /> : null}
          {c}
        </React.Fragment>
      ))}
    </View>
  );
}

const MODE_LABEL: Record<string, string> = { metro: "Ligne", rer: "RER", train: "Ligne", bus: "Bus", tram: "Tram" };

const useStyles = makeStyles((c) => ({
  // mesures de la maquette (page 12) : nom 22, « Ligne 12 » 15, pastille 44, bande à 14 sous l'en-tête, titres de
  // groupe 22 au-dessus et 7 au-dessous, 3 passages (le premier 26, les autres 20), cartes séparées de 18
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 0, minHeight: 44 },
  bigBadge: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  station: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.3, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  close: { width: 30, height: 30, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  body: { marginTop: -14 }, // V12.0.3 : plus de marge négative (la liste coupait les coins des cartes sur les côtés)
  seg: { flexDirection: "row", borderRadius: radii.round, padding: 3, marginTop: 14 },
  segItem: { flex: 1, borderRadius: radii.round, paddingVertical: 8, paddingHorizontal: 8, alignItems: "center" },
  segOn: { shadowColor: ink.black, shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  segText: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  segTextOn: { fontFamily: fonts.semibold },
  gh: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 7 },
  card: { borderRadius: radii.card, overflow: "hidden" },
  times: { flexDirection: "row", paddingVertical: 14, paddingHorizontal: 6, alignItems: "flex-end" },
  time: { flex: 1, alignItems: "center" },
  timeMin: { fontFamily: fonts.bold, fontSize: fs.heading, letterSpacing: -0.4, color: c.onSurface },
  timeFirst: { fontSize: fs.large },
  timeUnit: { fontFamily: fonts.semibold, fontSize: fs.small, letterSpacing: 0 },
  timeClock: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  noTimes: { flex: 1, textAlign: "center", fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, paddingVertical: 4 },
  remove: { borderRadius: radii.card, minHeight: 50, alignItems: "center", justifyContent: "center", marginTop: 18 },
  removeText: { fontFamily: fonts.regular, fontSize: fs.body },
  noteText: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted, paddingHorizontal: 20, paddingTop: 7 },
}));
