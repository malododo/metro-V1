// Choix par icônes, comme le Centre de contrôle : une pastille de couleur et deux ou trois mots, rien de plus.
import Lucide from "@react-native-vector-icons/lucide";
import { Pressable, View, StyleSheet } from "react-native";
import { SHEET_APRON, SheetDim, useSheetDrag, SheetBody, SheetModal } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useGrouped } from "@/src/components/IosList";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export type IconOption<T extends string> = { value: T; label: string; icon: string; tint: string };

export function IconTile({ icon, label, tint, on, onPress, testID, width = 76 }: {
  icon: string;
  label: string;
  tint: string;
  on?: boolean;
  onPress: () => void;
  testID?: string;
  width?: number;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }: { pressed: boolean }) => [s.tile, { width, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[s.tileIcon, { backgroundColor: on ? tint : g.card, borderColor: on ? tint : g.card }]}>
        <Lucide name={icon as any} size={24} color={on ? ink.white : tint} />
      </View>
      <Text style={[s.tileLabel, on && { color: colors.onSurface, fontFamily: fonts.semibold }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

// Feuille du bas avec une grille d'icônes (3 par ligne)
export function IconSheet<T extends string>({ visible, title, options, value, onClose, onSelect, testID }: {
  visible: boolean;
  title: string;
  options: IconOption<T>[];
  value?: T;
  onClose: () => void;
  onSelect: (v: T) => void;
  testID: string;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const drag = useSheetDrag(onClose, visible);
  const g = useGrouped();
  return (
    <SheetModal drag={drag} onRequestClose={onClose}>
      <SheetDim fade={drag.fade} />
      {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
          comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID={`${testID}-backdrop`} />
      <View style={s.backdrop} pointerEvents="box-none">
        <SheetBody drag={drag}>
        <View style={[s.sheet, { backgroundColor: g.page, marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 20 }]} testID={testID}>
          <View style={s.grabber} />
          <Text style={s.title}>{title}</Text>
          <View style={s.grid}>
            {options.map((o) => (
              <IconTile key={o.value} testID={`${testID}-option-${o.value}`} icon={o.icon} label={o.label} tint={o.tint} on={o.value === value} onPress={() => onSelect(o.value)} width={96} />
            ))}
          </View>
        </View>
        </SheetBody>
      </View>
    </SheetModal>
  );
}

const useStyles = makeStyles((c) => ({
  tile: { alignItems: "center", gap: 7 },
  tileIcon: { width: 60, height: 60, borderRadius: radii.tile, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  tileLabel: { fontFamily: fonts.medium, fontSize: fs.small, lineHeight: 16, color: c.muted, textAlign: "center" },
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 20, paddingTop: 12, gap: 18 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.5, color: c.onSurface, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", rowGap: 18, columnGap: 8 },
}));
