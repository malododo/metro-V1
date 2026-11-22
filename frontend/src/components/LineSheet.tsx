// Une ligne de l'écran : sa direction, son lieu de départ, le temps de marche, l'afficher ou non, la retirer.
// Tout est enregistré tout de suite sur le téléphone puis envoyé au serveur (et renvoyé s'il ne répond pas).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { delayText, Device, ExtraStop, Line, MAIN_STOP_ID, patchLine, Place, removeLine, Station, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuRow, Row, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { t } from "@/src/i18n";
import { useLabo } from "@/src/labo";
import { fonts, makeStyles, useTheme } from "@/src/theme";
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
  const { colors } = useTheme();
  const router = useRouter();
  const { data: dev } = useDevice();
  const { v } = useMetro();
  const [labo] = useLabo();
  // la ligne telle qu'elle est maintenant (et pas telle qu'à l'ouverture) : « Depuis », la marche… changent sous les yeux
  const line = opened ? (screenLines(dev).find((l) => l.id === opened.id) ?? opened) : null;
  if (!line) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  // la marche mesurée par le serveur, depuis le lieu de départ de la ligne (« Trop loin à pied » au-delà de 2,5 km)
  const entry = (v?.transit ?? []).find((e) => e.id === line.id);
  const margin = dev?.profiles?.home?.margin ?? 0;
  const measured = entry?.too_far ? t("Trop loin à pied") : entry?.walk_total != null ? `${Math.max(1, entry.walk_total - margin)} min · ${t("calculé")}` : t("Calculé");
  const changeDirection = () => {
    // même parcours que pour ajouter une ligne : la ligne garde son identifiant, elle est simplement remplacée
    Object.assign(draft, { profileKey: "home", address: null, station: line.station, line: line.line, direction: line.direction, both_directions: line.both, extra: true, placeId: line.placeId, placeEdit: null, lineId: line.id });
    onClose();
    router.push("/setup/direction");
  };
  return (
    <Sheet visible title={`${line.line.code} · ${line.station.name}`} onClose={onClose} testID="line-sheet">
      <View style={s.head}>
        <LineBadge line={line.line} />
        <View style={{ flex: 1 }}>
          <Text style={s.station} numberOfLines={1}>{line.station.name}</Text>
          <Text style={s.dir} numberOfLines={1}>{line.both ? t("Les deux directions") : `→ ${line.direction ?? ""}`}</Text>
        </View>
      </View>
      <Group>
        <Row testID="line-direction" icon="arrow-left-right" tint={TINT.blue} label="Direction" value={line.both ? "Les deux" : line.direction ?? ""} onPress={changeDirection} />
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
          value={line.walk}
          valueLabel={line.walk ? `${line.walk} min` : measured}
          options={WALK_OPTIONS.map((m) => ({ value: m, label: m ? `${m} min` : t("Calculé d’après la distance"), sub: m ? undefined : measured }))}
          onChange={(v) => patchLine(line.id, { walk_minutes: v })}
        />
        <ToggleRow testID="line-visible" icon="monitor" tint={TINT.blue} label="Sur l’écran" sub={line.visible ? undefined : "Gardée en réserve"} value={line.visible} onChange={(v) => patchLine(line.id, { visible: v })} />
      </Group>
      {/* 10.0 (Labo, « Prévision du retard ») : le retard habituel de ce créneau, d'après les passages des dernières semaines */}
      {labo.delay_forecast && entry?.delay_hint ? (
        <Group footer="Labo · Estimé d’après les passages en direct notés à cette heure, ces dernières semaines.">
          <Row testID="line-delay" icon="hourglass" tint={TINT.orange} label="Retard habituel" sub={delayText(entry) ?? undefined} value={`${entry.delay_hint.minutes} min`} chevron={false} />
        </Group>
      ) : null}
      {/* 10.0 : la fiche horaire de cette ligne à cette station (semaine, samedi, dimanche) */}
      <Group>
        <Row testID="line-timetable" icon="table-2" tint={TINT.teal} label="Fiche horaire" onPress={() => (onClose(), router.push(`/horaires?line=${encodeURIComponent(line.id)}` as any))} />
      </Group>
      <Group>
        <Row
          testID="line-remove"
          label="Retirer cette ligne"
          danger
          chevron={false}
          onPress={() =>
            iosAlert(t("Retirer cette ligne ?"), `${line.line.code} · ${line.station.name}`, [
              { text: t("Annuler"), style: "cancel" },
              { text: t("Retirer"), style: "destructive", onPress: () => { removeLine(line.id).catch(() => undefined); onClose(); } },
            ])
          }
        />
      </Group>
      <View style={s.note}>
        <Lucide name="circle-check" size={14} color={colors.muted} />
        <Text style={s.noteText}>{t("Enregistré sur le téléphone, envoyé à l’écran dès que possible.")}</Text>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4, paddingBottom: 4 },
  station: { fontFamily: fonts.semibold, fontSize: 18, color: c.onSurface },
  dir: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  note: { flexDirection: "row", alignItems: "center", gap: 6, justifyContent: "center", paddingVertical: 10 },
  noteText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
}));
