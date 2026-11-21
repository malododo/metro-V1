import Lucide from "@react-native-vector-icons/lucide";
import { useQueries } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { TransitLoader } from "@/src/components/TransitLoader";
import { api, MODE_LABEL, Station, TRANSIT_MODES, TransitMode, useDevice, walkMinutes } from "@/src/api";
import { t } from "@/src/i18n";
import { DemoLabel, LineBadge, PrimaryButton, SelectionCircle, SetupScaffold } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

export default function StationStep() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const addr = draft.address;
  const [selected, setSelected] = useState<string | null>(draft.station?.id ?? null);
  const [mode, setMode] = useState<TransitMode>(draft.mode);

  const { data: device } = useDevice();
  const place = (device?.places ?? []).find((p) => p.id === draft.placeId);
  // 7.0 : tous les modes d'un coup (le bus juste en bas de chez soi n'est plus caché derrière l'onglet Métro) ; chaque
  // onglet dit combien il y a d'arrêts, et l'on arrive sur le mode le plus proche qui en a
  const all = useQueries({
    queries: TRANSIT_MODES.map((m) => ({
      queryKey: ["nearby", addr?.lat, addr?.lon, m],
      enabled: !!addr,
      queryFn: () =>
        api<{ demo: boolean; loading?: boolean; network_label?: string; stations: Station[] }>(`/stations/nearby?lat=${addr!.lat}&lon=${addr!.lon}&mode=${m}`, { timeout: 40000 }),
      // Nancy, Nice : le serveur lit les horaires du réseau une fois par jour (une vingtaine de secondes) : on redemande
      refetchInterval: (query: any) => (query.state.data?.loading ? 4000 : false),
      staleTime: 10 * 60_000,
    })),
  });
  const q = all[TRANSIT_MODES.indexOf(mode)];
  const touched = useRef(!!draft.station); // l'utilisateur a déjà choisi : on ne change pas d'onglet pour lui
  const counts = TRANSIT_MODES.map((_, i) => (all[i].data?.loading ? null : all[i].data?.stations.length ?? null));
  const settled = all.every((x) => x.isSuccess || x.isError);
  useEffect(() => {
    if (touched.current || !settled) return;
    if ((q.data?.stations.length ?? 0) > 0) return;
    // le mode dont l'arrêt le plus proche est le plus près
    let best: { m: TransitMode; d: number } | null = null;
    TRANSIT_MODES.forEach((m, i) => {
      const d = all[i].data?.stations[0]?.distance_m;
      if (d != null && (!best || d < best.d)) best = { m, d };
    });
    touched.current = true;
    if (best) setMode((best as { m: TransitMode }).m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  if (!addr) return <Redirect href="/" />;

  const stations = q.data?.stations ?? [];
  const pick = stations.find((x) => x.id === selected) ?? null;

  const next = () => {
    if (!pick) return;
    if (draft.station?.id !== pick.id) {
      draft.line = pick.lines[0];
      draft.direction = null;
      draft.walk_adjust = 0;
    }
    draft.station = pick;
    draft.mode = mode;
    router.push("/setup/direction");
  };

  return (
    <SetupScaffold
      testID="station-screen"
      step={2}
      title={mode === "bus" ? "Votre arrêt" : mode === "rer" || mode === "train" ? "Votre gare" : "Votre station"}
      description={
        place
          ? t("Les plus proches de « {lieu} ».").replace("{lieu}", place.name)
          : (draft.extra ? t("À ajouter à votre écran. ") : "") +
            (draft.profileKey === "work" ? t("Les trois plus proches de votre travail.") : t("Les trois plus proches de chez vous."))
      }
      footer={<PrimaryButton testID="station-continue-button" label="Continuer" disabled={!pick} onPress={next} />}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.tabs} testID="station-mode-tabs">
        {TRANSIT_MODES.map((m, i) => {
          const on = m === mode;
          const n = counts[i];
          const none = n === 0;
          return (
            <Pressable
              key={m}
              testID={`station-mode-${m}`}
              onPress={() => {
                touched.current = true;
                setMode(m);
                setSelected(null);
              }}
              style={[s.tab, on ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.surfaceSecondary }, none && !on && { opacity: 0.45 }]}
            >
              <Text style={[s.tabText, { color: on ? colors.onBrand : colors.onSurface }]}>{MODE_LABEL[m]}</Text>
              {n ? <Text style={[s.tabCount, { color: on ? colors.onBrand : colors.muted }]}>{n}</Text> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {q.data?.demo ? <DemoLabel /> : null}
        {q.isLoading || q.data?.loading ? (
          <View style={{ marginTop: 40 }}>
            <TransitLoader
              label={q.data?.loading ? t("Lecture des horaires de {réseau} (une seule fois, une vingtaine de secondes)…").replace("{réseau}", q.data.network_label ?? "") : t("Recherche des lignes…")}
              testID="station-loading"
            />
          </View>
        ) : null}
        {q.isError ? (
          <View style={s.empty} testID="station-error">
            <Text style={s.emptyText}>Impossible de charger les stations.</Text>
            <Pressable testID="station-retry-button" onPress={() => q.refetch()} style={s.retry}>
              <Text style={s.retryText}>Réessayer</Text>
            </Pressable>
          </View>
        ) : null}
        {q.isSuccess && !q.data?.loading && !stations.length ? (
          <View style={s.empty} testID="station-empty">
            <Text style={s.emptyText}>
              {mode === "bus" ? "Aucun arrêt de bus" : mode === "rer" ? "Aucune gare RER" : mode === "train" ? "Aucune gare" : mode === "tram" ? "Aucun arrêt de tram" : "Aucune station de métro"} à proximité de cette adresse.
            </Text>
          </View>
        ) : null}
        {stations.map((st, i) => {
          const active = st.id === selected;
          return (
            <Pressable
              key={st.id}
              testID={`station-option-${i}`}
              onPress={() => setSelected(st.id)}
              style={[
                s.card,
                active
                  ? { backgroundColor: colors.selectedCard, borderColor: colors.brandPrimary }
                  : { backgroundColor: colors.surfaceSecondary, borderColor: colors.surfaceSecondary },
              ]}
            >
              <View style={s.nameRow}>
                <Text style={s.name} numberOfLines={1}>
                  {st.name}
                </Text>
                <SelectionCircle selected={active} />
              </View>
              <View style={s.details}>
                <View style={s.lines}>
                  {st.lines.map((l) => (
                    <LineBadge key={l.id} line={l} />
                  ))}
                </View>
                <View style={s.walk}>
                  <Lucide name="footprints" size={15} color={colors.muted} />
                  <Text style={s.walkText}>{walkMinutes(st.distance_m, "normal")} min à pied</Text>
                </View>
              </View>
            </Pressable>
          );
        })}
        {q.isSuccess && !q.data?.loading ? (
          <Pressable testID="station-search" onPress={() => router.push(`/recherche${draft.placeId ? `?place=${draft.placeId}` : ""}` as any)} style={s.searchLink} hitSlop={6}>
            <Lucide name="search" size={17} color={colors.brandPrimary} />
            <Text style={s.retryText}>{t("Chercher une autre station")}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SetupScaffold>
  );
}

const useStyles = makeStyles((c) => ({
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 24, paddingBottom: 12 },
  tab: { height: 38, borderRadius: 19, paddingHorizontal: 16, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: fonts.semibold, fontSize: 15 },
  tabCount: { fontFamily: fonts.medium, fontSize: 13 },
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 12 },
  card: { minHeight: 124, borderRadius: radii.card, borderWidth: 1.5, padding: 20, gap: 16, justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 24 },
  name: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  details: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 24 },
  lines: { flexDirection: "row", gap: 5, flexWrap: "wrap", flex: 1 },
  walk: { flexDirection: "row", alignItems: "center", gap: 4 },
  walkText: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  empty: { alignItems: "center", paddingVertical: 32, gap: 12 },
  emptyText: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center" },
  retry: { height: 44, paddingHorizontal: 20, borderRadius: 20, backgroundColor: c.surfaceSecondary, justifyContent: "center" },
  retryText: { fontFamily: fonts.semibold, fontSize: 17, color: c.brandPrimary },
  searchLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14 },
}));
