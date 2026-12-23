// Aperçu de l'écran Transport / « Sur mesure » : le dessin de l'objet (EinkCanvas, 800 × 480 px) mis à l'échelle.
// numbered : affiche le numéro de chaque case (éditeur « Sur mesure ») ; selected : la case en cours de réglage.
import { DUR, SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import React, { useContext, useMemo, useRef, useState } from "react";
import { Animated, LayoutAnimation, PanResponder, Platform, Pressable, Text, View } from "react-native";

import { api, DashboardView, ResolvedWidget, useDevice, WIDGET_META } from "@/src/api";
import { BarItem, BoardStyle, COLS, EDIT_STEP, editorRect, SCREEN_H, SCREEN_W, SETTLE, TransportScreen } from "@/src/components/EinkCanvas";
import { ScrollLock } from "@/src/components/IosList";
import { Box, planLayout, sameRect } from "@/src/gridLayout";
import { t } from "@/src/i18n";
import { fonts, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";

// Sur le trait / dans la pastille : le message du téléphone, sinon la musique en cours, sinon la bande du jour
export function bandText(view?: DashboardView | null): string | null {
  if (view?.message?.text && (view.message.minutes_left ?? 1) > 0) return view.message.text;
  if (view?.music?.text && view.music.until * 1000 > Date.now()) return `♪ ${view.music.text}`;
  return view?.day_band ?? null;
}
const phoneMessage = (view?: DashboardView | null) => !!(view?.message?.text && (view.message.minutes_left ?? 1) > 0);
// V14 (OBJ-02, maquette A validée le 22/12) : une seule place en bas de l'écran. Le message qu'on vient d'envoyer depuis le
// téléphone passe devant pendant sa durée ; sinon l'info la plus urgente (choisie par le serveur) ; sinon la musique ou le
// mot du jour, sur le trait. Même règle que l'objet (infoBarItem, ruleTextFor). `trip` : l'écran « En route » n'a pas de
// message, la perturbation y reste.
export function infoBarNow(view?: DashboardView | null, now = Date.now(), trip = false): BarItem | null {
  if (!trip && phoneMessage(view)) return null;
  const ib = view?.info_bar;
  if (!ib) return view?.alert_banner ?? null;
  const n = ib.items?.length ?? 0;
  if (!n) return null;
  return { ...ib.items[n <= 1 ? 0 : Math.floor(now / 1000 / Math.max(60, ib.period || 300)) % n] };
}
export function ruleText(view?: DashboardView | null): string | null {
  if (!phoneMessage(view) && infoBarNow(view)) return null;
  const music = !phoneMessage(view) && !!(view?.music?.text && view.music.until * 1000 > Date.now());
  if (view?.info_bar && !phoneMessage(view) && !music) return view.info_bar.band ?? null;
  return bandText(view);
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
type Hit = { kind: "move" | "resize"; id: string } | { kind: "add"; x: number; y: number };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const HANDLE_R = 65; // rayon de la poignée (px de l'écran) : large, pour les doigts

// Le cadre d'une case en mode « modifier » (comme l'écran d'accueil d'un iPhone ou d'HyperOS) : on la fait glisser
// (son dessin suit le doigt, les autres s'écartent, sa future place est dessinée en pointillés), la grosse poignée
// l'agrandit, un toucher ouvre ses réglages. Purement visuel : les touchers passent par la surface de la grille
// (chaque case était un calque plein écran, et le calque d'une case voisine volait le toucher de la poignée —
// l'agrandissement ne marchait plus ; Android ignore en plus les touchers hors du cadre parent).
function DragTile({ r, wd, on, dim, held, grow, colors }: { r: { left: number; top: number; width: number; height: number }; wd: ResolvedWidget; on: boolean; dim?: boolean; held: "move" | "resize" | null; grow: Animated.ValueXY; colors: any }) {
  const W = r.width + 24, H = r.height + 18;
  // en agrandissant : le cadre suit le doigt (au moins une petite case)
  const w = held === "resize" ? grow.x.interpolate({ inputRange: [80 - W, 80 - W + 1], outputRange: [80, 81], extrapolateLeft: "clamp" }) : W;
  const h = held === "resize" ? grow.y.interpolate({ inputRange: [60 - H, 60 - H + 1], outputRange: [60, 61], extrapolateLeft: "clamp" }) : H;
  return (
    <Animated.View
      pointerEvents="none"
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
        // V13 (point 14) : une case réglée : les autres passent en retrait
        backgroundColor: dim && !held ? "rgba(255,255,255,0.6)" : "transparent",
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
        testID={`eink-resize-${wd.id}`}
        style={{ position: "absolute", right: -30, bottom: -30, width: 60, height: 60, borderRadius: 30, backgroundColor: on || held ? colors.brandPrimary : "#8E8E93", borderWidth: 6, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}
      >
        <View style={{ width: 18, height: 18, borderRightWidth: 5, borderBottomWidth: 5, borderColor: "#FFFFFF" }} />
      </View>
    </Animated.View>
  );
}

type GareBoard = NonNullable<DashboardView["gare"]>;
/** V11 suite, point 4 : une gare (ou un onglet Départs / Arrivées) qu'on vient de choisir s'affiche tout de suite dans
 * l'aperçu — son nom à l'instant, ses trains dès qu'ils arrivent — sans attendre que le serveur refasse tout l'écran. */
function useLiveGare(vg: DashboardView["gare"] | undefined, dev: ReturnType<typeof useDevice>["data"]): DashboardView["gare"] | undefined {
  const want = dev?.transport_style === "gare" ? dev?.gare : null;
  const board = want?.board ?? "departs";
  const stale = !!want && (!vg || vg.id !== want.id || (vg.board ?? "departs") !== board);
  const q = useQuery({
    queryKey: ["gare-board", want?.id, board],
    queryFn: () => api<{ rows: GareBoard["rows"]; demo: boolean }>(`/gares/board?id=${encodeURIComponent(want!.id)}&board=${board}`),
    enabled: stale,
    staleTime: 60000,
  });
  if (!stale) return vg;
  return { id: want!.id, name: want!.name, rows: q.data?.rows ?? [], demo: q.data?.demo, board };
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
  const dev = useDevice().data;
  const liveGare = useLiveGare(view?.gare, dev);
  // V11 suite, point 5 : la séparation choisie (Transport ou Maison) se voit tout de suite, avant la réponse du serveur
  const liveCards = view?.display_mode === "home" ? (dev?.home_cards ?? view?.cards) : view?.display_mode === "transport" ? (dev?.card_style ?? view?.cards) : view?.cards;
  const { colors } = useTheme();
  const lockScroll = useContext(ScrollLock);
  const items: ResolvedWidget[] = slotOrder((view?.widgets ?? []).filter((w) => !w.hidden));
  const k = width / SCREEN_W;
  const order = new Map(items.map((w, i) => [w.id, i + 1]));
  // en bas, comme sur l'objet : une seule chose à la fois (OBJ-02)
  const banner = infoBarNow(view, Date.now(), !!(view as any)?.trip);
  const message = ruleText(view);

  // ---- gestes de l'éditeur : une case tenue, sa place visée, où vont les autres
  const [drag, setDrag] = useState<Drag | null>(() => (globalThis as any).__DRAGOV ?? null);
  const pan = useRef(new Animated.ValueXY((globalThis as any).__PANOV ?? { x: 0, y: 0 })).current; // déplacement du doigt, en px de l'écran
  const grow = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current; // agrandissement en cours
  const live = useRef({ edit, items, scale: 1, lockScroll });
  live.current = { edit, items, scale: (edit?.scale ?? 1) * k, lockScroll };
  const st = useRef({ origin: null as Box | null, kind: "move" as "move" | "resize", key: "", target: null as Box | null, plan: null as Box[] | null, sx: 0, sy: 0, pending: null as Hit | null }).current;
  const ctl = useMemo<Ctl>(() => {
    const boxes = (): Box[] => live.current.items.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
    const aim = (dx: number, dy: number) => {
      const o = st.origin!;
      const sx = dx / live.current.scale, sy = dy / live.current.scale;
      st.sx = sx;
      st.sy = sy;
      // 8.0 : un cran ne change qu'une fois franchi aux deux tiers (et non à la moitié) : près d'une limite, la case ne
      // saute plus d'une taille à l'autre à chaque frémissement du doigt
      const cur = st.target ?? o;
      const snap = (v: number, step: number, now: number) => {
        const f = v / step;
        const n = Math.round(f);
        return n !== now && Math.abs(f - now) < 0.66 ? now : n;
      };
      if (st.kind === "move") {
        pan.setValue({ x: sx, y: sy });
        return { id: o.id, x: clamp(o.x + snap(sx, EDIT_STEP.col, cur.x - o.x), 0, COLS - o.w), y: clamp(o.y + snap(sy, EDIT_STEP.row, cur.y - o.y), 0, 4 - o.h), w: o.w, h: o.h };
      }
      grow.setValue({ x: sx, y: sy });
      return { id: o.id, x: o.x, y: o.y, w: clamp(o.w + snap(sx, EDIT_STEP.col, cur.w - o.w), 1, COLS - o.x), h: clamp(o.h + snap(sy, EDIT_STEP.row, cur.h - o.h), 1, 4 - o.y) };
    };
    const reset = () => {
      st.origin = null;
      setDrag(null);
    };
    const back = () => {
      const kind = st.kind;
      setDrag((d) => (d ? { ...d, target: st.origin ?? d.target, plan: null, ok: true } : d));
      const v = kind === "move" ? pan : grow;
      Animated.spring(v, { toValue: { x: 0, y: 0 }, useNativeDriver: kind === "move", ...SPRING }).start(() => reset());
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
      // les autres cases glissent vers leur nouvelle place (au lieu de sauter)
      if (Platform.OS !== "web") LayoutAnimation.configureNext(LayoutAnimation.create(DUR.small, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
      setDrag({ id: tg.id, kind: st.kind, target: tg, plan: st.plan, ok });
      haptic("select");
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
        haptic("light");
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
          haptic("warning");
          live.current.edit?.onMessage?.(st.kind === "move" ? "Pas de place ici, même en écartant les autres cases" : "Trop grand : il ne resterait pas de place pour les autres cases");
          return back();
        }
        // la case lâchée part de là où est le doigt et glisse jusqu'à sa place
        if (st.kind === "move") {
          const ro = editorRect(o), rt = editorRect(tg);
          SETTLE.set(o.id, { x: ro.left + st.sx - rt.left, y: ro.top + st.sy - rt.top });
        }
        haptic("medium");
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

  // ---- une seule surface de toucher, au-dessus de tout (en px de l'écran 800 × 480) : on cherche nous-mêmes
  // ce qui est touché — la poignée la plus proche (où qu'elle dépasse), sinon la case, sinon une place libre
  const hitAt = (sx: number, sy: number): Hit | null => {
    const its = live.current.items;
    let hd: { id: string; d: number } | null = null;
    let body: string | null = null;
    for (const wd of its) {
      const r = editorRect(wd);
      if (!body && sx >= r.left - 12 && sx <= r.left + r.width + 12 && sy >= r.top - 9 && sy <= r.top + r.height + 9) body = wd.id;
      const d = Math.hypot(sx - (r.left + r.width + 12), sy - (r.top + r.height + 9));
      if (!hd || d < hd.d) hd = { id: wd.id, d };
    }
    if (hd && hd.d <= HANDLE_R) return { kind: "resize", id: hd.id };
    if (body) return { kind: "move", id: body };
    if (live.current.edit?.onAdd) {
      const taken = new Set(its.flatMap((wd) => Array.from({ length: wd.w * wd.h }, (_, i) => `${wd.x + (i % wd.w)},${wd.y + Math.floor(i / wd.w)}`)));
      for (let gy = 0; gy < 4; gy++)
        for (let gx = 0; gx < COLS; gx++) {
          if (taken.has(`${gx},${gy}`)) continue;
          const r = editorRect({ x: gx, y: gy, w: 1, h: 1 });
          if (sx >= r.left - 8 && sx <= r.left + r.width + 8 && sy >= r.top - 6 && sy <= r.top + r.height + 6) return { kind: "add", x: gx, y: gy };
        }
    }
    return null;
  };
  const surface = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (e) => {
          if (st.origin) return true; // un second doigt pendant un geste : on garde le geste en cours
          st.pending = live.current.edit ? hitAt(e.nativeEvent.locationX, e.nativeEvent.locationY) : null;
          return !!st.pending;
        },
        onMoveShouldSetPanResponder: () => !!st.pending,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          const p = st.pending;
          if (p && p.kind !== "add") ctl.begin(p.id, p.kind);
        },
        onPanResponderMove: (_e, g) => {
          if (st.pending && st.pending.kind !== "add") ctl.update(g.dx, g.dy);
        },
        onPanResponderRelease: (_e, g) => {
          const p = st.pending;
          st.pending = null;
          if (!p) return;
          const tap = Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8;
          if (p.kind === "add") {
            if (tap) live.current.edit?.onAdd?.(p.x, p.y);
            return;
          }
          ctl.end(g.dx, g.dy, p.kind === "move" && tap);
        },
        onPanResponderTerminate: () => {
          st.pending = null;
          ctl.cancel();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctl, st],
  );

  // pendant un geste : les autres cases à leur future place ; la case tenue reste à la sienne (elle suit le doigt)
  // (en agrandissant, la case tenue prend déjà sa future taille : son contenu s'adapte sous le doigt)
  // 8.0 : la case qu'on agrandit garde son dessin jusqu'au lâcher (son cadre suit le doigt, la taille visée est en
  // pointillés) : son contenu ne se redessine plus à chaque cran franchi
  const shown = drag?.plan ? items.map((w) => (w.id === drag.id ? w : { ...w, ...(drag.plan!.find((b) => b.id === w.id) ?? {}) })) : items;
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
              backgroundColor: ghost.ok ? colors.brandPrimary + "1A" : "rgba(255,59,48,0.10)",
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
          also={numbered ? null : (view?.info_bar?.also ?? null)}
          message={numbered ? null : message}
          board={board}
          londonLight={!!view?.london_light}
          gare={liveGare}
          trip={numbered ? null : (view as any)?.trip}
          uniform={!!numbered}
          cards={liveCards}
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
                  return wd ? <DragTile r={r} wd={wd} on={selected === r.id} dim={!!selected && selected !== r.id} held={drag?.id === r.id ? drag.kind : null} grow={grow} colors={colors} /> : null;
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
        {edit && numbered ? <View {...surface.panHandlers} testID="eink-surface" style={{ position: "absolute", left: 0, top: 0, width: SCREEN_W, height: SCREEN_H }} /> : null}
      </View>
    </View>
  );
}
