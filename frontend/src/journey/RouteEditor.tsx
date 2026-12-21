// V14 (ARCH-02) : choisir le départ et l'arrivée d'un trajet.
import { SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { placeIcon, searchAddress, searchStations, SearchStation, searchRefetch } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { useTheme, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { somePosition } from "@/src/position";
import { MODE_ICON_OF, coordEnd, type End } from "@/src/journey/common";
import { useStyles } from "@/src/journey/styles";
import { noteQuiet } from "@/src/quiet";

// Choisir le trajet (7.0), en plein écran : les deux champs, Départ et Arrivée, sont toujours là, l'un sous l'autre,
// comme dans une appli de cartes. On écrit dans celui qu'on veut ; une fois l'un choisi, on passe tout seul à l'autre
// s'il est vide, sinon le trajet se calcule. Sous les champs : ma position, mes lieux, les récents, puis les stations
// (avec leur ville et leurs lignes, pour ne pas confondre deux « Abbesses ») et les adresses exactes.
const TINT_MAP = ink.green;
export const RE_ROW = 58; // hauteur d'un champ Départ / Arrivée

function RouteEditor({ visible, from, to, field, initial, places, recents, near, onDone, onClose, onMap }: {
  visible: boolean; from: End | null; to: End | null; field: "from" | "to"; initial: string; places: End[]; recents: End[];
  near: { lat: number; lon: number } | null; onDone: (from: End | null, to: End | null) => void; onClose: () => void;
  onMap: (field: "from" | "to", from: End | null, to: End | null) => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [a, setA] = useState<End | null>(from);
  const [b, setB] = useState<End | null>(to);
  const [active, setActive] = useState<"from" | "to">(field);
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  const [locating, setLocating] = useState(false);
  const refA = React.useRef<any>(null);
  const refB = React.useRef<any>(null);
  const halo = React.useRef(new Animated.Value(field === "from" ? 0 : 1)).current;
  useEffect(() => {
    if (!visible) return;
    setA(from);
    setB(to);
    setActive(field);
    setQ(initial);
    const h = setTimeout(() => (field === "from" ? refA : refB).current?.focus?.(), 250);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 220);
    return () => clearTimeout(h);
  }, [q]);
  const res = useQuery({ queryKey: ["search", deb, near?.lat], enabled: deb.length >= 2, queryFn: () => searchStations(deb, near?.lat, near?.lon), refetchInterval: searchRefetch, staleTime: 60000 });
  const addr = useQuery({ queryKey: ["search-addr", deb], enabled: deb.length >= 3, queryFn: () => searchAddress(deb), staleTime: 60000 });
  const focus = (f: "from" | "to") => {
    setActive(f);
    setQ("");
    setDeb("");
  };
  const pick = (e: End) => {
    haptic("select");
    const na = active === "from" ? e : a;
    const nb = active === "to" ? e : b;
    if (active === "from") setA(e);
    else setB(e);
    setQ("");
    setDeb("");
    const other = active === "from" ? nb : na;
    if (!other) {
      const f = active === "from" ? "to" : "from";
      setActive(f);
      setTimeout(() => (f === "from" ? refA : refB).current?.focus?.(), 60);
    } else onDone(na, nb);
  };
  const myPosition = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await somePosition(5 * 60000); // V14 (MAP-06) : 10 s au plus
      if (!pos) return;
      pick(coordEnd(t("Ma position"), pos.coords.latitude, pos.coords.longitude, { icon: "locate" }));
    } catch (err) { noteQuiet("RouteEditor:myPosition", err); } finally {
      setLocating(false);
    }
  };
  const stations: SearchStation[] = res.data?.stations ?? [];
  const other = active === "from" ? b : a;
  // 8.0 : une fonction de rendu (et non un composant recréé à chaque frappe, qui remontait le champ et faisait sauter le
  // halo et le clavier) ; le halo est une pastille arrondie qui glisse d'un champ à l'autre
  const renderField = (f: "from" | "to", end: End | null, r: any) => {
    const on = active === f;
    return (
      <Pressable onPress={() => (focus(f), setTimeout(() => r.current?.focus?.(), 30))} style={s.reField}>
        <Text style={s.reLabel}>{t(f === "from" ? "Départ" : "Arrivée")}</Text>
        <TextInput
          ref={r}
          testID={`route-${f}-input`}
          value={on ? q : end ? t(end.name) : ""}
          onChangeText={setQ}
          onFocus={() => active !== f && focus(f)}
          placeholder={on && end ? t(end.name) : t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}
          placeholderTextColor={on && end ? colors.onSurface + "99" : colors.muted}
          style={[s.reInput, { color: colors.onSurface }]}
          underlineColorAndroid="transparent"
          autoCorrect={false}
          returnKeyType="search"
        />
      </Pressable>
    );
  };
  useEffect(() => {
    Animated.spring(halo, { toValue: active === "from" ? 0 : 1, useNativeDriver: true, ...SPRING }).start();
  }, [active, halo]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.picker, { backgroundColor: g.page, paddingTop: insets.top + 8 }]} testID="end-picker">
        <View style={s.reHead}>
          <Pressable onPress={onClose} hitSlop={10} style={s.pickerBack} testID="route-close">
            <Lucide name="chevron-left" size={26} color={colors.brandPrimary} />
          </Pressable>
          <Text style={s.reTitle}>{t("Trajet")}</Text>
          <View style={{ width: 34 }} />
        </View>
        <View style={[s.reCard, { backgroundColor: g.card }]}>
          <View style={s.rail}>
            <View style={[s.dot, { borderColor: colors.brandPrimary, backgroundColor: g.card }]} />
            <View style={[s.railLine, { backgroundColor: colors.border }]} />
            <View style={[s.dot, { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]} />
          </View>
          <View style={{ flex: 1 }}>
            <Animated.View pointerEvents="none" style={[s.reHalo, { backgroundColor: colors.surfaceTertiary, transform: [{ translateY: halo.interpolate({ inputRange: [0, 1], outputRange: [0, RE_ROW] }) }] }]} />
            <View style={s.reRow}>{renderField("from", a, refA)}</View>
            <View style={s.reRow}>{renderField("to", b, refB)}</View>
          </View>
          <Pressable testID="route-swap" onPress={() => (setA(b), setB(a))} hitSlop={8} style={[s.round, { backgroundColor: colors.surfaceTertiary }]}>
            <Lucide name="arrow-up-down" size={18} color={colors.onSurface} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 40, paddingHorizontal: 16 }}>
          {!deb ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              <PickRow icon="locate" tint={colors.brandPrimary} title={t("Ma position")} sub={locating ? t("Recherche…") : t("Là où vous êtes")} onPress={myPosition} />
              <PickRow icon="map" tint={TINT_MAP} title={t("Sur la carte")} sub={t("Une station, ou n’importe quel point")} onPress={() => onMap(active, a, b)} />
              {places
                .filter((p) => p.id !== other?.id)
                .map((p) => (
                  <PickRow key={p.id} icon={lucideOf(p.icon)} tint={PLACE_TINT[p.icon ?? ""] ?? colors.brandPrimary} title={p.name} sub={p.sub} onPress={() => pick(p)} />
                ))}
              {recents
                .filter((p) => p.id !== other?.id)
                .map((p) => (
                  <PickRow key={p.id} icon="history" tint={colors.muted} title={p.name} sub={p.sub} onPress={() => pick(p)} />
                ))}
            </View>
          ) : null}
          {a && b && !deb ? (
            <PressableScale testID="route-go" onPress={() => onDone(a, b)} scaleTo={0.97} style={[s.okBtn, { backgroundColor: colors.brandPrimary, marginTop: 16 }]}>
              <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("Voir les trajets")}</Text>
            </PressableScale>
          ) : null}
          {deb && (res.isFetching || addr.isFetching) && !stations.length && !(addr.data ?? []).length ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 18 }} /> : null}
          {stations.length ? <Text style={s.pickHead}>{t("Stations et arrêts")}</Text> : null}
          {stations.length ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              {stations.map((st) => (
                <Pressable key={st.id} onPress={() => pick({ id: st.id, name: st.name, sub: [st.city, st.network_label].filter(Boolean).join(" · ") })} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <View style={[s.pickIcon, { backgroundColor: colors.brandHalo }]}>
                    <Lucide name={(MODE_ICON_OF[st.modes?.[0] ?? "metro"] ?? "map-pin") as any} size={17} color={colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.pickText} numberOfLines={1}>{st.name}</Text>
                    <Text style={s.pickSub} numberOfLines={1}>{[st.city, st.distance_m != null ? (st.distance_m < 1000 ? `${st.distance_m} m` : `${Math.round(st.distance_m / 100) / 10} km`) : null].filter(Boolean).join(" · ")}</Text>
                    {st.lines?.length ? (
                      <View style={s.pickLines}>
                        {st.lines.slice(0, 5).map((l) => (
                          <LineBadge key={l.id} line={l} />
                        ))}
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          {(addr.data ?? []).length ? <Text style={s.pickHead}>{t("Adresses")}</Text> : null}
          {(addr.data ?? []).length ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              {(addr.data ?? []).slice(0, 4).map((x) => (
                <PickRow key={x.id} icon={placeIcon(x)} tint={colors.muted} title={x.street || x.label} sub={x.city} onPress={() => pick(coordEnd(x.street || x.label, x.lat, x.lon, { sub: x.city }))} />
              ))}
            </View>
          ) : null}
          {deb.length >= 3 && res.isSuccess && addr.isSuccess && !stations.length && !(addr.data ?? []).length ? <Text style={s.lead}>{t("Rien trouvé. Essayez le nom de la station ou de la rue, puis la ville.")}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

function PickRow({ icon, tint, title, sub, onPress }: { icon: string; tint: string; title: string; sub?: string; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[s.pickIcon, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={17} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.pickText} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={s.pickSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}
