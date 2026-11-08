// Aperçu de l'écran Transport / « Sur mesure » : le dessin de l'objet (EinkCanvas, 800 × 480 px) mis à l'échelle.
// numbered : affiche le numéro de chaque case (éditeur « Sur mesure ») ; selected : la case en cours de réglage.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useContext, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, Text, View } from "react-native";

import { DashboardView, ResolvedWidget, WIDGET_META } from "@/src/api";
import { BoardStyle, COLS, EDIT_STEP, editorRect, SCREEN_H, SCREEN_W, SETTLE, TransportScreen } from "@/src/components/EinkCanvas";
import { ScrollLock } from "@/src/components/IosList";
import { Box, planLayout, sameRect } from "@/src/gridLayout";
import { t } from "@/src/i18n";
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
  onCommit: (boxes: Box[]) => void; // la nouvelle disposition (la case lâchée et celles qui se sont écartées)
  onMessage?: (msg: string) => void;
  onTap?: (id: string) => void; // un toucher (sans glisser) : ouvrir les réglages de la case
  onAdd?: (x: number, y: number) => void; // un toucher sur une place libre : y poser une case
  scale: number; // pixels du téléphone par pixel de l'écran (800 × 480)
};

type Drag = { id: string; kind: "move" | "resize"; target: Box; plan: Box[] | null; ok: boolean };
type Ctl = { begin: (id: string, kind: "move" | "resize") => void; update: (dx: number, dy: number) => void; end: (dx: number, dy: number, tap: boolean) => void; cancel: () => void };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// Le cadre d'une case en mode « modifier » (comme l'écran d'accueil d'un iPhone ou d'HyperOS) : on la fait glisser
// (son dessin suit le doigt, les autres s'écartent, sa future place est dessinée en pointillés), la grosse poignée
// l'agrandit, un toucher ouvre ses réglages. Les gestes passent par le contrôleur de la grille, qui lit toujours la
// disposition à jour (pas de valeurs figées au premier rendu).
function DragTile({ r, wd, on, held, ctl, grow, colors }: { r: { left: number; top: number; width: number; height: number }; wd: ResolvedWidget; on: boolean; held: "move" | "resize" | null; ctl: Ctl; grow: Animated.ValueXY; colors: any }) {
  const id = useRef(wd.id);
  id.current = wd.id;
  const make = (resize: boolean) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => ctl.begin(id.current, resize ? "resize" : "move"),
      onPanResponderMove: (_e, g) => ctl.update(g.dx, g.dy),
      onPanResponderRelease: (_e, g) => ctl.end(g.dx, g.dy, !resize && Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8),
      onPanResponderTerminate: () => ctl.cancel(),
    });
  const body = useRef(make(false)).current;
  const handle = useRef(make(true)).current;
  const W = r.width + 24, H = r.height + 18;
  // en agrandissant : le cadre suit le doigt (au moins une petite case)
  const w = held === "resize" ? grow.x.interpolate({ inputRange: [80 - W, 80 - W + 1], outputRange: [80, 81], extrapolateLeft: "clamp" }) : W;
  const h = held === "resize" ? grow.y.interpolate({ inputRange: [60 - H, 60 - H + 1], outputRange: [60, 61], extrapolateLeft: "clamp" }) : H;
  return (
    <Animated.View
      {...body.panHandlers}
      testID={`eink-widget-${wd.id}`}
      style={{
        position: "absolute",
        left: r.left - 12,
        top: r.top - 9,
        width: w,
        height: h,
        borderWidth: on || held ? 4 : 3,
        borderRadius: 14,
        borderColor: on || held ? colors.brandPrimary : "rgba(120,120,128,0.55)",
        shadowColor: "#000",
        shadowOpacity: held === "move" ? 0.28 : 0,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 8 },
        transform: [{ scale: held === "move" ? 1.04 : 1 }],
      }}
    >
      {(wd as any).pending ? (
        <View pointerEvents="none" style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 10 }}>
          <Lucide name={WIDGET_META[wd.type]?.icon ?? "square"} size={Math.min(64, r.height * 0.5)} color={colors.brandPrimary} />
          {r.height > 120 ? <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 26, color: colors.brandPrimary }}>{t(WIDGET_META[wd.type]?.label)}</Text> : null}
        </View>
      ) : null}
      <View
        {...handle.panHandlers}
        testID={`eink-resize-${wd.id}`}
        hitSlop={{ top: 40, left: 40, right: 40, bottom: 40 }}
        style={{ position: "absolute", right: -30, bottom: -30, width: 60, height: 60, borderRadius: 30, backgroundColor: on || held ? colors.brandPrimary : "#8E8E93", borderWidth: 6, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}
      >
        <View style={{ width: 18, height: 18, borderRightWidth: 5, borderBottomWidth: 5, borderColor: "#FFFFFF" }} />
      </View>
    </Animated.View>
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
  const lockScroll = useContext(ScrollLock);
  const items: ResolvedWidget[] = slotOrder((view?.widgets ?? []).filter((w) => !w.hidden));
  const k = width / SCREEN_W;
  const order = new Map(items.map((w, i) => [w.id, i + 1]));
  // en bas, comme sur l'objet : la perturbation (bandeau noir) et le message ou le mot du jour (sur un trait), ensemble
  const banner = view?.alert_banner;
  const message = bandText(view);

  // ---- gestes de l'éditeur : une case tenue, sa place visée, où vont les autres
  const [drag, setDrag] = useState<Drag | null>(() => (globalThis as any).__DRAGOV ?? null);
  const pan = useRef(new Animated.ValueXY((globalThis as any).__PANOV ?? { x: 0, y: 0 })).current; // déplacement du doigt, en px de l'écran
  const grow = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current; // agrandissement en cours
  const live = useRef({ edit, items, scale: 1, lockScroll });
  live.current = { edit, items, scale: (edit?.scale ?? 1) * k, lockScroll };
  const st = useRef({ origin: null as Box | null, kind: "move" as "move" | "resize", key: "", target: null as Box | null, plan: null as Box[] | null, sx: 0, sy: 0 }).current;
  const ctl = useMemo<Ctl>(() => {
    const boxes = (): Box[] => live.current.items.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
    const aim = (dx: number, dy: number) => {
      const o = st.origin!;
      const sx = dx / live.current.scale, sy = dy / live.current.scale;
      st.sx = sx;
      st.sy = sy;
      if (st.kind === "move") {
        pan.setValue({ x: sx, y: sy });
        return { id: o.id, x: clamp(o.x + Math.round(sx / EDIT_STEP.col), 0, COLS - o.w), y: clamp(o.y + Math.round(sy / EDIT_STEP.row), 0, 4 - o.h), w: o.w, h: o.h };
      }
      grow.setValue({ x: sx, y: sy });
      return { id: o.id, x: o.x, y: o.y, w: clamp(o.w + Math.round(sx / EDIT_STEP.col), 1, COLS - o.x), h: clamp(o.h + Math.round(sy / EDIT_STEP.row), 1, 4 - o.y) };
    };
    const reset = () => {
      st.origin = null;
      setDrag(null);
    };
    const back = () => {
      const kind = st.kind;
      setDrag((d) => (d ? { ...d, target: st.origin ?? d.target, plan: null, ok: true } : d));
      const v = kind === "move" ? pan : grow;
      Animated.spring(v, { toValue: { x: 0, y: 0 }, useNativeDriver: kind === "move", speed: 20, bounciness: 6 }).start(() => reset());
    };
    const update = (dx: number, dy: number) => {
      if (!st.origin) return;
      const tg = aim(dx, dy);
      const key = JSON.stringify(tg);
      if (key === st.key) return;
      st.key = key;
      st.target = tg;
      st.plan = sameRect(tg, st.origin) ? null : planLayout(boxes(), tg.id, tg);
      const ok = sameRect(tg, st.origin) || !!st.plan;
      setDrag({ id: tg.id, kind: st.kind, target: tg, plan: st.plan, ok });
      Haptics.selectionAsync().catch(() => undefined);
    };
    return {
      update,
      begin(id, kind) {
        const o = boxes().find((b) => b.id === id);
        if (!o) return;
        st.origin = o;
        st.kind = kind;
        st.key = JSON.stringify(o);
        st.target = o;
        st.plan = null;
        pan.setValue({ x: 0, y: 0 });
        grow.setValue({ x: 0, y: 0 });
        live.current.lockScroll(true);
        live.current.edit?.onSelect(id);
        setDrag({ id, kind, target: o, plan: null, ok: true });
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      },
      end(dx, dy, tap) {
        live.current.lockScroll(false);
        const o = st.origin;
        if (!o) return;
        if (tap) {
          reset();
          live.current.edit?.onTap?.(o.id);
          return;
        }
        update(dx, dy);
        const tg = st.target!;
        if (sameRect(tg, o)) return back();
        if (!st.plan) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
          live.current.edit?.onMessage?.(st.kind === "move" ? "Pas de place ici, même en écartant les autres cases" : "Trop grand : il ne resterait pas de place pour les autres cases");
          return back();
        }
        // la case lâchée part de là où est le doigt et glisse jusqu'à sa place
        if (st.kind === "move") {
          const ro = editorRect(o), rt = editorRect(tg);
          SETTLE.set(o.id, { x: ro.left + st.sx - rt.left, y: ro.top + st.sy - rt.top });
        }
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        live.current.edit?.onCommit(st.plan);
        grow.setValue({ x: 0, y: 0 });
        reset();
      },
      cancel() {
        live.current.lockScroll(false);
        if (st.origin) back();
      },
    };
  }, [pan, grow, st]);

  // pendant un geste : les autres cases à leur future place ; la case tenue reste à la sienne (elle suit le doigt)
  // (en agrandissant, la case tenue prend déjà sa future taille : son contenu s'adapte sous le doigt)
  const shown = drag?.plan ? items.map((w) => (w.id === drag.id && drag.kind === "move" ? w : { ...w, ...(drag.plan!.find((b) => b.id === w.id) ?? {}) })) : items;
  const heldFrom = drag?.kind === "resize" ? items.find((w) => w.id === drag.id) : undefined;
  const ghost = drag && edit && !sameRect(drag.target, items.find((w) => w.id === drag.id) ?? drag.target) ? { ...editorRect(drag.target), ok: drag.ok } : null;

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
        {ghost ? (
          <View
            pointerEvents="none"
            testID="eink-ghost"
            style={{
              position: "absolute",
              left: ghost.left - 12,
              top: ghost.top - 9,
              width: ghost.width + 24,
              height: ghost.height + 18,
              borderRadius: 14,
              borderWidth: 3,
              borderStyle: "dashed",
              borderColor: ghost.ok ? colors.brandPrimary : colors.error,
              backgroundColor: ghost.ok ? "rgba(10,132,255,0.10)" : "rgba(255,59,48,0.10)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {drag?.kind === "resize" ? (
              <View style={{ paddingHorizontal: 14, paddingVertical: 4, borderRadius: 14, backgroundColor: ghost.ok ? colors.brandPrimary : colors.error }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 26, color: "#FFFFFF" }}>
                  {drag.target.w} × {drag.target.h}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <TransportScreen
          widgets={shown}
          banner={numbered ? null : banner}
          message={numbered ? null : message}
          board={board}
          londonLight={!!view?.london_light}
          gare={view?.gare}
          uniform={!!numbered}
          cards={view?.cards}
          lift={drag && drag.kind === "move" ? { id: drag.id, pan } : null}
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
                  const wd = shown.find((x) => x.id === r.id);
                  // le cadre de la case qu'on agrandit part de sa taille d'avant et suit le doigt
                  if (heldFrom && heldFrom.id === r.id) r = { id: r.id, ...editorRect(heldFrom) };
                  return wd ? <DragTile r={r} wd={wd} on={selected === r.id} held={drag?.id === r.id ? drag.kind : null} ctl={ctl} grow={grow} colors={colors} /> : null;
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
