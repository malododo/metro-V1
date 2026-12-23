// Réglages › À propos › Temps réel (10.0) : où les minutes sont en direct, honnêtement. Le nombre des 30 plus grandes
// villes de France qui ont le temps réel, une barre avec le repère de l'objectif (80 %), puis la liste ville par ville :
// en direct (point vert, avec les modes du réseau), bientôt en direct (orange : clé à demander, flux en vérification ou coupé)
// ou horaires prévus (gris). En dessous, « Ailleurs » : les autres villes de France et les réseaux hors de France.
// Les données viennent du serveur (GET /realtime/coverage, backend/realtime.py), qui vérifie les flux lui-même :
// rien n'est compté en direct à la main. Textes traduits dans src/i18n10/tempsreel.ts.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Group, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { type City, COVERAGE_KEY, type Coverage, fetchCoverage, type RealtimeState as State } from "@/src/realtime";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

const MODES: Record<string, string> = { metro: "Métro", rer: "RER", tram: "Tram", bus: "Bus" };
const REASONS: Record<string, string> = {
  key: "Clé gratuite à demander",
  trial: "Branché, en vérification",
  down: "Flux coupé pour l’instant",
};
const COUNTRIES: Record<string, string> = { CH: "Suisse", IT: "Italie", MC: "Monaco", HK: "Hong Kong" };
const STATE_LABEL: Record<State, string> = { live: "Temps réel", soon: "Bientôt en direct", scheduled: "Horaires prévus" };
const LEGEND: Record<State, string> = { live: "temps réel", soon: "bientôt en direct", scheduled: "horaires prévus" };

// « Paris et Île-de-France » : les noms restent ceux des villes, seul « et » se traduit
const cityName = (n: string) => n.split(" et ").join(` ${t("et")} `);

function useDot() {
  const { colors } = useTheme();
  return (st: State) => (st === "live" ? TINT.green : st === "soon" ? TINT.orange : colors.muted);
}

// La phrase sous la barre : ce que deviennent les villes qui ne sont pas (encore) en direct
function noteOf(d: Coverage): string {
  if (d.live >= d.total) return t("Toutes ces villes ont les minutes en direct.");
  if (d.soon && d.scheduled) return t(`${d.soon} bientôt en direct, ${d.scheduled} avec les horaires prévus.`);
  if (d.soon) return t(`${d.soon} bientôt en direct : horaires prévus en attendant.`);
  return t("Les autres villes ont les horaires prévus.");
}

// La barre : la part des villes en direct, et un trait à l'objectif
function Progress({ live, total, goal }: { live: number; total: number; goal: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const part = total ? Math.min(1, live / total) : 0;
  return (
    <View style={s.barWrap} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: live }} testID="realtime-bar">
      <View style={[s.bar, { backgroundColor: colors.surfaceTertiary }]}>
        <View style={[s.fill, { width: `${part * 100}%` as `${number}%`, backgroundColor: TINT.green }]} />
      </View>
      <View style={[s.mark, { left: `${goal * 100}%` as `${number}%`, backgroundColor: colors.onSurface }]} testID="realtime-goal-mark" />
    </View>
  );
}

function CityRow({ c }: { c: City }) {
  const s = useStyles();
  const dot = useDot();
  const right = c.state === "live" ? c.modes.map((m) => t(MODES[m] ?? m)).join(" · ") : t(STATE_LABEL[c.state]);
  const why = c.state === "soon" ? REASONS[c.reason] : undefined;
  return (
    <View style={s.row} testID={`realtime-city-${c.rank}`} accessible accessibilityLabel={`${cityName(c.name)}, ${right}${why ? `, ${t(why)}` : ""}`}>
      <View style={[s.dot, { backgroundColor: dot(c.state) }]} />
      <View style={s.rowMain}>
        <Text style={s.name} numberOfLines={2}>
          {cityName(c.name)}
        </Text>
        {why ? <Text style={s.sub}>{t(why)}</Text> : null}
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
  const [openIt, setOpenIt] = useState(false);
  const { data, isError, isLoading, refetch, isFetching } = useQuery({ queryKey: COVERAGE_KEY, queryFn: fetchCoverage, staleTime: 60_000 });
  const pct = Math.round((data?.goal ?? 0.8) * 100);
  const france = (data?.others.networks ?? []).filter((n) => n.country === "FR");
  // V14 lot 10 (VILLE-01) : l'Italie est comptée à part, comme les autres villes de France
  const italy = (data?.others.networks ?? []).filter((n) => n.country === "IT");
  const italyLive = italy.filter((n) => n.state === "live").length;
  const abroad = (data?.others.networks ?? []).filter((n) => n.country !== "FR" && n.country !== "IT");
  const franceLive = france.filter((n) => n.state === "live").length;
  const checked = data?.checked_at ? new Date(data.checked_at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <SubPage title="Temps réel" back="À propos" testID="settings-realtime">
      {data ? (
        <>
          <View style={[s.hero, { backgroundColor: g.card }]} testID="realtime-summary">
            <View style={s.heroTop}>
              <Text style={s.big} testID="realtime-count">
                {String(data.live)}
              </Text>
              <Text style={s.heroText}>{t(`villes sur ${data.total} · objectif ${pct} %`)}</Text>
            </View>
            <Progress live={data.live} total={data.total} goal={data.goal} />
            <Text style={s.note}>{noteOf(data)}</Text>
          </View>

          <Group title={`Les ${data.total} plus grandes villes`} testID="realtime-cities">
            {data.cities.map((c) => (
              <CityRow key={c.rank} c={c} />
            ))}
          </Group>
          <View style={s.legend} testID="realtime-legend">
            {(["live", "soon", "scheduled"] as State[]).map((st) => (
              <View key={st} style={s.legendItem}>
                <View style={[s.legendDot, { backgroundColor: dot(st) }]} />
                <Text style={s.legendText}>{t(LEGEND[st])}</Text>
              </View>
            ))}
          </View>

          {data.others.total ? (
            <Group title="Ailleurs" testID="realtime-others">
              {france.length ? (
                <Pressable
                  testID="realtime-others-france"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpen(!open)}
                  style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}
                >
                  <View style={[s.dot, { backgroundColor: franceLive ? TINT.green : dot("scheduled") }]} />
                  <View style={s.rowMain}>
                    <Text style={s.name}>{t("Autres villes de France")}</Text>
                  </View>
                  <Text style={s.right}>{t(`${franceLive} sur ${france.length} en direct`)}</Text>
                  <Lucide name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
              ) : null}
              {open ? (
                <View style={s.chips} testID="realtime-others-list">
                  {france.map((n) => (
                    <View key={n.id} style={[s.chip, { backgroundColor: colors.surfaceTertiary }]} accessible accessibilityLabel={`${n.label.split(" · ")[0]}, ${t(STATE_LABEL[n.state])}`}>
                      <View style={[s.legendDot, { backgroundColor: dot(n.state) }]} />
                      <Text style={s.chipText} numberOfLines={1}>
                        {n.label.split(" · ")[0]}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {italy.length ? (
                <Pressable
                  testID="realtime-others-italy"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: openIt }}
                  onPress={() => setOpenIt(!openIt)}
                  style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}
                >
                  <View style={[s.dot, { backgroundColor: italyLive ? TINT.green : dot("scheduled") }]} />
                  <View style={s.rowMain}>
                    <Text style={s.name}>{t("Italie")}</Text>
                  </View>
                  <Text style={s.right}>{t(`${italyLive} sur ${italy.length} en direct`)}</Text>
                  <Lucide name={openIt ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </Pressable>
              ) : null}
              {openIt ? (
                <View style={s.chips} testID="realtime-italy-list">
                  {italy.map((n) => (
                    <View key={n.id} style={[s.chip, { backgroundColor: colors.surfaceTertiary }]} accessible accessibilityLabel={`${n.label.split(" · ")[0]}, ${t(STATE_LABEL[n.state])}`}>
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
                    {COUNTRIES[n.country ?? ""] && COUNTRIES[n.country ?? ""] !== n.label.split(" · ")[0] ? <Text style={s.sub}>{t(COUNTRIES[n.country ?? ""])}</Text> : null}
                  </View>
                  <Text style={[s.right, n.state === "soon" && { color: TINT.orange }]}>{t(STATE_LABEL[n.state])}</Text>
                </View>
              ))}
            </Group>
          ) : null}

          <Text style={[s.foot, { color: colors.muted }]} testID="realtime-foot">
            {t("Les minutes en direct viennent des réseaux eux-mêmes, en données ouvertes. Villes : INSEE, unités urbaines 2020.")}
            {italy.length ? ` ${t("Italie : BusOne (https://busone.app) et les réseaux d’origine ; Rome : Roma Servizi per la Mobilità.")}` : ""}
            {abroad.some((n) => n.country === "HK") ? ` ${t("Hong Kong : data.gov.hk (MTR, KMB, Citybus, Transport Department).")}` : ""}
            {checked ? ` ${t(`Vérifié à ${checked}.`)}` : ""}
          </Text>
        </>
      ) : isError ? (
        <View style={[s.hero, { backgroundColor: g.card, alignItems: "center" }]} testID="realtime-error">
          <Lucide name="cloud-off" size={28} color={colors.muted} />
          <Text style={[s.heroText, { textAlign: "center" }]}>{t("Serveur injoignable")}</Text>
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
  hero: { marginTop: 18, borderRadius: radii.card, padding: 20, gap: 12 },
  heroTop: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 8 },
  big: { fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.6, color: c.onSurface },
  heroText: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  barWrap: { height: 18, justifyContent: "center" },
  bar: { height: 8, borderRadius: radii.round, overflow: "hidden" },
  fill: { height: 8, borderRadius: radii.round },
  mark: { position: "absolute", top: 0, bottom: 0, width: 2, marginLeft: -1, borderRadius: radii.round },
  note: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  row: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  rowMain: { flex: 1, gap: 2 },
  dot: { width: 10, height: 10, borderRadius: radii.round },
  name: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  right: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, textAlign: "right", maxWidth: "45%" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4, paddingHorizontal: 16, paddingTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: radii.round },
  legendText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 16, paddingBottom: 14, paddingTop: 4 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 28, borderRadius: radii.round },
  chipText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.onSurface },
  foot: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18 },
  loading: { paddingTop: 60, alignItems: "center" },
}));
