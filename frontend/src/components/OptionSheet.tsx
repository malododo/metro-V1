import Lucide from "@react-native-vector-icons/lucide";
import { Animated, Modal, Pressable, ScrollView, View } from "react-native";
import { SHEET_APRON, SheetDim, useSheetDrag } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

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
    <Modal visible={drag.shown} transparent animationType="none" onRequestClose={onClose}>
      <SheetDim fade={drag.fade} />
      <Pressable style={s.backdrop} onPress={onClose} testID={`${testID}-backdrop`}>
        <Animated.View style={drag.style} onLayout={drag.onLayout} {...drag.panHandlers}>
        <Pressable style={[s.sheet, { marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + insets.bottom + 16 }]} testID={testID}>
          <View style={s.grabber} />
          <Text style={s.title}>{title}</Text>
          <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false} onScroll={drag.onScroll} scrollEventThrottle={drag.scrollEventThrottle}>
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
          </ScrollView>
        </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12, gap: 16 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 100, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.6, color: c.onSurface },
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  row: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  label: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
}));
