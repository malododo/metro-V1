// Fiches horaires (10.0, Mes trajets) : tous les passages prévus d'une ligne suivie à sa station, un jour de semaine, un
// samedi ou un dimanche (serveur : /lines/timetable, src/timetable.ts). Sans ligne choisie, la liste des départs suivis,
// et « Une autre ligne » : la carte, une station, une de ses lignes (?any=…), puis le sens choisi en haut de la fiche.
// Pour une ligne : l'heure en cours mise en avant (les heures passées en retrait), le prochain passage en bleu, le
// premier et le dernier, et « Afficher sur l'objet » : les prochains passages en message sur l'écran au mur, une heure.
import Lucide from "@react-native-vector-icons/lucide";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { fetchDirections, homeAddress, Line, lineNextPassage, MAIN_STOP_ID, MODE_ICON, MODE_LABEL, Place, SearchStation, searchStations, Station, stationLines, TransitMode, searchRefetch, walkMinutes } from "@/src/api";
import { GlassButton } from "@/src/components/GlassButton";
import { FollowSheet, FollowTarget } from "@/src/components/FollowSheet";
import { Group, PopMenu, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { announce, OnScreenPill } from "@/src/components/OnScreenPill";
import { haversine } from "@/src/geo";
import { useMapPrefs } from "@/src/map/mapPrefs";
import { AlertSheet, placeText } from "@/src/map/StopCard";
import { PassageWarn, WarnRow } from "@/src/map/PassageWarn";
import { SmallBadge } from "@/src/components/SmallBadge";
import { Sheet } from "@/src/components/Sheet";
import { ScreenLine, screenLines } from "@/src/components/LineSheet";
import { Text, TextInput } from "@/src/components/TText";
import { HkCard } from "@/src/components/HkCard";
import { LineBadge, PressableScale, Segmented } from "@/src/components/ui";
import { hkLineName, hourIn, isHK, weekdayIn } from "@/src/cityTime";
import { locale, t } from "@/src/i18n";
import { clockIn as clockOf, FAR_MIN, passageGroups, placeTitle, uniqueLines, whenText } from "@/src/passages";
import { fetchTimetable, fetchTrains, nextTimes, TimetableDay } from "@/src/timetable";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { isGare, MyStation, useMyStations } from "@/src/myStations";
import { sortLines, useStopNext } from "@/src/trains";
import { haptic } from "@/src/a11y";

const pad = (n: number) => String(n).padStart(2, "0");

export default function Timetables() {
  const { line: lineId, via, any, station: stationParam, add } = useLocalSearchParams<{ line?: string; via?: string; any?: string; station?: string; add?: string }>();
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const lines = screenLines(m.device);
  // une ligne qu'on ne suit pas (choisie sur la carte) : sa station, la ligne, puis ses sens
  const picked = useMemo(() => {
    try {
      return any ? (JSON.parse(any) as { station: { id: string; name: string; lat?: number; lon?: number }; line: Line }) : null;
    } catch {
      return null;
    }
  }, [any]);
  const dirs = useQuery({
    queryKey: ["directions", picked?.station.id ?? "", picked?.line.id ?? ""],
    enabled: !!picked,
    queryFn: () => fetchDirections(picked!.station.id, picked!.line.id, picked!.station.lat, picked!.station.lon, picked!.station.name),
    staleTime: 3600000,
  });
  const groups = dirs.data?.groups ?? (dirs.data?.directions ?? []).map((n) => ({ name: n, names: [n], partial: [] as string[] }));
  const [dirName, setDirName] = useState<string | null>(null);
  const gsel = groups.find((x) => x.name === dirName) ?? groups[0] ?? null;
  // sans sens connu (réponse vide ou en panne) : les deux directions ensemble
  const anyLine: ScreenLine | null =
    picked && (dirs.isSuccess || dirs.isError)
      ? { id: "any", station: picked.station as Station, line: picked.line, direction: gsel?.name ?? null, both: !gsel, walk: 0, placeId: null, visible: true }
      : null;
  const line = lineId ? lines.find((l) => l.id === lineId) ?? null : anyLine;
  // V14 (VILLE-03) : le jour de la ville de la station (à 20 h à Paris, Hong Kong est déjà demain)
  const wd = weekdayIn(Date.now(), picked?.station.id);
  const [day, setDay] = useState<TimetableDay>(wd === 6 ? "sat" : wd === 0 ? "sun" : "week");
  const [sent, setSent] = useState(false);
  const [trainsOpen, setTrainsOpen] = useState(false); // RER, Transilien : les prochains trains, dans une feuille
  const p = m.device?.profiles?.home;
  const group = !line ? [] : line.id === "any" ? (gsel?.names ?? []) : line.id === MAIN_STOP_ID ? (p?.direction_group ?? []) : ((p?.extras ?? []).find((x) => x.id === line.id)?.direction_group ?? []);
  const q = useQuery({
    queryKey: ["timetable", line?.station.id ?? "", line?.line.id ?? "", line?.direction ?? "", day],
    enabled: !!line,
    queryFn: () => fetchTimetable(line!.station.id, line!.line.id, line!.both ? null : line!.direction, group, day),
    staleTime: 3600000,
    refetchInterval: (qq) => (qq.state.data?.loading ? 6000 : 60000),
  });

  // V10, point 17 : RER, Transilien, TER — les prochains trains, un par colonne, à partir de l'heure choisie
  const isTrain = line?.line.mode === "rer" || line?.line.mode === "train";
  const [at, setAt] = useState<string | null>(null);
  const trains = useQuery({
    queryKey: ["trains", line?.station.id ?? "", line?.line.id ?? "", line?.direction ?? "", at ?? "now"],
    enabled: !!line && isTrain,
    queryFn: () => fetchTrains(line!.station.id, line!.line.id, line!.both ? null : line!.direction, group, at),
    staleTime: 300000,
  });
  const shift = (min: number) => {
    const d = new Date();
    const [h, mm] = (at ?? `${d.getHours()}:${d.getMinutes()}`).split(":").map(Number);
    const x = (((h * 60 + mm + min) % 1440) + 1440) % 1440;
    setAt(`${Math.floor(x / 60)}:${pad(x % 60)}`);
  };

  // V10, point 17 : une page par gare, avec toutes ses lignes (RER et trains, métro, tram, bus)
  const station = useMemo(() => {
    try {
      return stationParam ? (JSON.parse(stationParam) as { id: string; name: string; lat?: number; lon?: number; lines?: Line[] }) : null;
    } catch {
      return null;
    }
  }, [stationParam]);
  // V14 (HOR-08) : la page d'une gare a déjà donné ses lignes (métro, tram, bus : les trains sont dans le tableau)
  const given = station?.lines?.length && station.lat != null && station.lon != null ? station.lines : null;
  const stLines = useQuery({
    queryKey: ["station-lines", station?.id ?? ""],
    enabled: !!station && !given,
    queryFn: () => stationLines(station!.id, undefined, undefined, station!.name, station!.lat != null && station!.lon != null ? { lat: station!.lat, lon: station!.lon } : undefined),
    staleTime: 3600000,
  });
  // V14 (HOR-02, maquette F3) : les prochains passages de la station, ligne par ligne, sens par sens
  const stFull = given ? { ...station!, lines: given } : station && stLines.data?.station ? { ...station, lat: stLines.data.station.lat ?? station.lat, lon: stLines.data.station.lon ?? station.lon, lines: stLines.data.station.lines ?? [] } : null;
  const next = useStopNext(stFull, !!stFull);
  // une ligne sans rien d'annoncé : son prochain passage de la fiche horaire (demain matin, le plus souvent)
  const quiet = given && next.data && !next.data.loading && !next.data.partial ? uniqueLines(given).filter((l) => !next.data!.lines.some((x) => x.line.code === l.code && (x.line.mode ?? "metro") === (l.mode ?? "metro") && x.directions.some((d) => d.minutes.length))) : [];
  const laters = useQueries({
    queries: quiet.slice(0, 24).map((l) => ({ queryKey: ["next-passage", station!.id, l.id, ""], queryFn: () => lineNextPassage(station!.id, l.id, ""), staleTime: 5 * 60000, retry: 1 })),
  });
  // V14 (HOR-02, maquette F1) : mes gares et stations ; « Ajouter » cherche une gare ou une station à mettre dans la liste
  const my = useMyStations();
  // ?add=1 (depuis le réglage de la tuile Horaires) : la page s'ouvre prête à ajouter une gare
  const [adding, setAdding] = useState(add === "1");
  const inputRef = useRef<any>(null);
  const [rowMenu, setRowMenu] = useState<{ id: string; anchor: { x: number; y: number; w: number; h: number } } | null>(null);
  const rowRefs = useRef<Record<string, any>>({});
  // V11 suite, point 6 : écrire la station ou la gare (« Cergy »), puis choisir la ligne
  const [query, setQuery] = useState("");
  const [deb, setDeb] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDeb(query.trim()), 200);
    return () => clearTimeout(id);
  }, [query]);
  const near = homeAddress(m.device);
  // V14 (HOR-09) : « Me prévenir » et « Mettre à l'écran », en bas de la page d'une station
  const [prefs] = useMapPrefs();
  const [warn, setWarn] = useState<WarnRow | null>(null);
  const [warnMenu, setWarnMenu] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [follow, setFollow] = useState<FollowTarget | null>(null);
  const warnRef = useRef<any>(null);
  const [alertOpen, setAlertOpen] = useState(false);
  const found = useQuery({
    queryKey: ["tt-search", deb, near?.lat ?? 0],
    enabled: deb.length >= 2 && !line && !station,
    queryFn: () => searchStations(deb, near?.lat, near?.lon), refetchInterval: searchRefetch,
    staleTime: 60000,
    placeholderData: keepPreviousData, // V11 suite n°2 : la liste reste pendant qu'on tape (pas de clignotement)
  });
  if (station && given) {
    const later = Object.fromEntries(quiet.map((l, i) => [l.id, laters[i]?.data?.minutes]));
    const waiting = laters.some((x) => x.isLoading || x.data?.loading);
    const groups = next.data && !next.data.loading ? passageGroups<Line>(given, next.data.lines, later) : [];
    const n = uniqueLines(given).length;
    const at = next.dataUpdatedAt ? new Date(next.dataUpdatedAt) : null;
    return (
      <SubPage title={placeTitle(given)} back="Gare" testID="timetable-station">
        <Text style={s.under} testID="station-count">{`${station.name} · ${t(n > 1 ? `${n} lignes` : "1 ligne")}`}</Text>
        {next.isLoading || next.data?.loading ? (
          <View style={s.wait}>
            <ActivityIndicator color={colors.muted} />
          </View>
        ) : null}
        {next.isError && !next.data ? <Text style={s.lead}>{t("Passages indisponibles pour l’instant. Réessayez dans un moment.")}</Text> : null}
        {groups.map((gr) => (
          <React.Fragment key={gr.key}>
            <Text style={s.groupHead}>{t(gr.title)}</Text>
            <View style={[s.card, { backgroundColor: g.card }]} testID={`station-group-${gr.key}`}>
              {gr.rows.map((r, i) => {
                const far = !!r.first && r.first.min >= FAR_MIN;
                return (
                  <React.Fragment key={r.line.id}>
                    {i ? <View style={[s.sep, { marginLeft: 16 }]} /> : null}
                    <Pressable testID={`station-line-${r.line.code}`} onPress={() => router.push(`/horaires?any=${encodeURIComponent(JSON.stringify({ station: { id: station.id, name: station.name, lat: station.lat, lon: station.lon }, line: r.line }))}&via=station` as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                      <View style={{ width: 48, alignItems: "flex-start" }}>
                        <SmallBadge line={r.line} size={24} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={s.rowName} numberOfLines={1}>{r.first?.destination || lineLabel(r.line)}</Text>
                        {r.other ? <Text style={s.rowSub} numberOfLines={1}>{`${r.other.destination} · ${whenText(r.other.min, Date.now(), station.id)}`}</Text> : null}
                      </View>
                      {r.first ? <Text style={[s.when, { color: far ? colors.muted : colors.success }]}>{whenText(r.first.min, Date.now(), station.id)}</Text> : gr.key === "none" && waiting ? <ActivityIndicator size="small" color={colors.muted} /> : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          </React.Fragment>
        ))}
        {at && groups.length ? <Text style={s.note}>{next.data?.lines.some((x) => x.directions.some((d) => d.rt ?? d.minutes[0] < FAR_MIN)) ? `${t("En direct")} · ${t("mis à jour à")} ${hourIn(at.getTime(), station.id)}` : t("Horaires prévus")}</Text> : null}
      </SubPage>
    );
  }
  if (station) {
    const ls = stLines.data?.station.lines ?? [];
    const st0 = { ...station, ...(stLines.data?.station ? { lat: stLines.data.station.lat, lon: stLines.data.station.lon } : {}) };
    const open = (l: Line) => router.push(`/horaires?any=${encodeURIComponent(JSON.stringify({ station: st0, line: l }))}&via=station` as any);
    // chaque ligne de la station a sa carte, même sans passage (alors « Aucun passage prévu pour le moment »)
    const byLine = new Map<string, { line: Line; directions: { destination: string; minutes: number[]; rt?: boolean }[] }>();
    // 20/12 : une ligne sans aucun passage n'a pas de carte (Malo : « Bus 40 · Aucun passage » alors que le 40 passait) ;
    // une même ligne (même pastille) n'a qu'une carte, avec tous ses sens
    for (const x of next.data?.lines ?? []) {
      const dirs = x.directions.filter((d) => d.minutes.length);
      if (!dirs.length) continue;
      const k = `${x.line.mode ?? ""}:${x.line.code}`;
      const had = byLine.get(k);
      byLine.set(k, { line: had?.line ?? x.line, directions: [...(had?.directions ?? []), ...dirs.filter((d) => !had?.directions.some((h) => h.destination === d.destination))] });
    }
    const cards = sortLines([...byLine.values()]);
    const heavy = sortLines(ls.map((l) => ({ line: l }))).map((x) => x.line).filter((l) => l.mode !== "bus");
    const gare = ls.some((l) => l.mode === "train" || l.mode === "rer");
    const busy = stLines.isLoading || (!!stFull && next.isLoading);
    const updated = next.dataUpdatedAt ? new Date(next.dataUpdatedAt) : null;
    const hk = isHK(station.id); // V14 (VILLE-02) : tout y est en direct ou rien ; les heures sont celles de Hong Kong
    const clockIn = (m: number) => clockOf(m, next.dataUpdatedAt || Date.now(), station.id);
    // V14 (HOR-09) : « En direct » seulement quand c'en est ; la nuit, les premiers passages, prévus, en noir
    const liveD = (d: { minutes: number[]; rt?: boolean }) => hk || (d.rt ?? d.minutes[0] < FAR_MIN);
    const anyLive = cards.some((c) => c.directions.some(liveD));
    const firsts = cards.length > 0 && cards.every((c) => c.directions.every((d) => d.minutes[0] >= FAR_MIN));
    // une petite station : une rangée par direction, avec sa pastille (sans la rangée « Ligne 12 ») ; au-delà, rien ne change
    const small = !hk && !!heavy.length ? heavy.length <= 3 && cards.length <= 6 : !hk && cards.length <= 3;
    const flat = cards.flatMap((c) => c.directions.map((d) => ({ line: c.line, d })));
    const warnRowOf = (x: (typeof flat)[number]): WarnRow => ({ line: x.line, destination: x.d.destination, minutes: x.d.minutes, station: { id: station.id, name: station.name, lat: st0.lat ?? 0, lon: st0.lon ?? 0 }, walk: 0 });
    const homePlace: Place = { id: "", name: t("Domicile"), icon: "house", address: near ?? { label: station.name, lat: st0.lat ?? 0, lon: st0.lon ?? 0 } } as Place;
    const off = hk && !!next.data?.lines.length && next.data.lines.every((x) => x.live === "off");
    return (
      <SubPage title={station.name} back={via === "gare" ? "Gare" : "Fiches horaires"} testID="timetable-station" footer={<OnScreenPill />}>
        {heavy.length ? (
          <View style={s.badgeRow} testID="station-badges">
            {heavy.slice(0, 10).map((l) => (
              <SmallBadge key={l.id} line={l} size={22} />
            ))}
          </View>
        ) : null}
        {/* V14 (ALERTE-02) : où ça bloque, en entier ; toucher ouvre l'alerte (quand, où, tout le texte) */}
        {next.data?.traffic && !next.data.traffic.normal && next.data.traffic.text ? (
          next.data.traffic.info?.full ? (
            <Text style={[s.traffic, { color: colors.warning }]} onPress={() => (haptic("select"), setAlertOpen(true))} accessibilityRole="button" testID="station-traffic">
              {[next.data.traffic.info.title, placeText(next.data.traffic.info.place)].filter(Boolean).join(" · ")}
              <Text style={{ color: colors.brandPrimary, fontFamily: fonts.semibold }}>{` ${t("En savoir plus").replace(/ /g, "\u00A0")}`}</Text>
            </Text>
          ) : (
            <Text style={[s.traffic, { color: colors.warning }]} testID="station-traffic">{next.data.traffic.text}</Text>
          )
        ) : null}
        <AlertSheet
          stop={{ ...st0, lines: ls } as any}
          traffic={(next.data?.traffic as any) ?? null}
          visible={alertOpen}
          onClose={() => setAlertOpen(false)}
          onAvoid={(line) => {
            setAlertOpen(false);
            const end = { id: `${(st0.lon ?? 0).toFixed(5)};${(st0.lat ?? 0).toFixed(5)}`, name: station.name, icon: "train-front" };
            setTimeout(() => router.push({ pathname: "/itineraire", params: { from: JSON.stringify(end), sans: line.id, sansCode: line.code } } as any), 260);
          }}
        />
        {gare && via !== "gare" ? (
          <Pressable
            testID="station-gare-board"
            onPress={() => router.push({ pathname: "/gare", params: { name: station.name, station: JSON.stringify({ ...st0, lines: ls }) } } as any)}
            style={({ pressed }) => [s.card, s.row, { backgroundColor: g.card, marginTop: 16 }, pressed && { opacity: 0.7 }]}
          >
            <View style={[s.resIcon, { backgroundColor: MODE_TINT.train }]}>
              <Lucide name="train-front" size={17} color={ink.white} />
            </View>
            <Text style={[s.rowName, { flex: 1 }]} numberOfLines={1}>{t("Départs et arrivées des trains")}</Text>
            <Lucide name="chevron-right" size={18} color={colors.chevron} />
          </Pressable>
        ) : null}
        {busy ? (
          <View style={s.wait}>
            <ActivityIndicator color={colors.muted} />
          </View>
        ) : null}
        {next.data?.loading ? <Text style={s.note}>{t("Horaires en chargement…")}</Text> : null}
        {stLines.isError || (!busy && next.isError && !next.data) ? <Text style={s.lead}>{t("Passages indisponibles pour l’instant. Réessayez dans un moment.")}</Text> : null}
        {!busy && next.data && !next.data.loading && !cards.length ? <Text style={s.lead}>{t(off ? "Pas de direct pour l’instant. Réessayez dans un moment." : "Aucun passage prévu pour le moment.")}</Text> : null}
        {cards.length && !busy ? <Text style={s.groupHead}>{t(firsts ? "Premiers passages" : "Prochains passages")}</Text> : null}
        {!busy && small && flat.length ? (
          <View style={[s.card, { backgroundColor: g.card }]} testID="station-flat">
            {flat.map(({ line: l, d }, i) => (
              <Pressable key={`${l.id}-${d.destination}-${i}`} testID={`station-row-${i}`} onPress={() => open(l)} style={({ pressed }) => [s.flatRow, pressed && { backgroundColor: colors.surfaceTertiary }]} accessibilityRole="button" accessibilityLabel={`${lineLabel(l)}, ${d.destination}, ${whenText(d.minutes[0], next.dataUpdatedAt || Date.now(), station.id)}`}>
                {i ? <View style={[s.flatSep, { backgroundColor: colors.divider }]} /> : null}
                <View style={s.flatBadge}><SmallBadge line={l} size={26} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.flatName} numberOfLines={2}>{d.destination}</Text>
                  {d.minutes.length > 1 ? <Text style={s.rowSub} numberOfLines={1}>{`${t("puis")} ${d.minutes.slice(1, 3).map((x) => clockIn(x)).join(" · ")}`}</Text> : null}
                </View>
                <Text style={[s.dirMin, { color: liveD(d) && d.minutes[0] < FAR_MIN ? colors.success : colors.onSurface }]} numberOfLines={1}>
                  {d.minutes[0] >= FAR_MIN ? clockIn(d.minutes[0]) : String(d.minutes[0])}
                  {d.minutes[0] >= FAR_MIN ? null : <Text style={[s.dirUnit, { color: colors.muted, fontFamily: fonts.medium }]}> min</Text>}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {busy || small
          ? null
          : cards.map((c, ci) => (
              <View key={c.line.id} style={[s.card, { backgroundColor: g.card, marginTop: ci ? 14 : 0 }]} testID={`station-card-${c.line.code}`}>
                <Pressable testID={`station-line-${c.line.code}`} onPress={() => open(c.line)} style={({ pressed }) => [s.lineHead, pressed && { backgroundColor: colors.surfaceTertiary }]} accessibilityLabel={`${lineLabel(c.line)} · ${t("horaires prévus")}`}>
                  {hkLineName(c.line) ? <View style={{ width: 24, height: 24, borderRadius: radii.round, backgroundColor: c.line.color }} /> : <LineBadge line={c.line} />}
                  <Text style={[s.lineName, { flex: 1 }]} numberOfLines={1}>{hkLineName(c.line) ?? lineLabel(c.line)}</Text>
                  <Lucide name="chevron-right" size={18} color={colors.chevron} />
                </Pressable>
                {c.directions.length ? (
                  c.directions.map((d, di) => (
                    <View key={`${d.destination}-${di}`} style={s.dirRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.dirName} numberOfLines={1}>{d.destination}</Text>
                        {d.minutes.length > 1 ? <Text style={s.rowSub} numberOfLines={1}>{d.minutes[1] >= FAR_MIN ? t(`puis ${d.minutes.slice(1, 3).map((x) => clockIn(x)).join(" et ")}`) : t(`puis ${d.minutes.slice(1, 3).filter((x) => x < FAR_MIN).join(" et ")} min`)}</Text> : null}
                      </View>
                      <Text style={[s.dirMin, { color: liveD(d) && d.minutes[0] < FAR_MIN ? colors.success : colors.onSurface }]} numberOfLines={1}>
                        {d.minutes[0] >= FAR_MIN ? clockIn(d.minutes[0]) : String(d.minutes[0])}
                        {d.minutes[0] >= FAR_MIN ? null : <Text style={s.dirUnit}> min</Text>}
                      </Text>
                    </View>
                  ))
                ) : (
                  <View style={s.dirRow}>
                    <Text style={[s.rowSub, { flex: 1 }]}>{t(next.data?.loading ? "Horaires en chargement…" : "Aucun passage prévu pour le moment")}</Text>
                  </View>
                )}
              </View>
            ))}
        {updated && next.data && !next.data.loading && cards.length ? <Text style={s.note} testID="station-live">{anyLive ? `${t("En direct")} · ${t("mis à jour à")} ${hourIn(updated.getTime(), station.id)}${hk ? `, ${t("heure de Hong Kong")}` : ""}` : t("Horaires prévus")}</Text> : null}
        {!busy && flat.length && st0.lat != null && st0.lon != null ? (
          <Group>
            <View ref={warnRef} collapsable={false}>
              <Row testID="station-warn" icon="bell" tint={TINT.orange} label="Me prévenir" onPress={() => (flat.length === 1 ? setWarn(warnRowOf(flat[0])) : warnRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setWarnMenu({ x, y, w, h })))} />
            </View>
            <Row testID="station-screen" icon="monitor" tint={TINT.blue} label="Mettre à l’écran" onPress={() => setFollow({ station: { id: station.id, name: station.name, lat: st0.lat, lon: st0.lon, distance_m: 0, lines: sortLines(ls.map((l) => ({ line: l }))).map((x) => x.line) } as Station, walk: near ? walkMinutes(haversine(near.lat, near.lon, st0.lat!, st0.lon!), p?.pace ?? "normal") : 0 })} />
          </Group>
        ) : null}
        <PopMenu
          anchor={warnMenu}
          testID="station-warn-menu"
          options={flat.map((x, i) => ({ value: i, label: x.d.destination, detail: x.line.code }))}
          onClose={() => setWarnMenu(null)}
          onSelect={(i) => {
            setWarnMenu(null);
            setTimeout(() => setWarn(warnRowOf(flat[Number(i)])), 220);
          }}
        />
        <PassageWarn row={warn} defWhen={prefs.warn} onClose={() => setWarn(null)} onDone={(msg) => (setWarn(null), announce(msg, true))} />
        <FollowSheet target={follow} place={homePlace} followed={lines.map((l) => ({ stationId: l.station.id, lineId: l.line.id }))} addLabel="Ajouter à l’écran" onAdded={() => announce("Ajoutée à l’écran", true)} onClose={() => setFollow(null)} />
      </SubPage>
    );
  }

  // ---- une ligne choisie sur la carte : ses sens arrivent
  if (picked && !line)
    return (
      <SubPage title={picked.station.name} back="Carte" testID="timetable">
        <View style={s.head}>
          <LineBadge line={picked.line} />
        </View>
        <View style={s.wait}>
          <ActivityIndicator color={colors.muted} />
        </View>
      </SubPage>
    );

  // ---- sans ligne (V14, HOR-02, maquette F1) : mes lignes (leurs horaires prévus), puis mes gares et stations (on les
  // touche pour voir les départs, les arrivées ou les passages ; rien n'est affiché d'avance : la liste reste épurée).
  // La recherche : une gare, une station ; « Choisir sur la carte » sous les résultats.
  const stJson = (x: { id: string; name: string; lat?: number; lon?: number }) => JSON.stringify({ id: x.id, name: x.name, lat: x.lat, lon: x.lon });
  const openMine = (x: MyStation) => {
    haptic("select");
    if (isGare(x)) router.push({ pathname: "/gare", params: { name: x.name, station: JSON.stringify(x) } } as any);
    else router.push(`/horaires?station=${encodeURIComponent(stJson(x))}` as any);
  };
  const openStation = (x: SearchStation) => {
    haptic("select");
    if (adding) {
      // « Ajouter une gare ou une station » : la gare touchée rejoint la liste, la recherche se referme
      my.add({ id: x.id, name: x.name, lat: x.lat, lon: x.lon, lines: x.lines ?? [] });
      haptic("success");
      setAdding(false);
      setQuery("");
      return;
    }
    if (isGare(x)) router.push({ pathname: "/gare", params: { name: x.name, station: JSON.stringify({ id: x.id, name: x.name, lat: x.lat, lon: x.lon, lines: x.lines ?? [] }) } } as any);
    else router.push(`/horaires?station=${encodeURIComponent(stJson(x))}` as any);
  };
  const startAdding = () => {
    haptic("select");
    setAdding(true);
    setTimeout(() => inputRef.current?.focus?.(), 60);
  };
  const searching = query.trim().length >= 2;
  // V14 (HOR-01) : une gare une seule fois (« Ermont - Eaubonne » et l'arrêt de bus « Gare d'Ermont - Eaubonne » d'à côté)
  const results = mergeStations<SearchStation>(found.data?.stations ?? []);
  const other = (
    <View style={[s.card, { backgroundColor: g.card, marginTop: 16 }]}>
      <Pressable testID="timetable-other" onPress={() => router.push("/carte?want=lines&for=timetable" as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={[s.otherIcon, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="map" size={17} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.rowName}>{t("Choisir sur la carte")}</Text>
          <Text style={s.rowSub}>{t("Une station sur la carte, puis ses horaires")}</Text>
        </View>
        <Lucide name="chevron-right" size={18} color={colors.chevron} />
      </Pressable>
    </View>
  );
  const menuFor = (id: string) =>
    rowRefs.current[id]?.measureInWindow?.((x: number, y: number, w: number, h: number) => {
      haptic("medium");
      setRowMenu({ id, anchor: { x, y, w, h } });
    });
  if (!line)
    return (
      <SubPage
        title="Fiches horaires"
        back="Mes lieux"
        testID="timetables"
        // V14 (maquette B2) : « + » en haut à droite : ajouter une gare ou une station
        right={adding ? undefined : <GlassButton testID="timetable-mine-add" icon="plus" size={24} tint={colors.brandPrimary} label={t("Ajouter une gare ou une station")} onPress={startAdding} />}
      >
        <View style={[s.search, { backgroundColor: query || adding ? g.card : colors.surfaceTertiary }]}>
          <Lucide name="search" size={17} color={colors.muted} />
          <TextInput
            ref={inputRef}
            autoFocus={add === "1"}
            testID="timetable-search"
            value={query}
            onChangeText={setQuery}
            placeholder={t(adding ? "La gare ou la station à ajouter" : "Une station, une gare, une ligne…")}
            placeholderTextColor={colors.muted}
            style={s.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={10} testID="timetable-search-clear" accessibilityLabel={t("Effacer")}>
              <Lucide name="circle-x" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        {adding ? (
          <View style={s.addingBar}>
            <Text style={[s.rowSub, { flex: 1 }]}>{t("Touchez la gare ou la station à ajouter à la liste.")}</Text>
            <Pressable testID="timetable-add-cancel" hitSlop={10} onPress={() => (setAdding(false), setQuery(""))}>
              <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
            </Pressable>
          </View>
        ) : null}
        {searching ? (
          <>
            <Text style={s.groupHead}>{t("Gares et stations")}</Text>
            {found.isFetching && !results.length ? (
              <View style={s.wait}>
                <ActivityIndicator color={colors.muted} />
              </View>
            ) : results.length ? (
              <View style={[s.card, { backgroundColor: g.card }]} testID="timetable-results">
                {results.map((x, i) => (
                  <React.Fragment key={`${x.id}-${i}`}>
                    {i ? <View style={s.sep} /> : null}
                    <SearchRow x={x} q={query.trim()} onPress={() => openStation(x)} added={adding && my.has(x.id)} />
                  </React.Fragment>
                ))}
              </View>
            ) : found.isFetched ? (
              <Text style={s.lead}>{t("Rien trouvé. Essayez un autre nom, ou choisissez sur la carte.")}</Text>
            ) : null}
            {adding ? null : other}
          </>
        ) : adding ? null : (
          <>
            <Text style={s.groupHead}>{t("Lignes")}</Text>
            {lines.length ? (
              <View style={[s.card, { backgroundColor: g.card }]} testID="timetable-lines">
                {lines.map((l, i) => (
                  <React.Fragment key={l.id}>
                    {i ? <View style={s.sep} /> : null}
                    <Pressable testID={`timetable-line-${l.id}`} onPress={() => router.push(`/horaires?line=${encodeURIComponent(l.id)}&via=list` as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                      <LineBadge line={l.line} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.rowName} numberOfLines={1}>{l.station.name}</Text>
                        <Text style={s.rowSub} numberOfLines={1}>{l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`}</Text>
                      </View>
                      <Lucide name="chevron-right" size={18} color={colors.chevron} />
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            ) : (
              <Text style={s.lead}>{lineId ? t("Cette ligne n’est plus suivie.") : t("Aucune ligne suivie pour l’instant.")}</Text>
            )}
            <Text style={s.groupHead}>{t("Gares et stations")}</Text>
            {/* V14 (maquette B2) : on ajoute avec le « + » d'en haut ; sans gare ni station, une phrase le dit */}
            {my.list.length ? null : <Text style={[s.lead, { marginTop: 0 }]} testID="timetable-mine-empty">{t("Touchez + en haut pour ajouter votre gare ou votre station.")}</Text>}
            <View style={[s.card, { backgroundColor: g.card }, !my.list.length && { display: "none" }]} testID="timetable-mine">
              {my.list.map((x, i) => {
                const top = topMode(x.lines);
                const badges = sortLines(x.lines.map((l) => ({ line: l }))).map((y) => y.line).filter((l) => l.mode !== "bus").slice(0, 8);
                const buses = x.lines.filter((l) => l.mode === "bus").length;
                return (
                  <React.Fragment key={x.id}>
                    {i ? <View style={s.sep} /> : null}
                    <View ref={(r) => void (rowRefs.current[x.id] = r)} collapsable={false}>
                      <Pressable
                        testID={`timetable-mine-${i}`}
                        onPress={() => openMine(x)}
                        onLongPress={() => menuFor(x.id)}
                        delayLongPress={350}
                        style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}
                        accessibilityHint={t("Appui long : retirer de la liste")}
                      >
                        <View style={[s.resIcon, { backgroundColor: MODE_TINT[top] }]}>
                          <Lucide name={MODE_ICON[top] as any} size={17} color={ink.white} />
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <Text style={s.rowName} numberOfLines={1}>{x.name}</Text>
                          {badges.length || buses ? (
                            <View style={s.mineBadges}>
                              {badges.map((l) => (
                                <SmallBadge key={l.id} line={l} size={18} />
                              ))}
                              {buses && !badges.length ? <Text style={s.rowSub}>{t(buses > 1 ? `${buses} lignes de bus` : "1 ligne de bus")}</Text> : null}
                            </View>
                          ) : null}
                        </View>
                        <Lucide name="chevron-right" size={18} color={colors.chevron} />
                      </Pressable>
                    </View>
                  </React.Fragment>
                );
              })}
            </View>
          </>
        )}
        <PopMenu
          anchor={rowMenu?.anchor ?? null}
          options={[{ value: "remove", label: "Retirer de la liste", icon: "trash-2" }]}
          testID="timetable-mine-menu"
          onClose={() => setRowMenu(null)}
          onSelect={() => {
            if (rowMenu) my.remove(rowMenu.id);
            haptic("success");
            setRowMenu(null);
          }}
        />
      </SubPage>
    );

  const tt = q.data;
  const today = !!tt?.next;
  const nowH = new Date().getHours();
  // l'ordre de la journée de service : 5 h, 6 h… 23 h, puis 0 h et 1 h du matin
  const rank = (h: number) => (h < 4 ? h + 24 : h);
  const next5 = nextTimes(tt, 5);
  const nowBand = (line.line.mode === "metro" || line.line.mode === "tram") && today ? (tt?.bands ?? []).find((b) => b.now) ?? null : null;
  const show = () => {
    const head = `${line.line.code} ${line.station.name}${line.both || !line.direction ? "" : ` → ${line.direction}`}`;
    const text = [`${head} : ${next5.join(" · ")}`, `${line.line.code} ${line.station.name} : ${next5.join(" · ")}`, `${line.line.code} : ${next5.join(" · ")}`].find((x) => x.length <= 80) ?? `${line.line.code} : ${next5.slice(0, 3).join(" · ")}`;
    m.sendMessage(text, 60);
    haptic("success");
    setSent(true);
    setTimeout(() => setSent(false), 4000);
  };
  // V14 (VILLE-05, maquette du 23/12) : Hong Kong n'a pas de grille : les prochains passages, puis la journée
  if (isHK(line.station.id)) {
    const name = hkLineName(line.line);
    const to = line.both ? null : line.direction;
    return (
      <SubPage title={name ?? lineLabel(line.line)} back={via === "list" || via === "station" ? "Horaires" : via === "map" ? "Carte" : "Mes lieux"} testID="timetable">
        <Text style={s.under} numberOfLines={2} testID="hk-way">{to ? `${line.station.name} → ${to}` : line.station.name}</Text>
        {line.id === "any" && groups.length > 1 ? (
          <View style={s.dirs} testID="timetable-dirs">
            {groups.map((x) => {
              const on = x.name === gsel?.name;
              return (
                <Pressable key={x.name} testID={`timetable-dir-${x.name}`} onPress={() => setDirName(x.name)} style={[s.dirChip, { backgroundColor: on ? colors.brandHalo : g.card }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Text style={[s.dirChipText, { color: on ? colors.brandPrimary : colors.onSurface }]} numberOfLines={1}>{`→ ${x.name}`}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <HkCard station={line.station} line={line.line} names={to ? (group.length ? group : [to]) : []} card={tt?.card} loading={q.isLoading || !!tt?.loading}>
          <Segmented
            testID="timetable-day"
            value={day}
            onChange={(v: TimetableDay) => setDay(v)}
            options={[
              { value: "week", label: t("Semaine") },
              { value: "sat", label: t("Samedi") },
              { value: "sun", label: t("Dimanche") },
            ]}
          />
        </HkCard>
        {q.isError ? <Text style={s.note}>{t("Fiche horaire indisponible pour l’instant. Réessayez dans un moment.")}</Text> : null}
      </SubPage>
    );
  }
  const dateLabel = tt?.date ? new Date(`${tt.date}T12:00:00`).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }) : null;

  return (
    <SubPage title={line.station.name} back={via === "list" || via === "station" ? "Horaires" : via === "map" ? "Carte" : "Mes lieux"} testID="timetable">
      <View style={s.head}>
        <LineBadge line={line.line} />
        {line.id === "any" && groups.length > 1 ? null : <Text style={s.dir} numberOfLines={1}>{line.both ? t("Les deux directions") : `→ ${line.direction ?? ""}`}</Text>}
      </View>
      {line.id === "any" && groups.length > 1 ? (
        <View style={s.dirs} testID="timetable-dirs">
          {groups.map((x) => {
            const on = x.name === gsel?.name;
            return (
              <Pressable key={x.name} testID={`timetable-dir-${x.name}`} onPress={() => setDirName(x.name)} style={[s.dirChip, { backgroundColor: on ? colors.brandHalo : g.card }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[s.dirChipText, { color: on ? colors.brandPrimary : colors.onSurface }]} numberOfLines={1}>{`→ ${x.name}`}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={{ marginTop: 14 }}>
        <Segmented
          testID="timetable-day"
          value={day}
          onChange={(v: TimetableDay) => setDay(v)}
          options={[
            { value: "week", label: t("Semaine") },
            { value: "sat", label: t("Samedi") },
            { value: "sun", label: t("Dimanche") },
          ]}
        />
      </View>

      {/* V10, point 17, en léger : RER, Transilien — une ligne qui ouvre les prochains trains et leurs arrêts */}
      {isTrain && (trains.data?.tables?.length ?? 0) > 0 ? (
        <Pressable testID="timetable-trains-open" onPress={() => setTrainsOpen(true)} style={({ pressed }) => [s.card, s.row, { backgroundColor: g.card, marginTop: 14 }, pressed && { opacity: 0.7 }]}>
          <View style={[s.otherIcon, { backgroundColor: colors.brandHalo }]}>
            <Lucide name="table-2" size={17} color={colors.brandPrimary} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.rowName}>{t("Les prochains trains")}</Text>
            <Text style={s.rowSub} numberOfLines={1}>{t("Leurs arrêts, train par train")}</Text>
          </View>
          <Lucide name="chevron-right" size={18} color={colors.chevron} />
        </Pressable>
      ) : null}

      {q.isLoading || tt?.loading ? (
        <View style={s.wait}>
          <ActivityIndicator color={colors.muted} />
          {tt?.loading ? <Text style={s.note}>{t("Lecture des horaires de ce réseau, une petite minute…")}</Text> : null}
        </View>
      ) : null}
      {q.isError ? <Text style={s.lead}>{t("Fiche horaire indisponible pour l’instant. Réessayez dans un moment.")}</Text> : null}
      {tt?.unsupported ? <Text style={s.lead}>{t("Pas de fiche horaire pour ce réseau : seuls les prochains passages sont connus.")}</Text> : null}
      {tt && !tt.loading && !tt.unsupported && !tt.hours.length ? <Text style={s.lead}>{t("Aucun passage prévu ce jour-là.")}</Text> : null}

      {/* V10, point 17, en léger : un métro ou un tram, « toutes les 3 min en ce moment » au-dessus de la fiche */}
      {nowBand ? (
        <View style={[s.card, s.freqLine, { backgroundColor: g.card }]} testID="timetable-freq">
          <Lucide name="repeat" size={17} color={colors.brandPrimary} />
          <Text style={s.freqText}>{t(nowBand.lo === nowBand.hi ? `Toutes les ${nowBand.lo} min en ce moment` : `Toutes les ${nowBand.lo} à ${nowBand.hi} min en ce moment`)}</Text>
        </View>
      ) : null}

      {tt && tt.hours.length ? (
        <>
          <View style={[s.card, { backgroundColor: g.card, marginTop: 14 }]} testID="timetable-hours">
            {tt.hours.map((r, i) => {
              const cur = today && r.h === nowH;
              const past = today && rank(r.h) < rank(nowH);
              return (
                <React.Fragment key={`${r.h}-${i}`}>
                  {i ? <View style={[s.sep, { marginLeft: 52 }]} /> : null}
                  <View style={[s.hour, cur && { backgroundColor: colors.brandHalo }, past && { opacity: 0.45 }]} testID={cur ? "timetable-now" : undefined}>
                    <Text style={[s.h, cur && { color: colors.brandPrimary }]}>{String(r.h)}</Text>
                    <Text style={s.mins}>
                      {r.m.map((mm, k) => {
                        const isNext = !!tt.next && tt.next.h === r.h && tt.next.m === mm;
                        return (
                          <Text key={k} style={isNext ? [s.next, { color: colors.brandPrimary }] : undefined}>
                            {`${k ? "\u00A0· " : ""}${pad(mm)}`}
                          </Text>
                        );
                      })}
                    </Text>
                  </View>
                </React.Fragment>
              );
            })}
          </View>
          <View style={[s.card, s.firstLast, { backgroundColor: g.card }]}>
            <Text style={s.rowName}>{t("Premier · dernier")}</Text>
            <Text style={s.firstLastValue}>{`${tt.first ?? "–"} · ${tt.last ?? "–"}`}</Text>
          </View>
          <Text style={s.note}>
            {[dateLabel ? t(`Horaires prévus du ${dateLabel}`) : null, tt.demo ? t("Démonstration : ajoutez la clé PRIM pour les vrais horaires.") : null].filter(Boolean).join(" ")}
          </Text>
          {next5.length ? (
            <PressableScale testID="timetable-show" onPress={show} scaleTo={0.97} style={[s.show, { backgroundColor: colors.brandHalo }]}>
              <Text style={[s.showText, { color: colors.brandPrimary }]}>{t(sent ? "Envoyé sur l’objet" : "Afficher sur l’objet")}</Text>
            </PressableScale>
          ) : null}
          {next5.length ? <Text style={s.note}>{t(`Les prochains passages (${next5.slice(0, 3).join(", ")}…) restent une heure sur l’objet.`)}</Text> : null}
          {via !== "station" ? (
            <Pressable testID="timetable-to-station" onPress={() => router.push(`/horaires?station=${encodeURIComponent(JSON.stringify({ id: line.station.id, name: line.station.name, lat: line.station.lat, lon: line.station.lon }))}` as any)} style={({ pressed }) => [s.card, s.row, { backgroundColor: g.card, marginTop: 16 }, pressed && { opacity: 0.7 }]}>
              <View style={[s.otherIcon, { backgroundColor: colors.brandHalo }]}>
                <Lucide name="building-2" size={17} color={colors.brandPrimary} />
              </View>
              <Text style={[s.rowName, { flex: 1 }]} numberOfLines={1}>{t("Toutes les lignes de la gare")}</Text>
              <Lucide name="chevron-right" size={18} color={colors.chevron} />
            </Pressable>
          ) : null}
        </>
      ) : null}
      <Sheet visible={trainsOpen} title={t("Les prochains trains")} onClose={() => setTrainsOpen(false)} testID="trains-sheet">
        {trains.data?.tables?.length ? (
          <View testID="timetable-trains">
            <View style={s.trainNav}>
              <Pressable testID="trains-earlier" onPress={() => shift(-30)} style={[s.navChip, { backgroundColor: g.card }]} hitSlop={6}>
                <Lucide name="chevron-left" size={16} color={colors.onSurface} />
                <Text style={s.navText}>{t("Plus tôt")}</Text>
              </Pressable>
              <Pressable testID="trains-now" onPress={() => setAt(null)} style={[s.navChip, { backgroundColor: at ? g.card : colors.brandHalo }]} hitSlop={6}>
                <Text style={[s.navText, !at && { color: colors.brandPrimary }]}>{at ?? t("Maintenant")}</Text>
              </Pressable>
              <Pressable testID="trains-later" onPress={() => shift(30)} style={[s.navChip, { backgroundColor: g.card }]} hitSlop={6}>
                <Text style={s.navText}>{t("Plus tard")}</Text>
                <Lucide name="chevron-right" size={16} color={colors.onSurface} />
              </Pressable>
            </View>
            {trains.data!.tables.map((tb) => (
              <View key={tb.direction} style={{ marginTop: 12 }}>
                {trains.data!.tables.length > 1 ? <Text style={s.groupHead}>{`→ ${tb.direction}`}</Text> : null}
                <View style={[s.card, { backgroundColor: g.card, flexDirection: "row" }]}>
                  <View style={s.stopCol}>
                    <Text style={s.trainHead}>{t("Train")}</Text>
                    {tb.stops.map((st, i) => (
                      <View key={`${st}-${i}`} style={[s.cell, i === 0 && { backgroundColor: colors.brandHalo }]}>
                        <Text style={[s.stopName, i === 0 && { fontFamily: fonts.semibold }]} numberOfLines={1}>{st}</Text>
                      </View>
                    ))}
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {tb.trains.map((tr, j) => (
                      <View key={j} style={s.trainCol}>
                        <Text style={[s.trainHead, { textAlign: "right" }]} numberOfLines={1}>{tr.code}</Text>
                        {tr.times.map((x, i) => (
                          <View key={i} style={[s.cell, { alignItems: "flex-end" }, i === 0 && { backgroundColor: colors.brandHalo }]}>
                            <Text style={[s.trainTime, i === 0 && { fontFamily: fonts.semibold }, !x && { color: colors.muted }]}>{x ?? "—"}</Text>
                          </View>
                        ))}
                      </View>
                    ))}
                  </ScrollView>
                </View>
              </View>
            ))}
            <Text style={s.note}>{[t("« — » : ce train ne s’arrête pas là. Glissez vers la gauche pour les trains suivants."), trains.data?.demo ? t("Démonstration : ajoutez la clé PRIM pour les vrais horaires.") : null].filter(Boolean).join(" ")}</Text>
          </View>
        ) : null}
      </Sheet>
    </SubPage>
  );
}

// V11 suite, point 6 (maquette « 4-horaires ») : une gare ou une station trouvée — son dessin, le nom (le début écrit
// en gras), ses lignes en mots, et les pastilles des lignes de train et de métro
const HEAVY_FIRST: TransitMode[] = ["rer", "train", "metro", "tram", "bus"];
/** Le dessin d'une gare ou d'une station : celui de sa ligne la plus « lourde » (train avant métro avant bus). */
function topMode(ls: Line[]): TransitMode {
  return HEAVY_FIRST.find((md) => ls.some((l) => (l.mode ?? "metro") === md)) ?? "bus";
}
/** V14 (HOR-01) : les lignes en mots, trains et bus ensemble : « RER C · H · J · 13 bus », « Métro 2, 13 · 4 bus ». */
function linesInWords(ls: Line[]) {
  const of = (md: TransitMode) => [...new Set(ls.filter((l) => (l.mode ?? "metro") === md).map((l) => l.code))];
  const parts: string[] = [];
  for (const c of of("rer")) parts.push(`RER ${c}`);
  parts.push(...of("train"));
  if (of("metro").length) parts.push(`${t("Métro")} ${of("metro").join(", ")}`);
  if (of("tram").length) parts.push(`${t("Tram")} ${of("tram").join(", ")}`);
  const bus = of("bus").length;
  if (bus) parts.push(t(`${bus} bus`));
  return parts.join(" · ");
}
const plainName = (n: string) =>
  n
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(gare|station) (de |du |des |d )?/, "")
    .replace(/ /g, "");
/**
 * V14 (HOR-01, photo « Ermont » du 19/12) : la gare et l'arrêt de bus du même nom juste à côté (« Ermont - Eaubonne » et
 * « Gare d'Ermont - Eaubonne », moins de 600 m) ne font qu'une ligne : celle de la gare, avec les bus en plus.
 */
function mergeStations<T extends { id: string; name: string; lat: number; lon: number; lines?: Line[]; modes?: TransitMode[] }>(xs: T[]): T[] {
  const out: T[] = [];
  for (const x of xs) {
    const k = plainName(x.name);
    const i = out.findIndex((y) => plainName(y.name) === k && Math.abs(y.lat - x.lat) < 0.006 && Math.abs(y.lon - x.lon) < 0.009);
    if (i < 0) {
      out.push(x);
      continue;
    }
    const y = out[i];
    const heavy = (z: T) => (z.lines ?? []).some((l) => l.mode !== "bus");
    const keep = heavy(x) && !heavy(y) ? x : y;
    const lines = [...(keep.lines ?? [])];
    for (const l of [...(x.lines ?? []), ...(y.lines ?? [])]) if (!lines.some((m) => m.id === l.id)) lines.push(l);
    out[i] = { ...keep, lines, modes: [...new Set([...(y.modes ?? []), ...(x.modes ?? [])])] };
  }
  return out;
}
/** « Ligne 2 », « RER C », « Ligne J », « Tram T3a », « Bus 21 » (le titre de la carte d'une ligne, F3) */
function lineLabel(l: Line) {
  const m = l.mode ?? "metro";
  return m === "rer" ? `RER ${l.code}` : m === "bus" ? `${t("Bus")} ${l.code}` : m === "tram" ? `${t("Tram")} ${l.code}` : `${t("Ligne")} ${l.code}`;
}
const MODE_TINT: Record<TransitMode, string> = { rer: ink.indigo, train: ink.indigo, metro: ink.blue, tram: ink.green, bus: ink.gray };
const plain = (ch: string) => ch.normalize("NFD")[0].toLowerCase();
function SearchRow({ x, q, onPress, added }: { x: SearchStation; q: string; onPress: () => void; added?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ORDER: TransitMode[] = ["rer", "train", "metro", "tram", "bus"];
  const ls = ORDER.flatMap((md) => (x.lines ?? []).filter((l) => (l.mode ?? "metro") === md));
  const top = (ORDER.find((md) => (x.modes ?? []).includes(md) || ls.some((l) => l.mode === md)) ?? "bus") as TransitMode;
  const name = [...x.name];
  const qq = [...q].map(plain).join("");
  const flat = name.map(plain).join("");
  const at = qq ? flat.indexOf(qq) : -1;
  // V14 (HOR-01, maquette 6) : trains et bus sur une seule ligne : « RER C · H · J · 13 bus », « Métro 2, 13 · 4 bus »
  const sub = ls.length ? linesInWords(ls) : x.city || x.network_label;
  const badges = ls.filter((l) => l.mode !== "bus").slice(0, 3);
  return (
    <Pressable testID={`timetable-result-${x.id}`} onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[s.resIcon, { backgroundColor: MODE_TINT[top] }]}>
        <Lucide name={MODE_ICON[top] as any} size={17} color={ink.white} />
      </View>
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text style={s.rowName} numberOfLines={1}>
          {at >= 0 ? (
            <>
              {name.slice(0, at).join("")}
              <Text style={{ fontFamily: fonts.bold }}>{name.slice(at, at + qq.length).join("")}</Text>
              {name.slice(at + qq.length).join("")}
            </>
          ) : (
            x.name
          )}
        </Text>
        {sub ? <Text style={s.rowSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {added ? <Lucide name="check" size={19} color={colors.brandPrimary} /> : null}
      {!added && badges.length ? (
        <View style={{ flexDirection: "row", gap: 5 }}>
          {badges.map((l) => (
            <View key={l.id} style={{ transform: [{ scale: 0.82 }] }}><LineBadge line={l} /></View>
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  flatRow: { flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 16, minHeight: 66, paddingVertical: 8 },
  flatSep: { position: "absolute", left: 16, right: 0, top: 0, height: 1 },
  flatBadge: { width: 36, alignItems: "flex-start" },
  flatName: { fontFamily: fonts.medium, fontSize: fs.body, lineHeight: 21, color: c.onSurface },
  search: { marginTop: 16, height: 44, borderRadius: radii.chip, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: 44, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 0 },
  resIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  addingBar: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 10, paddingHorizontal: 4 },
  link: { fontFamily: fonts.semibold, fontSize: fs.text },
  mineBadges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  addIcon: { width: 32, height: 32, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8, paddingHorizontal: 4 },
  traffic: { marginTop: 10, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19.5 },
  under: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  when: { fontFamily: fonts.semibold, fontSize: fs.body, fontVariant: ["tabular-nums"] },
  lineHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 56 },
  lineName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  dirRow: { flexDirection: "row", alignItems: "center", gap: 12, marginLeft: 16, paddingRight: 16, minHeight: 62, paddingVertical: 9, borderTopWidth: 0.5, borderTopColor: c.divider },
  dirName: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  dirMin: { fontFamily: fonts.bold, fontSize: fs.title, fontVariant: ["tabular-nums"] },
  dirUnit: { fontFamily: fonts.semibold, fontSize: fs.text },
  lead: { marginTop: 14, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  note: { marginTop: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  head: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4, paddingHorizontal: 4 },
  dir: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  dirs: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  dirChip: { maxWidth: "100%", borderRadius: radii.round, paddingHorizontal: 12, paddingVertical: 7 },
  dirChipText: { fontFamily: fonts.medium, fontSize: fs.text },
  otherIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  card: { borderRadius: radii.card, overflow: "hidden" },
  sep: { height: 0.5, marginLeft: 64, backgroundColor: c.border },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 60, paddingVertical: 8 },
  rowName: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  wait: { paddingVertical: 30, alignItems: "center", gap: 6 },
  hour: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
  h: { width: 24, fontFamily: fonts.semibold, fontSize: fs.body, lineHeight: 22, color: c.onSurface, textAlign: "right", fontVariant: ["tabular-nums"] },
  mins: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.onSurface, fontVariant: ["tabular-nums"] },
  next: { fontFamily: fonts.bold },
  firstLast: { marginTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, minHeight: 50 },
  firstLastValue: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, fontVariant: ["tabular-nums"] },
  show: { marginTop: 16, height: 52, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  showText: { fontFamily: fonts.semibold, fontSize: fs.body },
  firstLastRow: { flexDirection: "row", gap: 12, marginTop: 14 },
  bigCard: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  bigLabel: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  bigValue: { fontFamily: fonts.bold, fontSize: fs.large, color: c.onSurface, fontVariant: ["tabular-nums"] },
  groupHead: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  band: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, minHeight: 50, gap: 10 },
  bandTime: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, fontVariant: ["tabular-nums"] },
  bandFreq: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  dot: { width: 8, height: 8, borderRadius: radii.round },
  freqLine: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 50 },
  freqText: { flex: 1, fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  trainNav: { flexDirection: "row", gap: 8, marginTop: 14 },
  navChip: { flexDirection: "row", alignItems: "center", gap: 4, height: 36, paddingHorizontal: 12, borderRadius: radii.round },
  navText: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface, fontVariant: ["tabular-nums"] },
  stopCol: { width: 138, paddingTop: 10 },
  trainCol: { width: 64, paddingTop: 10 },
  trainHead: { height: 22, paddingHorizontal: 10, fontFamily: fonts.semibold, fontSize: fs.small, color: c.muted, textTransform: "uppercase" },
  cell: { height: 40, justifyContent: "center", paddingHorizontal: 12 },
  stopName: { fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface },
  trainTime: { fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface, fontVariant: ["tabular-nums"] },
  dotSpace: { width: 8 },
}));
