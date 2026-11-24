// Fiches horaires (10.0, Mes trajets) : tous les passages prévus d'une ligne suivie à sa station, un jour de semaine, un
// samedi ou un dimanche (serveur : /lines/timetable, src/timetable.ts). Sans ligne choisie, la liste des départs suivis,
// et « Une autre ligne » : la carte, une station, une de ses lignes (?any=…), puis le sens choisi en haut de la fiche.
// Pour une ligne : l'heure en cours mise en avant (les heures passées en retrait), le prochain passage en bleu, le
// premier et le dernier, et « Afficher sur l'objet » : les prochains passages en message sur l'écran au mur, une heure.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { fetchDirections, Line, MAIN_STOP_ID, MODE_LABEL, Station, stationLines, TransitMode } from "@/src/api";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { ScreenLine, screenLines } from "@/src/components/LineSheet";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale, Segmented } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { fetchTimetable, fetchTrains, nextTimes, TimetableDay, todayKind } from "@/src/timetable";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

const pad = (n: number) => String(n).padStart(2, "0");

export default function Timetables() {
  const { line: lineId, via, any, station: stationParam } = useLocalSearchParams<{ line?: string; via?: string; any?: string; station?: string }>();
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
    queryFn: () => fetchDirections(picked!.station.id, picked!.line.id, picked!.station.lat, picked!.station.lon),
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
  const [day, setDay] = useState<TimetableDay>(todayKind());
  const [sent, setSent] = useState(false);
  const [all, setAll] = useState(false); // métro, tram : « Voir tous les horaires »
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
      return stationParam ? (JSON.parse(stationParam) as { id: string; name: string; lat?: number; lon?: number }) : null;
    } catch {
      return null;
    }
  }, [stationParam]);
  const stLines = useQuery({
    queryKey: ["station-lines", station?.id ?? ""],
    enabled: !!station,
    queryFn: () => stationLines(station!.id, undefined, undefined, station!.name, station!.lat != null && station!.lon != null ? { lat: station!.lat, lon: station!.lon } : undefined),
    staleTime: 3600000,
  });
  if (station) {
    const ls = stLines.data?.station.lines ?? [];
    const ORDER: TransitMode[] = ["rer", "train", "metro", "tram", "bus"];
    const by = ORDER.map((md) => ({ md, ls: ls.filter((l) => (l.mode ?? "metro") === md) })).filter((x) => x.ls.length);
    const open = (l: Line) => router.push(`/horaires?any=${encodeURIComponent(JSON.stringify({ station: { ...station, ...(stLines.data?.station ? { lat: stLines.data.station.lat, lon: stLines.data.station.lon } : {}) }, line: l }))}&via=station` as any);
    return (
      <SubPage title={station.name} back="Horaires" testID="timetable-station">
        {stLines.isLoading ? (
          <View style={s.wait}>
            <ActivityIndicator color={colors.muted} />
          </View>
        ) : null}
        {stLines.isError ? <Text style={s.lead}>{t("Fiche horaire indisponible pour l’instant. Réessayez dans un moment.")}</Text> : null}
        {by.map(({ md, ls: group }) => (
          <React.Fragment key={md}>
            <Text style={s.groupHead}>{t(MODE_LABEL[md])}</Text>
            <View style={[s.card, { backgroundColor: g.card }]}>
              {group.map((l, i) => (
                <React.Fragment key={l.id}>
                  {i ? <View style={s.sep} /> : null}
                  <Pressable testID={`station-line-${l.code}`} onPress={() => open(l)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                    <LineBadge line={l} />
                    <Text style={[s.rowName, { flex: 1 }]} numberOfLines={1}>{`${t(MODE_LABEL[md])} ${l.code}`}</Text>
                    <Lucide name="chevron-right" size={18} color={colors.border} />
                  </Pressable>
                </React.Fragment>
              ))}
            </View>
          </React.Fragment>
        ))}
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

  // ---- sans ligne : la liste des départs suivis, et « Une autre ligne »
  const other = (
    <View style={[s.card, { backgroundColor: g.card, marginTop: 16 }]}>
      <Pressable testID="timetable-other" onPress={() => router.push("/carte?want=lines&for=timetable" as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={[s.otherIcon, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="search" size={17} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.rowName}>{t("Une autre ligne")}</Text>
          <Text style={s.rowSub}>{t("Une station sur la carte, puis sa ligne")}</Text>
        </View>
        <Lucide name="chevron-right" size={18} color={colors.border} />
      </Pressable>
    </View>
  );
  const stations = Array.from(new Map(lines.map((l) => [l.station.id, l.station])).values());
  if (!line)
    return (
      <SubPage title="Fiches horaires" back="Départs" testID="timetables" lead="Tous les passages prévus d’une ligne, en semaine, le samedi et le dimanche.">
        {lines.length ? (
          <View style={[s.card, { backgroundColor: g.card, marginTop: 16 }]}>
            {lines.map((l, i) => (
              <React.Fragment key={l.id}>
                {i ? <View style={s.sep} /> : null}
                <Pressable testID={`timetable-line-${l.id}`} onPress={() => router.push(`/horaires?line=${encodeURIComponent(l.id)}&via=list` as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <LineBadge line={l.line} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.rowName} numberOfLines={1}>{l.station.name}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`}</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.border} />
                </Pressable>
              </React.Fragment>
            ))}
          </View>
        ) : (
          <Text style={s.lead}>{lineId ? t("Cette ligne n’est plus suivie.") : t("Aucune ligne suivie pour l’instant.")}</Text>
        )}
        {/* V10, point 17 : une page par gare, avec toutes ses lignes */}
        {stations.length ? (
          <>
            <Text style={s.groupHead}>{t("Par gare")}</Text>
            <View style={[s.card, { backgroundColor: g.card }]}>
              {stations.map((st, i) => (
                <React.Fragment key={st.id}>
                  {i ? <View style={s.sep} /> : null}
                  <Pressable testID={`timetable-station-${i}`} onPress={() => router.push(`/horaires?station=${encodeURIComponent(JSON.stringify({ id: st.id, name: st.name, lat: st.lat, lon: st.lon }))}` as any)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                    <View style={[s.otherIcon, { backgroundColor: colors.brandHalo }]}>
                      <Lucide name="building-2" size={17} color={colors.brandPrimary} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.rowName} numberOfLines={1}>{st.name}</Text>
                      <Text style={s.rowSub}>{t("Toutes les lignes de la gare")}</Text>
                    </View>
                    <Lucide name="chevron-right" size={18} color={colors.border} />
                  </Pressable>
                </React.Fragment>
              ))}
            </View>
          </>
        ) : null}
        {other}
      </SubPage>
    );

  const tt = q.data;
  const today = !!tt?.next;
  const nowH = new Date().getHours();
  // l'ordre de la journée de service : 5 h, 6 h… 23 h, puis 0 h et 1 h du matin
  const rank = (h: number) => (h < 4 ? h + 24 : h);
  const next5 = nextTimes(tt, 5);
  const freq = (line.line.mode === "metro" || line.line.mode === "tram") && (tt?.bands?.length ?? 0) > 0;
  const show = () => {
    const head = `${line.line.code} ${line.station.name}${line.both || !line.direction ? "" : ` → ${line.direction}`}`;
    const text = [`${head} : ${next5.join(" · ")}`, `${line.line.code} ${line.station.name} : ${next5.join(" · ")}`, `${line.line.code} : ${next5.join(" · ")}`].find((x) => x.length <= 80) ?? `${line.line.code} : ${next5.slice(0, 3).join(" · ")}`;
    m.sendMessage(text, 60);
    haptic("success");
    setSent(true);
    setTimeout(() => setSent(false), 4000);
  };
  const dateLabel = tt?.date ? new Date(`${tt.date}T12:00:00`).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" }) : null;

  return (
    <SubPage title={line.station.name} back={via === "list" || via === "station" ? "Horaires" : via === "map" ? "Carte" : "Départs"} testID="timetable">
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

      {isTrain && (trains.data?.tables?.length ?? 0) > 0 ? (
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
          <Text style={s.groupHead}>{t("Tous les passages")}</Text>
        </View>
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

      {/* V10, point 17 : un métro ou un tram se lit en fréquence — le premier, le dernier, puis « toutes les 2 min »
          par tranche de la journée ; la liste minute par minute reste dessous (« Voir tous les horaires ») */}
      {tt && tt.hours.length && freq ? (
        <>
          <View style={s.firstLastRow} testID="timetable-freq">
            {[
              ["Premier", tt.first],
              ["Dernier", tt.last],
            ].map(([k, v]) => (
              <View key={k} style={[s.card, s.bigCard, { backgroundColor: g.card }]}>
                <Text style={s.bigLabel}>{t(k as string)}</Text>
                <Text style={s.bigValue}>{v ?? "–"}</Text>
              </View>
            ))}
          </View>
          <Text style={s.groupHead}>{t(line.line.mode === "tram" ? "Un tram passe" : "Un métro passe")}</Text>
          <View style={[s.card, { backgroundColor: g.card }]} testID="timetable-bands">
            {(tt.bands ?? []).map((b, i) => (
              <React.Fragment key={b.from}>
                {i ? <View style={[s.sep, { marginLeft: 16 }]} /> : null}
                <View style={s.band} testID={b.now ? "timetable-band-now" : undefined}>
                  <Text style={s.bandTime}>{`${b.from} – ${b.to}`}</Text>
                  <Text style={s.bandFreq}>{t(b.lo === b.hi ? `toutes les ${b.lo} min` : `toutes les ${b.lo} à ${b.hi} min`)}</Text>
                  {b.now && today ? <View style={[s.dot, { backgroundColor: colors.brandPrimary }]} /> : <View style={s.dotSpace} />}
                </View>
              </React.Fragment>
            ))}
          </View>
          <Pressable testID="timetable-all" onPress={() => setAll((x) => !x)} style={({ pressed }) => [s.card, s.row, { backgroundColor: g.card, marginTop: 14 }, pressed && { opacity: 0.7 }]}>
            <View style={[s.otherIcon, { backgroundColor: colors.muted }]}>
              <Lucide name="list" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.rowName}>{t(all ? "Masquer tous les horaires" : "Voir tous les horaires")}</Text>
              <Text style={s.rowSub}>{t("Minute par minute, heure par heure")}</Text>
            </View>
            <Lucide name={all ? "chevron-up" : "chevron-down"} size={18} color={colors.border} />
          </Pressable>
        </>
      ) : null}

      {tt && tt.hours.length && (!freq || all) ? (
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
          {!freq ? (
            <View style={[s.card, s.firstLast, { backgroundColor: g.card }]}>
              <Text style={s.rowName}>{t("Premier · dernier")}</Text>
              <Text style={s.firstLastValue}>{`${tt.first ?? "–"} · ${tt.last ?? "–"}`}</Text>
            </View>
          ) : null}
        </>
      ) : null}
      {tt && tt.hours.length ? (
        <>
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
              <Lucide name="chevron-right" size={18} color={colors.border} />
            </Pressable>
          ) : null}
        </>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 14, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  note: { marginTop: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  head: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4, paddingHorizontal: 4 },
  dir: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  dirs: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  dirChip: { maxWidth: "100%", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  dirChipText: { fontFamily: fonts.medium, fontSize: 14.5 },
  otherIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  card: { borderRadius: 22, overflow: "hidden" },
  sep: { height: 0.5, marginLeft: 64, backgroundColor: c.border },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 60, paddingVertical: 8 },
  rowName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  wait: { paddingVertical: 30, alignItems: "center", gap: 6 },
  hour: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
  h: { width: 24, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: c.onSurface, textAlign: "right", fontVariant: ["tabular-nums"] },
  mins: { flex: 1, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.onSurface, fontVariant: ["tabular-nums"] },
  next: { fontFamily: fonts.bold },
  firstLast: { marginTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, minHeight: 50 },
  firstLastValue: { fontFamily: fonts.regular, fontSize: 16, color: c.muted, fontVariant: ["tabular-nums"] },
  show: { marginTop: 16, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  showText: { fontFamily: fonts.semibold, fontSize: 16 },
  firstLastRow: { flexDirection: "row", gap: 12, marginTop: 14 },
  bigCard: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  bigLabel: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  bigValue: { fontFamily: fonts.bold, fontSize: 28, color: c.onSurface, fontVariant: ["tabular-nums"] },
  groupHead: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  band: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, minHeight: 50, gap: 10 },
  bandTime: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface, fontVariant: ["tabular-nums"] },
  bandFreq: { fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  dot: { width: 8, height: 8, borderRadius: 4 },
  trainNav: { flexDirection: "row", gap: 8, marginTop: 14 },
  navChip: { flexDirection: "row", alignItems: "center", gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18 },
  navText: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface, fontVariant: ["tabular-nums"] },
  stopCol: { width: 132, paddingTop: 10 },
  trainCol: { width: 58, paddingTop: 10 },
  trainHead: { height: 22, paddingHorizontal: 12, fontFamily: fonts.semibold, fontSize: 12, color: c.muted, letterSpacing: 0.3, textTransform: "uppercase" },
  cell: { height: 40, justifyContent: "center", paddingHorizontal: 12 },
  stopName: { fontFamily: fonts.regular, fontSize: 15, color: c.onSurface },
  trainTime: { fontFamily: fonts.regular, fontSize: 15, color: c.onSurface, fontVariant: ["tabular-nums"] },
  dotSpace: { width: 8 },
}));
