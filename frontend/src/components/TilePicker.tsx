// V11 suite n°2, planches E, F et G : la feuille pour Changer un raccourci ou en Ajouter un. Tous les raccourcis,
// V12 suite : ceux déjà là ne sont plus montrés (grisés, ils ne servaient à rien). Changer : un toucher, et il prend la même place et la même taille. Ajouter : on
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
  /** V12 (point 11, idée A « Galerie avec aperçu ») : la famille de chaque raccourci (Sur l'écran, Le moment, Infos),
   *  son état en deux mots (« 7:00 · éteint », « Une image »), et l'aperçu en place au-dessus pendant qu'on choisit */
  families?: Record<string, "ecran" | "moment" | "infos">;
  subs?: Record<string, string>;
  onPreview?: (key: string | null) => void;
  /** V13 (12.5.32) : les raccourcis dessinés comme sur l'accueil : chaque case montre le vrai raccourci en petit, et
   *  celui qu'on choisit s'affiche en grand, à la taille choisie, au-dessus du bouton */
  renderTile?: (key: string, size: number) => React.ReactNode;
  /** la taille d'une place (côté d'un petit raccourci) et l'écart entre deux places, en points */
  cell?: number;
  gap?: number;
  tileBg?: string;
}) {
  if (p.mode === "change" && p.families) return <Gallery {...p} families={p.families} />;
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
    if (p.renderTile && p.cell) {
      const k = MINI / p.cell;
      return (
        <Pressable key={x.key} testID={`${p.testID}-${x.key}`} disabled={here} onPress={() => pick(x.key)} style={[st.sq, here && { opacity: 0.35 }]}>
          <View style={[st.mini, { borderColor: on ? colors.brandPrimary : "transparent" }]}>
            <View pointerEvents="none" style={{ width: MINI, height: MINI, borderRadius: 12, overflow: "hidden", backgroundColor: p.tileBg }}>
              <View style={{ position: "absolute", left: (MINI - p.cell) / 2, top: (MINI - p.cell) / 2, width: p.cell, height: p.cell, transform: [{ scale: k }] }}>{p.renderTile(x.key, 0)}</View>
            </View>
          </View>
          <Text style={[st.sqText, { color: on ? colors.brandPrimary : colors.onSurface }]} numberOfLines={2}>
            {t(x.label)}
          </Text>
        </Pressable>
      );
    }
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
      <View style={[p.look === "rows" ? st.rows : st.grid, { backgroundColor: g.card }]}>{p.items.filter((x) => !p.present.includes(x.key)).map(cell)}</View>
      {p.mode === "add" && sel && p.renderTile && p.cell ? (
        <View style={[st.preview, { backgroundColor: g.card }]} testID={`${p.testID}-preview`}>
          {(() => {
            const c = p.cell!;
            const gp = p.gap ?? 10;
            const w = size === 0 ? c : 2 * c + gp;
            const h = size >= 2 ? 2 * c + gp : c;
            return (
              <View pointerEvents="none" style={{ width: w, height: h, borderRadius: 12, overflow: "hidden", backgroundColor: p.tileBg }}>
                {p.renderTile!(sel, size)}
              </View>
            );
          })()}
        </View>
      ) : null}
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

const MINI = 60;
const st = StyleSheet.create({
  mini: { padding: 2, borderRadius: 15, borderWidth: 2.5 },
  preview: { marginTop: 14, borderRadius: 18, paddingVertical: 18, alignItems: "center", justifyContent: "center" },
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
  pills: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  pillText: { fontFamily: fonts.medium, fontSize: 13 },
  gal: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, marginTop: 2 },
  galCell: { width: "50%", padding: 4 },
  galCard: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, borderWidth: 2, paddingVertical: 10, paddingHorizontal: 10, minHeight: 60 },
  galIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  galName: { fontFamily: fonts.semibold, fontSize: 15 },
  galSub: { fontFamily: fonts.regular, fontSize: 12.5 },
});

// V12 (point 11, idée A, maquette page 24) : « Remplacer Pause » — les filtres (Tout, Sur l'écran, Le moment, Infos), les
// vrais raccourcis en deux colonnes (sans ceux déjà là) ; celui qu'on touche se pose déjà à sa place
// au-dessus, entouré de bleu, puis « Remplacer ».
const FILTERS: { key: "all" | "ecran" | "moment" | "infos"; label: string }[] = [
  { key: "all", label: "Tout" },
  { key: "ecran", label: "Sur l’écran" },
  { key: "moment", label: "Le moment" },
  { key: "infos", label: "Infos" },
];
function Gallery(p: Parameters<typeof TilePicker>[0] & { families: Record<string, "ecran" | "moment" | "infos"> }) {
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const [sel, setSel] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  useEffect(() => {
    if (p.visible) {
      setSel(null);
      setFilter("all");
    }
  }, [p.visible]);
  const close = () => {
    p.onPreview?.(null);
    p.onClose();
  };
  const choose = (k: string) => {
    haptic("select");
    setSel(k);
    p.onPreview?.(k);
  };
  // V12 suite : ceux déjà sur l'écran ne sont pas proposés
  const shown = p.items.filter((x) => !p.present.includes(x.key) && (filter === "all" || p.families[x.key] === filter));
  return (
    <Sheet visible={p.visible} title={`${t("Remplacer")} ${p.changing ?? ""}`.trim()} grouped onClose={close} testID={p.testID}>
      <View style={st.pills}>
        {FILTERS.map((f) => {
          const on = f.key === filter;
          return (
            <Pressable key={f.key} testID={`${p.testID}-filter-${f.key}`} onPress={() => setFilter(f.key)} style={[st.pill, { backgroundColor: on ? colors.onSurface : g.card }]}>
              <Text style={[st.pillText, { color: on ? colors.surface : colors.onSurface }]}>{t(f.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={st.gal}>
        {shown.map((x) => {
          const here = p.present.includes(x.key);
          const on = sel === x.key;
          return (
            <View key={x.key} style={st.galCell}>
              <Pressable
                testID={`${p.testID}-${x.key}`}
                disabled={here}
                onPress={() => choose(x.key)}
                style={[st.galCard, { backgroundColor: g.card, borderColor: on ? colors.brandPrimary : "transparent" }, here && { opacity: 0.45 }]}
              >
                <View style={[st.galIcon, { backgroundColor: scheme === "dark" ? "#3A3A3C" : "#F2F2F7" }]}>
                  <Lucide name={x.icon as any} size={18} color={x.tint} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[st.galName, { color: colors.onSurface }]} numberOfLines={1}>{t(x.label)}</Text>
                  <Text style={[st.galSub, { color: colors.muted }]} numberOfLines={1}>{here ? t("déjà là") : t(p.subs?.[x.key] ?? "")}</Text>
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>
      <PressableScale testID={`${p.testID}-replace`} disabled={!sel} onPress={() => (sel ? (p.onPreview?.(null), p.onPick(sel, 0)) : undefined)} scaleTo={0.98} style={[st.btn, { backgroundColor: colors.brandPrimary, opacity: sel ? 1 : 0.4 }]}>
        <Text style={[st.btnText, { color: colors.onBrandPrimary }]}>{t("Remplacer")}</Text>
      </PressableScale>
    </Sheet>
  );
}
