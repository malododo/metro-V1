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

import { MAX_PLACES, orderLines, Place, PLACE_ICONS, usePendingWrites } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { AwayGroup } from "@/src/components/AwayGroup";
import { DragList } from "@/src/components/DragList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { MiniMap } from "@/src/components/MiniMap";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge, PrimaryButton } from "@/src/components/ui";
import { startPlaceDraft } from "@/src/draft";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { PLACE_TINT } from "@/src/places";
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
  const good = scheme === "dark" ? "#30D158" : colors.success; // vert lisible sur fond clair comme sur fond sombre
  const router = useRouter();
  const pending = usePendingWrites();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const shown = m.custom ? lines.length : m.count;
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [creating, setCreating] = useState(false);
  const placeOf = (id: string | null) => places.find((p) => p.id === id);
  const p = m.profile;
  const walk = p?.station ? Math.max(1, p.walk_auto + p.walk_adjust) : null;

  // 7.0 : l'ordre se change au doigt — on attrape la poignée d'une ligne et on la pose plus haut ou plus bas
  const [order, setOrder] = useState<string[] | null>(null); // l'ordre choisi, affiché tout de suite
  const sorted = order ? [...lines].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : lines;
  const commit = (ids: string[]) => {
    setOrder(ids);
    orderLines(ids)
      .catch(() => undefined)
      .finally(() => setTimeout(() => setOrder(null), 1500));
  };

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

      {/* les départs suivis : la poignée ≡ pour changer l'ordre, le reste de la ligne pour la régler */}
      <Text style={s.head}>{t("Départs suivis")}</Text>
      {lines.length ? (
        <View style={[s.card, { backgroundColor: g.card }]}>
          <DragList
            testID="lines-drag"
            items={sorted}
            keyOf={(l) => l.id}
            onOrder={commit}
            separator={(i) => (i === shown - 1 && shown < lines.length ? (
              <View style={[s.reserve, { backgroundColor: g.page }]}>
                <Text style={s.reserveText}>{t("En réserve — montez-les pour les voir sur l’écran")}</Text>
              </View>
            ) : <View style={[s.sep, { marginLeft: 92 }]} />)}
            render={(l, i, handle, dragging) => {
              const e = live.get(l.id);
              const off = (i >= shown || !l.visible) && !dragging;
              const pl = placeOf(l.placeId);
              return (
                <View style={[s.line, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }]} testID={`line-${l.id}`}>
                  {handle}
                  <Pressable testID={`line-open-${l.id}`} onPress={() => setOpen(l)} style={[s.lineMain, off && { opacity: 0.5 }]}>
                    <LineBadge line={l.line} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
                      <Text style={s.lineSub} numberOfLines={1}>
                        {[l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`, pl && places.length > 1 ? pl.name : null].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                    {e && e.state === "ok" && e.minutes != null ? (
                      // 10.0 : sous la minute, d'où elle vient : « en direct » (signal vert) ou « prévu » (horaire de la fiche)
                      <View style={s.minCol} testID={`line-minutes-${l.id}`} accessible accessibilityLabel={`${e.far ? e.time : `${e.minutes} min`}${e.realtime === true ? `, ${t("en direct")}` : e.realtime === false ? `, ${t("horaire prévu")}` : ""}`}>
                        {e.far ? <Text style={s.min}>{e.time}</Text> : <Text style={s.min}>{e.minutes}<Text style={s.minUnit}> min</Text></Text>}
                        {e.realtime === true ? (
                          <View style={s.live} testID={`line-live-${l.id}`}>
                            <Lucide name="radio" size={11} color={good} />
                            <Text style={[s.liveText, { color: good }]}>{t("en direct")}</Text>
                          </View>
                        ) : e.realtime === false ? (
                          <Text style={s.liveText} testID={`line-planned-${l.id}`}>{t("prévu")}</Text>
                        ) : null}
                      </View>
                    ) : (
                      <Lucide name="chevron-right" size={18} color={colors.border} />
                    )}
                  </Pressable>
                </View>
              );
            }}
          />
        </View>
      ) : (
        <View style={[s.empty, { backgroundColor: g.card }]}>
          <Lucide name="train-front" size={28} color={colors.muted} />
          <Text style={s.emptyText}>{t("Aucune ligne pour l’instant. Ajoutez celle que vous prenez le plus souvent.")}</Text>
        </View>
      )}
      <Text style={s.footer}>
        {lines.length > 1 ? `${t("Glissez une ligne par sa poignée pour changer l’ordre.")} ` : ""}
        {m.custom ? t("Écran « Sur mesure » : chaque case choisit sa ligne.") : shown > 1 ? `${t("Les")} ${shown} ${t("premières lignes s’affichent sur l’écran (Transport › nombre).")}` : t("Seule la première ligne s’affiche sur l’écran (Transport › nombre).")}
        {pending ? `  ${t("Envoi en cours…")}` : ""}
      </Text>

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

      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
      <NewPlaceSheet visible={creating} existing={places} onClose={() => setCreating(false)} />
    </SubPage>
  );
}

// Nouveau lieu : un nom (ou une suggestion), une icône, puis l'adresse
function NewPlaceSheet({ visible, existing, onClose }: { visible: boolean; existing: Place[]; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string>("map-pin");
  const go = (n = name, ic = icon) => {
    const nm = n.trim();
    if (!nm) return;
    const id = existing.some((p) => p.id === "home") ? `p${Date.now().toString(36)}` : "home";
    startPlaceDraft({ id, name: nm, icon: ic }, true);
    onClose();
    setName("");
    router.push("/setup/address?purpose=place");
  };
  const free = SUGGEST.filter((x) => !existing.some((p) => p.name === x.name));
  return (
    <Sheet visible={visible} title={t("Nouveau lieu")} onClose={onClose} testID="new-place">
      <View style={{ gap: 14 }}>
        <View style={s.suggest}>
          {free.map((x) => (
            <Pressable key={x.name} onPress={() => go(t(x.name), x.icon)} style={[s.sugg, { backgroundColor: colors.surfaceTertiary }]}>
              <Lucide name={x.icon as any} size={15} color={PLACE_TINT[x.icon] ?? colors.brandPrimary} />
              <Text style={s.suggText}>{t(x.name)}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          testID="new-place-name"
          value={name}
          onChangeText={setName}
          placeholder={t("Ou un autre nom…")}
          placeholderTextColor={colors.muted}
          maxLength={30}
          style={[s.input, { backgroundColor: colors.surfaceTertiary, color: colors.onSurface }]}
          returnKeyType="next"
          onSubmitEditing={() => go()}
        />
        <View style={s.icons}>
          {PLACE_ICONS.map((ic) => {
            const on = ic === icon;
            return (
              <Pressable key={ic} onPress={() => setIcon(ic)} style={[s.iconPick, { backgroundColor: on ? (PLACE_TINT[ic] ?? colors.brandPrimary) : colors.surfaceTertiary }]}>
                <Lucide name={ic as any} size={18} color={on ? "#FFFFFF" : colors.onSurface} />
              </Pressable>
            );
          })}
        </View>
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
}));
