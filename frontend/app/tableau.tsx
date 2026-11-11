// Mode tableau (8.0) : une vieille tablette, un ordinateur, un téléphone posé sur l'étagère… devient un Quai d'heure.
// En grand, à lire de loin : l'heure, la météo, vos prochains départs (« partir dans 2 min »), la perturbation du
// moment. Remis à jour toutes les 30 secondes, les minutes décomptées entre deux ; l'écran reste allumé quand le
// navigateur le permet ; papier le jour, encre la nuit. Les boutons s'effacent d'eux-mêmes ; on touche pour les revoir.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, useWindowDimensions, View } from "react-native";

import { keepScreenOn } from "@/modules/app-icon";
import { api, DashboardView, TransitEntry, useDeviceId, weatherIcon } from "@/src/api";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts } from "@/src/theme";
import { storage } from "@/src/utils/storage";

type Look = "auto" | "paper" | "ink";
const PAPER = { bg: "#F2F1EC", ink: "#141414", soft: "#5C5B57", rule: "#141414" };
const INK = { bg: "#0B0B0C", ink: "#F2F1EC", soft: "#A3A29C", rule: "#3A3A3C" };
const STATIC = !!(globalThis as any).__STATIC;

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
    const x = new Intl.DateTimeFormat("fr-FR", { timeZone: tz || "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(d);
    return x.charAt(0).toUpperCase() + x.slice(1);
  } catch {
    return "";
  }
}

// L'écran reste allumé (Chrome, Safari 16.4+, Edge) ; repris quand l'onglet revient au premier plan
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (on && Platform.OS === "android") {
      keepScreenOn(true);
      return () => void keepScreenOn(false);
    }
  }, [on]);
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

function Badge({ e, size, c }: { e: TransitEntry; size: number; c: typeof PAPER }) {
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

export default function Board() {
  const router = useRouter();
  const params = useLocalSearchParams<{ d?: string }>();
  const mine = useDeviceId();
  const id = (params.d || mine.data || "").toString().toUpperCase();
  const { width, height } = useWindowDimensions();
  const wide = width > height && width >= 700;
  const [look, setLook] = useState<Look>("auto");
  const [now, setNow] = useState(() => new Date());
  const [chrome, setChrome] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  const hideT = useRef<any>(null);

  const q = useQuery({
    queryKey: ["board", id],
    queryFn: () => api<DashboardView>(`/dashboard/${id}`),
    enabled: !!id,
    refetchInterval: 30000,
    refetchIntervalInBackground: true,
  });
  const v = q.data;

  useEffect(() => {
    storage.getItem("board_look", "auto").then((x) => setLook((String(x) as Look) || "auto")).catch(() => undefined);
  }, []);
  // l'horloge avance à la seconde près, sans dériver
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
  useWakeLock(!STATIC);

  // les boutons s'effacent au bout de 5 s ; un toucher les rappelle
  const poke = () => {
    setChrome(true);
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    clearTimeout(hideT.current);
    if (STATIC) return;
    hideT.current = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 600, useNativeDriver: true }).start(() => setChrome(false)), 5000);
  };
  useEffect(() => {
    poke();
    return () => clearTimeout(hideT.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const night = v?.sun ? v.sun.night : now.getHours() >= 21 || now.getHours() < 7;
  const c = look === "ink" || (look === "auto" && night) ? INK : PAPER;
  const setLookSaved = (l: Look) => {
    setLook(l);
    storage.setItem("board_look", l).catch(() => undefined);
  };
  const full = () => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const el: any = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => undefined);
  };

  // les minutes décomptées depuis la dernière réponse du serveur
  const age = q.dataUpdatedAt ? Math.max(0, Math.floor((now.getTime() - q.dataUpdatedAt) / 60000)) : 0;
  const entries = (v?.transit ?? []).filter((e) => e.visible !== false && e.state === "ok").slice(0, wide ? 4 : 5);
  const alert = v?.alert_banner?.title || v?.disruption || null;
  const unit = Math.min(width / (wide ? 1100 : 560), height / (wide ? 640 : 900));
  const S = (n: number) => Math.round(n * Math.max(0.55, Math.min(unit, 1.9)));

  const Clock = (
    <View style={{ gap: S(4) }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: S(wide ? 150 : 110), lineHeight: S(wide ? 156 : 116), letterSpacing: -S(6), color: c.ink }} testID="board-time">
        {clockIn(v?.timezone, now)}
      </Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: S(26), color: c.soft }}>{dateIn(v?.timezone, now)}</Text>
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
      {v?.weather?.precip ? <Text style={{ fontFamily: fonts.medium, fontSize: S(20), color: c.soft }}>{v.weather.precip}</Text> : null}
    </View>
  );

  const List = (
    <View style={{ flex: 1, gap: S(4) }}>
      {entries.map((e, i) => {
        const min = e.minutes != null ? Math.max(0, e.minutes - age) : null;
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
      {v && !entries.length ? (
        <Text style={{ fontFamily: fonts.medium, fontSize: S(24), color: c.soft }}>{t("Aucun départ à afficher pour l’instant.")}</Text>
      ) : null}
    </View>
  );

  return (
    <Pressable onPress={poke} style={{ flex: 1, backgroundColor: c.bg, cursor: chrome ? "auto" : "none" } as any} testID="board">
      <View style={{ flex: 1, padding: S(wide ? 56 : 30), paddingTop: wide ? Math.max(70, S(56)) : 76, paddingBottom: 36, gap: S(28) }}>
        {!id ? (
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 28, color: c.ink, textAlign: "center" }}>{t("Aucun écran choisi")}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 17, color: c.soft, textAlign: "center" }}>{t("Ouvrez le mode tableau depuis « Mon espace » sur le site.")}</Text>
          </View>
        ) : q.isError && !v ? (
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
            <Lucide name="wifi-off" size={40} color={c.soft} />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 22, color: c.ink }}>{t("Serveur injoignable, nouvel essai dans 30 s")}</Text>
          </View>
        ) : wide ? (
          <View style={{ flex: 1, flexDirection: "row", gap: S(60) }}>
            <View style={{ width: "38%", justifyContent: "space-between" }}>
              {Clock}
              {alert ? (
                <View style={{ borderWidth: 2, borderColor: c.ink, borderRadius: S(16), padding: S(16), gap: S(6) }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Lucide name="triangle-alert" size={S(20)} color={c.ink} />
                    <Text style={{ fontFamily: fonts.bold, fontSize: S(17), color: c.ink, textTransform: "uppercase", letterSpacing: 1 }}>{t("Perturbation")}</Text>
                  </View>
                  <Text style={{ fontFamily: fonts.medium, fontSize: S(20), lineHeight: S(27), color: c.ink }} numberOfLines={4}>{alert}</Text>
                </View>
              ) : null}
            </View>
            <View style={{ width: 1, backgroundColor: c.rule, opacity: 0.35 }} />
            <View style={{ flex: 1, justifyContent: "center" }}>{List}</View>
          </View>
        ) : (
          <>
            {Clock}
            {alert ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 2, borderColor: c.ink, borderRadius: 14, padding: 12 }}>
                <Lucide name="triangle-alert" size={20} color={c.ink} />
                <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: S(18), color: c.ink }} numberOfLines={3}>{alert}</Text>
              </View>
            ) : null}
            <View style={{ height: 2, backgroundColor: c.rule }} />
            {List}
          </>
        )}
      </View>

      {/* les boutons, qui s'effacent */}
      <Animated.View pointerEvents={chrome ? "auto" : "none"} style={{ position: "absolute", top: 14, right: 14, left: 14, flexDirection: "row", justifyContent: "space-between", opacity: fade }}>
        <Pressable
          testID="board-back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/espace" as any))}
          style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.ink, flexDirection: "row", alignItems: "center", gap: 6 }}
        >
          <Lucide name="chevron-left" size={18} color={c.bg} />
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.bg }}>{t("Quitter")}</Text>
        </Pressable>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["auto", "paper", "ink"] as Look[]).map((l) => (
            <Pressable
              key={l}
              testID={`board-look-${l}`}
              onPress={() => setLookSaved(l)}
              style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, justifyContent: "center", borderWidth: 1.5, borderColor: c.ink, backgroundColor: look === l ? c.ink : "transparent" }}
            >
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: look === l ? c.bg : c.ink }}>{l === "auto" ? t("Auto") : l === "paper" ? t("Jour") : t("Nuit")}</Text>
            </Pressable>
          ))}
          {Platform.OS === "web" ? (
            <Pressable testID="board-full" onPress={full} style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: c.ink }}>
              <Lucide name="maximize" size={18} color={c.ink} />
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
      <Text style={{ position: "absolute", bottom: 12, right: 18, fontFamily: fonts.medium, fontSize: 12, color: c.soft, opacity: 0.8 }}>
        Quai d’heure{q.dataUpdatedAt ? ` · ${t("mis à jour")} ${clockIn(v?.timezone, new Date(q.dataUpdatedAt))}` : ""}
      </Text>
    </Pressable>
  );
}
