import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View, StyleSheet } from "react-native";
import { SHEET_APRON, useKeyboardLift, SheetDim, useSheetDrag, SheetBody, SheetModal, SheetScroll, SheetHead } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { City, PRESET_CITIES, searchCity } from "@/src/api";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export function CitySheet({
  visible,
  title,
  allowHome,
  onClose,
  onSelect,
}: {
  visible: boolean;
  title: string;
  allowHome?: boolean;
  onClose: () => void;
  onSelect: (c: City | null) => void; // null = home address
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const lift = useKeyboardLift(visible);
  const drag = useSheetDrag(onClose, visible);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<City[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible) setQ("");
  }, [visible]);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setResults(null);
      return;
    }
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        setResults(await searchCity(t));
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(h);
  }, [q]);

  const list = results ?? PRESET_CITIES;

  return (
    <SheetModal drag={drag} onRequestClose={onClose} statusBarTranslucent>
      <SheetDim fade={drag.fade} />
      <View style={{ flex: 1 }} onLayout={lift.onLayout}>
      {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
          comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="city-sheet-backdrop" />
      <View style={s.backdrop} pointerEvents="box-none">
        <SheetBody drag={drag}>
        <View style={[s.sheet, { marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 16 + lift.kb }]} testID="city-sheet">
          <SheetHead drag={drag}>
            <View style={s.grabber} />
            <Text style={s.title}>{title}</Text>
          </SheetHead>
          <View style={s.search}>
            <Lucide name="search" size={18} color={colors.muted} />
            <TextInput
              testID="city-search-input"
              style={s.input}
              value={q}
              onChangeText={setQ}
              placeholder="Rechercher une ville dans le monde"
              placeholderTextColor={colors.muted}
              autoCorrect={false}
            />
            {loading ? <ActivityIndicator color={colors.muted} /> : null}
          </View>
          <SheetScroll drag={drag} style={{ maxHeight: lift.kb ? 220 : 380 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={s.card}>
              {allowHome && !results ? (
                <Pressable testID="city-option-home" onPress={() => onSelect(null)} style={[s.row, s.divider]}>
                  <Lucide name="house" size={16} color={colors.brandPrimary} />
                  <Text style={[s.label, { color: colors.brandPrimary }]}>Mon adresse</Text>
                </Pressable>
              ) : null}
              {list.map((c, i) => (
                <Pressable
                  key={`${c.city}-${c.lat}-${i}`}
                  testID={`city-option-${i}`}
                  onPress={() => onSelect(c)}
                  style={[s.row, i < list.length - 1 && s.divider]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>{c.city}</Text>
                    {c.country ? <Text style={s.sub}>{c.country}</Text> : null}
                  </View>
                  <Text style={s.sub}>{c.timezone.split("/").pop()?.replace(/_/g, " ")}</Text>
                </Pressable>
              ))}
              {results && !results.length && !loading ? (
                <View style={s.row}>
                  <Text style={s.sub}>Aucune ville trouvée</Text>
                </View>
              ) : null}
            </View>
          </SheetScroll>
        </View>
        </SheetBody>
      </View>
      </View>
    </SheetModal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 24, paddingTop: 12, gap: 14 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.6, color: c.onSurface },
  search: {
    height: 50,
    borderRadius: radii.tile,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 10,
  },
  input: { flex: 1, minWidth: 0, height: 50, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  label: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
}));
