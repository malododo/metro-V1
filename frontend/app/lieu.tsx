// Un lieu d'où l'on part (Domicile, Travail, Maison de vacances…) : son adresse, ses arrêts autour, les lignes que l'on
// prend là-bas, son nom et son icône. Ses départs s'affichent sur le même écran que ceux des autres lieux.
// 10.0 « lieu en confiance » : l'adresse avec une mini-carte (src/components/MiniMap.tsx) ; on touche la carte pour
// déplacer l'épingle (l'entrée de l'immeuble, le bon côté de la place), les arrêts autour se recalculent, triés par temps
// de marche avec leurs lignes, et une phrase confirme : « Depuis 12 rue des Abbesses : Abbesses (12) à 2 min, Pigalle
// (2, 12) à 6 min ». « Garder ce lieu » enregistre le nouveau point.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { PLACE_ICONS, removePlace, reverseAddress, savePlace, TransitMode } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, useGrouped } from "@/src/components/IosList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { LatLon, MiniMap, StopsAround, useStopsAround } from "@/src/components/MiniMap";
import { LineBadge, PressableScale, PrimaryButton } from "@/src/components/ui";
import { startLineDraft, startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { PLACE_TINT } from "@/src/places";

export default function PlacePage() {
  const { id, created } = useLocalSearchParams<{ id: string; created?: string }>();
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const places = m.device?.places ?? [];
  const place = places.find((p) => p.id === id);
  const [name, setName] = useState(place?.name ?? "");
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [pin, setPin] = useState<LatLon | null>(null); // l'épingle déplacée, pas encore gardée
  const [pinLabel, setPinLabel] = useState<string | null>(null); // l'adresse du nouveau point (quand on la trouve)
  const at: LatLon | null = pin ?? (place ? { lat: place.address.lat, lon: place.address.lon } : null);
  const around = useStopsAround(at, m.profile?.pace ?? "normal");
  if (!place) return <SubPage title={t("Lieu")} back="Départs"><Text style={s.lead}>{t("Ce lieu n’existe plus.")}</Text></SubPage>;
  const tint = PLACE_TINT[place.icon] ?? colors.brandPrimary;
  const lines = screenLines(m.device).filter((l) => l.placeId === place.id);
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const rename = () => {
    const n = name.trim();
    if (n && n !== place.name) savePlace({ ...place, name: n }).catch(() => undefined);
  };
  const addNear = (mode: TransitMode = "metro") => {
    startLineDraft(place, mode);
    router.push("/setup/station");
  };
  const move = (p: LatLon) => {
    Haptics.selectionAsync().catch(() => undefined);
    setPin(p);
    setPinLabel(null);
    reverseAddress(p.lat, p.lon)
      .then((a) => setPinLabel(a.label))
      .catch(() => undefined);
  };
  const keep = () => {
    if (!pin) return;
    savePlace({ ...place, address: { label: pinLabel ?? place.address.label, city: place.address.city, lat: pin.lat, lon: pin.lon } }).catch(() => undefined);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setPin(null);
  };
  const label = pin ? (pinLabel ?? t("ce point")) : place.address.label;

  return (
    <SubPage title={place.name} back="Départs" testID="place-page">
      {created ? (
        <View style={[s.tip, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="sparkles" size={18} color={colors.brandPrimary} />
          <Text style={[s.tipText, { color: colors.brandPrimary }]}>{t("Lieu ajouté. Choisissez maintenant les lignes que vous prenez ici.")}</Text>
        </View>
      ) : null}

      {/* l'adresse (on la change en la cherchant), puis la mini-carte où l'on déplace l'épingle */}
      <Pressable
        testID="place-address"
        onPress={() => {
          startPlaceDraft(place, false);
          router.push("/setup/address?purpose=place");
        }}
        style={({ pressed }) => [s.search, { backgroundColor: pressed ? colors.surfaceTertiary : g.card }]}
      >
        <Lucide name="search" size={17} color={colors.muted} />
        <Text style={s.searchText} numberOfLines={1}>{label}</Text>
        <Text style={[s.searchEdit, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
      </Pressable>
      {at ? (
        <View style={{ marginTop: 12 }}>
          <MiniMap
            at={at}
            zoom={16}
            height={200}
            stops={around.list.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, color: x.lines[0]?.color ?? colors.muted }))}
            onMove={move}
            hint={t("Touchez la carte pour déplacer l’épingle")}
            testID="place-map"
          />
        </View>
      ) : null}

      <StopsAround label={label} list={around.list} loading={around.loading} testID="place-around" />
      {pin ? (
        <View style={s.keep}>
          <PrimaryButton testID="place-keep" label="Garder ce lieu" onPress={keep} />
          <Pressable testID="place-pin-cancel" onPress={() => setPin(null)} hitSlop={8} style={s.cancel}>
            <Text style={[s.cancelText, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
          </Pressable>
        </View>
      ) : null}

      <Text style={s.head}>{t("Lignes depuis ce lieu")}</Text>
      {lines.length ? (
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
      ) : (
        <Text style={s.lead}>{t("Aucune ligne depuis ce lieu pour l’instant.")}</Text>
      )}

      <Text style={s.head}>{t("Ajouter une ligne près d’ici")}</Text>
      <View style={s.modes}>
        {([["metro", "Métro", "train-front-tunnel"], ["rer", "RER", "train-front"], ["train", "Train", "train-track"], ["tram", "Tram", "tram-front"], ["bus", "Bus", "bus"]] as const).map(([mo, lab, icon]) => (
          <PressableScale key={mo} testID={`place-add-${mo}`} onPress={() => addNear(mo)} scaleTo={0.95} style={[s.mode, { backgroundColor: g.card }]}>
            <View style={[s.modeIcon, { backgroundColor: colors.brandHalo }]}>
              <Lucide name={icon as any} size={20} color={colors.brandPrimary} />
            </View>
            <Text style={s.modeText}>{t(lab)}</Text>
          </PressableScale>
        ))}
      </View>
      <Pressable testID="place-search" onPress={() => router.push(`/recherche?place=${place.id}` as any)} style={s.searchLink} hitSlop={6}>
        <Lucide name="search" size={16} color={colors.brandPrimary} />
        <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Chercher une station ou une ligne")}</Text>
      </Pressable>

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
      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  tip: { marginTop: 14, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  tipText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  search: { marginTop: 16, height: 48, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  searchText: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  searchEdit: { fontFamily: fonts.medium, fontSize: 16 },
  keep: { marginTop: 14, gap: 4 },
  cancel: { alignSelf: "center", paddingVertical: 8 },
  cancelText: { fontFamily: fonts.medium, fontSize: 16 },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  hero: { borderRadius: 22, padding: 16, gap: 14 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  bigIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface, paddingVertical: 6 },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  iconPick: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  card: { borderRadius: 22, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 64, paddingVertical: 8 },
  lineName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  min: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface },
  minUnit: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  sep: { height: 0.5, marginLeft: 64, backgroundColor: c.border },
  modes: { flexDirection: "row", gap: 8 },
  mode: { flex: 1, borderRadius: 22, paddingVertical: 14, alignItems: "center", gap: 8 },
  modeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  modeText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  searchLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 16 },
  link: { fontFamily: fonts.semibold, fontSize: 16 },
}));
