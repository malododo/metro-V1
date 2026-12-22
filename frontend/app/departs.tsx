// Mes lieux (V10, point 10 ; ex-« Mes départs ») : d'où vous partez (vos lieux) et les lignes que l'écran affiche, de tous vos lieux à la fois.
// Un lieu n'est pas un autre écran : c'est un point de départ (Domicile, Travail, Maison de vacances…) qui sert à trouver
// les stations proches et à compter le temps de marche. Les premières lignes de la liste s'affichent sur l'objet.
// 10.0 (Mes trajets) : les lieux avec leur mini-carte, les départs suivis, puis le temps de marche et les fiches horaires.
// V11 suite, point 1 : leur nombre sur l'écran et leur ordre se règlent dans Réglages › Transport ; ici, sans poignée.
// 10.0 (temps réel) : sous chaque minute, « en direct » (signal vert) ou « prévu » (horaire de la fiche), d'après le serveur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { MAX_PLACES, Place } from "@/src/api";
import { GlassButton } from "@/src/components/GlassButton";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { AwayGroup } from "@/src/components/AwayGroup";
import { LinePlan } from "@/src/components/LinePlan";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { PassageCell } from "@/src/components/PassageCell";
import { PlaceIcon } from "@/src/components/PlaceIcon";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge, PrimaryButton } from "@/src/components/ui";
import { startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { guessPlaceIcon, PLACE_TINT } from "@/src/places";
import { useMetro } from "@/src/useMetro";

// V12.1 (point 12, maquette « Mes lieux, refait ») : un lieu = une carte. En haut, le fin plan de ligne en fondu (une
// rangée par ligne suivie, dans le sens suivi) ; puis l'icône, le nom et l'adresse ; puis ses lignes avec les minutes
// en direct. Un seul « + » en haut pour ajouter un lieu ; « Horaires et marche » (Temps de marche, Fiches horaires) et
// l'absence restent en bas. Les lignes qui ne partent d'aucun lieu ont leur carte « Autres départs ».
export default function Departures() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const p = m.profile;
  const walk = p?.station ? Math.max(1, p.walk_auto + p.walk_adjust) : null;
  const live = new Map((m.v?.transit ?? []).map((e: any) => [e.id, e]));
  const orphans = lines.filter((l) => !l.placeId || !places.some((pl) => pl.id === l.placeId));

  const lineRow = (l: ScreenLine, first: boolean) => {
    const e: any = live.get(l.id);
    return (
      <Pressable key={l.id} testID={`place-line-${l.id}`} onPress={() => setOpen(l)} style={({ pressed }) => [s.line, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={s.badge}><LineBadge line={l.line} narrow /></View>
        <View style={[s.lineBody, !first && { borderTopWidth: 0.5, borderTopColor: colors.border }]}>
          {/* V14 (QA-04) : sur deux lignes au besoin (texte Très grand : « Les Halles · les deux … » était coupé) */}
          <Text style={s.lineName} numberOfLines={2}>
            {l.station.name}
            <Text style={s.lineDir}>{l.both ? ` · ${t("les deux sens")}` : l.direction ? ` → ${l.direction}` : ""}</Text>
          </Text>
          {/* V12 (point 29) : toujours quelque chose — minutes, heure prévue, « demain » ou « Pas de passage » */}
          <PassageCell line={l} entry={e} testID={`place-min-${l.id}`} />
        </View>
      </Pressable>
    );
  };

  return (
    <SubPage
      title="Mes lieux"
      back="Accueil"
      testID="departures"
      right={
        places.length < MAX_PLACES ? (
          // V14 (maquette B3) : le « + » dans une bulle de verre, de la couleur de l'appli
          <GlassButton testID="place-new" icon="plus" size={24} tint={colors.brandPrimary} label={t("Ajouter un lieu")} onPress={() => setCreating(true)} />
        ) : undefined
      }
    >
      {!places.length ? (
        <Pressable testID="place-new-empty" onPress={() => setCreating(true)} style={[s.card, s.empty, { backgroundColor: g.card }]}>
          <Lucide name="map-pin-plus" size={26} color={colors.brandPrimary} />
          <Text style={s.emptyText}>{t("Ajoutez votre premier lieu : Domicile, Travail, École…")}</Text>
        </Pressable>
      ) : null}

      {places.map((pl) => {
        const mine = lines.filter((l) => l.placeId === pl.id);
        return (
          <View key={pl.id} style={[s.card, { backgroundColor: g.card }]} testID={`place-card-${pl.id}`}>
            <LinePlan lines={mine} testID={`place-plan-${pl.id}`} />
            <Pressable testID={`place-${pl.id}`} onPress={() => router.push(`/lieu?id=${pl.id}` as any)} style={({ pressed }) => [s.place, mine.length ? { borderTopWidth: 0.5, borderTopColor: colors.border } : null, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <PlaceIcon place={pl} size={30} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={s.placeName} numberOfLines={1}>{pl.name}</Text>
                <Text style={s.placeSub} numberOfLines={1}>{mine.length ? pl.address.label : `${pl.address.label} · ${t("Aucune ligne")}`}</Text>
              </View>
              <Lucide name="chevron-right" size={18} color={colors.chevron} />
            </Pressable>
            {mine.map((l, i) => lineRow(l, i === 0))}
          </View>
        );
      })}

      {orphans.length ? (
        <>
          <Text style={s.head}>{t("Autres départs")}</Text>
          <View style={[s.card, { backgroundColor: g.card, marginTop: 0 }]}>{orphans.map((l, i) => lineRow(l, i === 0))}</View>
        </>
      ) : null}

      <Group title="Horaires et marche">
        <Row testID="departs-walk" icon="footprints" tint={TINT.purple} label="Temps de marche" value={walk != null ? `${walk} min` : undefined} onPress={() => router.push("/reglages/marche" as any)} />
        <Row testID="departs-timetables" icon="table-2" tint={TINT.teal} label="Fiches horaires" onPress={() => router.push("/horaires" as any)} />
      </Group>

      {/* V10, point 11 : l'absence (voyage), venue de « Veille et nuit » */}
      <AwayGroup />

      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
      <NewPlaceSheet visible={creating} existing={places} onClose={() => setCreating(false)} />
    </SubPage>
  );
}

// Nouveau lieu (V12.1, maquette « Ajouter un lieu ») : son type en un toucher (Domicile, Travail, École, Autre), puis
// l'adresse (une adresse, ma position ou la carte, sur la page suivante). « Autre » demande d'abord un nom ; l'icône est
// devinée d'après lui (elle se change ensuite dans la page du lieu › Modifier).
const KINDS: { name: string; icon: string }[] = [
  { name: "Domicile", icon: "house" },
  { name: "Travail", icon: "briefcase" },
  { name: "École", icon: "school" },
  { name: "Autre", icon: "star" },
];
function NewPlaceSheet({ visible, existing, onClose }: { visible: boolean; existing: Place[]; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [other, setOther] = useState(false);
  const [name, setName] = useState("");
  React.useEffect(() => {
    if (visible) {
      setOther(false);
      setName("");
    }
  }, [visible]);
  const go = (n: string, ic: string) => {
    const nm = n.trim();
    if (!nm) return;
    // « home » seulement pour le Domicile : la première ligne de l'écran lui appartient déjà. Un autre premier lieu
    // (Salle de sport…) ne doit pas la reprendre.
    const isHome = ic === "house" && !existing.some((p) => p.id === "home");
    const id = isHome ? "home" : `p${Date.now().toString(36)}`;
    startPlaceDraft({ id, name: nm, icon: ic }, true);
    onClose();
    router.push("/setup/address?purpose=place");
  };
  const taken = (k: string) => k !== "Autre" && existing.some((p) => p.name === k || p.name === t(k));
  return (
    <Sheet visible={visible} title={t("Ajouter un lieu")} onClose={onClose} testID="new-place">
      <View style={{ gap: 14 }}>
        <View style={s.kinds}>
          {KINDS.map((k) => {
            const on = other && k.name === "Autre";
            const off = taken(k.name);
            return (
              <Pressable
                key={k.name}
                testID={`new-place-kind-${k.icon}`}
                disabled={off}
                onPress={() => (k.name === "Autre" ? setOther(true) : go(t(k.name), k.icon))}
                style={[s.kind, { backgroundColor: colors.surfaceTertiary, borderColor: on ? colors.brandPrimary : "transparent", opacity: off ? 0.4 : 1 }]}
              >
                <View style={[s.kindIcon, { backgroundColor: PLACE_TINT[k.icon] ?? colors.brandPrimary }]}>
                  <Lucide name={k.icon as any} size={18} color={ink.white} />
                </View>
                <Text style={s.kindText} numberOfLines={1}>{t(k.name)}</Text>
              </Pressable>
            );
          })}
        </View>
        {other ? (
          <>
            <TextInput
              testID="new-place-name"
              value={name}
              onChangeText={setName}
              placeholder={t("Nom du lieu (Salle de sport, Chez mes parents…)")}
              placeholderTextColor={colors.muted}
              maxLength={30}
              autoFocus
              style={[s.input, { backgroundColor: colors.surfaceTertiary, color: colors.onSurface }]}
              returnKeyType="next"
              onSubmitEditing={() => go(name, guessPlaceIcon(name))}
            />
            <PrimaryButton testID="new-place-next" label={t("Choisir l’adresse")} disabled={!name.trim()} onPress={() => go(name, guessPlaceIcon(name))} />
          </>
        ) : null}
        <Text style={s.footer}>{t("Ensuite : une adresse, votre position ou la carte ; puis les lignes autour, à suivre d’un « + ».")}</Text>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.card, overflow: "hidden", marginTop: 14 },
  plusBtn: { width: 32, height: 32, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  empty: { padding: 22, alignItems: "center", gap: 10 },
  emptyText: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted, textAlign: "center" },
  // V12 (point 21, A · Affiné) : le lieu 54 points (au lieu de 70), carré de 30 ; la ligne 44 (au lieu de 51)
  place: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 54, paddingVertical: 6 },
  placeName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  placeSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14 },
  badge: { width: 30, alignItems: "center" },
  lineBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingRight: 16 },
  lineName: { flex: 1, fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  lineDir: { fontFamily: fonts.regular, color: c.muted },
  min: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  minUnit: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  kinds: { flexDirection: "row", gap: 8 },
  kind: { flex: 1, alignItems: "center", gap: 7, paddingVertical: 12, borderRadius: radii.card, borderWidth: 2 },
  kindIcon: { width: 36, height: 36, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  kindText: { fontFamily: fonts.medium, fontSize: fs.small, color: c.onSurface },
  input: { height: 48, borderRadius: radii.tile, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: fs.body },
  footer: { paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
