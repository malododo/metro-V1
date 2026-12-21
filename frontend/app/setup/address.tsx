// Choisir une adresse (le domicile du premier réglage, ou celle d'un lieu) : on la cherche, on prend sa position, ou on
// la pointe sur la carte. 10.0 « lieu en confiance » : chaque résultat montre sa mini-carte (src/components/MiniMap.tsx),
// l'adresse choisie s'affiche en grand — on touche la carte pour déplacer l'épingle —, avec les arrêts autour triés par
// temps de marche et une phrase qui confirme (« Depuis 12 rue des Abbesses : Abbesses (12) à 2 min… »).
import Lucide from "@react-native-vector-icons/lucide";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Linking, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddressResult, homeAddress, nearbyQuery, ProfileKey, reverseAddress, savePlace, searchAddress, TRANSIT_MODES, useDevice } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { LatLon, MiniMap, StopsAround, useStopsAround } from "@/src/components/MiniMap";
import { PressableScale, PrimaryButton, SelectionCircle, SetupScaffold } from "@/src/components/ui";
import { draft, startDraft } from "@/src/draft";
import { pickOnMap } from "@/src/mapPick";
import { PlaceAddress } from "@/src/components/PlaceAddress";
import { SheetBody, SheetDim, SheetModal, useSheetDrag } from "@/src/components/Sheet";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { freshPosition } from "@/src/position";

type PermState = null | "explain" | "blocked";

// V10 (point 10) : l'adresse d'un lieu a sa propre page (src/components/PlaceAddress.tsx) : un toucher la garde
export default function AddressStep() {
  const params = useLocalSearchParams<{ purpose?: string }>();
  if (params.purpose === "place" && draft.placeEdit) return <PlaceAddress />;
  return <SetupAddress />;
}

function SetupAddress() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ profile?: ProfileKey; purpose?: string }>();
  const profileKey: ProfileKey = params.profile === "work" ? "work" : "home";
  const { data: device } = useDevice();
  // 4.0 : adresse d'un lieu (Domicile, Travail, Maison de vacances…) : on l'enregistre et on revient au lieu
  const placeEdit = params.purpose === "place" ? draft.placeEdit : null;

  const initialised = useRef(false);
  if (!initialised.current) {
    initialised.current = true;
    if (!placeEdit && (draft.profileKey !== profileKey || !draft.address)) startDraft(profileKey, device?.profiles[profileKey]);
  }

  const initial: AddressResult | null = draft.address ? { ...draft.address, id: "current", street: draft.address.label } : null;
  const [query, setQuery] = useState(initial?.label ?? "");
  const [results, setResults] = useState<AddressResult[]>(initial ? [initial] : []);
  const [selected, setSelected] = useState<AddressResult | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [perm, setPerm] = useState<PermState>(null);
  // V12.0.2 : la feuille « Trouver vos stations » se tire vers le bas, comme les autres
  const permDrag = useSheetDrag(() => setPerm(null), !!perm);
  const skipSearch = useRef(!!initial);
  const around = useStopsAround(selected ? { lat: selected.lat, lon: selected.lon } : null, device?.profiles?.home?.pace ?? "normal");
  // V10 : la liste de l'étape suivante (les arrêts de chaque mode) se prépare pendant qu'on regarde la carte
  useEffect(() => {
    if (!selected || params.purpose === "place") return;
    for (const m of TRANSIT_MODES) queryClient.prefetchQuery(nearbyQuery(selected.lat, selected.lon, m)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.lat, selected?.lon]);
  // l'épingle déplacée sur la carte : le point exact, et l'adresse la plus proche dès qu'on la connaît
  const movePin = (p: LatLon) => {
    if (!selected) return;
    const id = `pin:${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
    setSelected({ ...selected, id, lat: p.lat, lon: p.lon });
    reverseAddress(p.lat, p.lon)
      .then((r) => setSelected((cur) => (cur && cur.id === id ? { ...r, id, lat: p.lat, lon: p.lon } : cur)))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setError(null);
      return;
    }
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        const r = await searchAddress(q);
        setResults(r);
        setError(r.length ? null : "Aucune adresse trouvée");
      } catch {
        setError("Recherche impossible. Vérifiez votre connexion.");
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(h);
  }, [query]);

  const locate = async () => {
    setPerm(null);
    setLocating(true);
    try {
      const pos = await freshPosition(); // V14 (MAP-06) : 10 s au plus
      if (!pos) throw new Error("no position");
      const a = await reverseAddress(pos.coords.latitude, pos.coords.longitude);
      skipSearch.current = true;
      setQuery(a.label);
      setResults([a]);
      setSelected(a);
      setError(null);
    } catch {
      setError("Position introuvable. Recherchez votre adresse.");
    } finally {
      setLocating(false);
    }
  };

  const onUseLocation = async () => {
    Keyboard.dismiss();
    const p = await Location.getForegroundPermissionsAsync();
    if (p.granted) return locate();
    if (p.status === "undetermined" || p.canAskAgain) return setPerm("explain");
    setPerm("blocked");
  };

  const requestPermission = async () => {
    const p = await Location.requestForegroundPermissionsAsync();
    if (p.granted) return locate();
    setPerm(p.canAskAgain ? null : "blocked");
    if (p.canAskAgain) setError("Sans accès à la position, recherchez votre adresse.");
  };

  const onMap = async () => {
    Keyboard.dismiss();
    const c = selected ?? draft.address ?? homeAddress(device);
    const r = await pickOnMap(router, { want: "place", lat: c?.lat, lon: c?.lon });
    if (!r) return;
    const a: AddressResult = r.kind === "place"
      ? { id: `map:${r.lat},${r.lon}`, label: r.label, street: r.label, city: r.city, lat: r.lat, lon: r.lon }
      : { id: `map:${r.lat},${r.lon}`, label: r.name, street: r.name, city: "", lat: r.lat, lon: r.lon };
    skipSearch.current = true;
    setQuery(a.label);
    setResults([a]);
    setSelected(a);
    setError(null);
  };

  const choose = (a: AddressResult) => {
    Keyboard.dismiss();
    setSelected(a);
  };

  const next = () => {
    if (!selected) return;
    if (placeEdit) {
      const address = { label: selected.label, city: selected.city, lat: selected.lat, lon: selected.lon };
      savePlace({ id: placeEdit.id, name: placeEdit.name, icon: placeEdit.icon, color: placeEdit.color ?? null, address }).catch(() => undefined);
      draft.address = address;
      if (placeEdit.isNew) router.replace(`/lieu?id=${placeEdit.id}&created=1` as any);
      else router.back();
      return;
    }
    const changed = !draft.address || draft.address.lat !== selected.lat || draft.address.lon !== selected.lon;
    draft.address = { label: selected.label, city: selected.city, lat: selected.lat, lon: selected.lon };
    if (changed) {
      draft.station = null;
      draft.line = null;
      draft.direction = null;
      draft.walk_adjust = 0;
    }
    router.push("/setup/station");
  };

  const work = profileKey === "work";
  return (
    <SetupScaffold
      testID="address-screen"
      step={placeEdit ? undefined : 1}
      title={placeEdit ? placeEdit.name : work ? "Votre travail" : "Votre domicile"}
      description={placeEdit ? "Quelle est l’adresse de ce lieu ?" : work ? "Où se trouve votre lieu de travail ?" : "D’où part votre trajet ?"}
      footer={<PrimaryButton testID="address-continue-button" label={placeEdit ? "Garder ce lieu" : "Continuer"} disabled={!selected} onPress={next} />}
    >
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.search}>
          <Lucide name="search" size={20} color={colors.muted} />
          <TextInput
            testID="address-search-input"
            style={s.input}
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setSelected(null);
            }}
            placeholder="Rechercher une adresse"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
            returnKeyType="search"
          />
          {query.length ? (
            <PressableScale
              testID="address-clear-button"
              hitSlop={12}
              onPress={() => {
                setQuery("");
                setSelected(null);
              }}
            >
              <Lucide name="circle-x" size={18} color={colors.muted} />
            </PressableScale>
          ) : null}
        </View>
        <View style={s.locateRow}>
          <PressableScale testID="use-my-location-button" style={s.locate} onPress={onUseLocation} disabled={locating}>
            {locating ? (
              <ActivityIndicator color={colors.onSurface} />
            ) : (
              <>
                <Lucide name="navigation" size={18} color={colors.onSurface} />
                <Text style={s.locateLabel}>Ma position</Text>
              </>
            )}
          </PressableScale>
          {/* 8.0 : un village, un chalet, un lieu sans numéro : on le pointe sur la carte */}
          <PressableScale testID="address-map-button" style={s.locate} onPress={onMap}>
            <Lucide name="map" size={18} color={colors.onSurface} />
            <Text style={s.locateLabel}>Sur la carte</Text>
          </PressableScale>
        </View>

        <View style={s.results}>
          {selected ? (
            <View testID="address-chosen">
              <MiniMap at={{ lat: selected.lat, lon: selected.lon }} zoom={16} height={190} onMove={movePin} hint="Touchez la carte pour déplacer l’épingle" testID="address-map"
                stops={around.list.map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, color: x.lines[0]?.color ?? colors.muted }))} />
              <StopsAround label={selected.street || selected.label} list={around.list} loading={around.loading} testID="address-around" />
            </View>
          ) : null}
          {selected && results.length > 1 ? <Text style={s.others}>Résultats</Text> : null}
          {loading ? <ActivityIndicator color={colors.muted} style={{ marginTop: 16 }} /> : null}
          {error && !loading ? (
            <Text style={s.error} testID="address-error">
              {error}
            </Text>
          ) : null}
          <View style={{ gap: 4 }}>
            {results.map((r, i) => {
              const active = selected?.lat === r.lat && selected?.lon === r.lon;
              return (
                <Pressable
                  key={`${r.id}-${i}`}
                  testID={`address-suggestion-${i}`}
                  onPress={() => choose(r)}
                  style={[s.suggestion, { borderColor: active ? colors.brandPrimary : "transparent" }]}
                >
                  {/* sa mini-carte, pour reconnaître le bon endroit d'un coup d'œil */}
                  <View style={s.thumb}>
                    <MiniMap at={{ lat: r.lat, lon: r.lon }} zoom={15} width={52} height={52} radius={12} labels={false} halo={false} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[s.street, active && { fontFamily: fonts.semibold }]} numberOfLines={1}>
                      {r.street}
                    </Text>
                    {r.city ? <Text style={s.city}>{r.city}</Text> : null}
                  </View>
                  {active ? <SelectionCircle selected /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </KeyboardAwareScrollView>

      <SheetModal drag={permDrag} onRequestClose={() => setPerm(null)}>
        <SheetDim fade={permDrag.fade} />
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setPerm(null)} testID="location-permission-backdrop" />
        <View style={s.backdrop} pointerEvents="box-none">
          <SheetBody drag={permDrag}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 24 }]} testID="location-permission-sheet">
            <View style={s.sheetIcon}>
              <Lucide name="navigation" size={24} color={colors.brandPrimary} />
            </View>
            <Text style={s.sheetTitle}>{perm === "blocked" ? "Position désactivée" : "Trouver vos stations"}</Text>
            <Text style={s.sheetText}>
              {perm === "blocked"
                ? "L’accès à la position est bloqué. Autorisez-le dans les réglages, ou recherchez votre adresse."
                : "Votre position sert uniquement à trouver les stations de métro les plus proches. Elle n’est pas conservée."}
            </Text>
            {perm === "blocked" ? (
              <PrimaryButton testID="location-open-settings-button" label="Ouvrir les réglages" onPress={() => Linking.openSettings()} />
            ) : (
              <PrimaryButton testID="location-allow-button" label="Autoriser" onPress={requestPermission} />
            )}
            <PressableScale testID="location-cancel-button" style={s.sheetCancel} onPress={() => setPerm(null)}>
              <Text style={s.sheetCancelText}>Plus tard</Text>
            </PressableScale>
          </View>
          </SheetBody>
        </View>
      </SheetModal>
    </SetupScaffold>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: 24, paddingBottom: 24 },
  search: {
    height: 56,
    borderRadius: radii.card,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 12,
  },
  input: { flex: 1, minWidth: 0, height: 56, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  locateRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  locate: { flex: 1, height: 46, borderRadius: radii.round, backgroundColor: c.surfaceSecondary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  locateLabel: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  results: { paddingTop: 16, gap: 12 },
  error: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, textAlign: "center", paddingVertical: 8 },
  suggestion: {
    minHeight: 62,
    borderRadius: radii.card,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  street: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  city: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  thumb: { width: 52, height: 52, borderRadius: radii.chip, overflow: "hidden" },
  others: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, paddingHorizontal: 12, marginTop: 6 },
  backdrop: { flex: 1, justifyContent: "flex-end" }, // le fond assombri : SheetDim
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: 24, gap: 16 },
  sheetIcon: {
    width: 56,
    height: 56,
    borderRadius: radii.card,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.6, color: c.onSurface },
  sheetText: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 24, color: c.muted },
  sheetCancel: { height: 48, alignItems: "center", justifyContent: "center" },
  sheetCancelText: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
}));
