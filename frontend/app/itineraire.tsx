// Itinéraire (sur le téléphone) : d'une station ou d'un lieu à un autre, les prochains trajets avec leurs départs,
// correspondances et arrivée. Île-de-France (calculateur d'IDFM), Suisse, trajets directs à Nancy et Nice.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { fetchJourney, Journey, searchStations, useDevice } from "@/src/api";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { PLACE_TINT } from "@/src/places";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";

type End = { id: string; name: string; icon?: string };
const RECENT = "journey_recent_v1";

export default function JourneyPage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const places = device?.places ?? [];
  const [from, setFrom] = useState<End | null>(null);
  const [to, setTo] = useState<End | null>(null);
  const [picking, setPicking] = useState<"from" | "to" | null>(null);
  const [recent, setRecent] = useState<[End, End][]>([]);
  const [openJ, setOpenJ] = useState<number | null>(0);
  useEffect(() => {
    storage.getItem(RECENT, "[]").then((x) => {
      try {
        setRecent(JSON.parse(String(x)));
      } catch {}
    });
  }, []);
  // par défaut : du premier lieu au deuxième (Domicile → Travail)
  useEffect(() => {
    if (!from && places[0]) setFrom(placeEnd(places[0]));
    if (!to && places[1]) setTo(placeEnd(places[1]));
  }, [places.length]);
  const q = useQuery({
    queryKey: ["journey", from?.id, to?.id],
    enabled: !!from && !!to && from.id !== to.id,
    queryFn: () => fetchJourney(from!.id, to!.id, from!.name, to!.name),
    refetchInterval: 60000,
  });
  useEffect(() => {
    if (!q.isSuccess || !from || !to) return;
    const next = [[from, to] as [End, End], ...recent.filter(([a, b]) => !(a.id === from.id && b.id === to.id))].slice(0, 4);
    setRecent(next);
    storage.setItem(RECENT, JSON.stringify(next));
  }, [q.isSuccess, from?.id, to?.id]);
  const swap = () => {
    setFrom(to);
    setTo(from);
  };
  const js = q.data?.journeys ?? [];

  return (
    <SubPage title="Itinéraire" back="Accueil" testID="journey">
      <View style={[s.ends, { backgroundColor: g.card }]}>
        <View style={s.rail}>
          <View style={[s.dot, { borderColor: colors.brandPrimary }]} />
          <View style={[s.railLine, { backgroundColor: colors.border }]} />
          <View style={[s.dot, { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]} />
        </View>
        <View style={{ flex: 1 }}>
          <EndRow label={t("Départ")} end={from} onPress={() => setPicking("from")} testID="journey-from" />
          <View style={s.endSep} />
          <EndRow label={t("Arrivée")} end={to} onPress={() => setPicking("to")} testID="journey-to" />
        </View>
        <Pressable testID="journey-swap" onPress={swap} hitSlop={8} style={[s.swap, { backgroundColor: colors.surfaceTertiary }]}>
          <Lucide name="arrow-up-down" size={18} color={colors.onSurface} />
        </Pressable>
      </View>

      {!from || !to ? (
        recent.length ? (
          <View style={{ marginTop: 18, gap: 8 }}>
            <Text style={s.head}>{t("Récents")}</Text>
            {recent.map(([a, b], i) => (
              <PressableScale key={i} onPress={() => { setFrom(a); setTo(b); }} scaleTo={0.98} style={[s.recent, { backgroundColor: g.card }]}>
                <Lucide name="history" size={16} color={colors.muted} />
                <Text style={s.recentText} numberOfLines={1}>{a.name} → {b.name}</Text>
              </PressableScale>
            ))}
          </View>
        ) : (
          <Text style={s.lead}>{t("Choisissez une station ou un de vos lieux pour le départ et l’arrivée.")}</Text>
        )
      ) : null}

      {from && to && from.id === to.id ? <Text style={s.lead} testID="journey-same">{t("Vous y êtes déjà ! Le trajet le plus rapide : ne pas bouger.")}</Text> : null}
      {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ marginTop: 30 }} /> : null}
      {q.isError ? <Text style={s.lead}>{t("Itinéraire indisponible entre ces deux points (réseaux différents, ou serveur injoignable).")}</Text> : null}
      {q.isSuccess && !js.length ? <Text style={s.lead}>{t(q.data?.direct_only ? "Aucun trajet direct dans les prochaines heures (ici, seuls les trajets sans correspondance sont calculés)." : "Aucun trajet trouvé dans les prochaines heures.")}</Text> : null}
      {js.map((j, i) => (
        <JourneyCard key={`${j.dep_ts}-${i}`} j={j} open={openJ === i} onPress={() => setOpenJ(openJ === i ? null : i)} first={i === 0} />
      ))}
      {q.data?.demo ? <Text style={s.foot}>{t("Démonstration : ajoutez la clé PRIM pour les vrais trajets.")}</Text> : null}
      {js.length ? <Text style={s.foot}>{t("Mis à jour chaque minute. Temps réel quand le réseau le fournit.")}</Text> : null}

      <EndPicker
        visible={!!picking}
        title={picking === "from" ? t("Départ") : t("Arrivée")}
        places={places.map(placeEnd)}
        onPick={(e) => {
          if (picking === "from") setFrom(e);
          else setTo(e);
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </SubPage>
  );
}

// Un lieu : ses coordonnées (« lon;lat », comprises par le calculateur d'Île-de-France)
const placeEnd = (p: { name: string; icon: string; address: { lat: number; lon: number } }): End => ({ id: `${p.address.lon.toFixed(5)};${p.address.lat.toFixed(5)}`, name: p.name, icon: p.icon });

function EndRow({ label, end, onPress, testID }: { label: string; end: End | null; onPress: () => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={s.endRow}>
      <Text style={s.endLabel}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {end?.icon ? <Lucide name={end.icon as any} size={15} color={PLACE_TINT[end.icon] ?? colors.brandPrimary} /> : null}
        <Text style={[s.endName, !end && { color: colors.muted }]} numberOfLines={1}>{end?.name ?? t("Choisir…")}</Text>
      </View>
    </Pressable>
  );
}

function JourneyCard({ j, open, onPress, first }: { j: Journey; open: boolean; onPress: () => void; first: boolean }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const leave = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  const walkFirst = j.legs[0]?.kind === "walk" ? j.legs[0].minutes : 0;
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} style={[s.jcard, { backgroundColor: g.card }, first && { borderColor: colors.brandPrimary, borderWidth: 1.5 }]} testID="journey-card">
      <View style={s.jtop}>
        <Text style={s.jtime}>{j.dep} → {j.arr}</Text>
        <Text style={s.jdur}>{j.minutes} min</Text>
      </View>
      <View style={s.jlegs}>
        {j.legs.map((l, k) => (
          <React.Fragment key={k}>
            {k ? <Lucide name="chevron-right" size={13} color={colors.border} /> : null}
            {l.kind === "ride" ? (
              <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
            ) : l.kind === "walk" ? (
              <View style={s.walk}>
                <Lucide name="footprints" size={13} color={colors.muted} />
                <Text style={s.walkText}>{l.minutes}</Text>
              </View>
            ) : (
              <View style={s.walk}>
                <Lucide name="hourglass" size={12} color={colors.muted} />
                <Text style={s.walkText}>{l.minutes}</Text>
              </View>
            )}
          </React.Fragment>
        ))}
      </View>
      <Text style={[s.leave, { color: leave - walkFirst <= 2 ? colors.error : colors.brandPrimary }]}>
        {leave <= 0 ? t("Départ maintenant") : `${t("Départ dans")} ${leave} min`}
        {j.transfers ? ` · ${j.transfers} ${t(j.transfers > 1 ? "correspondances" : "correspondance")}` : ` · ${t("direct")}`}
      </Text>
      {open ? (
        <View style={s.steps}>
          {j.legs.map((l, k) =>
            l.kind === "ride" ? (
              <View key={k} style={s.step}>
                <View style={[s.stepBar, { backgroundColor: l.line.color === "#000000" ? colors.onSurface : l.line.color }]} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.stepTitle}>{l.dep} · {l.from}</Text>
                  <Text style={s.stepSub}>{t("Direction")} {l.direction}{l.stops ? ` · ${l.stops} ${t(l.stops > 1 ? "arrêts" : "arrêt")}` : ""}</Text>
                  <Text style={s.stepTitle}>{l.arr} · {l.to}</Text>
                </View>
              </View>
            ) : (
              <View key={k} style={[s.step, { alignItems: "center" }]}>
                <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={15} color={colors.muted} />
                <Text style={s.stepSub}>
                  {l.kind === "walk" ? `${l.minutes} min ${t("à pied")}${l.to ? ` · ${l.to}` : ""}` : `${l.minutes} min ${t("d’attente")}`}
                </Text>
              </View>
            ),
          )}
        </View>
      ) : null}
    </PressableScale>
  );
}

// Choisir un départ ou une arrivée : un de vos lieux, ou n'importe quelle station
function EndPicker({ visible, title, places, onPick, onClose }: { visible: boolean; title: string; places: End[]; onPick: (e: End) => void; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 400);
    return () => clearTimeout(h);
  }, [q]);
  const res = useQuery({ queryKey: ["search", deb], enabled: deb.length >= 2, queryFn: () => searchStations(deb) });
  return (
    <Sheet visible={visible} title={title} onClose={onClose} testID="end-picker">
      <View style={[s.field, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name="search" size={16} color={colors.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder={t("Station ou arrêt")} placeholderTextColor={colors.muted} style={[s.input, { color: colors.onSurface }]} autoCorrect={false} />
      </View>
      <ScrollView style={{ maxHeight: 400 }} keyboardShouldPersistTaps="handled">
        {!deb
          ? places.map((p) => (
              <Pressable key={p.id} onPress={() => onPick(p)} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                <Lucide name={(p.icon ?? "map-pin") as any} size={18} color={PLACE_TINT[p.icon ?? ""] ?? colors.brandPrimary} />
                <Text style={s.pickText}>{p.name}</Text>
              </Pressable>
            ))
          : null}
        {res.isFetching && !res.data ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 16 }} /> : null}
        {(res.data?.stations ?? []).map((st) => (
          <Pressable key={st.id} onPress={() => onPick({ id: st.id, name: st.name })} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <Lucide name="map-pin" size={18} color={colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={s.pickText} numberOfLines={1}>{st.name}</Text>
              <Text style={s.pickSub} numberOfLines={1}>{[st.city, st.network_label].filter(Boolean).join(" · ")}</Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 18, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  foot: { marginTop: 10, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 12.5, color: c.muted, textAlign: "center" },
  head: { paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  ends: { marginTop: 16, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  rail: { alignItems: "center", width: 14, alignSelf: "stretch", paddingVertical: 14 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5 },
  railLine: { flex: 1, width: 2, marginVertical: 3 },
  endRow: { paddingVertical: 6, gap: 2 },
  endLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  endName: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, flexShrink: 1 },
  endSep: { height: 0.5, backgroundColor: c.border, marginVertical: 4 },
  swap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  recent: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, paddingHorizontal: 14, height: 48 },
  recentText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  jcard: { marginTop: 12, borderRadius: 18, padding: 16, gap: 10, borderWidth: 1.5, borderColor: "transparent" },
  jtop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  jtime: { fontFamily: fonts.bold, fontSize: 22, color: c.onSurface, letterSpacing: -0.4 },
  jdur: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  jlegs: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  walk: { flexDirection: "row", alignItems: "center", gap: 2 },
  walkText: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  leave: { fontFamily: fonts.semibold, fontSize: 14 },
  steps: { gap: 12, paddingTop: 6, borderTopWidth: 0.5, borderTopColor: c.border },
  step: { flexDirection: "row", gap: 10 },
  stepBar: { width: 4, borderRadius: 2 },
  stepTitle: { fontFamily: fonts.semibold, fontSize: 14.5, color: c.onSurface },
  stepSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  field: { height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, marginBottom: 8 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16, paddingVertical: 0 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 6 },
  pickText: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  pickSub: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
}));
