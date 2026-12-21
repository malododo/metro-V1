import Lucide from "@react-native-vector-icons/lucide";
import { Pressable, View, StyleSheet } from "react-native";
import { SHEET_APRON, SheetDim, useSheetDrag, SheetBody, SheetModal, SheetScroll, SheetHead } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme, radii, fs } from "@/src/theme";

export function OptionSheet<T extends string>({
  visible,
  title,
  options,
  value,
  onClose,
  onSelect,
  testID,
}: {
  visible: boolean;
  title: string;
  options: { value: T; label: string }[];
  value: T;
  onClose: () => void;
  onSelect: (v: T) => void;
  testID: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const drag = useSheetDrag(onClose, visible);
  return (
    <SheetModal drag={drag} onRequestClose={onClose}>
      <SheetDim fade={drag.fade} />
      {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
          comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID={`${testID}-backdrop`} />
      <View style={s.backdrop} pointerEvents="box-none">
        <SheetBody drag={drag}>
        <View style={[s.sheet, { marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 16 }]} testID={testID}>
          <SheetHead drag={drag}>
            <View style={s.grabber} />
            <Text style={s.title}>{title}</Text>
          </SheetHead>
          <SheetScroll drag={drag} style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
            <View style={s.card}>
              {options.map((o, i) => {
                const active = o.value === value;
                return (
                  <Pressable
                    key={o.value}
                    testID={`${testID}-option-${o.value}`}
                    onPress={() => onSelect(o.value)}
                    style={[s.row, i < options.length - 1 && s.divider]}
                  >
                    <Text style={[s.label, active && { fontFamily: fonts.semibold }]}>{o.label}</Text>
                    {active ? <Lucide name="check" size={18} color={colors.brandPrimary} /> : null}
                  </Pressable>
                );
              })}
            </View>
          </SheetScroll>
        </View>
        </SheetBody>
      </View>
    </SheetModal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 24, paddingTop: 12, gap: 16 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.6, color: c.onSurface },
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  row: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  label: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
}));
