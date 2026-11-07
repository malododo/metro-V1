// Aperçu de l'écran Transport / « Sur mesure » : le dessin de l'objet (EinkCanvas, 800 × 480 px) mis à l'échelle.
// numbered : affiche le numéro de chaque case (éditeur « Sur mesure ») ; selected : la case en cours de réglage.
import React from "react";
import { Text, View } from "react-native";

import { DashboardView, ResolvedWidget } from "@/src/api";
import { BoardStyle, SCREEN_H, SCREEN_W, TransportScreen } from "@/src/components/EinkCanvas";
import { fonts, useTheme } from "@/src/theme";

// Sur le trait / dans la pastille : le message du téléphone, sinon la musique en cours, sinon la bande du jour
export function bandText(view?: DashboardView | null): string | null {
  if (view?.message?.text && (view.message.minutes_left ?? 1) > 0) return view.message.text;
  if (view?.music?.text && view.music.until * 1000 > Date.now()) return `♪ ${view.music.text}`;
  return view?.day_band ?? null;
}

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
  board,
}: {
  board?: BoardStyle;
  view?: DashboardView;
  width: number;
  height: number;
  numbered?: boolean;
  selected?: string | null;
}) {
  const { colors } = useTheme();
  const items: ResolvedWidget[] = slotOrder((view?.widgets ?? []).filter((w) => !w.hidden));
  const k = width / SCREEN_W;
  const order = new Map(items.map((w, i) => [w.id, i + 1]));
  // sur le trait : le message du téléphone, sinon la bande du jour (anniversaire, prochain rendez-vous)
  const message = bandText(view);
  return (
    <View style={{ width, height, overflow: "hidden" }} testID="eink-grid">
      <View
        style={{
          position: "absolute",
          width: SCREEN_W,
          height: SCREEN_H,
          left: (width - SCREEN_W) / 2,
          top: (height - SCREEN_H) / 2,
          transform: [{ scale: k }],
        }}
      >
        <TransportScreen
          widgets={items}
          banner={numbered ? null : view?.alert_banner}
          message={numbered ? null : message}
          board={board}
          overlay={
            numbered
              ? (r) => {
                  const on = selected === r.id;
                  return (
                    <View
                      pointerEvents="none"
                      testID={`eink-widget-${r.id}`}
                      style={{
                        position: "absolute",
                        left: r.left - 12,
                        top: r.top - 9,
                        width: r.width + 24,
                        height: r.height + 18,
                        borderWidth: 3.5,
                        borderStyle: "dashed",
                        borderRadius: 14,
                        borderColor: on ? colors.brandPrimary : colors.border,
                        backgroundColor: selected && !on ? "rgba(255,255,255,0.6)" : "transparent",
                      }}
                    >
                      <View
                        style={{
                          position: "absolute",
                          top: -19,
                          left: -19,
                          width: 38,
                          height: 38,
                          borderRadius: 19,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: on ? colors.brandPrimary : colors.muted,
                        }}
                      >
                        <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: "#FFFFFF" }}>{order.get(r.id)}</Text>
                      </View>
                    </View>
                  );
                }
              : undefined
          }
        />
      </View>
    </View>
  );
}
