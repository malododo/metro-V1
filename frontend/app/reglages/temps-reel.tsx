// Réglages › À propos › Temps réel (10.0) : où les minutes sont en direct, honnêtement. Le nombre des 30 plus grandes
// villes de France qui ont le temps réel, une barre avec le repère de l'objectif (80 %), puis la liste ville par ville :
// en direct (vert, avec les modes du réseau), bientôt (orange : clé à créer, flux en vérification ou coupé) ou horaires
// prévus (gris). En dessous, les autres villes de France et les réseaux hors de France.
// Les données viennent du serveur (GET /realtime/coverage, backend/realtime.py), qui vérifie les flux lui-même.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { api } from "@/src/api";
import { Group, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type State = "live" | "soon" | "scheduled";
type Net = { id: string; label: string; state: State; reason: string; country?: string };
type City = { rank: number; name: string; population: number; modes: string[]; state: State; reason: string; networks: Net[] };
export type Coverage = {
  total: number;
  live: number;
  soon: number;
  scheduled: number;
  goal: number;
  goal_count: number;
  reached: boolean;
  cities: City[];
  others: { total: number; live: number; france: number; networks: Net[] };
  keys: { env: string; set: boolean }[];
  source: string;
  checked_at: string;
};

const MODES: Record<string, string> = { metro: "Métro", rer: "RER", tram: "Tram", bus: "Bus" };
const REASONS: Record<string, string> = {
  key: "Clé gratuite à créer",
  trial: "Branché, en vérification",
  down: "Flux coupé pour l’instant",
};
const COUNTRIES: Record<string, string> = { CH: "Suisse", IT: "Italie", MC: "Monaco" };

function useDot() {
  const { colors } = useTheme();
  return (st: State) => (st === "live" ? TINT.green : st === "soon" ? TINT.orange : colors.border);
}

// La barre : la part des villes en direct, et un trait à l'objectif
function Progress({ live, total, goal }: { live: number; total: number; goal: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const part = total ? Math.min(1, live / total) : 0;
  return (
    <View style={s.barWrap} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: live }}>
      <View style={[s.bar, { backgroundColor: colors.surfaceTertiary }]}>
        <View style={[s.fill, { width: `${part * 100}%` as `${number}%`, backgroundColor: TINT.green }]} />
      </View>
      <View style={[s.mark, { left: `${goal * 100}%` as `${number}%`, backgroundColor: colors.onSurface }]} />
    </View>
  );
}

function CityRow({ c }: { c: City }) {
  const s = useStyles();
  const dot = useDot();
  const right = c.state === "live" ? c.modes.map((m) => t(MODES[m] ?? m)).join(" · ") : c.state === "soon" ? t("Bientôt") : t("Horaires prévus");
  const why = c.state === "soon" ? REASONS[c.reason] : undefined;
  return (
    <View style={s.row} testID={`realtime-city-${c.rank}`} accessible accessibilityLabel={`${t(c.name)}, ${right}`}>
      <View style={[s.dot, { backgroundColor: dot(c.state) }]} />
      <View style={s.rowMain}>
        <Text style={s.name} numberOfLines={2}>
          {c.name}
        </Text>
        {why ? <Text style={s.sub}>{why}</Text> : null}
      </View>
      <Text style={[s.right, c.state === "soon" && { color: TINT.orange }]} numberOfLines={2}>
        {right}
      </Text>
    </View>
  );
}

export default function RealtimePage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const dot = useDot();
  const [open, setOpen] = useState(false);
  const { data, isError, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["realtime-coverage"],
    queryFn: () => api<Coverage>("/realtime/coverage"),
    staleTime: 60_000,
  });
  const pct = Math.round((data?.goal ?? 0.8) * 100);
  const france = (data?.others.networks ?? []).filter((n) => n.country === "FR");
  const abroad = (data?.others.networks ?? []).filter((n) => n.country !== "FR");
  const franceLive = france.filter((n) => n.state === "live").length;
  const checked = data?.checked_at ? new Date(data.checked_at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <SubPage title="Temps réel" back="À propos" testID="settings-realtime">
      {data ? (
        <>
          <View style={[s.hero, { backgroundColor: g.card }]} testID="realtime-summary">
            <View style={s.heroTop}>
              <Text style={s.big}>{String(data.live)}</Text>
              <Text style={s.heroText}>{`villes sur ${data.total} · objectif ${pct} %`}</Text>
            </View>
            <Progress live={data.live} total={data.total} goal={data.goal} />
            <Text style={s.note}>{data.live >= data.total ? "Toutes ces villes ont les minutes en direct." : "Les autres villes ont les horaires prévus."}</Text>
          </View>

          <Group title={`Les ${data.total} plus grandes villes`} testID="realtime-cities">
            {data.cities.map((c) => (
              <CityRow key={c.rank} c={c} />
            ))}
          </Group>
          <View style={s.legend}>
            {(["live", "soon", "scheduled"] as State[]).map((st) => (
              <View key={st} style={s.legendItem}>
                <View style={[s.legendDot, { backgroundColor: dot(st) }]} />
                <Text style={s.legendText}>{st === "live" ? "temps réel" : st === "soon" ? "en cours" : "horaires prévus"}</Text>
              </View>
            ))}
          </View>

          {data.others.total ? (
            <Group title="Ailleurs" testID="realtime-others">
              {france.length ? (
                <Pressable testID="realtime-others-france" onPress={() => setOpen(!open)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <View style={[s.dot, { backgroundColor: franceLive ? TINT.green : dot("scheduled") }]} />
                  <View style={s.rowMain}>
                    <Text style={s.name}>Autres villes de France</Text>
                  </View>
                  <Text style={s.right}>{`${franceLive} sur ${france.length}`}</Text>
                  <Lucide name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
              ) : null}
              {open ? (
                <View style={s.chips} testID="realtime-others-list">
                  {france.map((n) => (
                    <View key={n.id} style={[s.chip, { backgroundColor: colors.surfaceTertiary }]}>
                      <View style={[s.legendDot, { backgroundColor: dot(n.state) }]} />
                      <Text style={s.chipText} numberOfLines={1}>
                        {n.label.split(" · ")[0]}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {abroad.map((n) => (
                <View key={n.id} style={s.row} testID={`realtime-abroad-${n.id}`}>
                  <View style={[s.dot, { backgroundColor: dot(n.state) }]} />
                  <View style={s.rowMain}>
                    <Text style={s.name}>{n.label.split(" · ")[0]}</Text>
                    {COUNTRIES[n.country ?? ""] ? <Text style={s.sub}>{COUNTRIES[n.country ?? ""]}</Text> : null}
                  </View>
                  <Text style={s.right}>{n.state === "live" ? "Temps réel" : n.state === "soon" ? "Bientôt" : "Horaires prévus"}</Text>
                </View>
              ))}
            </Group>
          ) : null}

          <Text style={[s.foot, { color: colors.muted }]}>
            {t("Les minutes en direct viennent des réseaux eux-mêmes, en données ouvertes. Villes : INSEE, unités urbaines 2020.")}
            {checked ? ` ${t(`Mis à jour à ${checked}`)}` : ""}
          </Text>
        </>
      ) : isError ? (
        <View style={[s.hero, { backgroundColor: g.card, alignItems: "center" }]} testID="realtime-error">
          <Lucide name="cloud-off" size={28} color={colors.muted} />
          <Text style={[s.heroText, { textAlign: "center" }]}>Serveur injoignable</Text>
          <View style={{ alignSelf: "stretch", marginTop: 8 }}>
            <PrimaryButton testID="realtime-retry" label="Réessayer" loading={isFetching} onPress={() => refetch()} />
          </View>
        </View>
      ) : (
        <View style={s.loading} testID="realtime-loading">
          {isLoading ? <ActivityIndicator color={colors.muted} /> : null}
        </View>
      )}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: 22, padding: 20, gap: 12 },
  heroTop: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 8 },
  big: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.6, color: c.onSurface },
  heroText: { fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  barWrap: { height: 18, justifyContent: "center" },
  bar: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  mark: { position: "absolute", top: 0, bottom: 0, width: 2, marginLeft: -1, borderRadius: 1 },
  note: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  row: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  rowMain: { flex: 1, gap: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  right: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textAlign: "right", maxWidth: "45%" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 14, paddingHorizontal: 16, paddingTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 16, paddingBottom: 14, paddingTop: 2 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 28, borderRadius: 14 },
  chipText: { fontFamily: fonts.regular, fontSize: 13, color: c.onSurface },
  foot: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  loading: { paddingTop: 60, alignItems: "center" },
}));
