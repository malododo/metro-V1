// Aperçu de l'écran Transport / « Sur mesure » : le dessin de l'objet (EinkCanvas, 800 × 480 px) mis à l'échelle.
// numbered : affiche le numéro de chaque case (éditeur « Sur mesure ») ; selected : la case en cours de réglage.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useRef, useState } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";

import { DashboardView, ResolvedWidget, WIDGET_META } from "@/src/api";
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
  onRemove?: (id: string) => void;
  onTap?: (id: string) => void; // un toucher (sans glisser) : ouvrir les réglages de la case
  onAdd?: (x: number, y: number) => void; // un toucher sur une place libre : y poser une case
  scale: number; // pixels du téléphone par pixel de l'écran (800 × 480)
};
const COL_STEP = cellW(2) - cellW(1);
const ROW_STEP = (SCREEN_H - 60) / 4;
// Une case en mode « modifier » (comme l'écran d'accueil d'un iPhone ou d'HyperOS) : on la fait glisser (elle se cale
// sur la grille, sa future place est dessinée en pointillés, posée sur une autre elles échangent leur place), la grosse
// poignée l'agrandit, un toucher ouvre ses réglages (taille, contenu, la retirer).
function DragTile({ r, wd, on, edit, colors }: { r: { left: number; top: number; width: number; height: number }; wd: ResolvedWidget; on: boolean; edit: GridEdit; colors: any }) {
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
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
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
        // simple toucher : les réglages de la case s'ouvrent tout de suite
        if (!resize && Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) return cur.current.onTap?.(wd.id);
        if (!cx && !cy) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        if (resize) cur.current.onResize(wd.id, Math.max(1, Math.min(4, wd.w + cx)), Math.max(1, Math.min(4, wd.h + cy)));
        else cur.current.onMove(wd.id, wd.x + cx, wd.y + cy);
      },
      onPanResponderTerminate: () => setOff({ dx: 0, dy: 0, dw: 0, dh: 0 }),
    });
  const body = useRef(make(false)).current;
  const handle = useRef(make(true)).current;
  const lifted = !!(off.dx || off.dy || off.dw || off.dh);
  // place visée (cases entières), dessinée sous la case qu'on déplace
  const sx = Math.round(off.dx / COL_STEP), sy = Math.round(off.dy / ROW_STEP);
  const sw = Math.max(1, Math.min(4, wd.w + Math.round(off.dw / COL_STEP))), sh = Math.max(1, Math.min(4, wd.h + Math.round(off.dh / ROW_STEP)));
  return (
    <>
      {lifted ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: r.left - 12 + sx * COL_STEP,
            top: r.top - 9 + sy * ROW_STEP,
            width: r.width + 24 + (sw - wd.w) * COL_STEP,
            height: r.height + 18 + (sh - wd.h) * ROW_STEP,
            borderRadius: 14,
            borderWidth: 3,
            borderStyle: "dashed",
            borderColor: colors.brandPrimary,
            backgroundColor: "rgba(10,132,255,0.08)",
          }}
        />
      ) : null}
      <Animated.View
        {...body.panHandlers}
        testID={`eink-widget-${wd.id}`}
        style={{
          position: "absolute",
          left: r.left - 12 + off.dx,
          top: r.top - 9 + off.dy,
          width: Math.max(60, r.width + 24 + off.dw),
          height: Math.max(50, r.height + 18 + off.dh),
          borderWidth: on ? 4 : 3,
          borderRadius: 14,
          borderColor: on ? colors.brandPrimary : "rgba(120,120,128,0.55)",
          backgroundColor: lifted ? "rgba(255,255,255,0.75)" : "transparent",
          shadowColor: "#000",
          shadowOpacity: lifted ? 0.3 : 0,
          shadowRadius: 18,
          elevation: lifted ? 10 : 0,
          transform: [{ scale: lifted ? 1.03 : 1 }],
        }}
      >
        {(wd as any).pending ? (
          <View pointerEvents="none" style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10 }}>
            <Lucide name={WIDGET_META[wd.type]?.icon ?? "square"} size={Math.min(64, r.height * 0.5)} color={colors.brandPrimary} />
            {r.height > 120 ? <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 26, color: colors.brandPrimary }}>{WIDGET_META[wd.type]?.label}</Text> : null}
          </View>
        ) : null}
        <View
          {...handle.panHandlers}
          testID={`eink-resize-${wd.id}`}
          hitSlop={{ top: 40, left: 40, right: 40, bottom: 40 }}
          style={{ position: "absolute", right: -30, bottom: -30, width: 60, height: 60, borderRadius: 30, backgroundColor: on ? colors.brandPrimary : "#8E8E93", borderWidth: 6, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}
        >
          <View style={{ width: 18, height: 18, borderRightWidth: 5, borderBottomWidth: 5, borderColor: "#FFFFFF" }} />
        </View>
        {lifted && (off.dw || off.dh) ? (
          <View style={{ position: "absolute", alignSelf: "center", top: "40%", paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: colors.brandPrimary }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: "#FFFFFF" }}>
              {sw} × {sh}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </>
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
  // en bas, comme sur l'objet : la perturbation (bandeau noir) et le message ou le mot du jour (sur un trait), ensemble
  const banner = view?.alert_banner;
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
          banner={numbered ? null : banner}
          message={numbered ? null : message}
          board={board}
          londonLight={!!view?.london_light}
          gare={view?.gare}
          uniform={!!numbered}
          empty={
            edit?.onAdd
              ? (cell) => (
                  <Pressable
                    key={`add-${cell.x}-${cell.y}`}
                    testID={`eink-add-${cell.x}-${cell.y}`}
                    onPress={() => edit.onAdd?.(cell.x, cell.y)}
                    style={{
                      position: "absolute",
                      left: cell.left - 6,
                      top: cell.top - 4,
                      width: cell.width + 12,
                      height: cell.height + 8,
                      borderRadius: 14,
                      borderWidth: 3,
                      borderStyle: "dashed",
                      borderColor: "rgba(120,120,128,0.35)",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Lucide name="plus" size={Math.min(44, cell.height * 0.45)} color="rgba(120,120,128,0.7)" />
                  </Pressable>
                )
              : undefined
          }
          overlay={
            numbered && edit
              ? (r) => {
                  const wd = items.find((x) => x.id === r.id);
                  return wd ? <DragTile r={r} wd={wd} on={selected === r.id} edit={{ ...edit, scale: edit.scale * k }} colors={colors} /> : null;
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
