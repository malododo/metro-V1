// Personnaliser la page Téléphone (8.0) : chaque bloc s'affiche ou non (interrupteur), et on change leur ordre en les
// faisant glisser par leur poignée, comme dans « Mes départs ».
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { View } from "react-native";

import { DragList } from "@/src/components/DragList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { PHONE_BLOCKS, usePhoneBlocks } from "@/src/phoneBlocks";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

export function PhoneCustomize({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [blocks, setBlocks] = usePhoneBlocks();
  return (
    <Sheet visible={visible} title={t("Page Téléphone")} onClose={onClose} testID="phone-customize-sheet">
      <Text style={s.lead}>{t("Choisissez ce que montre la page, et dans quel ordre. Glissez un bloc par sa poignée.")}</Text>
      <View style={[s.card, { backgroundColor: colors.surfaceSecondary }]}>
        <DragList
          testID="phone-blocks"
          items={blocks}
          keyOf={(b) => b.key}
          onOrder={(keys) => setBlocks(keys.map((k) => blocks.find((b) => b.key === k)!))}
          separator={() => <View style={[s.sep, { backgroundColor: colors.divider }]} />}
          render={(b, _i, handle, dragging) => {
            const meta = PHONE_BLOCKS.find((x) => x.key === b.key)!;
            return (
              <View style={[s.row, { backgroundColor: dragging ? colors.surfaceTertiary : colors.surfaceSecondary }]}>
                <View style={[s.icon, { backgroundColor: meta.tint, opacity: b.on ? 1 : 0.4 }]}>
                  <Lucide name={meta.icon as any} size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[s.label, !b.on && { color: colors.muted }]}>{t(meta.label)}</Text>
                  <Text style={s.sub} numberOfLines={1}>{t(meta.sub)}</Text>
                </View>
                <Toggle testID={`phone-block-${b.key}`} value={b.on} onChange={(on) => setBlocks(blocks.map((x) => (x.key === b.key ? { ...x, on } : x)))} />
                {handle}
              </View>
            );
          }}
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, marginBottom: 12 },
  card: { borderRadius: radii.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14, paddingRight: 6, minHeight: 60 },
  icon: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  sep: { height: 1, marginLeft: 56 },
}));
