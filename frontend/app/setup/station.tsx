import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";

import { TransitLoader } from "@/src/components/TransitLoader";
import { api, MODE_LABEL, Station, TRANSIT_MODES, TransitMode, useDevice, walkMinutes } from "@/src/api";
import { t } from "@/src/i18n";
import { DemoLabel, LineBadge, PrimaryButton, SelectionCircle, SetupScaffold } from "@/src/components/ui";
import { draft } from "@/src/draft";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function StationStep() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const addr = draft.address;
  const [selected, setSelected] = useState<string | null>(draft.station?.id ?? null);
  const [mode, setMode] = useState<TransitMode>(draft.mode);

  const { data: device } = useDevice();
  const place = (device?.places ?? []).find((p) => p.id === draft.placeId);
  const q = useQuery({
    queryKey: ["nearby", addr?.lat, addr?.lon, mode],
    enabled: !!addr,
    queryFn: () =>
      api<{ demo: boolean; loading?: boolean; network_label?: string; stations: Station[] }>(`/stations/nearby?lat=${addr!.lat}&lon=${addr!.lon}&mode=${mode}`, { timeout: 40000 }),
    // Nancy, Nice : le serveur lit les horaires du réseau une fois par jour (une vingtaine de secondes) : on redemande
    refetchInterval: (query) => (query.state.data?.loading ? 4000 : false),
  });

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
      <View style={s.tabs} testID="station-mode-tabs">
        {TRANSIT_MODES.map((m) => {
          const on = m === mode;
          return (
            <Pressable
              key={m}
              testID={`station-mode-${m}`}
              onPress={() => {
                setMode(m);
                setSelected(null);
              }}
              style={[s.tab, on ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.surfaceSecondary }]}
            >
              <Text style={[s.tabText, { color: on ? colors.onBrand : colors.onSurface }]}>{MODE_LABEL[m]}</Text>
            </Pressable>
          );
        })}
      </View>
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
  tab: { flex: 1, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  tabText: { fontFamily: fonts.semibold, fontSize: 15 },
  content: { paddingHorizontal: 24, paddingBottom: 24, gap: 12 },
  card: { minHeight: 124, borderRadius: 20, borderWidth: 1.5, padding: 20, gap: 16, justifyContent: "center" },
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
