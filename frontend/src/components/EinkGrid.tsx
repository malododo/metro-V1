// Aperçu de l'écran Transport / « Sur mesure » : le dessin de l'objet (EinkCanvas, 800 × 480 px) mis à l'échelle.
// numbered : affiche le numéro de chaque case (éditeur « Sur mesure ») ; selected : la case en cours de réglage.
import * as Haptics from "expo-haptics";
import React, { useRef, useState } from "react";
import { PanResponder, Text, View } from "react-native";

import { DashboardView, ResolvedWidget } from "@/src/api";
import { BoardStyle, cellW, SCREEN_H, SCREEN_W, TransportScreen } from "@/src/components/EinkCanvas";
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

// Éditeur « Sur mesure » : déplacer une case en la faisant glisser, l'agrandir avec sa poignée (comme les widgets
// d'un téléphone). Les gestes sont en pixels du téléphone ; on les ramène à la grille 4 × 4 de l'écran.
export type GridEdit = {
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onResize: (id: string, w: number, h: number) => void;
  scale: number; // pixels du téléphone par pixel de l'écran (800 × 480)
};
const COL_STEP = cellW(2) - cellW(1);
const ROW_STEP = (SCREEN_H - 60) / 4;
function DragTile({ r, wd, on, edit, colors, num }: { r: { left: number; top: number; width: number; height: number }; wd: ResolvedWidget; on: boolean; edit: GridEdit; colors: any; num?: number }) {
  const [off, setOff] = useState({ dx: 0, dy: 0, dw: 0, dh: 0 });
  const cur = useRef(edit);
  cur.current = edit;
  const make = (resize: boolean) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        cur.current.onSelect(wd.id);
        Haptics.selectionAsync().catch(() => undefined);
      },
      onPanResponderMove: (_e, g) => {
        const k = cur.current.scale || 1;
        setOff(resize ? { dx: 0, dy: 0, dw: g.dx / k, dh: g.dy / k } : { dx: g.dx / k, dy: g.dy / k, dw: 0, dh: 0 });
      },
      onPanResponderRelease: (_e, g) => {
        const k = cur.current.scale || 1;
        const cx = Math.round(g.dx / k / COL_STEP);
        const cy = Math.round(g.dy / k / ROW_STEP);
        setOff({ dx: 0, dy: 0, dw: 0, dh: 0 });
        if (!cx && !cy) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        if (resize) cur.current.onResize(wd.id, Math.max(1, Math.min(4, wd.w + cx)), Math.max(1, Math.min(4, wd.h + cy)));
        else cur.current.onMove(wd.id, wd.x + cx, wd.y + cy);
      },
      onPanResponderTerminate: () => setOff({ dx: 0, dy: 0, dw: 0, dh: 0 }),
    });
  const body = useRef(make(false)).current;
  const handle = useRef(make(true)).current;
  const lifted = off.dx || off.dy || off.dw || off.dh;
  return (
    <View
      {...body.panHandlers}
      testID={`eink-widget-${wd.id}`}
      style={{
        position: "absolute",
        left: r.left - 12 + off.dx,
        top: r.top - 9 + off.dy,
        width: Math.max(60, r.width + 24 + off.dw),
        height: Math.max(50, r.height + 18 + off.dh),
        borderWidth: 3.5,
        borderStyle: on ? "solid" : "dashed",
        borderRadius: 14,
        borderColor: on ? colors.brandPrimary : colors.border,
        backgroundColor: lifted ? "rgba(10,132,255,0.10)" : "transparent",
        shadowColor: "#000",
        shadowOpacity: lifted ? 0.25 : 0,
        shadowRadius: 16,
        elevation: lifted ? 8 : 0,
      }}
    >
      <View style={{ position: "absolute", top: -19, left: -19, width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.brandPrimary : colors.muted }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: "#FFFFFF" }}>{num}</Text>
      </View>
      {on ? (
        <View
          {...handle.panHandlers}
          testID={`eink-resize-${wd.id}`}
          hitSlop={{ top: 20, left: 20, right: 20, bottom: 20 }}
          style={{ position: "absolute", right: -22, bottom: -22, width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brandPrimary, borderWidth: 5, borderColor: "#FFFFFF" }}
        />
      ) : null}
    </View>
  );
}

export function EinkGrid({
  view,
  width,
  height,
  numbered,
  selected,
  board,
  edit,
}: {
  edit?: GridEdit;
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
          londonLight={!!view?.london_light}
          gare={view?.gare}
          overlay={
            numbered && edit
              ? (r) => {
                  const wd = items.find((x) => x.id === r.id);
                  return wd ? <DragTile r={r} wd={wd} on={selected === r.id} edit={{ ...edit, scale: edit.scale * k }} colors={colors} num={order.get(r.id)} /> : null;
                }
              : numbered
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
