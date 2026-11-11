// Mes départs : d'où vous partez (vos lieux) et les lignes que l'écran affiche, de tous vos lieux à la fois.
// Un lieu n'est pas un autre écran : c'est un point de départ (Domicile, Travail, Maison de vacances…) qui sert à trouver
// les stations proches et à compter le temps de marche. Les premières lignes de la liste s'affichent sur l'objet.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { MAX_PLACES, orderLines, Place, PLACE_ICONS, usePendingWrites } from "@/src/api";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { DragList } from "@/src/components/DragList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { Sheet } from "@/src/components/Sheet";
import { LineBadge, PressableScale, PrimaryButton } from "@/src/components/ui";
import { startLineDraft, startPlaceDraft } from "@/src/draft";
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
  const { colors } = useTheme();
  const router = useRouter();
  const pending = usePendingWrites();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const shown = m.custom ? lines.length : m.count;
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const [reorder, setReorder] = useState(false);
  const [creating, setCreating] = useState(false);
  const placeOf = (id: string | null) => places.find((p) => p.id === id);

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
    <SubPage title="Mes départs" back="Accueil" testID="departures">
      <Text style={s.lead}>{t("D’où vous partez, et les lignes que l’écran affiche — de tous vos lieux à la fois.")}</Text>

      <Text style={s.head}>{t("Mes lieux")}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.places} style={{ marginHorizontal: -16 }}>
        {places.map((p) => {
          const n = lines.filter((l) => l.placeId === p.id).length;
          const tint = PLACE_TINT[p.icon] ?? colors.brandPrimary;
          return (
            <PressableScale key={p.id} testID={`place-${p.id}`} onPress={() => router.push(`/lieu?id=${p.id}` as any)} scaleTo={0.96} style={[s.place, { backgroundColor: g.card }]}>
              <View style={[s.placeIcon, { backgroundColor: tint }]}>
                <Lucide name={p.icon as any} size={20} color="#FFFFFF" />
              </View>
              <Text style={s.placeName} numberOfLines={1}>{p.name}</Text>
              <Text style={s.placeSub} numberOfLines={1}>{p.address.label}</Text>
              <Text style={[s.placeCount, { color: tint }]}>{n ? `${n} ${t(n > 1 ? "lignes" : "ligne")}` : t("Aucune ligne")}</Text>
            </PressableScale>
          );
        })}
        {places.length < MAX_PLACES ? (
          <PressableScale testID="place-new" onPress={() => setCreating(true)} scaleTo={0.96} style={[s.place, s.placeNew, { borderColor: colors.brandPrimary }]}>
            <View style={[s.placeIcon, { backgroundColor: colors.brandHalo }]}>
              <Lucide name="plus" size={22} color={colors.brandPrimary} />
            </View>
            <Text style={[s.placeName, { color: colors.brandPrimary }]}>{t("Nouveau lieu")}</Text>
            <Text style={s.placeSub} numberOfLines={2}>{t("Vacances, école, sport…")}</Text>
          </PressableScale>
        ) : null}
      </ScrollView>

      <View style={s.headRow}>
        <Text style={[s.head, { marginTop: 0 }]}>{t("À l’écran")}</Text>
        {lines.length > 1 ? (
          <Pressable testID="lines-reorder" onPress={() => setReorder((x) => !x)} hitSlop={8}>
            <Text style={[s.link, { color: colors.brandPrimary }]}>{t(reorder ? "OK" : "Modifier")}</Text>
          </Pressable>
        ) : null}
      </View>
      {reorder && lines.length ? (
        <>
          <View style={[s.card, { backgroundColor: g.card }]}>
            <DragList
              testID="lines-drag"
              items={sorted}
              keyOf={(l) => l.id}
              onOrder={commit}
              separator={() => <View style={s.sep} />}
              render={(l, i, handle, dragging) => (
                <View style={[s.line, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }, i >= shown && !dragging && { opacity: 0.55 }]} testID={`line-${l.id}`}>
                  <LineBadge line={l.line} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
                    <Text style={s.lineSub} numberOfLines={1}>
                      {i < shown ? (l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`) : t("En réserve")}
                    </Text>
                  </View>
                  {handle}
                </View>
              )}
            />
          </View>
          <Text style={s.dragHint}>{t("Glissez une ligne par sa poignée. Les premières s’affichent sur l’écran.")}</Text>
        </>
      ) : lines.length ? (
        <View style={[s.card, { backgroundColor: g.card }]}>
          {sorted.map((l, i) => {
            const e = live.get(l.id);
            const off = i >= shown || !l.visible;
            const pl = placeOf(l.placeId);
            return (
              <React.Fragment key={l.id}>
                {i === shown && shown < lines.length ? (
                  <View style={[s.reserve, { backgroundColor: g.page }]}>
                    <Text style={s.reserveText}>{t("En réserve — montez-les pour les voir sur l’écran")}</Text>
                  </View>
                ) : null}
                <Pressable testID={`line-${l.id}`} onPress={() => (reorder ? undefined : setOpen(l))} style={({ pressed }) => [s.line, pressed && !reorder ? { backgroundColor: colors.surfaceTertiary } : null, off && { opacity: 0.55 }]}>
                  <LineBadge line={l.line} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
                    <Text style={s.lineSub} numberOfLines={1}>
                      {l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`}
                    </Text>
                  </View>
                  {pl && !reorder ? (
                    <View style={[s.chip, { backgroundColor: (PLACE_TINT[pl.icon] ?? colors.brandPrimary) + "22" }]}>
                      <Lucide name={pl.icon as any} size={12} color={PLACE_TINT[pl.icon] ?? colors.brandPrimary} />
                      <Text style={[s.chipText, { color: PLACE_TINT[pl.icon] ?? colors.brandPrimary }]} numberOfLines={1}>{pl.name}</Text>
                    </View>
                  ) : null}
                  {e && e.state === "ok" && e.minutes != null ? (
                    (e.far ? <Text style={s.min}>{e.time}</Text> : <Text style={s.min}>{e.minutes}<Text style={s.minUnit}> min</Text></Text>)
                  ) : (
                    <Lucide name="chevron-right" size={18} color={colors.border} />
                  )}
                </Pressable>
                {i < lines.length - 1 && i !== shown - 1 ? <View style={s.sep} /> : null}
              </React.Fragment>
            );
          })}
        </View>
      ) : (
        <View style={[s.empty, { backgroundColor: g.card }]}>
          <Lucide name="train-front" size={28} color={colors.muted} />
          <Text style={s.emptyText}>{t("Aucune ligne pour l’instant. Ajoutez celle que vous prenez le plus souvent.")}</Text>
        </View>
      )}
      <Text style={s.footer}>
        {m.custom ? t("Écran « Sur mesure » : chaque case choisit sa ligne.") : `${t("Les")} ${shown} ${t(shown > 1 ? "premières lignes s’affichent sur l’écran (Transport › nombre)." : "première ligne s’affiche sur l’écran (Transport › nombre).")}`}
        {pending ? `  ${t("Envoi en cours…")}` : ""}
      </Text>

      <View style={s.actions}>
        <PressableScale testID="add-near" onPress={() => {
          const p = places[0];
          if (!p) return setCreating(true);
          if (places.length === 1) {
            startLineDraft(p);
            return router.push("/setup/station");
          }
          router.push(`/lieu?id=${p.id}` as any);
        }} scaleTo={0.97} style={[s.action, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="map-pin-plus" size={20} color={colors.onBrandPrimary} />
          <Text style={[s.actionText, { color: colors.onBrandPrimary }]}>{t("Près d’un lieu")}</Text>
        </PressableScale>
        <PressableScale testID="add-search" onPress={() => router.push("/recherche" as any)} scaleTo={0.97} style={[s.action, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="search" size={20} color={colors.brandPrimary} />
          <Text style={[s.actionText, { color: colors.brandPrimary }]}>{t("Chercher")}</Text>
        </PressableScale>
      </View>
      <Text style={s.footer}>{t("« Chercher » trouve n’importe quelle station, ligne ou ville : métro, RER, tram, bus.")}</Text>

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
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  headRow: { marginTop: 24, marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  link: { fontFamily: fonts.medium, fontSize: 16 },
  places: { paddingHorizontal: 16, gap: 10 },
  place: { width: 150, borderRadius: 18, padding: 14, gap: 3 },
  placeNew: { borderWidth: 1.5, borderStyle: "dashed", backgroundColor: "transparent" },
  placeIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  placeName: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  placeSub: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted },
  placeCount: { marginTop: 6, fontFamily: fonts.semibold, fontSize: 12.5 },
  card: { borderRadius: 16, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 64, paddingVertical: 8 },
  lineName: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, height: 24, borderRadius: 12, maxWidth: 110 },
  chipText: { fontFamily: fonts.medium, fontSize: 12 },
  min: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface, minWidth: 44, textAlign: "right" },
  minUnit: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  sep: { height: 0.5, marginLeft: 62, backgroundColor: c.border },
  reserve: { paddingHorizontal: 14, paddingVertical: 7 },
  reserveText: { fontFamily: fonts.medium, fontSize: 12, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  arrows: { flexDirection: "row", gap: 6 },
  dragHint: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, paddingHorizontal: 16, paddingTop: 8, lineHeight: 18 },
  empty: { borderRadius: 16, padding: 22, alignItems: "center", gap: 10 },
  emptyText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  actions: { flexDirection: "row", gap: 10, marginTop: 18 },
  action: { flex: 1, height: 52, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  actionText: { fontFamily: fonts.semibold, fontSize: 16 },
  suggest: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sugg: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17 },
  suggText: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface },
  input: { height: 48, borderRadius: 12, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 16 },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  iconPick: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
}));
