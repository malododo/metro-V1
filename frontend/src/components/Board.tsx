// Le contenu du mode tableau (voir app/tableau.tsx) : réutilisé en grand, et en aperçu dans Réglages › Mode tableau.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";

import { boardMode } from "@/modules/app-icon";
import { api, DashboardView, TransitEntry, weatherIcon } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { Text } from "@/src/components/TText";
import { locale, t } from "@/src/i18n";
import { fonts } from "@/src/theme";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

export type BoardLook = "auto" | "paper" | "ink";
export type BoardShow = "departs" | "objet" | "horloge";
export type BoardOpts = { show: BoardShow; look: BoardLook; night: boolean; shift: boolean };
export const BOARD_DEFAULT: BoardOpts = { show: "departs", look: "auto", night: false, shift: true };
const KEY = "board_opts_v1";
export const BOARD_SHOWS: { value: BoardShow; label: string; sub: string; icon: string }[] = [
  { value: "departs", label: "Départs et heure", sub: "Vos lignes, l’heure et la météo, en grand", icon: "list" },
  { value: "objet", label: "Comme l’objet", sub: "Le même écran que l’objet au mur", icon: "tablet" },
  { value: "horloge", label: "Grande horloge", sub: "L’heure, la date, la météo, le prochain départ", icon: "clock" },
];


export const PAPER = { bg: "#F2F1EC", ink: "#141414", soft: "#5C5B57", rule: "#141414" };
export const INK = { bg: "#0B0B0C", ink: "#F2F1EC", soft: "#A3A29C", rule: "#3A3A3C" };
const GLOW = { bg: "#000000", ink: "#5E5E62", soft: "#3A3A3D", rule: "#1C1C1E" }; // la veilleuse
type Palette = typeof PAPER;
export const STATIC = !!(globalThis as any).__STATIC;

export async function loadBoardOpts(): Promise<BoardOpts> {
  try {
    const raw = await storage.getItem(KEY, "");
    if (raw) return { ...BOARD_DEFAULT, ...JSON.parse(String(raw)) };
    const look = String(await storage.getItem("board_look", "auto")) as BoardLook; // 8.0 : seulement le thème
    return { ...BOARD_DEFAULT, look: ["auto", "paper", "ink"].includes(look) ? look : "auto" };
  } catch {
    return BOARD_DEFAULT;
  }
}

/** Les réglages du mode tableau, gardés sur l'appareil ; partagés entre la page de réglages et le tableau. */
export function useBoardOpts(): [BoardOpts, (p: Partial<BoardOpts>) => void, boolean] {
  const q = useQuery({ queryKey: ["boardOpts"], queryFn: loadBoardOpts, staleTime: Infinity });
  const [local, setLocal] = useState<BoardOpts | null>(null);
  const cur = local ?? q.data ?? BOARD_DEFAULT;
  const set = (p: Partial<BoardOpts>) => {
    const next = { ...cur, ...p };
    setLocal(next);
    storage.setItem(KEY, JSON.stringify(next)).catch(() => undefined);
    queryClient.setQueryData(["boardOpts"], next);
  };
  return [cur, set, q.isSuccess];
}

function clockIn(tz: string | undefined, d: Date) {
  try {
    const p = new Intl.DateTimeFormat("fr-FR", { timeZone: tz || "Europe/Paris", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
    return p.replace(/^0/, "");
  } catch {
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}
function dateIn(tz: string | undefined, d: Date) {
  try {
    const x = new Intl.DateTimeFormat(locale(), { timeZone: tz || "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(d);
    return x.charAt(0).toUpperCase() + x.slice(1);
  } catch {
    return "";
  }
}

// L'écran reste allumé : Android (et l'appareil peut tourner, sans barres du système), Chrome, Safari 16.4+, Edge
export function useWakeLock(on: boolean) {
  // seulement quand le tableau est à l'écran : ouvrir ses réglages par-dessus rend la main au téléphone, et deux
  // tableaux l'un sur l'autre ne s'éteignent plus l'un l'autre
  useFocusEffect(
    useCallback(() => {
      if (on && Platform.OS === "android") {
        boardMode(true);
        return () => void boardMode(false);
      }
    }, [on]),
  );
  useEffect(() => {
    if (!on || Platform.OS !== "web" || typeof navigator === "undefined" || !(navigator as any).wakeLock) return;
    let lock: any = null;
    const take = () => (navigator as any).wakeLock.request("screen").then((l: any) => (lock = l)).catch(() => undefined);
    take();
    const vis = () => document.visibilityState === "visible" && take();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      lock?.release?.().catch?.(() => undefined);
    };
  }, [on]);
}

// L'horloge avance à la seconde près, sans dériver
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (STATIC) return;
    let h: any;
    const tick = () => {
      setNow(new Date());
      h = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    tick();
    return () => clearTimeout(h);
  }, []);
  return now;
}

function Badge({ e, size, c }: { e: TransitEntry; size: number; c: Palette }) {
  const l = e.line;
  const tram = l.mode === "tram";
  const r = l.mode === "rer" ? size * 0.22 : l.mode === "bus" ? size * 0.12 : l.mode === "train" ? size * 0.3 : size / 2;
  return (
    <View
      style={[
        { minWidth: size, height: size, borderRadius: tram ? 0 : r, alignItems: "center", justifyContent: "center", paddingHorizontal: size * 0.18 },
        tram ? { borderTopWidth: size * 0.1, borderBottomWidth: size * 0.1, borderColor: l.color } : { backgroundColor: l.color },
      ]}
    >
      <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.52, color: tram ? c.ink : l.text_color }} numberOfLines={1}>
        {l.code}
      </Text>
    </View>
  );
}

// Anti-marquage des écrans OLED : un petit décalage différent chaque minute, jamais plus de 6 px
const SHIFTS: [number, number][] = [[0, 0], [4, 2], [-3, 5], [-5, -2], [3, -4], [6, 1], [-2, -5], [1, 6], [-6, 3], [5, -6]];

export function useBoardData(id: string, live = true) {
  return useQuery({
    queryKey: ["board", id],
    queryFn: () => api<DashboardView>(`/dashboard/${id}`),
    enabled: !!id,
    refetchInterval: live ? 30000 : false,
    refetchIntervalInBackground: live,
  });
}

/** Le contenu du tableau, à une taille donnée : la page plein écran, ou l'aperçu des réglages. */
export function BoardView({ id, opts, w, h, preview, now }: { id: string; opts: BoardOpts; w: number; h: number; preview?: boolean; now: Date }) {
  const q = useBoardData(id, !preview);
  const v = q.data;
  const wide = w > h && w >= (preview ? 200 : 700);
  const night = v?.sun ? v.sun.night : now.getHours() >= 21 || now.getHours() < 7;
  const glow = opts.night && night;
  const c: Palette = glow ? GLOW : opts.look === "ink" || (opts.look === "auto" && night) ? INK : PAPER;
  const unit = Math.min(w / (wide ? 1100 : 560), h / (wide ? 640 : 900));
  const S = (n: number) => Math.max(1, Math.round(n * Math.max(preview ? 0.12 : 0.55, Math.min(unit, 1.9))));

  // les minutes décomptées depuis la dernière réponse du serveur
  const age = q.dataUpdatedAt ? Math.max(0, Math.floor((now.getTime() - q.dataUpdatedAt) / 60000)) : 0;
  const entries = (v?.transit ?? []).filter((e) => e.visible !== false && e.state === "ok").slice(0, wide ? 4 : 5);
  const alert = v?.alert_banner?.title || v?.disruption || null;
  const shift = opts.shift && !preview ? SHIFTS[Math.floor(now.getTime() / 60000) % SHIFTS.length] : [0, 0];
  const pad = preview ? S(wide ? 56 : 30) : S(wide ? 56 : 30);

  const minOf = (e: TransitEntry) => (e.minutes != null ? Math.max(0, e.minutes - age) : null);

  // une fonction, pas un composant : redéfini à chaque seconde, un composant serait démonté et remonté à chaque fois
  const clock = (big = 1) => (
    <View style={{ gap: S(4), alignItems: big > 1 ? "center" : "flex-start" }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: S((wide ? 150 : 110) * big), lineHeight: S((wide ? 156 : 116) * big), letterSpacing: -S(6 * big), color: c.ink, fontVariant: ["tabular-nums"] }} testID="board-time">
        {clockIn(v?.timezone, now)}
      </Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: S(26 * Math.min(big, 1.3)), color: c.soft }}>{dateIn(v?.timezone, now)}</Text>
      {v?.weather ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: S(10), marginTop: S(14) }}>
          <Lucide name={weatherIcon(v.weather.weather_code) as any} size={S(34)} color={c.ink} />
          <Text style={{ fontFamily: fonts.bold, fontSize: S(34), color: c.ink }}>{Math.round(v.weather.temperature)}°</Text>
          {v.weather.day ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: S(20), color: c.soft }}>
              {Math.round(v.weather.day.min)}° / {Math.round(v.weather.day.max)}°
            </Text>
          ) : null}
        </View>
      ) : null}
      {v?.weather?.precip && big === 1 ? <Text style={{ fontFamily: fonts.medium, fontSize: S(20), color: c.soft }}>{v.weather.precip}</Text> : null}
    </View>
  );

  const List = (
    <View style={{ flex: 1, gap: S(4) }}>
      {entries.map((e, i) => {
        const min = minOf(e);
        const leave = e.leave != null ? e.leave - age : null;
        return (
          <View key={e.id} testID={`board-row-${i}`}>
            {i ? <View style={{ height: 1, backgroundColor: c.rule, opacity: 0.35, marginVertical: S(10) }} /> : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: S(16) }}>
              <Badge e={e} size={S(48)} c={c} />
              <View style={{ flex: 1, gap: S(2) }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: S(28), color: c.ink }} numberOfLines={1}>
                  {e.station}
                </Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: S(19), color: c.soft }} numberOfLines={1}>
                  {e.destination || e.direction ? `→ ${e.destination || e.direction}` : t("Les deux directions")}
                </Text>
                {leave != null && e.walk_total > 0 && !e.too_far ? (
                  <Text style={{ fontFamily: fonts.semibold, fontSize: S(19), color: c.ink }} numberOfLines={1}>
                    {leave <= 0 ? t("Partez maintenant") : `${t("Partir dans")} ${leave} min`}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={{ fontFamily: fonts.bold, color: c.ink, fontSize: S(64), lineHeight: S(68), letterSpacing: -S(2) }}>
                  {e.far && e.time ? e.time : min === 0 ? t("À quai") : min != null ? min : "—"}
                  {!e.far && min ? <Text style={{ fontSize: S(22), letterSpacing: 0 }}> min</Text> : null}
                </Text>
                {e.following?.length ? (
                  <Text style={{ fontFamily: fonts.medium, fontSize: S(18), color: c.soft }}>{t("puis")} {e.following.slice(0, 2).join(" · ")}</Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      })}
      {v && !entries.length ? <Text style={{ fontFamily: fonts.medium, fontSize: S(24), color: c.soft }}>{t("Aucun départ à afficher pour l’instant.")}</Text> : null}
    </View>
  );

  const Alert = alert ? (
    <View style={{ flexDirection: wide ? "column" : "row", alignItems: wide ? "flex-start" : "center", gap: S(wide ? 6 : 10), borderWidth: Math.max(1, S(2)), borderColor: c.ink, borderRadius: S(16), padding: S(wide ? 16 : 12) }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: S(8) }}>
        <Lucide name="triangle-alert" size={S(20)} color={c.ink} />
        {wide ? <Text style={{ fontFamily: fonts.bold, fontSize: S(17), color: c.ink, textTransform: "uppercase", letterSpacing: 1 }}>{t("Perturbation")}</Text> : null}
      </View>
      <Text style={{ flex: wide ? 0 : 1, fontFamily: fonts.medium, fontSize: S(wide ? 20 : 18), lineHeight: S(wide ? 27 : 24), color: c.ink }} numberOfLines={wide ? 4 : 3}>
        {alert}
      </Text>
    </View>
  ) : null;

  let body: React.ReactNode;
  if (!id) {
    body = (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 28, color: c.ink, textAlign: "center" }}>{t("Aucun écran choisi")}</Text>
        <Text style={{ fontFamily: fonts.regular, fontSize: 17, color: c.soft, textAlign: "center" }}>{t("Ouvrez le mode tableau depuis « Mon espace » sur le site.")}</Text>
      </View>
    );
  } else if (q.isError && !v) {
    body = (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
        <Lucide name="wifi-off" size={S(40)} color={c.soft} />
        <Text style={{ fontFamily: fonts.semibold, fontSize: S(22), color: c.ink, textAlign: "center" }}>{t("Serveur injoignable, nouvel essai dans 30 s")}</Text>
      </View>
    );
  } else if (glow) {
    // la veilleuse : l'heure seule, en gris sur noir, au milieu
    body = (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }} testID="board-glow">
        <Text style={{ fontFamily: fonts.bold, fontSize: S(wide ? 230 : 170), lineHeight: S(wide ? 240 : 180), letterSpacing: -S(8), color: c.ink, fontVariant: ["tabular-nums"] }} testID="board-time">
          {clockIn(v?.timezone, now)}
        </Text>
      </View>
    );
  } else if (opts.show === "objet") {
    // l'écran à encre du mur, en grand ; la marge du tour, comme un cadre
    const ew = Math.min(w - pad * 2, ((h - pad * 2) * 800) / 480);
    body = (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }} testID="board-object">
        {v ? (
          <View style={{ width: ew }}>
            <EinkPreview view={v} fallback={{ station: v.station }} width={ew} />
          </View>
        ) : null}
      </View>
    );
  } else if (opts.show === "horloge") {
    const e = entries[0];
    const min = e ? minOf(e) : null;
    body = (
      <View style={{ flex: 1, justifyContent: "space-between" }} testID="board-clock">
        <View />
        {clock(wide ? 1.55 : 1.35)}
        <View style={{ gap: S(14) }}>
          {Alert}
          {e ? (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: S(14) }}>
              <Badge e={e} size={S(40)} c={c} />
              <Text style={{ fontFamily: fonts.semibold, fontSize: S(26), color: c.ink }} numberOfLines={1}>
                {e.station}
                <Text style={{ color: c.soft }}>{e.destination || e.direction ? ` → ${e.destination || e.direction}` : ""}</Text>
              </Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: S(30), color: c.ink }}>{e.far && e.time ? e.time : min === 0 ? t("À quai") : min != null ? `${min} min` : "—"}</Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  } else if (wide) {
    body = (
      <View style={{ flex: 1, flexDirection: "row", gap: S(60) }}>
        <View style={{ width: "38%", justifyContent: "space-between" }}>
          {clock()}
          {Alert}
        </View>
        <View style={{ width: 1, backgroundColor: c.rule, opacity: 0.35 }} />
        <View style={{ flex: 1, justifyContent: "center" }}>{List}</View>
      </View>
    );
  } else {
    body = (
      <>
        {clock()}
        {Alert}
        <View style={{ height: Math.max(1, S(2)), backgroundColor: c.rule }} />
        {List}
      </>
    );
  }

  return (
    <View style={{ width: w, height: h, backgroundColor: opts.show === "objet" && !glow ? (c === INK ? "#000000" : "#E7E6E1") : c.bg, overflow: "hidden" }} testID={preview ? "board-preview" : "board-body"}>
      <View
        style={{
          flex: 1,
          padding: pad,
          paddingTop: preview ? pad : wide ? Math.max(70, pad) : 76,
          paddingBottom: preview ? pad : 36,
          gap: S(28),
          transform: [{ translateX: shift[0] }, { translateY: shift[1] }],
        }}
      >
        {body}
      </View>
      {!preview && !glow ? (
        <Text style={{ position: "absolute", bottom: 12, right: 18, fontFamily: fonts.medium, fontSize: 12, color: c.soft, opacity: 0.8 }}>
          Quai d’heure{q.dataUpdatedAt ? ` · ${t("mis à jour")} ${clockIn(v?.timezone, new Date(q.dataUpdatedAt))}` : ""}
        </Text>
      ) : null}
    </View>
  );
}

