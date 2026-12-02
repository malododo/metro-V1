// Un lieu d'où l'on part (Domicile, Travail, Salle de sport…) : V10, point 10 (maquettes 3, 5, 6 et 9). Une seule page :
// la carte et l'adresse (« Changer »), les lignes suivies d'ici, puis les arrêts « jusqu'à 5, 10, 20 min à pied » avec
// un « + » chacun (src/components/FollowSheet.tsx : la ligne, la direction, le temps pour y aller), et « Chercher une
// autre station » pour une station plus loin, sur une autre ligne. « Modifier » : le nom, l'icône, supprimer.
// On touche la carte pour déplacer l'épingle (l'entrée de l'immeuble) ; « Garder ce lieu » enregistre le nouveau point.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "@/src/components/TText";

import { fetchMapStops, removePlace, savePlace } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { FollowSheet, FollowTarget, StationSearchSheet } from "@/src/components/FollowSheet";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { aroundList, LatLon } from "@/src/components/MiniMap";
import { OptionSheet } from "@/src/components/OptionSheet";
import { PLACE_MAP_H, PlaceMapHeader } from "@/src/components/PlaceMapHeader";
import { LineBadge } from "@/src/components/ui";
import { startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { PlaceIcon } from "@/src/components/PlaceIcon";
import { PlaceIconSheet } from "@/src/components/PlaceIconSheet";

type Reach = "5" | "10" | "20" | "plus";
const RADIUS: Record<Reach, number> = { "5": 550, "10": 1100, "20": 2200, plus: 3000 };
const norm = (x: string) => x.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export default function PlacePage() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const places = m.device?.places ?? [];
  const place = places.find((p) => p.id === id);
  const pace = m.profile?.pace ?? "normal";
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [follow, setFollow] = useState<FollowTarget | null>(null);
  const [searching, setSearching] = useState(false);
  const [reach, setReach] = useState<Reach>("10");
  const [reachSheet, setReachSheet] = useState(false);
  const insets = useSafeAreaInsets();
  // la barre du haut devient pleine quand la carte est passée
  const scrollY = useRef(new Animated.Value(0)).current;
  const solid = scrollY.interpolate({ inputRange: [PLACE_MAP_H - 200, PLACE_MAP_H - 130], outputRange: [0, 1], extrapolate: "clamp" });
  const clear = solid.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const at: LatLon | null = place ? { lat: place.address.lat, lon: place.address.lon } : null;
  const q = useQuery({
    queryKey: ["stops-reach", at ? at.lat.toFixed(4) : "", at ? at.lon.toFixed(4) : "", reach],
    enabled: !!at,
    queryFn: () => fetchMapStops(at!.lat, at!.lon, RADIUS[reach]),
    staleTime: 3600000,
    placeholderData: (prev) => prev,
  });
  const limit = reach === "plus" ? 999 : Number(reach);
  const stops = useMemo(() => aroundList(q.data?.stations ?? [], pace, 40).filter((x) => x.walk <= limit).slice(0, 15), [q.data, pace, limit]);
  if (!place) return <SubPage title={t("Lieu")} back="Mes lieux"><Text style={s.lead}>{t("Ce lieu n’existe plus.")}</Text></SubPage>;
  const lines = screenLines(m.device).filter((l) => l.placeId === place.id);
  const followed = lines.map((l) => ({ stationId: l.station.id, lineId: l.line.id }));
  const isFollowed = (st: { id: string; name: string }) => lines.some((l) => l.station.id === st.id || norm(l.station.name) === norm(st.name));
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const changeAddress = () => {
    startPlaceDraft(place, false);
    router.push("/setup/address?purpose=place");
  };
  const REACH: { value: Reach; label: string }[] = [{ value: "5", label: "5 min" }, { value: "10", label: "10 min" }, { value: "20", label: "20 min" }, { value: "plus", label: "Plus loin" }];

  // V12.1 (point 12, maquette « Après : un lieu ») : la vraie carte en grand, d'un bord à l'autre, sous la barre du haut,
  // fondue dans la page ; le lieu posé dessus ; puis les lignes suivies et les arrêts autour, à suivre d'un « + »
  return (
    <View style={[s.page, { backgroundColor: g.page }]} testID="place-page">
      <StatusBar style="light" />
      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <PlaceMapHeader at={{ lat: place.address.lat, lon: place.address.lon }} page={g.page} onOpen={() => router.push(`/carte?want=lines&place=${place.id}` as any)}>
          <View style={s.heroRow}>
            <PlaceIcon place={place} size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.heroName} numberOfLines={1}>{place.name}</Text>
              <Pressable testID="place-address" onPress={changeAddress} hitSlop={6}>
                <Text style={s.addrText} numberOfLines={1}>
                  {place.address.label}
                  <Text style={{ color: colors.brandPrimary }}>{` · ${t("Changer")}`}</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        </PlaceMapHeader>

        <View style={s.body}>
          {created && !lines.length ? (
            <View style={[s.tip, { backgroundColor: g.card }]}>
              <Lucide name="circle-check" size={20} color={colors.success} />
              <Text style={s.tipText}>{t("Lieu ajouté. Touchez + pour suivre une ligne d’ici.")}</Text>
            </View>
          ) : null}

          <Text style={s.head}>{t("Lignes suivies d’ici")}</Text>
          <View style={[s.card, { backgroundColor: g.card }]}>
            {!lines.length ? <Text style={s.empty}>{t("Aucune ligne pour l’instant")}</Text> : null}
            {lines.map((l, i) => {
              const e = live.get(l.id);
              const walk = e?.walk_total != null ? `${Math.max(1, e.walk_total)} min ${t("à pied")}` : null;
              return (
                <React.Fragment key={l.id}>
                  {i ? <View style={s.sep} /> : null}
                  <Pressable testID={`place-line-${l.id}`} onPress={() => setOpen(l)} style={({ pressed }) => [s.line, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                    <LineBadge line={l.line} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
                      <Text style={s.lineSub} numberOfLines={1}>{[l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`, walk].filter(Boolean).join(" · ")}</Text>
                    </View>
                    {e && e.state === "ok" && e.minutes != null ? (e.far ? <Text style={s.min}>{e.time}</Text> : <Text style={s.min}>{e.minutes}<Text style={s.minUnit}> min</Text></Text>) : <Lucide name="chevron-right" size={18} color={colors.border} />}
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>

          {/* les arrêts autour, à pied ; la distance se choisit à droite du titre (« 10 min ▾ ») */}
          <View style={s.headRow}>
            <Text style={[s.head, { marginTop: 0, marginBottom: 0, paddingHorizontal: 0 }]}>{t("Autour, à pied")}</Text>
            <Pressable testID="place-reach" onPress={() => setReachSheet(true)} hitSlop={8} style={s.reachBtn}>
              <Text style={[s.reachText, { color: colors.brandPrimary }]}>{t(REACH.find((x) => x.value === reach)?.label ?? "10 min")}</Text>
              <Lucide name="chevron-down" size={15} color={colors.brandPrimary} />
            </Pressable>
          </View>
          <View style={[s.card, { backgroundColor: g.card }]}>
            {q.isLoading ? <Text style={s.empty}>{t("Recherche des arrêts autour…")}</Text> : null}
            {!q.isLoading && !stops.length ? <Text style={s.empty}>{t("Aucun arrêt à cette distance. Essayez plus loin.")}</Text> : null}
            {stops.map((x, i) => {
              const done = isFollowed(x);
              return (
                <React.Fragment key={x.id}>
                  {i ? <View style={s.sep} /> : null}
                  <Pressable
                    testID={`place-stop-${i}`}
                    onPress={() => setFollow({ station: { id: x.id, name: x.name, lat: x.lat, lon: x.lon, distance_m: x.distance_m, lines: x.lines }, walk: x.walk })}
                    style={({ pressed }) => [s.stop, pressed && { backgroundColor: colors.surfaceTertiary }]}
                  >
                    <View style={s.badges}>
                      {x.lines.slice(0, 2).map((l) => <LineBadge key={`${l.mode}-${l.code}`} line={l} />)}
                      {x.lines.length > 2 ? <Text style={s.more2}>{`+${x.lines.length - 2}`}</Text> : null}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.lineName} numberOfLines={1}>{x.name}</Text>
                      <Text style={s.lineSub} numberOfLines={1}>{`${x.walk} min ${t("à pied")}`}</Text>
                    </View>
                    <View style={[s.plus, { backgroundColor: done ? colors.success : colors.brandHalo }]}>
                      <Lucide name={done ? "check" : "plus"} size={16} color={done ? "#FFFFFF" : colors.brandPrimary} />
                    </View>
                  </Pressable>
                </React.Fragment>
              );
            })}
            <View style={s.sep} />
            <Pressable testID="place-search-station" onPress={() => setSearching(true)} style={({ pressed }) => [s.moreRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <Lucide name="search" size={17} color={colors.brandPrimary} />
              <Text style={[s.moreText, { color: colors.brandPrimary }]}>{t("Chercher une autre station")}</Text>
            </Pressable>
          </View>
        </View>
      </Animated.ScrollView>

      {/* la barre du haut : sur la carte, le retour et « Modifier » en blanc ; une fois la carte passée, une barre pleine
          avec le nom du lieu, comme dans Réglages */}
      <Animated.View pointerEvents="none" style={[s.navBg, { height: insets.top + 50, backgroundColor: g.page, borderBottomColor: colors.divider, opacity: solid }]}>
        <Text style={[s.navTitle, { top: insets.top + 14 }]} numberOfLines={1}>{place.name}</Text>
      </Animated.View>
      <View style={[s.nav, { top: insets.top + 4 }]} pointerEvents="box-none">
        <Pressable testID="place-back" onPress={() => router.back()} hitSlop={10} style={s.navLeft}>
          <View>
            <Animated.View style={{ opacity: clear }}><Lucide name="chevron-left" size={26} color="#FFFFFF" /></Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: solid }]}><Lucide name="chevron-left" size={26} color={colors.brandPrimary} /></Animated.View>
          </View>
          <View>
            <Animated.Text style={[s.navText, { opacity: clear }]}>{t("Mes lieux")}</Animated.Text>
            <Animated.Text style={[s.navText, s.navSolid, { color: colors.brandPrimary, opacity: solid }]}>{t("Mes lieux")}</Animated.Text>
          </View>
        </Pressable>
        <Pressable testID="place-edit" onPress={() => setEditing(true)} hitSlop={10}>
          <Animated.Text style={[s.navText, { opacity: clear }]}>{t("Modifier")}</Animated.Text>
          <Animated.Text style={[s.navText, s.navSolid, { color: colors.brandPrimary, opacity: solid }]}>{t("Modifier")}</Animated.Text>
        </Pressable>
      </View>

      {/* V12.1 (point 13) : « Modifier » ouvre « Nom et icône » (16 icônes, la couleur, devinée, emoji, initiale) */}
      <PlaceIconSheet
        visible={editing}
        value={{ name: place.name, icon: place.icon, color: place.color ?? null }}
        address={place.address.label}
        onChange={(v) => savePlace({ ...place, name: v.name, icon: v.icon, color: v.color ?? null }).catch(() => undefined)}
        onClose={() => setEditing(false)}
        onDelete={() =>
          iosAlert(t("Supprimer ce lieu ?"), t("Ses lignes restent sur l’écran."), [
            { text: t("Annuler"), style: "cancel" },
            { text: t("Supprimer"), style: "destructive", onPress: () => { setEditing(false); removePlace(place.id).catch(() => undefined); router.back(); } },
          ])
        }
      />
      <OptionSheet visible={reachSheet} title={t("Autour, à pied")} options={REACH.map((x) => ({ value: x.value, label: t(x.label) }))} value={reach} onClose={() => setReachSheet(false)} onSelect={(v) => (setReach(v), setReachSheet(false))} testID="place-reach-sheet" />
      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
      <FollowSheet target={follow} place={place} followed={followed} onClose={() => setFollow(null)} />
      <StationSearchSheet
        visible={searching}
        place={place}
        pace={pace}
        onClose={() => setSearching(false)}
        onPick={(tg) => {
          setSearching(false);
          setTimeout(() => setFollow(tg), 250);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1 },
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  nav: { position: "absolute", left: 10, right: 16, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  navLeft: { flexDirection: "row", alignItems: "center", gap: 2 },
  navText: { fontFamily: fonts.regular, fontSize: 17, color: "#FFFFFF", textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  navSolid: { position: "absolute", left: 0, top: 0, textShadowRadius: 0, textShadowColor: "transparent" },
  navBg: { position: "absolute", left: 0, right: 0, top: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  navTitle: { position: "absolute", left: 110, right: 110, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  heroName: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.6, color: c.onSurface },
  addrText: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  body: { paddingHorizontal: 16 },
  tip: { marginTop: 14, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  tipText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, color: c.onSurface },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22, marginBottom: 8, paddingHorizontal: 16 },
  reachBtn: { flexDirection: "row", alignItems: "center", gap: 3 },
  reachText: { fontFamily: fonts.medium, fontSize: 15 },
  card: { borderRadius: 22, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 64, paddingVertical: 8 },
  stop: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 62, paddingVertical: 9 },
  badges: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 34 },
  more2: { fontFamily: fonts.medium, fontSize: 12, color: c.muted },
  lineName: { fontFamily: fonts.medium, fontSize: 17, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  plus: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  min: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface },
  minUnit: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  sep: { height: 0.5, marginLeft: 16, backgroundColor: c.border },
  empty: { padding: 16, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  moreRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, height: 52 },
  moreText: { flex: 1, fontFamily: fonts.medium, fontSize: 16 },
}));
