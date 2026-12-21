// L'adresse d'un lieu (V10, point 10, maquette 2) : on la cherche, et la bonne vient en premier — celles près de vos
// lieux d'abord, avec le bon numéro ; les autres villes sont repliées. Un toucher sur une adresse la garde et ouvre la
// page du lieu (la carte et les arrêts y sont) : plus de liste coincée sous la carte. Aussi : Ma position, Choisir sur
// la carte.
import Lucide from "@react-native-vector-icons/lucide";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Keyboard, Pressable, View } from "react-native";

import { AddressResult, homeAddress, Place, reverseAddress, savePlace, searchAddress, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { MiniMap } from "@/src/components/MiniMap";
import { Text, TextInput } from "@/src/components/TText";
import { draft } from "@/src/draft";
import { haversine } from "@/src/geo";
import { t } from "@/src/i18n";
import { pickOnMap } from "@/src/mapPick";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { freshPosition } from "@/src/position";

const NEAR_KM = 60; // au-delà : « Autres villes »

type Ranked = AddressResult & { near?: { name: string; m: number } | null; far: boolean; num: boolean };

/** Range les adresses : le numéro tapé d'abord, puis la plus proche d'un de vos lieux ; les lointaines à part. */
export function rankAddresses(q: string, results: AddressResult[], places: Place[]): Ranked[] {
  const num = q.trim().match(/^(\d+)\s*(bis|ter)?\b/i)?.[1] ?? null;
  const out = results.map((r, i) => {
    let near: { name: string; m: number } | null = null;
    for (const p of places) {
      const m = haversine(p.address.lat, p.address.lon, r.lat, r.lon);
      if (!near || m < near.m) near = { name: p.name, m };
    }
    const hasNum = !!num && new RegExp(`^${num}\\b`).test((r.street || r.label).trim());
    return { ...r, near, far: !!near && near.m > NEAR_KM * 1000, num: hasNum, i };
  });
  out.sort((a, b) => Number(a.far) - Number(b.far) || Number(b.num) - Number(a.num) || (a.far ? a.i - b.i : (a.near?.m ?? 0) - (b.near?.m ?? 0) || a.i - b.i));
  return out;
}

const distText = (m: number) => (m < 1000 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(".", ",")} km`);

export function PlaceAddress() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const edit = draft.placeEdit!;
  const places = (device?.places ?? []).filter((p) => p.id !== edit.id);
  const [query, setQuery] = useState(draft.address?.label ?? "");
  const [results, setResults] = useState<AddressResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [others, setOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  const near = homeAddress(device);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setError(null);
      return;
    }
    setLoading(true);
    // V14, point 1 : les adresses déjà trouvées restent affichées pendant qu'on tape, et une réponse arrivée en retard
    // (pour un texte qu'on a déjà changé) n'écrase jamais la plus récente
    let live = true;
    const h = setTimeout(async () => {
      try {
        const r = await searchAddress(q, near ? { lat: near.lat, lon: near.lon } : null, true);
        if (!live) return;
        setResults(r);
        setError(r.length ? null : t("Aucune adresse trouvée"));
      } catch {
        if (live) setError(t("Recherche impossible. Vérifiez votre connexion."));
      } finally {
        if (live) setLoading(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // sans autre lieu, on range quand même autour de chez vous (l'adresse du trajet principal), sans l'afficher
  const refs = useMemo(() => (places.length ? places : near ? [{ id: "_", name: "", icon: "house", address: near }] : []), [places, near]);
  const ranked = useMemo(() => rankAddresses(query, results, refs), [query, results, refs]);
  const close = ranked.filter((r) => !r.far);
  const far = ranked.filter((r) => r.far);
  const shown = close.length ? close : far;

  const keep = (a: { label: string; city: string; lat: number; lon: number }) => {
    Keyboard.dismiss();
    const address = { label: a.label, city: a.city, lat: a.lat, lon: a.lon };
    savePlace({ id: edit.id, name: edit.name, icon: edit.icon, address }).catch(() => undefined);
    draft.address = address;
    if (edit.isNew) router.replace(`/lieu?id=${edit.id}&created=1` as any);
    else router.back();
  };

  const locate = async () => {
    Keyboard.dismiss();
    setBusy(true);
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      if (!p.granted) {
        iosAlert(t("Position désactivée"), t("Autorisez la position dans les réglages, ou recherchez l’adresse."), [{ text: "OK" }]);
        return;
      }
      const pos = await freshPosition(); // V14 (MAP-06) : 10 s au plus
      if (!pos) throw new Error("no position");
      const a = await reverseAddress(pos.coords.latitude, pos.coords.longitude);
      keep({ ...a, lat: pos.coords.latitude, lon: pos.coords.longitude });
    } catch {
      setError(t("Position introuvable. Recherchez l’adresse."));
    } finally {
      setBusy(false);
    }
  };

  const onMap = async () => {
    Keyboard.dismiss();
    const c = near;
    const r = await pickOnMap(router, { want: "place", lat: c?.lat, lon: c?.lon });
    if (!r) return;
    keep(r.kind === "place" ? { label: r.label, city: r.city, lat: r.lat, lon: r.lon } : { label: r.name, city: "", lat: r.lat, lon: r.lon });
  };

  const row = (r: Ranked, i: number) => (
      <Pressable key={`${r.id}-${i}`} testID={`place-address-${i}`} onPress={() => keep(r)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={s.thumb}>
          <MiniMap at={{ lat: r.lat, lon: r.lon }} zoom={15} width={44} height={44} radius={10} labels={false} halo={false} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.street} numberOfLines={1}>{r.street || r.label}</Text>
          <Text style={s.city} numberOfLines={1}>
            {[r.city, r.near && r.near.name && !r.far ? t(`${distText(r.near.m)} de ${r.near.name}`) : null].filter(Boolean).join(" · ")}
          </Text>
        </View>
        {i === 0 && !r.far ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
      </Pressable>
  );

  return (
    <SubPage title={edit.name} back={edit.isNew ? "Mes lieux" : edit.name} testID="place-address-page" lead={t("Où est ce lieu ?")}>
      <View style={[s.search, { backgroundColor: g.card }]}>
        <Lucide name="search" size={18} color={colors.muted} />
        <TextInput
          testID="place-address-input"
          value={query}
          onChangeText={setQuery}
          placeholder={t("Rechercher une adresse")}
          placeholderTextColor={colors.muted}
          autoCorrect={false}
          autoFocus
          returnKeyType="search"
          onSubmitEditing={() => shown[0] && keep(shown[0])}
          style={s.input}
        />
        {query ? (
          <Pressable hitSlop={10} onPress={() => setQuery("")} testID="place-address-clear">
            <Lucide name="circle-x" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {loading && !results.length ? <ActivityIndicator color={colors.muted} style={{ marginTop: 16 }} /> : null}
      {error && !loading ? <Text style={s.error}>{error}</Text> : null}

      {shown.length ? (
        <Group title="Adresses" footer={places.length ? "Les adresses près de vos lieux passent en premier, avec le bon numéro." : undefined}>
          {shown.map((r, i) => row(r, i))}
          {close.length && far.length ? (
            others ? (
              far.map((r, i) => row(r, close.length + i))
            ) : (
              <Pressable testID="place-address-others" onPress={() => setOthers(true)} style={s.more}>
                <Text style={[s.moreText, { color: colors.brandPrimary }]}>{t(`Autres villes (${far.length})`)}</Text>
                <Lucide name="chevron-down" size={16} color={colors.brandPrimary} />
              </Pressable>
            )
          ) : null}
        </Group>
      ) : null}

      <Group>
        <Row testID="place-address-locate" icon="navigation" tint={TINT.blue} label="Ma position" value={busy ? "…" : undefined} onPress={locate} />
        <Row testID="place-address-map" icon="map" tint={TINT.green} label="Choisir sur la carte" onPress={onMap} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  search: { marginTop: 12, height: 48, borderRadius: radii.tile, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  error: { marginTop: 14, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 9 },
  thumb: { width: 44, height: 44, borderRadius: radii.chip, overflow: "hidden" },
  street: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  city: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  more: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, height: 46 },
  moreText: { flex: 1, fontFamily: fonts.medium, fontSize: fs.text },
}));
