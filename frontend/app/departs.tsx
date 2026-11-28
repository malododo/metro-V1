// Mes lieux (V10, point 10 ; ex-« Mes départs ») : d'où vous partez (vos lieux) et les lignes que l'écran affiche, de tous vos lieux à la fois.
// Un lieu n'est pas un autre écran : c'est un point de départ (Domicile, Travail, Maison de vacances…) qui sert à trouver
// les stations proches et à compter le temps de marche. Les premières lignes de la liste s'affichent sur l'objet.
// 10.0 (Mes trajets) : les lieux avec leur mini-carte, les départs suivis qu'on réordonne directement au doigt (la poignée
// ≡ de chaque ligne, sans passer par « Modifier »), puis le temps de marche et les fiches horaires.
// 10.0 (temps réel) : sous chaque minute, « en direct » (signal vert) ou « prévu » (horaire de la fiche), d'après le serveur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { MAX_PLACES, Place, PLACE_ICONS } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { AwayGroup } from "@/src/components/AwayGroup";
import { screenLines } from "@/src/components/LineSheet";
import { ScreenCount } from "@/src/components/ScreenCount";
import { ScreenLinesList } from "@/src/components/ScreenLinesList";
import { MiniMap } from "@/src/components/MiniMap";
import { Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { guessPlaceIcon, PLACE_TINT } from "@/src/places";
import { useMetro } from "@/src/useMetro";

const SUGGEST: { name: string; icon: string }[] = [
  { name: "Domicile", icon: "house" }, { name: "Travail", icon: "briefcase" }, { name: "Maison de vacances", icon: "tree-palm" },
  { name: "École", icon: "school" }, { name: "Sport", icon: "dumbbell" }, { name: "Chez mes parents", icon: "heart" }, { name: "Amis", icon: "users" },
];

export default function Departures() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const [creating, setCreating] = useState(false);
  const p = m.profile;
  const walk = p?.station ? Math.max(1, p.walk_auto + p.walk_adjust) : null;

  return (
    <SubPage title="Mes lieux" back="Accueil" testID="departures" lead="Vos lieux et les lignes suivies depuis chacun, dans l’ordre de l’écran.">
      {/* les lieux, chacun avec sa mini-carte */}
      <Text style={s.head}>{t("Lieux")}</Text>
      <View style={[s.card, { backgroundColor: g.card }]}>
        {places.map((pl, i) => {
          const n = lines.filter((l) => l.placeId === pl.id).length;
          return (
            <React.Fragment key={pl.id}>
              {i ? <View style={[s.sep, { marginLeft: 76 }]} /> : null}
              <Pressable testID={`place-${pl.id}`} onPress={() => router.push(`/lieu?id=${pl.id}` as any)} style={({ pressed }) => [s.place, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                <View style={s.thumb}>
                  <MiniMap at={{ lat: pl.address.lat, lon: pl.address.lon }} zoom={15} width={48} height={48} radius={12} labels={false} halo={false} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={s.placeTop}>
                    <Lucide name={pl.icon as any} size={14} color={PLACE_TINT[pl.icon] ?? colors.brandPrimary} />
                    <Text style={s.placeName} numberOfLines={1}>{pl.name}</Text>
                  </View>
                  <Text style={s.placeSub} numberOfLines={1}>{`${pl.address.label} · ${n ? `${n} ${t(n > 1 ? "lignes" : "ligne")}` : t("Aucune ligne")}`}</Text>
                </View>
                <Lucide name="chevron-right" size={18} color={colors.border} />
              </Pressable>
            </React.Fragment>
          );
        })}
        {places.length < MAX_PLACES ? (
          <>
            {places.length ? <View style={s.sep} /> : null}
            <Pressable testID="place-new" onPress={() => setCreating(true)} style={({ pressed }) => [s.add, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <Lucide name="plus" size={18} color={colors.brandPrimary} />
              <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter un lieu")}</Text>
            </Pressable>
          </>
        ) : null}
      </View>

      {/* V11 (D13) : les lignes de l'écran se rangent ici, à la poignée, avec leur nombre sur l'écran (la page Transport
          ne garde que le style, ses options et les informations) */}
      <Text style={s.head}>{t("Lignes sur l’écran")}</Text>
      <ScreenCount />
      <Text style={s.head}>{t("Départs suivis, dans l’ordre de l’écran")}</Text>
      <ScreenLinesList draggable />

      {/* ajouter un départ : la carte (toutes les stations autour) ou la recherche (n'importe quelle station, ligne, ville) */}
      <Group>
        <Row testID="add-map" icon="map" tint={TINT.green} label="Ajouter depuis la carte" sub={t("Les stations autour de vos lieux")} onPress={() => router.push(`/carte?want=lines${places[0] ? `&place=${places[0].id}` : ""}` as any)} />
        <Row testID="add-search" icon="search" tint={TINT.blue} label="Chercher une station ou une ligne" onPress={() => router.push("/recherche" as any)} />
      </Group>

      <Group>
        <Row testID="departs-walk" icon="footprints" tint={TINT.purple} label="Temps de marche" value={walk != null ? `${walk} min` : undefined} onPress={() => router.push("/reglages/marche" as any)} />
        <Row testID="departs-timetables" icon="table-2" tint={TINT.teal} label="Fiches horaires" onPress={() => router.push("/horaires" as any)} />
      </Group>

      {/* V10, point 11 : l'absence (voyage), venue de « Veille et nuit » */}
      <AwayGroup />

      <NewPlaceSheet visible={creating} existing={places} onClose={() => setCreating(false)} />
    </SubPage>
  );
}

// Nouveau lieu (V10, point 10) : un nom, l'icône devinée d'après lui (on la touche pour la changer), ou un lieu courant
// en un toucher ; puis l'adresse
function NewPlaceSheet({ visible, existing, onClose }: { visible: boolean; existing: Place[]; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<string | null>(null); // icône choisie à la main (sinon devinée)
  const [picking, setPicking] = useState(false);
  const icon = picked ?? guessPlaceIcon(name);
  const go = (n = name, ic = icon) => {
    const nm = n.trim();
    if (!nm) return;
    // « home » seulement pour le Domicile : la première ligne de l'écran lui appartient déjà. Un autre premier lieu
    // (Salle de sport…) ne doit pas la reprendre.
    const isHome = ic === "house" && !existing.some((p) => p.id === "home");
    const id = isHome ? "home" : `p${Date.now().toString(36)}`;
    startPlaceDraft({ id, name: nm, icon: ic }, true);
    onClose();
    setName("");
    setPicked(null);
    setPicking(false);
    router.push("/setup/address?purpose=place");
  };
  const free = SUGGEST.filter((x) => !existing.some((p) => p.name === x.name || p.name === t(x.name)));
  return (
    <Sheet visible={visible} title={t("Nouveau lieu")} onClose={onClose} testID="new-place">
      <View style={{ gap: 14 }}>
        <View style={[s.nameCard, { backgroundColor: colors.surfaceTertiary }]}>
          <Pressable testID="new-place-icon" onPress={() => setPicking((x) => !x)} style={[s.iconBig, { backgroundColor: PLACE_TINT[icon] ?? colors.brandPrimary }]} hitSlop={6}>
            <Lucide name={icon as any} size={24} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <TextInput
              testID="new-place-name"
              value={name}
              onChangeText={setName}
              placeholder={t("Nom du lieu")}
              placeholderTextColor={colors.muted}
              maxLength={30}
              autoFocus
              style={[s.nameInput, { color: colors.onSurface }]}
              returnKeyType="next"
              onSubmitEditing={() => go()}
            />
            <Text style={s.iconHint}>{t(picked ? "Touchez l’icône pour la changer" : "Icône choisie d’après le nom · touchez-la pour changer")}</Text>
          </View>
        </View>
        {picking ? (
          <View style={s.icons}>
            {PLACE_ICONS.map((ic) => {
              const on = ic === icon;
              return (
                <Pressable key={ic} testID={`new-place-icon-${ic}`} onPress={() => { setPicked(ic); setPicking(false); }} style={[s.iconPick, { backgroundColor: on ? (PLACE_TINT[ic] ?? colors.brandPrimary) : colors.surfaceTertiary }]}>
                  <Lucide name={ic as any} size={18} color={on ? "#FFFFFF" : colors.onSurface} />
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {free.length ? (
          <>
            <Text style={s.chipsHead}>{t("Ou en un toucher")}</Text>
            <View style={s.suggest}>
              {free.map((x) => (
                <Pressable key={x.name} testID={`new-place-sugg-${x.icon}`} onPress={() => go(t(x.name), x.icon)} style={[s.sugg, { backgroundColor: colors.surfaceTertiary }]}>
                  <Lucide name={x.icon as any} size={15} color={PLACE_TINT[x.icon] ?? colors.brandPrimary} />
                  <Text style={s.suggText}>{t(x.name)}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        <PrimaryButton testID="new-place-next" label={t("Choisir l’adresse")} disabled={!name.trim()} onPress={() => go()} />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  card: { borderRadius: 22, overflow: "hidden" },
  place: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  thumb: { width: 48, height: 48, borderRadius: 12, overflow: "hidden" },
  placeTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  placeName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface, flexShrink: 1 },
  placeSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  add: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, height: 50 },
  addText: { fontFamily: fonts.medium, fontSize: 16 },
  line: { flexDirection: "row", alignItems: "center", paddingLeft: 4 },
  lineMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingRight: 14, minHeight: 60, paddingVertical: 8 },
  lineName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  min: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface, minWidth: 44, textAlign: "right" },
  minUnit: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  minCol: { alignItems: "flex-end", gap: 1 },
  live: { flexDirection: "row", alignItems: "center", gap: 3 },
  liveText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  sep: { height: 0.5, marginLeft: 16, backgroundColor: c.border },
  reserve: { paddingHorizontal: 16, paddingVertical: 7 },
  reserveText: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  empty: { borderRadius: 22, padding: 22, alignItems: "center", gap: 10 },
  emptyText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted, textAlign: "center" },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  suggest: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sugg: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 14 },
  suggText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  input: { height: 48, borderRadius: 14, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 16 },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  iconPick: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  nameCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, padding: 12 },
  iconBig: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  nameInput: { fontFamily: fonts.medium, fontSize: 18, paddingVertical: 4 },
  iconHint: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16, color: c.muted },
  chipsHead: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3, marginBottom: -4, paddingHorizontal: 4 },
}));
