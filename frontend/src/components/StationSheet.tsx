// Les lignes d'une station (recherche, carte) : on en touche une pour choisir sa direction, puis elle s'ajoute à l'écran
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Line, MODE_LABEL, SearchStation, stationLines, TransitMode } from "@/src/api";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { draft, startLineDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

const km = (m: number | null) => (m == null ? "" : m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(".", ",")} km`);

// Les lignes d'une station : on en touche une pour choisir sa direction
// onLine (Fiches horaires) : la ligne touchée est rendue à l'appelant au lieu de partir vers le choix de sa direction
export function StationSheet({ station, place, onClose, onLine }: {
  station: (SearchStation | { id: string; name: string; lat: number; lon: number; preLine?: Line }) | null;
  place: { id: string; lat: number; lon: number } | null;
  onClose: () => void;
  onLine?: (st: { id: string; name: string; lat: number; lon: number }, l: Line) => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const q = useQuery({
    queryKey: ["station-lines", station?.id, place?.lat],
    enabled: !!station,
    queryFn: () => stationLines(station!.id, place?.lat, place?.lon, station!.name, station!.lat != null ? { lat: station!.lat, lon: station!.lon } : undefined),
  });
  const st = q.data?.station;
  const pre = station && typeof station === "object" && "preLine" in station ? station.preLine : undefined;
  const pick = (l: Line) => {
    if (!st) return;
    if (onLine) {
      onClose();
      onLine(st, l);
      return;
    }
    startLineDraft(null, l.mode ?? "metro");
    draft.station = st;
    draft.line = l;
    draft.placeId = place?.id ?? null;
    onClose();
    router.push("/setup/direction");
  };
  // une ligne déjà choisie (recherche par numéro) : on va droit à la direction
  useEffect(() => {
    if (pre && st) {
      const l = st.lines.find((x) => x.code === pre.code && x.mode === pre.mode) ?? st.lines.find((x) => x.id === pre.id);
      if (l) pick(l);
    }
  }, [st?.id]);
  const byMode = (["metro", "rer", "train", "tram", "bus"] as TransitMode[]).map((m) => [m, (st?.lines ?? []).filter((l) => (l.mode ?? "metro") === m)] as const).filter(([, ls]) => ls.length);
  return (
    <Sheet visible={!!station} title={station?.name ?? ""} onClose={onClose} testID="station-sheet">
      {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 30 }} /> : null}
      {q.isError ? <Text style={s.none}>{t("Lignes indisponibles pour le moment.")}</Text> : null}
      {st ? (
        <View style={{ gap: 16, paddingBottom: 8 }}>
          {st.distance_m ? (
            <Text style={s.rowSub}>
              {km(st.distance_m)} · {st.walk_minutes} {t("min à pied")}
            </Text>
          ) : null}
          {byMode.map(([m, ls]) => (
            <View key={m} style={{ gap: 8 }}>
              <Text style={s.modeHead}>{t(MODE_LABEL[m])}</Text>
              <View style={s.lineGrid}>
                {ls.map((l) => (
                  <Pressable key={l.id} testID={`sheet-line-${l.code}`} onPress={() => pick(l)} style={[s.lineCell, { backgroundColor: colors.surfaceTertiary }]}>
                    <LineBadge line={l} />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
          {!byMode.length ? <Text style={s.none}>{t("Aucune ligne trouvée à cette station.")}</Text> : null}
          <Text style={s.rowSub}>{t(onLine ? "Touchez une ligne pour voir ses horaires." : "Touchez une ligne pour choisir sa direction.")}</Text>
        </View>
      ) : null}
    </Sheet>
  );
}


const useStyles = makeStyles((c) => ({
  rowSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  none: { marginTop: 24, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.muted, textAlign: "center" },
  modeHead: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  lineGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  lineCell: { minWidth: 54, height: 46, borderRadius: radii.chip, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
}));
