// Un lieu d'où l'on part (Domicile, Travail, Maison de vacances…) : son nom, son icône, son adresse et les lignes
// que l'on prend là-bas. Ses départs s'affichent sur le même écran que ceux des autres lieux.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { PLACE_ICONS, removePlace, savePlace, TransitMode } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, useGrouped } from "@/src/components/IosList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { LineBadge, PressableScale } from "@/src/components/ui";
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

  return (
    <SubPage title={place.name} back="Départs" testID="place-page">
      {created ? (
        <View style={[s.tip, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="sparkles" size={18} color={colors.brandPrimary} />
          <Text style={[s.tipText, { color: colors.brandPrimary }]}>{t("Lieu ajouté. Choisissez maintenant les lignes que vous prenez ici.")}</Text>
        </View>
      ) : null}
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.bigIcon, { backgroundColor: tint }]}>
          <Lucide name={place.icon as any} size={30} color="#FFFFFF" />
        </View>
        <TextInput testID="place-name" value={name} onChangeText={setName} onBlur={rename} onSubmitEditing={rename} maxLength={30} style={s.name} />
        <View style={s.icons}>
          {PLACE_ICONS.map((ic) => {
            const on = ic === place.icon;
            return (
              <Pressable key={ic} onPress={() => savePlace({ ...place, icon: ic })} style={[s.iconPick, { backgroundColor: on ? (PLACE_TINT[ic] ?? colors.brandPrimary) : colors.surfaceTertiary }]} hitSlop={4}>
                <Lucide name={ic as any} size={16} color={on ? "#FFFFFF" : colors.onSurface} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <Group>
        <Row
          testID="place-address"
          icon="map-pin"
          tint={tint}
          label="Adresse"
          sub={place.address.label}
          onPress={() => {
            startPlaceDraft(place, false);
            router.push("/setup/address?purpose=place");
          }}
        />
      </Group>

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
        {([["metro", "Métro", "train-front-tunnel"], ["rer", "RER", "train-front"], ["train", "Train", "train-track"], ["tram", "Tram", "tram-front"], ["bus", "Bus", "bus"]] as const).map(([mo, label, icon]) => (
          <PressableScale key={mo} testID={`place-add-${mo}`} onPress={() => addNear(mo)} scaleTo={0.95} style={[s.mode, { backgroundColor: g.card }]}>
            <View style={[s.modeIcon, { backgroundColor: colors.brandHalo }]}>
              <Lucide name={icon as any} size={20} color={colors.brandPrimary} />
            </View>
            <Text style={s.modeText}>{t(label)}</Text>
          </PressableScale>
        ))}
      </View>
      <Pressable testID="place-search" onPress={() => router.push(`/recherche?place=${place.id}` as any)} style={s.searchLink} hitSlop={6}>
        <Lucide name="search" size={16} color={colors.brandPrimary} />
        <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Chercher une station ou une ligne")}</Text>
      </Pressable>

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
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted },
  tip: { marginTop: 14, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  tipText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  hero: { marginTop: 16, borderRadius: 20, padding: 18, alignItems: "center", gap: 10 },
  bigIcon: { width: 64, height: 64, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, textAlign: "center", minWidth: 200, paddingVertical: 4 },
  icons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 },
  iconPick: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  card: { borderRadius: 16, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 64, paddingVertical: 8 },
  lineName: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  min: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface },
  minUnit: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  sep: { height: 0.5, marginLeft: 62, backgroundColor: c.border },
  modes: { flexDirection: "row", gap: 8 },
  mode: { flex: 1, borderRadius: 16, paddingVertical: 14, alignItems: "center", gap: 8 },
  modeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  modeText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  searchLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 16 },
  link: { fontFamily: fonts.semibold, fontSize: 15 },
}));
