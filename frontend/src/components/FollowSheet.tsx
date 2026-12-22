// Suivre une ligne depuis un lieu (V10, point 10, maquettes 4, 7 et 8) : le « + » d'un arrêt ouvre cette feuille — la
// ligne (s'il y en a plusieurs), la direction (l'une, l'autre ou les deux), et pour une station lointaine le temps pour y
// aller (vélo, bus…). « Suivre la ligne 12 » l'ajoute à l'écran, rattachée au lieu.
// Aussi : « Chercher une autre station », sur tout le réseau, même loin à pied.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { addLine, fetchDirections, Line, MAX_EXTRAS, Pace, Place, searchStations, Station, useDevice, walkMinutes, searchRefetch } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PrimaryButton, Segmented } from "@/src/components/ui";
import { haversine } from "@/src/geo";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";

export type FollowTarget = { station: Station; walk: number; far?: boolean };

const MODE_NAME: Record<string, string> = { metro: "Métro", rer: "RER", train: "Train", tram: "Tram", bus: "Bus" };
export const lineName = (l: Line) => (l.mode === "rer" ? `RER ${l.code}` : `${t(MODE_NAME[l.mode ?? "bus"] ?? "Ligne")} ${l.code}`);
// « Suivre la ligne 12 », « Suivre le RER B », « Suivre le bus 40 »
export const followLabel = (l: Line) =>
  t(l.mode === "rer" ? `Suivre le RER ${l.code}` : l.mode === "bus" ? `Suivre le bus ${l.code}` : l.mode === "tram" ? `Suivre le tram ${l.code}` : l.mode === "train" ? `Suivre le train ${l.code}` : `Suivre la ligne ${l.code}`);

// V12.0.2 : un arrêt d'« Autour, à pied » (« idfmap:IDFM:71408 ») et la ligne suivie, rangée par le serveur sous son vrai
// identifiant (« stop_area:IDFM:71408 ») : la même station (même numéro, même ligne)
const sameStop = (a: string, b: string) => a === b || a.split(":").pop() === b.split(":").pop();

export function FollowSheet({ target, place, followed, onClose, onAdded, addLabel }: { target: FollowTarget | null; place: Place; followed: { stationId: string; lineId: string }[]; onClose: () => void; onAdded?: (id: string) => void; addLabel?: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { data: device } = useDevice();
  const st = target?.station;
  const firstFree = st?.lines.find((l) => !followed.some((f) => sameStop(f.stationId, st.id) && f.lineId === l.id)) ?? st?.lines[0] ?? null;
  const [line, setLine] = useState<Line | null>(firstFree);
  const [dir, setDir] = useState<string>("both");
  // très loin à pied (une autre ville) : on part de 30 min, à régler (train, voiture…)
  const start = (w?: number) => (w == null ? 0 : w <= 60 ? w : 30);
  const [time, setTime] = useState(start(target?.walk));
  useEffect(() => {
    setLine(firstFree);
    setDir("both");
    setTime(start(target?.walk));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.id]);
  const q = useQuery({
    queryKey: ["directions", st?.id, line?.id],
    enabled: !!st && !!line,
    queryFn: () => fetchDirections(st!.id, line!.id, st!.lat, st!.lon, st!.name),
    staleTime: 3600000,
  });
  const groups = (q.data?.groups ?? (q.data?.directions ?? []).map((n) => ({ name: n, names: [n], partial: [] }))).slice(0, 2);
  if (!target || !st) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;

  const follow = () => {
    if (!line) return;
    const home = device?.profiles?.home;
    if (home?.station && (home.extras?.length ?? 0) >= MAX_EXTRAS) {
      iosAlert(t("L’écran est plein"), t("8 lignes au plus. Retirez-en une dans Mes lieux pour en suivre une autre."), [{ text: "OK" }]);
      return;
    }
    const grp = groups.find((x) => x.name === dir);
    const id = `x${Date.now().toString(36)}`;
    addLine({
      id,
      station: { id: st.id, name: st.name, lat: st.lat, lon: st.lon, distance_m: st.distance_m, lines: st.lines },
      line,
      direction: grp ? grp.name : null,
      both_directions: !grp,
      direction_group: grp ? grp.names : [],
      walk_minutes: time !== target.walk ? time : 0, // 0 : le serveur compte la marche depuis le lieu
      place_id: place.id || null, // V11 : sans lieu enregistré (Ajouter une ligne de la page Transport), aucun lieu
    }).catch(() => undefined);
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    haptic("success");
    onAdded?.(id);
    onClose();
  };

  return (
    <Sheet visible title={target.walk <= 60 ? `${st.name} · ${target.walk} min` : st.name} onClose={onClose} testID="follow-sheet">
      <View style={{ gap: 6 }}>
        {st.lines.length > 1 ? (
          <>
            <Text style={s.head}>{t("Ligne")}</Text>
            <View style={[s.card, { backgroundColor: g.card }]}>
              {st.lines.slice(0, 8).map((l, i) => {
                const on = line?.id === l.id;
                const done = followed.some((f) => sameStop(f.stationId, st.id) && f.lineId === l.id);
                return (
                  <Pressable key={l.id} testID={`follow-line-${l.code}`} onPress={() => { setLine(l); setDir("both"); }} style={[s.row, i > 0 && s.sepTop]}>
                    <LineBadge line={l} />
                    <Text style={s.rowText} numberOfLines={1}>{lineName(l)}</Text>
                    {done ? <Text style={s.done}>{t("Déjà suivie")}</Text> : null}
                    {on ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}

        <Text style={s.head}>{t("Direction")}</Text>
        {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ paddingVertical: 10 }} /> : null}
        {!q.isLoading && groups.length && groups.every((x) => x.name.length <= 14) ? (
          <Segmented testID="follow-dir" value={dir} onChange={setDir} options={[...groups.map((x) => ({ value: x.name, label: x.name })), { value: "both", label: "Les deux" }]} />
        ) : null}
        {/* V10.5 : des noms de terminus longs (« Porte de Clignancourt ») : une ligne chacun, plus de nom coupé */}
        {!q.isLoading && groups.length && !groups.every((x) => x.name.length <= 14) ? (
          <View style={[s.card, { backgroundColor: g.card }]}>
            {[...groups.map((x) => ({ v: x.name, label: `→ ${x.name}` })), { v: "both", label: t("Les deux directions") }].map((o, i) => (
              <Pressable key={o.v} testID={`follow-dir-${i}`} onPress={() => setDir(o.v)} style={[s.row, i > 0 && s.sepTop]}>
                <Text style={s.rowText} numberOfLines={2}>{o.label}</Text>
                {dir === o.v ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
        {!q.isLoading && !groups.length ? <Text style={s.note}>{t("Les deux directions s’afficheront.")}</Text> : null}

        {target.far || target.walk > 10 ? (
          <>
            <Text style={s.head}>{t("Pour y aller")}</Text>
            <View style={[s.card, s.row, { backgroundColor: g.card }]}>
              <View style={[s.timeIcon, { backgroundColor: ink.purple }]}>
                <Lucide name={time < target.walk ? "bike" : "footprints"} size={16} color={ink.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowText}>{`${time} min`}</Text>
                <Text style={s.sub}>{target.walk <= 120 ? t(`${target.walk} min à pied d’habitude`) : t("Trop loin à pied : réglez le temps pour y aller")}</Text>
              </View>
              <View style={[s.stepper, { backgroundColor: colors.surfaceTertiary }]}>
                <Pressable testID="follow-time-minus" onPress={() => setTime((x) => Math.max(1, x - 1))} style={s.step} hitSlop={4}>
                  <Lucide name="minus" size={18} color={colors.onSurface} />
                </Pressable>
                <View style={[s.stepSep, { backgroundColor: colors.border }]} />
                <Pressable testID="follow-time-plus" onPress={() => setTime((x) => Math.min(90, x + 1))} style={s.step} hitSlop={4}>
                  <Lucide name="plus" size={18} color={colors.onSurface} />
                </Pressable>
              </View>
            </View>
          </>
        ) : null}

        <View style={{ marginTop: 14 }}>
          <PrimaryButton testID="follow-go" label={addLabel ? t(addLabel) : line ? followLabel(line) : t("Suivre")} disabled={!line} onPress={follow} />
        </View>
      </View>
    </Sheet>
  );
}

// « Chercher une autre station » : n'importe quelle station du réseau, avec son temps à pied depuis le lieu
export function StationSearchSheet({ visible, place, pace, onPick, onClose }: { visible: boolean; place: Place; pace: Pace; onPick: (t: FollowTarget) => void; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  const r = useQuery({
    queryKey: ["station-search", deb, place.address.lat.toFixed(3), place.address.lon.toFixed(3)],
    enabled: visible && deb.length >= 2,
    queryFn: () => searchStations(deb, place.address.lat, place.address.lon), refetchInterval: searchRefetch,
    staleTime: 600000,
  });
  const list = (r.data?.stations ?? []).filter((x) => x.lines?.length).slice(0, 12).map((x) => {
    const m = x.distance_m ?? haversine(place.address.lat, place.address.lon, x.lat, x.lon);
    return { st: { id: x.id, name: x.name, lat: x.lat, lon: x.lon, distance_m: m, lines: x.lines } as Station, walk: walkMinutes(m, pace), city: x.city };
  });
  return (
    <Sheet visible={visible} title={t("Chercher une station")} onClose={onClose} testID="station-search">
      <View style={{ gap: 10 }}>
        <View style={[s.search, { backgroundColor: g.card }]}>
          <Lucide name="search" size={18} color={colors.muted} />
          <TextInput testID="station-search-input" value={q} onChangeText={setQ} placeholder={t("Nom de la station")} placeholderTextColor={colors.muted} autoFocus autoCorrect={false} style={s.input} />
        </View>
        {r.isFetching ? <ActivityIndicator color={colors.muted} /> : null}
        {list.length ? (
          <>
            <Text style={s.head}>{t("Stations")}</Text>
            <View style={[s.card, { backgroundColor: g.card }]}>
              {list.map((x, i) => (
                <Pressable key={x.st.id} testID={`station-search-${i}`} onPress={() => onPick({ station: x.st, walk: x.walk, far: true })} style={[s.row, i > 0 && s.sepTop]}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.rowText} numberOfLines={1}>{x.st.name}</Text>
                    <View style={s.badges}>
                      {x.st.lines.slice(0, 6).map((l) => <LineBadge key={l.id} line={l} />)}
                    </View>
                  </View>
                  <Text style={s.walk}>{x.walk > 60 ? x.city : `${x.walk} min`}</Text>
                  <View style={[s.plus, { backgroundColor: colors.brandHalo }]}>
                    <Lucide name="plus" size={16} color={colors.brandPrimary} />
                  </View>
                </Pressable>
              ))}
            </View>
            <Text style={s.note}>{t("Le temps à pied depuis ce lieu. Vous pourrez le changer (vélo, bus…).")}</Text>
          </>
        ) : null}
        {!r.isFetching && deb.length >= 2 && r.data && !list.length ? <Text style={s.note}>{t("Aucune station trouvée.")}</Text> : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 10, marginBottom: 2, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.tile, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 52, paddingVertical: 8 },
  sepTop: { borderTopWidth: 0.5, borderTopColor: c.border },
  rowText: { flex: 1, fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  done: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  note: { paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  timeIcon: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  stepper: { flexDirection: "row", alignItems: "center", borderRadius: radii.chip, height: 34 },
  step: { width: 46, height: 34, alignItems: "center", justifyContent: "center" },
  stepSep: { width: 0.5, height: 18 },
  search: { height: 46, borderRadius: radii.chip, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  walk: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  plus: { width: 28, height: 28, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
}));
