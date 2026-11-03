// Aperçu de la disposition en widgets (grille 2 × 4, mêmes proportions que l'objet).
// numbered : affiche le numéro de chaque case (page « Disposition ») ; selected : la case en cours de réglage.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import { DashboardView, formatOf, GRID_COLS, ResolvedWidget, rowFractions } from "@/src/api";
import { EinkWidget } from "@/src/components/EinkWidget";
import { fonts, makeStyles, useTheme } from "@/src/theme";

// Ordre de lecture des cases : de haut en bas, puis de gauche à droite
export function slotOrder<T extends { x: number; y: number }>(ws: T[]): T[] {
  return [...ws].sort((a, b) => a.y - b.y || a.x - b.x);
}

export function EinkGrid({
  view,
  width,
  height,
  numbered,
  selected,
}: {
  view?: DashboardView;
  width: number;
  height: number;
  numbered?: boolean;
  selected?: string | null;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const items: ResolvedWidget[] = slotOrder((view?.widgets ?? []).filter((w) => !w.hidden));
  const banner = view?.alert_banner ?? null;
  const PX = 16;
  const PY = 12;
  const GAP = 12;
  const BANNER_H = banner ? 20 : 0;
  const gw = width - 2 * PX;
  const gh = height - 2 * PY - BANNER_H;
  const colW = (gw - GAP) / GRID_COLS;
  const rows = rowFractions(items);
  const sum = (a: number, b: number) => rows.slice(a, b).reduce((x, y) => x + y, 0);
  const VG = 4; // un peu d'air entre deux cases superposées (comme sur l'objet)
  const rect = (x: number, y: number, w: number, h: number) => {
    const top = PY + sum(0, y) * gh + (y > 0 ? VG : 0);
    const bottom = PY + sum(0, y + h) * gh - (y + h < rows.length ? VG : 0);
    return { left: PX + x * (colW + GAP), top, width: w * colW + (w - 1) * GAP, height: bottom - top };
  };

  return (
    <View style={{ width, height }} testID="eink-grid">
      {items.map((w, i) => {
        const fmt = formatOf(w, rows);
        return (
          <View key={w.id} style={[s.box, rect(w.x, w.y, w.w, w.h)]} testID={`eink-widget-${w.id}`}>
            <View style={[s.inner, numbered && { opacity: selected && selected !== w.id ? 0.35 : 1 }]}>
              <EinkWidget w={w} fmt={fmt} alignRight={w.x === 1 && w.w === 1} compact={fmt === "large" && sum(w.y, w.y + w.h) < 0.7} />
            </View>
            {numbered ? (
              <View pointerEvents="none" style={[s.slot, { borderColor: selected === w.id ? colors.brandPrimary : colors.border }]}>
                <View style={[s.num, { backgroundColor: selected === w.id ? colors.brandPrimary : colors.muted }]}>
                  <Text style={s.numText}>{i + 1}</Text>
                </View>
              </View>
            ) : null}
          </View>
        );
      })}

      {banner ? (
        <View style={s.banner} testID="eink-alert-banner">
          <Lucide name="triangle-alert" size={10} color={colors.einkBg} />
          <Text style={s.bannerText} numberOfLines={1}>
            {banner.kind === "travaux" ? "Travaux" : "Perturbation"} · {banner.text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { position: "absolute" },
  inner: { flex: 1, overflow: "hidden" },
  slot: { position: "absolute", left: -5, right: -5, top: -4, bottom: -4, borderWidth: 1.5, borderRadius: 6, borderStyle: "dashed" },
  num: { position: "absolute", top: -8, left: -8, width: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  numText: { fontFamily: fonts.bold, fontSize: 10, color: "#FFFFFF" },
  banner: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 20,
    backgroundColor: c.einkInk,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  bannerText: { flex: 1, fontFamily: fonts.medium, fontSize: 10, color: c.einkBg },
}));
