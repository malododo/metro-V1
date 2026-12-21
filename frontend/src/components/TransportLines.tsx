// V11 (PDF « suite n°2 », point 8, maquette « La page Transport ») : les lignes de l'écran comme les réglages d'iOS.
// « Sur l'écran · 2 sur 4 » puis « En réserve », écrits pareil : un rond rouge « − » fait descendre une ligne, un rond vert
// « + » la fait monter (grisé quand l'écran est plein), la poignée à droite la glisse d'un groupe à l'autre ; le nombre de
// lignes suit tout seul (plus de chiffres 1 à 4 à part). « Ajouter une ligne » est la dernière rangée et ouvre une feuille
// sur place : la recherche, les stations proches de chaque lieu, puis la ligne et le sens.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { haptic } from "@/src/a11y";
import { fetchAround, homeAddress, orderLines, Place, searchRefetch, searchStations, Station, walkMinutes } from "@/src/api";
import { DragList } from "@/src/components/DragList";
import { FollowSheet, FollowTarget } from "@/src/components/FollowSheet";
import { useGrouped } from "@/src/components/IosList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { useScreenCount } from "@/src/components/ScreenCount";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { afterDrag } from "@/src/transportRules";
import { useMetro } from "@/src/useMetro";

export function TransportLines() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const good = scheme === "dark" ? ink.greenNight : colors.success;
  const { count, max, setCount } = useScreenCount();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const [order, setOrder] = useState<string[] | null>(null);
  const [shownLocal, setShownLocal] = useState<number | null>(null);
  const sorted = order ? [...lines].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : lines;
  const shown = Math.min(shownLocal ?? count, sorted.length);
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [adding, setAdding] = useState(false);
  const [pendingNew, setPendingNew] = useState<string | null>(null);
  const placeOf = (id: string | null) => places.find((p) => p.id === id);

  // une ligne ajoutée par la feuille : elle va sur l'écran s'il reste de la place
  useEffect(() => {
    if (!pendingNew || !lines.some((l) => l.id === pendingNew)) return;
    const ids = lines.map((l) => l.id).filter((x) => x !== pendingNew);
    if (shown < max) {
      ids.splice(shown, 0, pendingNew);
      apply(ids, shown + 1);
    }
    setPendingNew(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNew, lines.map((l) => l.id).join("|")]);

  const apply = (ids: string[], n: number) => {
    setOrder(ids);
    setShownLocal(n);
    orderLines(ids)
      .catch(() => undefined)
      .finally(() => setTimeout(() => setOrder(null), 1500));
    if (n !== count) setCount(n);
    setTimeout(() => setShownLocal(null), 1500);
  };
  const ids = sorted.map((l) => l.id);
  const down = (l: ScreenLine) => {
    if (shown <= 1) return haptic("warning");
    haptic("select");
    const rest = ids.filter((x) => x !== l.id);
    rest.splice(shown - 1, 0, l.id);
    apply(rest, shown - 1);
  };
  const up = (l: ScreenLine) => {
    if (shown >= max) return haptic("warning");
    haptic("select");
    const rest = ids.filter((x) => x !== l.id);
    rest.splice(shown, 0, l.id);
    apply(rest, shown + 1);
  };
  const dropped = (next: string[]) => apply(next, afterDrag(ids, next, shown, max));

  const head = (label: string, right?: string) => (
    <View style={s.headRow}>
      <Text style={s.head}>{t(label)}</Text>
      {right ? <Text style={s.headRight}>{right}</Text> : null}
    </View>
  );
  const separator = (i: number) =>
    i === shown - 1 ? (
      <View style={{ backgroundColor: g.page }}>
        <Text style={s.foot}>{t(shown >= max ? "L’écran est plein." : "Les lignes montrées sur l’écran, dans l’ordre.")}</Text>
        {head("En réserve")}
      </View>
    ) : (
      <View style={{ backgroundColor: g.card }}>
        <View style={[s.sep, { marginLeft: 70 }]} />
      </View>
    );
  const render = (l: ScreenLine, i: number, handle: React.ReactNode, dragging: boolean) => {
    const on = i < shown;
    const e = live.get(l.id);
    const pl = placeOf(l.placeId);
    const full = !on && shown >= max;
    return (
      <View style={[s.row, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }, (i === 0 || i === shown) && s.topRound, (on && i === shown - 1) || dragging ? s.bottomRound : null, dragging && s.topRound]} testID={`tline-${l.id}`}>
        <Pressable
          testID={on ? `tline-down-${l.id}` : `tline-up-${l.id}`}
          accessibilityRole="button"
          accessibilityLabel={t(on ? "Mettre en réserve" : "Montrer sur l’écran")}
          onPress={() => (on ? down(l) : up(l))}
          hitSlop={10}
          style={[s.round, { backgroundColor: on ? ink.red : full ? colors.border : ink.green }, on && shown <= 1 && { opacity: 0.35 }]}
        >
          {on ? <View style={s.bar} /> : <Lucide name="plus" size={15} color={ink.white} />}
        </Pressable>
        <Pressable testID={`tline-open-${l.id}`} onPress={() => setOpen(l)} style={s.main}>
          <LineBadge line={l.line} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={s.name} numberOfLines={1}>{l.station.name}</Text>
            <Text style={s.sub} numberOfLines={1}>
              {[l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`, pl && places.length > 1 ? pl.name : null].filter(Boolean).join(" · ")}
            </Text>
          </View>
          {on && e && e.state === "ok" && e.minutes != null ? (
            <View style={s.minRow} testID={`tline-min-${l.id}`}>
              {e.realtime === true ? <View style={[s.dot, { backgroundColor: good }]} /> : null}
              <Text style={s.min}>{e.far ? e.time : `${e.minutes} min`}</Text>
              {e.realtime === false ? <Text style={s.planned}>{t("prévu")}</Text> : null}
            </View>
          ) : null}
        </Pressable>
        {handle}
      </View>
    );
  };

  return (
    <>
      {head("Sur l’écran", `${shown} ${t("sur")} ${max}`)}
      {sorted.length ? (
        <View style={[s.card]}>
          <DragList testID="tlines-drag" items={sorted} keyOf={(l) => l.id} onOrder={dropped} separator={separator} keepSeparator={(i) => i === shown - 1} render={render} />
          {shown === sorted.length ? <Text style={[s.foot, { backgroundColor: g.page }]}>{t(shown >= max ? "L’écran est plein." : "Les lignes montrées sur l’écran, dans l’ordre.")}</Text> : null}
          <Pressable testID="transport-add-line" onPress={() => (haptic("select"), setAdding(true))} style={[s.add, { backgroundColor: g.card }, shown === sorted.length ? s.allRound : s.bottomRound, shown < sorted.length && s.addSep]}>
            <View style={[s.round, { backgroundColor: colors.brandPrimary }]}>
              <Lucide name="plus" size={15} color={ink.white} />
            </View>
            <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter une ligne")}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable testID="transport-add-line" onPress={() => setAdding(true)} style={[s.add, s.allRound, { backgroundColor: g.card }]}>
          <View style={[s.round, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="plus" size={15} color={ink.white} />
          </View>
          <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter une ligne")}</Text>
        </Pressable>
      )}
      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
      <AddLineSheet
        visible={adding}
        places={places}
        followed={lines.map((l) => ({ stationId: l.station.id, lineId: l.line.id }))}
        onMap={() => {
          setAdding(false);
          router.push("/carte?want=lines&pick=1" as any);
        }}
        onAdded={(id) => setPendingNew(id)}
        onClose={() => setAdding(false)}
      />
    </>
  );
}

/** « Ajouter une ligne » : chercher, ou choisir parmi les stations proches d'un lieu ; puis la ligne et le sens. */
function AddLineSheet({ visible, places, followed, onMap, onAdded, onClose }: { visible: boolean; places: Place[]; followed: { stationId: string; lineId: string }[]; onMap: () => void; onAdded: (id: string) => void; onClose: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const [placeId, setPlaceId] = useState<string | null>(null);
  // sans lieu enregistré : l'adresse de chez soi (celle du trajet principal) sert de point de départ
  const home = homeAddress(m.device);
  const place: Place | null = places.find((p) => p.id === placeId) ?? places.find((p) => p.icon === "house") ?? places[0] ?? (home ? { id: "", name: t("Domicile"), icon: "house", address: home } : null);
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  const [target, setTarget] = useState<FollowTarget | null>(null);
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 220);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => {
    if (!visible) {
      setQ("");
      setDeb("");
    }
  }, [visible]);
  const lat = place?.address.lat;
  const lon = place?.address.lon;
  const near = useQuery({
    queryKey: ["add-near", lat?.toFixed(4), lon?.toFixed(4)],
    enabled: visible && lat != null && deb.length < 2,
    queryFn: () => fetchAround(lat!, lon!),
    staleTime: 120000,
  });
  const found = useQuery({
    queryKey: ["add-search", deb, lat?.toFixed(3)],
    enabled: visible && deb.length >= 2,
    queryFn: () => searchStations(deb, lat, lon),
    refetchInterval: searchRefetch,
    staleTime: 60000,
  });
  const pace = m.profile?.pace ?? "normal";
  const list: { st: Station; walk: number; dist: number }[] =
    deb.length >= 2
      ? (found.data?.stations ?? []).filter((x) => x.lines?.length).slice(0, 10).map((x) => ({ st: { id: x.id, name: x.name, lat: x.lat, lon: x.lon, distance_m: x.distance_m ?? 0, lines: x.lines } as Station, walk: walkMinutes(x.distance_m ?? 0, pace), dist: x.distance_m ?? 0 }))
      : (near.data?.stations ?? []).slice(0, 8).map((x) => ({ st: { id: x.id, name: x.name, lat: lat!, lon: lon!, distance_m: x.distance_m, lines: x.lines.map((l) => l.line) } as Station, walk: x.walk_minutes, dist: x.distance_m }));
  const busy = deb.length >= 2 ? found.isFetching && !found.data : near.isLoading;
  const dist = (d: number) => (d >= 1000 ? `${(d / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(d / 10) * 10} m`);
  return (
    <>
      <Sheet visible={visible && !target} title={t("Ajouter une ligne")} onClose={onClose} testID="add-line-sheet">
        <View style={{ gap: 10 }}>
          <View style={[s.search, { backgroundColor: g.card }]}>
            <Lucide name="search" size={18} color={colors.muted} />
            <TextInput testID="add-line-input" value={q} onChangeText={setQ} placeholder={t("Une station, une ligne…")} placeholderTextColor={colors.muted} autoCorrect={false} style={s.input} />
          </View>
          {places.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {places.map((p) => {
                const on = p.id === place?.id;
                return (
                  <Pressable key={p.id} testID={`add-line-place-${p.id}`} onPress={() => setPlaceId(p.id)} style={[s.chip, { backgroundColor: on ? colors.onSurface : colors.surfaceSecondary }]}>
                    <Text style={[s.chipText, { color: on ? colors.surface : colors.onSurface }]} numberOfLines={1}>{deb.length >= 2 ? p.name : `${t("Près de")} ${p.name}`}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
          {busy ? <ActivityIndicator color={colors.muted} style={{ paddingVertical: 12 }} /> : null}
          {list.length ? (
            <View style={[s.listCard, { backgroundColor: g.card }]}>
              {list.map((x, i) => {
                const mine = x.st.lines.filter((l) => followed.some((f) => f.stationId === x.st.id && f.lineId === l.id)).length;
                return (
                  <Pressable key={x.st.id} testID={`add-line-st-${i}`} onPress={() => setTarget({ station: x.st, walk: x.walk, far: x.walk > 30 })} style={[s.stRow, i > 0 && s.sepTop]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.name} numberOfLines={1}>{x.st.name}</Text>
                      <Text style={s.sub} numberOfLines={1}>{[dist(x.dist), mine ? t("déjà là") : null].filter(Boolean).join(" · ")}</Text>
                    </View>
                    <View style={s.badges}>
                      {x.st.lines.slice(0, 4).map((l) => <LineBadge key={l.id} line={l} />)}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {!busy && deb.length >= 2 && found.data && !list.length ? <Text style={s.note}>{t("Aucune station trouvée.")}</Text> : null}
          <Pressable testID="add-line-map" onPress={onMap} style={s.mapLink}>
            <Lucide name="map" size={16} color={colors.brandPrimary} />
            <Text style={[s.mapText, { color: colors.brandPrimary }]}>{t("Choisir sur la carte")}</Text>
          </Pressable>
        </View>
      </Sheet>
      {place ? (
        <FollowSheet
          target={target}
          place={place}
          followed={followed}
          addLabel="Ajouter à l’écran"
          onAdded={onAdded}
          onClose={() => {
            setTarget(null);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  headRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 22, marginBottom: 8, paddingHorizontal: 16 },
  head: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  headRight: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  card: { borderRadius: radii.card },
  row: { flexDirection: "row", alignItems: "center", paddingLeft: 14, paddingRight: 4, minHeight: 62 },
  topRound: { borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card },
  bottomRound: { borderBottomLeftRadius: radii.card, borderBottomRightRadius: radii.card },
  allRound: { borderRadius: radii.card },
  round: { width: 22, height: 22, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  bar: { width: 10, height: 2.4, borderRadius: radii.round, backgroundColor: ink.white },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 12, paddingVertical: 9 },
  name: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  minRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 7, height: 7, borderRadius: radii.round },
  min: { fontFamily: fonts.medium, fontSize: fs.small, color: c.onSurface },
  planned: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  sep: { height: 0.5, backgroundColor: c.border },
  foot: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 2, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  add: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 54 },
  addSep: { borderTopWidth: 0.5, borderTopColor: c.border },
  addText: { fontFamily: fonts.medium, fontSize: fs.body },
  search: { height: 46, borderRadius: radii.chip, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: radii.round, alignItems: "center", justifyContent: "center", maxWidth: 220 },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.text },
  listCard: { borderRadius: radii.tile, overflow: "hidden" },
  stRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, minHeight: 56, paddingVertical: 8 },
  sepTop: { borderTopWidth: 0.5, borderTopColor: c.border },
  badges: { flexDirection: "row", gap: 4, flexShrink: 0 },
  note: { paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  mapLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10 },
  mapText: { fontFamily: fonts.medium, fontSize: fs.text },
}));
