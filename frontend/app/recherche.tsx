// Chercher n'importe quelle station, ligne ou ville : métro, RER, tram, bus — Île-de-France, Nancy, Nice, Menton, Lyon, Marseille, Milan, Suisse.
// Une station → ses lignes → la direction → elle s'ajoute à l'écran (avec le temps de marche depuis le lieu choisi).
import Lucide from "@react-native-vector-icons/lucide";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddressResult, Line, lineStations, MODE_LABEL, searchAddress, searchStations, SearchLine, SearchStation, stationLines, TransitMode, useDevice } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge } from "@/src/components/ui";
import { draft, startLineDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { PLACE_TINT } from "@/src/places";
import { fonts, makeStyles, useTheme } from "@/src/theme";

// Stations fantômes du métro parisien : fermées, on ne peut pas y monter… (une petite surprise)
const GHOSTS: Record<string, string> = {
  arsenal: "Arsenal (ligne 5) est fermée depuis 1939. Les rames y passent sans s’arrêter.",
  champdemars: "Champ de Mars (ligne 8) dort depuis 1939, entre La Motte-Picquet et École Militaire.",
  croixrouge: "Croix-Rouge (ligne 10) n’a plus vu un voyageur depuis 1939.",
  saintmartin: "Saint-Martin (lignes 8 et 9) : fermée en 1939, elle a servi d’abri pendant la guerre.",
  haxo: "Haxo n’a jamais ouvert : aucun escalier ne mène à ses quais.",
  portemolitor: "Porte Molitor a été construite… pour un stade. Elle n’a jamais accueilli personne.",
  martinnadaud: "Martin Nadaud a été absorbée par Gambetta en 1969.",
  // quelques clins d'œil
  poudlard: "Voie 9 ¾ : c’est à Londres, gare de King’s Cross. Prenez de l’élan vers le mur entre les voies 9 et 10.",
  hogwarts: "Platform 9 ¾ : King’s Cross, London. Aucun RER n’y va… pour l’instant.",
  voie934: "Voie 9 ¾ : c’est à Londres, gare de King’s Cross. Prenez de l’élan vers le mur entre les voies 9 et 10.",
  zazie: "Zazie voulait tant prendre le métro… il était en grève. Ici, il roule : choisissez votre ligne.",
  nullepart: "Direction Nulle part : très demandée le lundi matin. Aucune ligne ne la dessert, heureusement.",
  // 5.0 : de nouvelles villes, de nouveaux fantômes
  ficelle: "La « ficelle » de la rue Terme, à Lyon (1862), fut l’un des tout premiers funiculaires du monde. Son tunnel sert aujourd’hui aux voitures.",
  quai934: "Voie 9 ¾ : c’est à Londres, gare de King’s Cross. Prenez de l’élan vers le mur entre les voies 9 et 10.",
  atlantide: "Atlantide : station engloutie, desservie par aucune ligne. Essayez plutôt « Vieux-Port », à Marseille.",
};
const norm = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const km = (m: number | null) => (m == null ? "" : m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(".", ",")} km`);
const MODE_ICON: Record<TransitMode, string> = { metro: "train-front-tunnel", rer: "train-front", train: "train-track", tram: "tram-front", bus: "bus" };

export default function Search() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ place?: string }>();
  const { data: device } = useDevice();
  const places = device?.places ?? [];
  const [placeId, setPlaceId] = useState<string | null>(params.place ?? places[0]?.id ?? null);
  const place = places.find((p) => p.id === placeId) ?? null;
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  const [station, setStation] = useState<SearchStation | { id: string; name: string; lat: number; lon: number; preLine?: Line } | null>(null);
  const [line, setLine] = useState<SearchLine | null>(null);
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 450);
    return () => clearTimeout(h);
  }, [q]);
  // sans lieu choisi : l'adresse de l'écran, pour mettre d'abord ce qui est près de chez soi
  const lat = place?.address.lat ?? device?.address?.lat ?? undefined, lon = place?.address.lon ?? device?.address?.lon ?? undefined;
  const res = useQuery({
    queryKey: ["search", deb, lat, lon],
    enabled: norm(deb).length >= 2,
    queryFn: () => searchStations(deb, lat, lon),
    staleTime: 5 * 60000,
    placeholderData: keepPreviousData, // on garde la liste pendant qu'on tape
    retry: 2,
  });
  const addr = useQuery({ queryKey: ["search-addr", deb], enabled: deb.length >= 3, queryFn: () => searchAddress(deb), staleTime: 60000, placeholderData: keepPreviousData });
  const ghost = GHOSTS[norm(deb)];
  const stations = res.data?.stations ?? [];
  const lines = res.data?.lines ?? [];
  const addresses = (addr.data ?? []).slice(0, 3);
  const nothing = res.isSuccess && !stations.length && !lines.length && !addresses.length && !ghost;

  const pickAddress = (a: AddressResult) => {
    startLineDraft(null);
    draft.address = { label: a.label, city: a.city, lat: a.lat, lon: a.lon };
    draft.placeId = place?.id ?? null;
    router.push("/setup/station");
  };

  return (
    <View style={[s.page, { backgroundColor: g.page, paddingTop: insets.top }]} testID="search-page">
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={s.back} testID="search-back">
          <Lucide name="chevron-left" size={26} color={colors.brandPrimary} />
        </Pressable>
        <View style={[s.field, { backgroundColor: colors.surfaceTertiary }]}>
          <Lucide name="search" size={18} color={colors.muted} />
          <TextInput
            testID="search-input"
            autoFocus
            value={q}
            onChangeText={setQ}
            placeholder={t("Station, ligne, ville…")}
            placeholderTextColor={colors.muted}
            style={[s.input, { color: colors.onSurface }]}
            returnKeyType="search"
            autoCorrect={false}
          />
          {q ? (
            <Pressable onPress={() => setQ("")} hitSlop={8}>
              <Lucide name="circle-x" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {places.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ flexGrow: 0 }}>
          <Text style={s.chipsLabel}>{t("Depuis")}</Text>
          {places.map((p) => {
            const on = p.id === placeId;
            const tint = PLACE_TINT[p.icon] ?? colors.brandPrimary;
            return (
              <Pressable key={p.id} onPress={() => setPlaceId(on ? null : p.id)} style={[s.chip, { backgroundColor: on ? tint : g.card }]}>
                <Lucide name={p.icon as any} size={14} color={on ? "#FFFFFF" : tint} />
                <Text style={[s.chipText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{p.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 30 }]}>
        {!deb ? (
          <View style={s.hint}>
            <Lucide name="map" size={34} color={colors.border} />
            <Text style={s.hintText}>{t("Essayez « Abbesses », « RER B », « Washington Foch », « Bellecour », « Duomo » ou « Lyon ».")}</Text>
          </View>
        ) : null}
        {res.isFetching && !stations.length ? <ActivityIndicator color={colors.muted} style={{ marginTop: 30 }} /> : null}
        {res.isError && !stations.length ? (
          <View style={s.hint} testID="search-error">
            <Lucide name="wifi-off" size={30} color={colors.border} />
            <Text style={s.hintText}>{t("Le serveur ne répond pas. Il se réveille peut-être : réessayez dans quelques secondes.")}</Text>
            <Pressable onPress={() => res.refetch()} style={[s.retryBtn, { backgroundColor: g.card }]} testID="search-retry">
              <Text style={[s.retryText, { color: colors.brandPrimary }]}>{t("Réessayer")}</Text>
            </Pressable>
          </View>
        ) : null}
        {ghost ? (
          <View style={[s.ghost, { backgroundColor: g.card }]} testID="search-ghost">
            <Text style={s.ghostEmoji}>👻</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.ghostTitle}>{t("Station fantôme")}</Text>
              <Text style={s.ghostText}>{t(ghost)}</Text>
            </View>
          </View>
        ) : null}
        {lines.length ? <Text style={s.head}>{t("Lignes")}</Text> : null}
        {lines.length ? (
          <View style={[s.card, { backgroundColor: g.card }]}>
            {lines.map((l, i) => (
              <React.Fragment key={l.id}>
                <Pressable testID={`search-line-${i}`} onPress={() => setLine(l)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <LineBadge line={l} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{l.name || `${MODE_LABEL[l.mode ?? "metro"]} ${l.code}`}</Text>
                    <Text style={s.rowSub}>{l.network_label}</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.border} />
                </Pressable>
                {i < lines.length - 1 ? <View style={s.sep} /> : null}
              </React.Fragment>
            ))}
          </View>
        ) : null}
        {stations.length ? <Text style={s.head}>{t("Stations et arrêts")}</Text> : null}
        {stations.length ? (
          <View style={[s.card, { backgroundColor: g.card }]}>
            {stations.map((st, i) => (
              <React.Fragment key={st.id}>
                <Pressable testID={`search-station-${i}`} onPress={() => setStation(st)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <View style={[s.pin, { backgroundColor: colors.brandHalo }]}>
                    <Lucide name={(MODE_ICON[st.modes[0]] ?? "map-pin") as any} size={18} color={colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{st.name}</Text>
                    <View style={s.badges}>
                      {st.lines.slice(0, 7).map((l) => <LineBadge key={l.id} line={l} />)}
                      {!st.lines.length ? <Text style={s.rowSub}>{[st.city, st.network_label].filter(Boolean).join(" · ")}</Text> : null}
                    </View>
                  </View>
                  {st.distance_m != null ? <Text style={s.dist}>{km(st.distance_m)}</Text> : null}
                </Pressable>
                {i < stations.length - 1 ? <View style={s.sep} /> : null}
              </React.Fragment>
            ))}
          </View>
        ) : null}
        {addresses.length ? <Text style={s.head}>{t("Villes et adresses")}</Text> : null}
        {addresses.length ? (
          <View style={[s.card, { backgroundColor: g.card }]}>
            {addresses.map((a, i) => (
              <React.Fragment key={a.id}>
                <Pressable testID={`search-address-${i}`} onPress={() => pickAddress(a)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <View style={[s.pin, { backgroundColor: colors.surfaceTertiary }]}>
                    <Lucide name="map-pin" size={18} color={colors.muted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{a.street || a.label}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{t("Les stations autour")} · {a.city}</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.border} />
                </Pressable>
                {i < addresses.length - 1 ? <View style={s.sep} /> : null}
              </React.Fragment>
            ))}
          </View>
        ) : null}
        {nothing ? <Text style={s.none}>{t("Rien trouvé. Vérifiez l’orthographe, ou cherchez la ville.")}</Text> : null}
        {res.data?.demo ? <Text style={s.none}>{t("Démonstration : sans clé PRIM, seules quelques stations de Paris sont connues.")}</Text> : null}
      </ScrollView>
      <StationSheet station={station} place={place ? { id: place.id, lat: place.address.lat, lon: place.address.lon } : null} onClose={() => setStation(null)} />
      <LineStationsSheet line={line} onPick={(st) => { const l = line; setLine(null); setStation({ ...st, preLine: l ?? undefined }); }} onClose={() => setLine(null)} />
    </View>
  );
}

// Les lignes d'une station : on en touche une pour choisir sa direction
function StationSheet({ station, place, onClose }: { station: (SearchStation | { id: string; name: string; lat: number; lon: number; preLine?: Line }) | null; place: { id: string; lat: number; lon: number } | null; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const q = useQuery({
    queryKey: ["station-lines", station?.id, place?.lat],
    enabled: !!station,
    queryFn: () => stationLines(station!.id, place?.lat, place?.lon, station!.name),
  });
  const st = q.data?.station;
  const pre = station && "preLine" in station ? station.preLine : undefined;
  const pick = (l: Line) => {
    if (!st) return;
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
          <Text style={s.rowSub}>{t("Touchez une ligne pour choisir sa direction.")}</Text>
        </View>
      ) : null}
    </Sheet>
  );
}

// Les stations d'une ligne cherchée par son numéro
function LineStationsSheet({ line, onPick, onClose }: { line: SearchLine | null; onPick: (st: { id: string; name: string; lat: number; lon: number }) => void; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [f, setF] = useState("");
  const q = useQuery({ queryKey: ["line-stations", line?.id], enabled: !!line, queryFn: () => lineStations(line!.id) });
  const list = (q.data?.stations ?? []).filter((x) => !f || norm(x.name).includes(norm(f)));
  return (
    <Sheet visible={!!line} title={line ? `${MODE_LABEL[line.mode ?? "metro"]} ${line.code}` : ""} onClose={onClose} testID="line-stations">
      <View style={[s.field, { backgroundColor: colors.surfaceTertiary, marginBottom: 10 }]}>
        <Lucide name="search" size={16} color={colors.muted} />
        <TextInput value={f} onChangeText={setF} placeholder={t("Filtrer les stations")} placeholderTextColor={colors.muted} style={[s.input, { color: colors.onSurface }]} />
      </View>
      {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 20 }} /> : null}
      <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
        {list.map((st) => (
          <Pressable key={st.id} onPress={() => onPick(st)} style={({ pressed }) => [s.stRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <Text style={s.rowTitle} numberOfLines={1}>{st.name}</Text>
          </Pressable>
        ))}
        {q.isSuccess && !list.length ? <Text style={s.none}>{t("Aucune station")}</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 8 },
  back: { width: 34, height: 40, alignItems: "center", justifyContent: "center" },
  field: { flex: 1, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 17, paddingVertical: 0 },
  chips: { paddingHorizontal: 16, gap: 8, alignItems: "center", paddingBottom: 8 },
  chipsLabel: { fontFamily: fonts.medium, fontSize: 13, color: c.muted, marginRight: 2, flexShrink: 0 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16 },
  chipText: { fontFamily: fonts.medium, fontSize: 14 },
  content: { paddingHorizontal: 16 },
  hint: { alignItems: "center", gap: 12, paddingTop: 50, paddingHorizontal: 30 },
  hintText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
  retryBtn: { height: 40, paddingHorizontal: 20, borderRadius: 20, justifyContent: "center" },
  retryText: { fontFamily: fonts.semibold, fontSize: 15 },
  head: { marginTop: 20, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  card: { borderRadius: 16, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 58 },
  rowTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  pin: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4, alignItems: "center" },
  dist: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  sep: { height: 0.5, marginLeft: 62, backgroundColor: c.border },
  none: { marginTop: 24, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.muted, textAlign: "center" },
  ghost: { marginTop: 16, borderRadius: 16, padding: 16, flexDirection: "row", gap: 12, alignItems: "center" },
  ghostEmoji: { fontSize: 34 },
  ghostTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  ghostText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted },
  modeHead: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  lineGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  lineCell: { minWidth: 54, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  stRow: { paddingVertical: 13, paddingHorizontal: 6, borderBottomWidth: 0.5, borderBottomColor: c.border },
}));
