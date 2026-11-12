import Lucide from "@react-native-vector-icons/lucide";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Linking, Modal, Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddressResult, homeAddress, placeIcon, ProfileKey, reverseAddress, savePlace, searchAddress, useDevice } from "@/src/api";
import { PressableScale, PrimaryButton, SelectionCircle, SetupScaffold } from "@/src/components/ui";
import { draft, startDraft } from "@/src/draft";
import { pickOnMap } from "@/src/mapPick";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type PermState = null | "explain" | "blocked";

export default function AddressStep() {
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
  const skipSearch = useRef(!!initial);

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
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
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
      savePlace({ id: placeEdit.id, name: placeEdit.name, icon: placeEdit.icon, address }).catch(() => undefined);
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
      footer={<PrimaryButton testID="address-continue-button" label={placeEdit ? "Enregistrer" : "Continuer"} disabled={!selected} onPress={next} />}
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
          {selected ? <MiniMap street={selected.street} city={selected.city} /> : null}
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
                  <Lucide name={placeIcon(r) as any} size={18} color={active ? colors.brandPrimary : colors.muted} />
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

      <Modal visible={!!perm} transparent animationType="fade" onRequestClose={() => setPerm(null)}>
        <Pressable style={s.backdrop} onPress={() => setPerm(null)} testID="location-permission-backdrop">
          <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 24 }]} testID="location-permission-sheet">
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
          </Pressable>
        </Pressable>
      </Modal>
    </SetupScaffold>
  );
}

function MiniMap({ street, city }: { street: string; city: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.map} testID="address-map">
      <View style={[s.streetV, { left: 52 }]} />
      <View style={[s.streetV, { left: 174 }]} />
      <View style={[s.streetV, { right: 51 }]} />
      <View style={[s.streetH, { top: 34, height: 10 }]} />
      <View style={[s.streetH, { top: 98, height: 12 }]} />
      <View style={s.halo} />
      <View style={s.marker}>
        <Lucide name="house" size={17} color={colors.onBrandPrimary} />
      </View>
      <Text style={[s.mapLabel, { top: 15, left: 68 }]} numberOfLines={1}>
        {street}
      </Text>
      <Text style={[s.mapLabel, { top: 119, left: 74 }]} numberOfLines={1}>
        {city.toUpperCase()}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  content: { paddingHorizontal: 24, paddingBottom: 24 },
  search: {
    height: 56,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 12,
  },
  input: { flex: 1, minWidth: 0, height: 56, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  locateRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  locate: { flex: 1, height: 46, borderRadius: 23, backgroundColor: c.surfaceSecondary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  locateLabel: { fontFamily: fonts.medium, fontSize: 15.5, color: c.onSurface },
  results: { paddingTop: 16, gap: 12 },
  error: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, textAlign: "center", paddingVertical: 8 },
  suggestion: {
    minHeight: 62,
    borderRadius: 20,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  street: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  city: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  map: { height: 146, borderRadius: 20, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  streetV: { position: "absolute", top: 0, bottom: 0, width: 10, backgroundColor: c.mapStreet },
  streetH: { position: "absolute", left: 0, right: 0, backgroundColor: c.mapStreet },
  halo: { position: "absolute", left: 108, top: 47, width: 48, height: 48, borderRadius: 24, backgroundColor: c.brandHalo },
  marker: {
    position: "absolute",
    left: 116,
    top: 55,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  mapLabel: { position: "absolute", fontFamily: fonts.regular, fontSize: 10, color: c.muted, maxWidth: 200 },
  backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, gap: 16 },
  sheetIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.6, color: c.onSurface },
  sheetText: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted },
  sheetCancel: { height: 48, alignItems: "center", justifyContent: "center" },
  sheetCancelText: { fontFamily: fonts.medium, fontSize: 17, color: c.onSurface },
}));
