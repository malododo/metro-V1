// Horaires › une gare. V14 (HOR-02, maquettes F2 et F2b validées le 20/12) : les trains tout de suite, dans une liste
// qu'on fait défiler (sans bouton « Afficher plus ») ; l'heure, la destination et la voie alignées en colonnes, sous
// leurs titres ; dessous, la pastille du train et son état (À l'heure, +10 min · 19:26, Supprimé). Une seule pilule
// « Départs | Arrivées » ; le filtre des trains dans une bulle ronde en haut à droite (Tous les trains, RER et
// Transilien, TER et grandes lignes). En bas, le métro et les bus de la gare (leurs prochains passages, F3).
// Un état inconnu ne devient jamais une heure. Données : /gares/board (SNCF en direct, ou CFF en Suisse).
// V14 (HOR-03) : la gare se retrouve aussi par la position de la station ; un échec dit pourquoi, avec « Réessayer ».
import Lucide from "@react-native-vector-icons/lucide";
import { useQueries } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Line, lineNextPassage } from "@/src/api";
import { GlassButton } from "@/src/components/GlassButton";
import { PopMenu, SubPage, useGrouped } from "@/src/components/IosList";
import { SmallBadge } from "@/src/components/SmallBadge";
import { Text } from "@/src/components/TText";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { absentLine, placeTitle, uniqueLines } from "@/src/passages";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { addMinutes, Board, GareRow, sortLines, TrainFilter, trainLine, useGareBoard } from "@/src/trains";

type StationParam = { id: string; name: string; lat?: number; lon?: number; lines?: Line[] };
// les colonnes : la même largeur pour les titres et pour chaque train (sinon rien ne tombe pile sous son titre)
const TIME_W = 58;
const GAP = 12;
const VOIE_W = 48;
const FILTERS: { value: TrainFilter; label: string }[] = [
  { value: "tous", label: "Tous les trains" },
  { value: "rer", label: "RER et Transilien" },
  { value: "grandes", label: "TER et grandes lignes" },
];

/** Les parties du tableau : grandes lignes puis RER quand le serveur les a séparées, sinon un seul tableau. */
function boardParts(rows: GareRow[]) {
  if (!rows.some((r) => r.group)) return [{ gk: "", list: rows }];
  return (["gl", "local"] as const).map((gk) => ({ gk, list: rows.filter((r) => r.group === gk) })).filter((x) => x.list.length);
}

export default function GarePage() {
  const { id: idParam, name, board: b0, station: stParam } = useLocalSearchParams<{ id?: string; name?: string; board?: Board; station?: string }>();
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const station = useMemo(() => {
    try {
      return stParam ? (JSON.parse(stParam) as StationParam) : null;
    } catch {
      return null;
    }
  }, [stParam]);
  const [board, setBoard] = useState<Board>(b0 === "arrivees" ? "arrivees" : "departs");
  const [trains, setTrains] = useState<TrainFilter>("tous");
  const gb = useGareBoard(name ?? station?.name, { id: idParam, at: station, board, trains });
  const green = scheme === "dark" ? ink.greenNight : ink.greenText;
  const orange = scheme === "dark" ? ink.orangeNight : ink.orangeText;
  const arr = board === "arrivees";
  const rows = gb.rows;
  const title = name ?? station?.name ?? t("Gare");
  // le filtre : une bulle en haut à droite, son menu juste dessous (seulement pour les gares SNCF, qui le permettent)
  const fRef = useRef<any>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const canFilter = !!gb.id?.startsWith("sncf:");
  const filter = canFilter ? (
    <View ref={fRef} collapsable={false}>
      <GlassButton
        testID="gare-filter"
        icon="list-filter"
        label={`${t("Filtrer les trains")} · ${t(FILTERS.find((f) => f.value === trains)!.label)}`}
        tint={trains !== "tous" ? colors.brandPrimary : undefined}
        onPress={() => fRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setAnchor({ x, y, w, h }))}
      />
      <PopMenu
        anchor={anchor}
        options={FILTERS}
        value={trains}
        testID="gare-filter-menu"
        onClose={() => setAnchor(null)}
        onSelect={(v) => {
          setAnchor(null);
          setTrains(v);
        }}
      />
    </View>
  ) : undefined;
  // les lignes de la gare : les trains sous le titre, puis le métro, le tram et les bus en bas de la page
  const lines = sortLines((station?.lines ?? []).map((l) => ({ line: l }))).map((x) => x.line);
  const heavy = lines.filter((l) => l.mode !== "bus");
  const others = uniqueLines(lines.filter((l) => l.mode !== "rer" && l.mode !== "train"));
  const shownOthers = others.slice(0, others.some((l) => l.mode !== "bus") ? 6 : 3);
  // les lignes elles-mêmes sont données à la page : le nombre annoncé ici est celui qu'elle montre (HOR-08)
  const openPassages = () =>
    station && router.push(`/horaires?station=${encodeURIComponent(JSON.stringify({ id: station.id, name: station.name, lat: station.lat, lon: station.lon, lines: others }))}&via=gare` as any);
  // V14 (HOR-08, Ermont à 23 h 35 : pas de RER C) : une ligne de la gare absente du tableau dit quand elle repasse
  const absent = !arr && trains === "tous" && gb.data && !gb.data.demo && station
    ? uniqueLines(heavy.filter((l) => (l.mode === "rer" || l.mode === "train") && !rows.some((r) => { const x = trainLine(r.type); return !!x && x.code === l.code && x.mode === l.mode; }) && !!trainLine(l.mode === "rer" ? `RER ${l.code}` : l.code))).slice(0, 4)
    : [];
  const nexts = useQueries({
    queries: absent.map((l) => ({ queryKey: ["next-passage", station!.id, l.id, ""], queryFn: () => lineNextPassage(station!.id, l.id, ""), staleTime: 5 * 60000, retry: 1 })),
  });
  const gone = absent.map((l, i) => ({ line: l, text: absentLine(nexts[i]?.data) })).filter((x) => x.text);

  return (
    <SubPage title={title} back="Horaires" testID="gare-board" right={filter}>
      {heavy.length ? (
        <View style={s.badges} testID="gare-lines">
          {heavy.slice(0, 10).map((l) => (
            <SmallBadge key={l.id} line={l} size={22} />
          ))}
        </View>
      ) : null}
      <View style={{ marginTop: 16 }}>
        <Segmented
          testID="gare-tab"
          value={board}
          onChange={setBoard}
          options={[
            { value: "departs" as const, label: t("Départs") },
            { value: "arrivees" as const, label: t("Arrivées") },
          ]}
        />
      </View>
      {gone.length ? (
        <View style={[s.card, { backgroundColor: g.card, marginTop: 14 }]} testID="gare-absent">
          {gone.map((x, i) => (
            <View key={x.line.id} style={[s.gone, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]} testID={`gare-absent-${x.line.code}`}>
              <SmallBadge line={x.line} size={26} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.linkTitle}>{x.line.mode === "rer" ? `RER ${x.line.code}` : `${t("Ligne")} ${x.line.code}`}</Text>
                <Text style={s.goneText}>{t(x.text!)}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {gb.why && !rows.length ? null : <View style={s.head}>
        <Text style={[s.headText, { width: TIME_W }]}>{t("Heure")}</Text>
        <Text style={[s.headText, { flex: 1, marginLeft: GAP }]} numberOfLines={1}>{t(arr ? "Provenance" : "Destination")}</Text>
        <Text style={[s.headText, { width: VOIE_W, textAlign: "center" }]}>{t("Voie")}</Text>
      </View>}
      {gb.loading ? (
        <View style={s.wait}>
          <ActivityIndicator color={colors.muted} />
        </View>
      ) : null}
      {!gb.loading && gb.why && !rows.length ? (
        <View style={[s.card, s.fail, { backgroundColor: g.card }]} testID="gare-fail">
          <Text style={s.failTitle}>{t(gb.why === "notfound" ? "Pas de tableau pour cette gare" : "La gare ne répond pas")}</Text>
          <Text style={s.failText}>
            {t(gb.why === "notfound" ? "La SNCF ne la connaît pas sous ce nom." : arr ? "Les arrivées ne sont pas disponibles pour l’instant." : "Les départs ne sont pas disponibles pour l’instant.")}
          </Text>
          <Pressable testID="gare-retry" onPress={() => gb.refetch()} hitSlop={8} style={({ pressed }) => [s.retry, pressed && { opacity: 0.6 }]}>
            <Text style={[s.retryText, { color: colors.brandPrimary }]}>{t("Réessayer")}</Text>
          </Pressable>
        </View>
      ) : null}
      {rows.length ? (
        // V14 (TRAIN-02, 21/12) : quand la gare a des grandes lignes et des RER, deux tableaux, chacun sous son titre
        boardParts(rows).map(({ gk, list }) => (
          <React.Fragment key={gk || "all"}>
            {gk ? (
              <Text style={[s.group, { marginTop: gk === "gl" ? 6 : 22 }]} testID={`gare-group-${gk}`}>
                {t(gk === "gl" ? "Grandes lignes et TER" : "RER et Transilien")}
              </Text>
            ) : null}
        <View style={[s.card, { backgroundColor: g.card }]} testID={gk ? `gare-rows-${gk}` : "gare-rows"}>
          {list.map((r, i) => {
            const late = !r.cancelled && r.delay > 0;
            const state = r.cancelled ? t("Supprimé") : late ? `+${r.delay} min · ${addMinutes(r.time, r.delay)}` : t("À l’heure");
            const tone = r.cancelled ? colors.error : late ? orange : green;
            const tl = trainLine(r.type);
            return (
              <React.Fragment key={`${r.time}-${r.number}-${i}`}>
                {i ? <View style={s.sep} /> : null}
                <View style={s.row} testID={`gare-row-${i}`}>
                  <Text style={[s.time, r.cancelled && s.struck]}>{r.time}</Text>
                  <View style={{ flex: 1, minWidth: 0, marginLeft: GAP }}>
                    <Text style={[s.dest, r.cancelled && s.struck]} numberOfLines={1}>
                      {r.dest}
                    </Text>
                    <View style={s.subRow}>
                      {tl ? <SmallBadge line={tl} size={17} /> : r.type ? <Text style={s.kind} numberOfLines={1}>{r.type}</Text> : null}
                      <Text style={[s.state, { color: tone }]} numberOfLines={1}>{state}</Text>
                    </View>
                  </View>
                  <View style={{ width: VOIE_W, alignItems: "center" }}>
                    {r.platform ? (
                      <View style={[s.voie, { borderColor: colors.onSurface }]}>
                        <Text style={s.voieText} numberOfLines={1}>{r.platform}</Text>
                      </View>
                    ) : r.hint && r.hint !== "—" ? (
                      <Text style={s.voieHint} numberOfLines={2}>{r.hint}</Text>
                    ) : (
                      <View style={[s.dash, { backgroundColor: colors.muted }]} accessibilityLabel={t("voie pas encore annoncée")} />
                    )}
                  </View>
                </View>
              </React.Fragment>
            );
          })}
        </View>
          </React.Fragment>
        ))
      ) : gb.data && !gb.loading ? (
        <Text style={s.foot}>{t(arr ? "Aucune arrivée dans les trois prochaines heures." : "Aucun départ dans les trois prochaines heures.")}</Text>
      ) : null}
      {gb.data ? (
        <Text style={s.foot}>
          {gb.data.demo ? t("Démonstration : la gare ne répond pas pour l’instant.") : `${gb.data.source} ${t("en direct")} · ${t("mis à jour à")} ${gb.data.updated}`}
        </Text>
      ) : null}
      {station && others.length ? (
        <>
          <Text style={s.group}>{t(placeTitle(others))}</Text>
          <Pressable testID="gare-passages" onPress={openPassages} style={({ pressed }) => [s.card, s.link, { backgroundColor: g.card }, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Text style={s.linkTitle}>{t(others.length > 1 ? `Les ${others.length} lignes` : "Prochains passages")}</Text>
              <View style={s.linkBadges}>
                {shownOthers.map((l) => (
                  <SmallBadge key={l.id} line={l} size={20} />
                ))}
                {others.length > shownOthers.length ? <Text style={s.kind}>{t(others.length - shownOthers.length > 1 ? `et ${others.length - shownOthers.length} autres` : "et 1 autre")}</Text> : null}
              </View>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.chevron} />
          </Pressable>
        </>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8, paddingHorizontal: 4 },
  head: { flexDirection: "row", alignItems: "flex-end", marginTop: 22, marginBottom: 8, paddingHorizontal: 16 },
  headText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.card, overflow: "hidden" },
  sep: { height: 1, marginLeft: 16, backgroundColor: c.divider },
  row: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, minHeight: 64, paddingVertical: 9 },
  time: { width: TIME_W, fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface, fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  dest: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  subRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  kind: { fontFamily: fonts.medium, fontSize: fs.small, color: c.muted },
  state: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.text },
  voie: { minWidth: 40, height: 28, paddingHorizontal: 7, borderRadius: 7, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  voieText: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  voieHint: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 16, color: c.muted, textAlign: "center" },
  dash: { width: 12, height: 2, borderRadius: radii.round, opacity: 0.6 },
  wait: { paddingVertical: 30, alignItems: "center" },
  gone: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 60, paddingVertical: 8 },
  goneText: { marginTop: 1, fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  fail: { marginTop: 22, padding: 20, gap: 8, alignItems: "center" },
  failTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, textAlign: "center" },
  failText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, textAlign: "center" },
  retry: { marginTop: 4 },
  retryText: { fontFamily: fonts.semibold, fontSize: fs.body },
  foot: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  group: { marginTop: 30, paddingHorizontal: 16, paddingBottom: 7, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  link: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 14 },
  linkTitle: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  linkBadges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
