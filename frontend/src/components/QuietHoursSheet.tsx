import Lucide from "@react-native-vector-icons/lucide";
import { useState, useEffect } from "react";
import { Pressable, View, StyleSheet } from "react-native";
import { SHEET_APRON, SheetDim, useSheetDrag, SheetBody, SheetModal } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PressableScale, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

function shift(t: string, delta: number) {
  const [h, m] = t.split(":").map(Number);
  const total = (((h * 60 + m + delta) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function QuietHoursSheet({
  visible,
  start,
  end,
  onClose,
  onSave,
  title = "Heures calmes",
  description = "L’écran s’éteint pendant cette plage pour économiser la batterie.",
}: {
  visible: boolean;
  start: string;
  end: string;
  onClose: () => void;
  onSave: (start: string, end: string) => void;
  title?: string;
  description?: string;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const drag = useSheetDrag(onClose, visible);
  const [a, setA] = useState(start);
  const [b, setB] = useState(end);
  useEffect(() => {
    if (visible) {
      setA(start);
      setB(end);
    }
  }, [visible, start, end]);

  return (
    <SheetModal drag={drag} onRequestClose={onClose}>
      <SheetDim fade={drag.fade} />
      {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
          comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="quiet-hours-backdrop" />
      <View style={s.backdrop} pointerEvents="box-none">
        <SheetBody drag={drag}>
        <View style={[s.sheet, { marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 24 }]} testID="quiet-hours-sheet">
          <View style={s.grabber} />
          <Text style={s.title}>{title}</Text>
          <Text style={s.desc}>{description}</Text>
          <View style={s.card}>
            <TimeRow label="Début" value={a} onChange={setA} testID="quiet-start" />
            <View style={s.divider} />
            <TimeRow label="Fin" value={b} onChange={setB} testID="quiet-end" />
          </View>
          <PrimaryButton testID="quiet-hours-save-button" label="Enregistrer" onPress={() => onSave(a, b)} />
        </View>
        </SheetBody>
      </View>
    </SheetModal>
  );
}

function TimeRow({ label, value, onChange, testID }: { label: string; value: string; onChange: (v: string) => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <View style={s.stepper}>
        <PressableScale testID={`${testID}-minus`} style={s.stepBtn} onPress={() => onChange(shift(value, -30))}>
          <Lucide name="minus" size={18} color={colors.onSurface} />
        </PressableScale>
        <Text style={s.value} testID={`${testID}-value`}>
          {value}
        </Text>
        <PressableScale testID={`${testID}-plus`} style={s.stepBtn} onPress={() => onChange(shift(value, 30))}>
          <Lucide name="plus" size={18} color={colors.onSurface} />
        </PressableScale>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, paddingHorizontal: 24, paddingTop: 12, gap: 16 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: radii.round, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.6, color: c.onSurface },
  desc: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted },
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary },
  divider: { height: 1, backgroundColor: c.divider, marginLeft: 16 },
  row: { height: 64, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  rowLabel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  stepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepBtn: { width: 44, height: 44, borderRadius: radii.tile, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  value: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, minWidth: 52, textAlign: "center" },
}));
