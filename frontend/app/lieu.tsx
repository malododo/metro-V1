// Un lieu d'où l'on part (Domicile, Travail, Salle de sport…) : V10, point 10 (maquettes 3, 5, 6 et 9). Une seule page :
// la carte et l'adresse (« Changer »), les lignes suivies d'ici, puis les arrêts « jusqu'à 5, 10, 20 min à pied » avec
// un « + » chacun (src/components/FollowSheet.tsx : la ligne, la direction, le temps pour y aller), et « Chercher une
// autre station » pour une station plus loin, sur une autre ligne. « Modifier » : le nom, l'icône, supprimer.
// On touche la carte pour déplacer l'épingle (l'entrée de l'immeuble) ; « Garder ce lieu » enregistre le nouveau point.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { fetchMapStops, PLACE_ICONS, removePlace, reverseAddress, savePlace } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, useGrouped } from "@/src/components/IosList";
import { FollowSheet, FollowTarget, StationSearchSheet } from "@/src/components/FollowSheet";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { aroundList, LatLon, MiniMap } from "@/src/components/MiniMap";
import { LineBadge, PrimaryButton, Segmented } from "@/src/components/ui";
import { startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { PLACE_TINT } from "@/src/places";
import { haptic } from "@/src/a11y";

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
  const [name, setName] = useState(place?.name ?? "");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [follow, setFollow] = useState<FollowTarget | null>(null);
  const [searching, setSearching] = useState(false);
  const [reach, setReach] = useState<Reach>("10");
  const [pin, setPin] = useState<LatLon | null>(null); // l'épingle déplacée, pas encore gardée
  const [pinLabel, setPinLabel] = useState<string | null>(null);
  const at: LatLon | null = pin ?? (place ? { lat: place.address.lat, lon: place.address.lon } : null);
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
  const tint = PLACE_TINT[place.icon] ?? colors.brandPrimary;
  const lines = screenLines(m.device).filter((l) => l.placeId === place.id);
  const followed = lines.map((l) => ({ stationId: l.station.id, lineId: l.line.id }));
  const isFollowed = (st: { id: string; name: string }) => lines.some((l) => l.station.id === st.id || norm(l.station.name) === norm(st.name));
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const rename = () => {
    const n = name.trim();
    if (n && n !== place.name) savePlace({ ...place, name: n }).catch(() => undefined);
  };
  const move = (p: LatLon) => {
    haptic("select");
    setPin(p);
    setPinLabel(null);
    reverseAddress(p.lat, p.lon)
      .then((a) => setPinLabel(a.label))
      .catch(() => undefined);
  };
  const keep = () => {
    if (!pin) return;
    savePlace({ ...place, address: { label: pinLabel ?? place.address.label, city: place.address.city, lat: pin.lat, lon: pin.lon } }).catch(() => undefined);
    haptic("success");
    setPin(null);
  };
  const changeAddress = () => {
    startPlaceDraft(place, false);
    router.push("/setup/address?purpose=place");
  };
  const label = pin ? (pinLabel ?? t("ce point")) : place.address.label;

  const followedList = lines.length ? (
    <>
      <Text style={s.head}>{t("Lignes suivies d’ici")}</Text>
      <View style={[s.card, { backgroundColor: g.card }]}>
        {lines.map((l, i) => {
          const e = live.get(l.id);
          return (
            <React.Fragment key={l.id}>
              <Pressable testID={`place-line-${l.id}`} onPress={() => setOpen(l)} style={({ pressed }) => [s.line, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                <LineBadge line={l.line} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
                  <Text style={s.lineSub} numberOfLines={1}>{l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`}</Text>
                </View>
                {e && e.state === "ok" && e.minutes != null ? (e.far ? <Text style={s.min}>{e.time}</Text> : <Text style={s.min}>{e.minutes}<Text style={s.minUnit}> min</Text></Text>) : <Lucide name="chevron-right" size={18} color={colors.border} />}
              </Pressable>
              {i < lines.length - 1 ? <View style={s.sep} /> : null}
            </React.Fragment>
          );
        })}
      </View>
      <Text style={s.foot}>{t("L’ordre des lignes sur l’écran se change dans Réglages de l’écran › Transport.")}</Text>
    </>
  ) : null;

  return (
    <SubPage
      title={place.name}
      back="Mes lieux"
      testID="place-page"
      right={
        <Pressable testID="place-edit" onPress={() => { if (editing) rename(); setEditing((x) => !x); }} hitSlop={10}>
          <Text style={[s.navBtn, { color: colors.brandPrimary }]}>{t(editing ? "OK" : "Modifier")}</Text>
        </Pressable>
      }
    >
      {created && !lines.length ? (
        <View style={[s.tip, { backgroundColor: g.card }]}>
          <Lucide name="circle-check" size={20} color={colors.success} />
          <Text style={s.tipText}>{t("Lieu ajouté. Touchez + pour suivre une ligne d’ici.")}</Text>
        </View>
      ) : null}

      {editing ? (
        <>
          <Text style={s.head}>{t("Nom et icône")}</Text>
          <View style={[s.hero, { backgroundColor: g.card }]}>
            <View style={s.nameRow}>
              <View style={[s.bigIcon, { backgroundColor: tint }]}>
                <Lucide name={place.icon as any} size={22} color="#FFFFFF" />
              </View>
              <TextInput testID="place-name" value={name} onChangeText={setName} onBlur={rename} onSubmitEditing={rename} maxLength={30} style={s.name} />
            </View>
            <View style={s.icons}>
              {PLACE_ICONS.map((ic) => {
                const on = ic === place.icon;
                return (
                  <Pressable key={ic} testID={`place-icon-${ic}`} onPress={() => savePlace({ ...place, icon: ic })} style={[s.iconPick, { backgroundColor: on ? (PLACE_TINT[ic] ?? colors.brandPrimary) : colors.surfaceTertiary }]} hitSlop={4}>
                    <Lucide name={ic as any} size={16} color={on ? "#FFFFFF" : colors.onSurface} />
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Group>
            <Row
              testID="place-delete"
              label="Supprimer ce lieu"
              danger
              chevron={false}
              onPress={() =>
                iosAlert(t("Supprimer ce lieu ?"), t("Ses lignes restent sur l’écran."), [
                  { text: t("Annuler"), style: "cancel" },
                  { text: t("Supprimer"), style: "destructive", onPress: () => { removePlace(place.id).catch(() => undefined); router.back(); } },
                ])
              }
            />
          </Group>
        </>
      ) : null}

      {/* la carte (on la touche pour déplacer l'épingle) et l'adresse, dans la même carte */}
      <View style={[s.card, { backgroundColor: g.card, marginTop: 14 }]}>
        {at ? (
          <MiniMap
            at={at}
            zoom={16}
            height={170}
            radius={0}
            stops={stops.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, color: x.lines[0]?.color ?? colors.muted }))}
            onMove={move}
            hint={pin ? undefined : t("Touchez la carte pour déplacer l’épingle")}
            testID="place-map"
          />
        ) : null}
        <Pressable testID="place-address" onPress={changeAddress} style={({ pressed }) => [s.addr, pressed && { backgroundColor: colors.surfaceTertiary }]}>
          <Text style={s.addrText} numberOfLines={1}>{label}</Text>
          <Text style={[s.addrEdit, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
        </Pressable>
      </View>
      {pin ? (
        <View style={s.keep}>
          <PrimaryButton testID="place-keep" label="Garder ce lieu" onPress={keep} />
          <Pressable testID="place-pin-cancel" onPress={() => setPin(null)} hitSlop={8} style={s.cancel}>
            <Text style={[s.cancelText, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
          </Pressable>
        </View>
      ) : null}

      {followedList}

      {/* les arrêts, jusqu'à 5, 10, 20 min à pied (ou plus) : un « + » chacun */}
      <Text style={s.head}>{t("Arrêts, jusqu’à")}</Text>
      <Segmented testID="place-reach" value={reach} onChange={setReach} options={[{ value: "5", label: "5 min" }, { value: "10", label: "10 min" }, { value: "20", label: "20 min" }, { value: "plus", label: "Plus loin" }]} />
      <View style={[s.card, { backgroundColor: g.card, marginTop: 10 }]}>
        {q.isLoading ? <Text style={s.empty}>{t("Recherche des arrêts autour…")}</Text> : null}
        {!q.isLoading && !stops.length ? <Text style={s.empty}>{t("Aucun arrêt à cette distance. Essayez plus loin.")}</Text> : null}
        {stops.map((x, i) => {
          const done = isFollowed(x);
          return (
            <React.Fragment key={x.id}>
              {i ? <View style={[s.sep, { marginLeft: 16 }]} /> : null}
              <Pressable
                testID={`place-stop-${i}`}
                onPress={() => setFollow({ station: { id: x.id, name: x.name, lat: x.lat, lon: x.lon, distance_m: x.distance_m, lines: x.lines }, walk: x.walk })}
                style={({ pressed }) => [s.stop, pressed && { backgroundColor: colors.surfaceTertiary }]}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.lineName} numberOfLines={1}>{x.name}</Text>
                  <View style={s.badges}>
                    {x.lines.slice(0, 6).map((l) => <LineBadge key={`${l.mode}-${l.code}`} line={l} />)}
                  </View>
                </View>
                <Text style={s.walk}>{`${x.walk} min`}</Text>
                {done ? (
                  <View style={[s.plus, { backgroundColor: colors.success }]}>
                    <Lucide name="check" size={16} color="#FFFFFF" />
                  </View>
                ) : (
                  <View style={[s.plus, { backgroundColor: colors.brandHalo }]}>
                    <Lucide name="plus" size={16} color={colors.brandPrimary} />
                  </View>
                )}
              </Pressable>
            </React.Fragment>
          );
        })}
        <View style={[s.sep, { marginLeft: 16 }]} />
        <Pressable testID="place-search-station" onPress={() => setSearching(true)} style={({ pressed }) => [s.more, pressed && { backgroundColor: colors.surfaceTertiary }]}>
          <View style={[s.moreIcon, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="search" size={15} color={colors.onBrandPrimary} />
          </View>
          <Text style={[s.moreText, { color: colors.brandPrimary }]}>{t("Chercher une autre station")}</Text>
          <Lucide name="chevron-right" size={18} color={colors.border} />
        </Pressable>
      </View>
      <Text style={s.foot}>{t("Plus loin à pied, d’autres lignes. Une station n’est pas dans la liste ? Cherchez-la.")}</Text>

      {!lines.length ? (
        <>
          <Text style={s.head}>{t("Lignes suivies d’ici")}</Text>
          <View style={[s.card, { backgroundColor: g.card }]}>
            <Text style={s.empty}>{t("Aucune ligne pour l’instant")}</Text>
          </View>
        </>
      ) : null}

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
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  navBtn: { fontFamily: fonts.regular, fontSize: 17 },
  tip: { marginTop: 14, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  tipText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, color: c.onSurface },
  addr: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, minHeight: 50 },
  addrText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: c.onSurface },
  addrEdit: { fontFamily: fonts.medium, fontSize: 15 },
  keep: { marginTop: 14, gap: 4 },
  cancel: { alignSelf: "center", paddingVertical: 8 },
  cancelText: { fontFamily: fonts.medium, fontSize: 16 },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  foot: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  hero: { borderRadius: 22, padding: 16, gap: 14 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  bigIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface, paddingVertical: 6 },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  iconPick: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  card: { borderRadius: 22, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 64, paddingVertical: 8 },
  stop: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 60, paddingVertical: 9 },
  lineName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  walk: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  plus: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  min: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface },
  minUnit: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  sep: { height: 0.5, marginLeft: 64, backgroundColor: c.border },
  empty: { padding: 16, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  more: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, height: 52 },
  moreIcon: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  moreText: { flex: 1, fontFamily: fonts.medium, fontSize: 16 },
}));
