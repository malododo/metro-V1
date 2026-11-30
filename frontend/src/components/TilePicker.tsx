// V11 suite n°2, planches E, F et G : la feuille pour Changer un raccourci ou en Ajouter un. Tous les raccourcis,
// ceux déjà là grisés (« déjà là »). Changer : un toucher, et il prend la même place et la même taille. Ajouter : on
// choisit le raccourci et sa taille (seulement les tailles qui tiennent), puis « Ajouter ».
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { haptic } from "@/src/a11y";
import { t } from "@/src/i18n";
import { fonts, useTheme } from "@/src/theme";

export type PickItem = { key: string; label: string; icon: string; tint: string };

export function TilePicker(p: {
  visible: boolean;
  mode: "change" | "add";
  /** le nom du raccourci qu'on change */
  changing?: string;
  items: PickItem[];
  present: string[];
  look: "squares" | "rows";
  /** les tailles qu'on peut choisir en ajoutant ; `ok` : elle tient */
  sizes?: (key: string | null) => { value: number; label: string; ok: boolean }[];
  onPick: (key: string, size: number) => void;
  onClose: () => void;
  testID: string;
}) {
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const [sel, setSel] = useState<string | null>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    if (p.visible) {
      setSel(null);
      setSize(0);
    }
  }, [p.visible]);
  const sizes = p.sizes?.(sel) ?? [];
  const okSizes = sizes.filter((x) => x.ok);
  useEffect(() => {
    if (okSizes.length && !okSizes.some((x) => x.value === size)) setSize(okSizes[0].value);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (k: string) => {
    haptic("select");
    if (p.mode === "change") p.onPick(k, 0);
    else setSel(k);
  };
  const title = p.mode === "change" ? `${t("Changer")} ${p.changing ?? ""}`.trim() : t("Ajouter un raccourci");
  const cell = (x: PickItem) => {
    const here = p.present.includes(x.key);
    const on = sel === x.key;
    if (p.look === "rows")
      return (
        <Pressable key={x.key} testID={`${p.testID}-${x.key}`} disabled={here} onPress={() => pick(x.key)} style={[st.row, here && { opacity: 0.35 }, on && { borderColor: colors.brandPrimary }]}>
          <View style={[st.rowIcon, { backgroundColor: scheme === "dark" ? "#3A3A3C" : "#F2F2F7" }]}>
            <Lucide name={x.icon as any} size={18} color={x.tint} />
          </View>
          <Text style={[st.rowText, { color: colors.onSurface }]} numberOfLines={1}>{t(x.label)}</Text>
        </Pressable>
      );
    return (
      <Pressable key={x.key} testID={`${p.testID}-${x.key}`} disabled={here} onPress={() => pick(x.key)} style={[st.sq, here && { opacity: 0.35 }]}>
        <View style={[st.sqTile, { backgroundColor: x.tint }, on && { borderWidth: 3, borderColor: colors.brandPrimary }]}>
          <Lucide name={x.icon as any} size={24} color="#FFFFFF" />
        </View>
        <Text style={[st.sqText, { color: colors.onSurface }]} numberOfLines={2}>
          {t(x.label)}
          {here ? <Text style={{ color: colors.muted }}>{`\n${t("déjà là")}`}</Text> : null}
        </Text>
      </Pressable>
    );
  };
  return (
    <Sheet visible={p.visible} title={title} onClose={p.onClose} testID={p.testID}>
      {p.mode === "change" ? <Text style={[st.sub, { color: colors.muted }]}>{t("À la même place, à la même taille")}</Text> : null}
      <View style={[p.look === "rows" ? st.rows : st.grid, { backgroundColor: g.card }]}>{p.items.map(cell)}</View>
      {p.mode === "add" && okSizes.length > 1 ? (
        <View style={{ marginTop: 14 }}>
          <Segmented
            testID={`${p.testID}-size`}
            options={okSizes.map((x) => ({ value: String(x.value), label: t(x.label) }))}
            value={String(size)}
            onChange={(v) => setSize(Number(v))}
          />
        </View>
      ) : null}
      {p.mode === "add" ? (
        <PressableScale testID={`${p.testID}-add`} disabled={!sel} onPress={() => sel && p.onPick(sel, size)} scaleTo={0.98} style={[st.btn, { backgroundColor: colors.brandPrimary, opacity: sel ? 1 : 0.4 }]}>
          <Text style={[st.btnText, { color: colors.onBrandPrimary }]}>{t("Ajouter")}</Text>
        </PressableScale>
      ) : null}
    </Sheet>
  );
}

const st = StyleSheet.create({
  sub: { fontFamily: fonts.regular, fontSize: 14, marginTop: -4, marginBottom: 12 },
  grid: { borderRadius: 18, paddingVertical: 16, paddingHorizontal: 6, flexDirection: "row", flexWrap: "wrap", rowGap: 16 },
  sq: { width: "25%", alignItems: "center", gap: 6 },
  sqTile: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  sqText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 15, textAlign: "center", paddingHorizontal: 2 },
  rows: { borderRadius: 18, padding: 6, flexDirection: "row", flexWrap: "wrap" },
  row: { width: "50%", flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 14, borderWidth: 2, borderColor: "transparent" },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, fontFamily: fonts.regular, fontSize: 15 },
  btn: { marginTop: 16, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  btnText: { fontFamily: fonts.bold, fontSize: 17 },
});
