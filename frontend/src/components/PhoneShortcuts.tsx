// Les raccourcis de la page Téléphone (V10, point 15) : quatre tuiles, juste une icône et le nom (src/shortcuts.ts).
// Un appui long soulève la tuile, le reste de la page s'efface, et un menu propose Changer (un autre raccourci à sa
// place), Déplacer (puis toucher la place voulue) ou Retirer (la place devient « Ajouter »). Le choix est gardé sur ce
// téléphone ; il n'y a plus de page Raccourcis dans les réglages.
// Ce que fait chaque tuile vient de l'appli ; « Me prévenir » et « Trafic » dépendent de l'accueil, qui les passe dans
// `ctx`. Une tuile « allumée » (rappel prévu, message sur l'objet, mode nuit…) prend sa couleur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Modal, PanResponder, Platform, Pressable, StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from "react-native";

import * as Location from "expo-location";

import { Alert, api, fetchJourney, homeAddress, TransitEntry, VelibStation, weatherIcon } from "@/src/api";
import { placedWidgets } from "@/src/widget";
import { hm } from "@/src/agenda";
import { MiniMap } from "@/src/components/MiniMap";
import type { Measurable } from "@/src/components/HomeTour";
import { Group, Row, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useAccount } from "@/src/account";
import { useLabo } from "@/src/labo";
import { GRAND_KEY, MAX_SHORTCUTS, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts, useStoredList, WIDE_KEY } from "@/src/shortcuts";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { EditTiles, springLayout } from "@/src/components/EditTiles";
import { setTileAdd, startTileEdit, useTileEdit } from "@/src/tileEdit";
import { haptic, reduceMotionNow } from "@/src/a11y";

// V11 suite, point 8 : une perturbation en deux mots, dans un raccourci « Trafic » agrandi
const ALERT_SHORT = ["info", "perturbée", "très perturbée", "interrompue"];

// V11 suite, point 7 (propositions en jaune du catalogue) : ce que Rentrer, Vélib’ et Widgets disent quand ils sont
// agrandis ; demandé au serveur seulement pour une tuile agrandie, et gardé quelques minutes
const extraCache: Record<string, { at: number; v: unknown }> = {};
async function cached<T>(key: string, ttl: number, f: () => Promise<T>): Promise<T> {
  const c = extraCache[key];
  if (c && Date.now() - c.at < ttl) return c.v as T;
  const v = await f();
  extraCache[key] = { at: Date.now(), v };
  return v;
}
async function hereNow(): Promise<{ lat: number; lon: number } | null> {
  if (Platform.OS === "web") return null;
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const pos = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 });
    return pos ? { lat: pos.coords.latitude, lon: pos.coords.longitude } : null;
  } catch {
    return null;
  }
}
const metersBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
};
type Extra = { home?: { min: number; dep: string; codes: string[] } | null; velib?: { bikes: number; docks: number; m: number } | null; widgets?: number };

export type ShortcutCtx = {
  leave?: { sub: string; on: boolean; onPress: () => void };
  alerts?: { count: number; onOpen: () => void; list?: Alert[] };
  lastMetro?: { at: string; on: boolean; onPress: () => void }; // V11 suite, point 6 : « Dernier métro »
  offline?: boolean; // V11 (D22) : sans réseau, ce qui ne marche pas (Trafic) est grisé
};
type Tile = { title: string; sub?: string; icon?: string; on?: boolean; onPress: () => void };


// V11 suite, point 7 : le ressort commun vit avec la modification au doigt (EditTiles)
export { springLayout };

/** Les minutes d'ici la prochaine fois qu'il sera `hm` (« 07:00 »), au moins une. */
export function minutesUntil(hm: string, now = new Date()) {
  const [h, m] = hm.split(":").map(Number);
  const at = new Date(now);
  at.setHours(h || 0, m || 0, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return Math.max(1, Math.round((at.getTime() - now.getTime()) / 60000));
}

// V10.5 (accueil version C) : `solid` = quatre carrés pleins de couleur, le nom dessous ; on les choisit dans
// un appui long sur le raccourci, et seulement là (demandé par Malo)
// V11 suite, point 7 : l'appui long ouvre le menu (Modifier les raccourcis, Changer, Retirer) ; « Modifier les
// raccourcis » passe la rangée en modification, comme iOS et HyperOS : on glisse, on tire le coin (EditTiles).
export function PhoneShortcuts({ ctx = {}, testID = "phone-shortcuts" }: { ctx?: ShortcutCtx; testID?: string; solid?: boolean }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const [weather, setWeather] = useState(false);
  const [labo] = useLabo();
  const trip = useActiveTrip();
  const account = useAccount();
  const [all, save] = useShortcuts();
  const [wideRaw, saveWide] = useStoredList(WIDE_KEY.phone, []);
  const wide = wideRaw as ShortcutKey[];
  const keys = all.filter((k) => shortcutAvailable(k, labo)).slice(0, MAX_SHORTCUTS); // un raccourci du Labo éteint disparaît
  const setKeys = (list: ShortcutKey[]) => {
    springLayout(); // V11 suite, point 7 : les autres se replacent en douceur
    save([...list, ...all.filter((k) => !shortcutAvailable(k, labo))]);
  };
  const edit = useTileEdit();
  const editing = edit.owner === "phone";
  const v = m.v;
  const go = (to: string) => router.push(to as any);
  const tap = (f: () => void) => () => {
    haptic("select");
    f();
  };
  // appui long : la tuile soulevée et son menu ; puis la liste pour en changer (ou en ajouter un)
  const refs = useRef<Record<string, Measurable | null>>({});
  const [menu, setMenu] = useState<{ k: ShortcutKey; x: number; y: number; w: number; h: number } | null>(null);
  const [picker, setPicker] = useState<{ replace?: ShortcutKey } | null>(null);
  const lift = (k: ShortcutKey) => {
    haptic("medium");
    const r = refs.current[k];
    if (r) r.measureInWindow((x, y, w, h) => setMenu({ k, x, y, w, h }));
  };
  const rest = SHORTCUTS.filter((x) => !keys.includes(x.key) && shortcutAvailable(x.key, labo));
  const choose = (k: ShortcutKey) => {
    haptic("select");
    const was = picker?.replace;
    setPicker(null);
    setKeys(was ? keys.map((x) => (x === was ? k : x)) : [...keys, k]);
  };
  const openAdd = useCallback(() => setPicker({}), []);

  const tile = (k: ShortcutKey): Tile => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "timetables":
        return { title: t(meta.short), onPress: () => go("/horaires?from=home") };
      case "home": {
        const place = m.device?.places?.find((p) => p.icon === "house") ?? m.device?.places?.[0];
        const a = place?.address ?? homeAddress(m.device);
        return {
          title: t(meta.short),
          onPress: () =>
            a
              ? router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${a.lon.toFixed(5)};${a.lat.toFixed(5)}`, name: place?.name ?? t("Domicile"), icon: "house", sub: a.label }) } } as any)
              : go("/itineraire?here=1&pick=to"),
        };
      }
      case "alerts": {
        const n = ctx.alerts?.count ?? 0;
        return { title: t(meta.short), onPress: () => (n && ctx.alerts ? ctx.alerts.onOpen() : go("/reglages/notifications?from=home")) };
      }
      case "leave":
        return { title: t(meta.short), on: ctx.leave?.on, onPress: () => (ctx.leave ? ctx.leave.onPress() : go("/reglages/notifications?from=home")) };
      case "map":
        return { title: t(meta.short), onPress: () => go("/carte?want=lines") };
      case "share":
        return { title: t(meta.short), on: !!trip, onPress: () => (trip ? shareActiveTrip(account.data?.name ?? "").catch(() => undefined) : go("/itineraire?here=1")) };
      case "weather": {
        const wx = v?.weather;
        return { title: t(meta.short), icon: wx ? weatherIcon(wx.weather_code) : undefined, onPress: () => setWeather(true) };
      }
      case "lastmetro":
        return { title: t(meta.short), on: !!ctx.lastMetro?.on, onPress: tap(() => ctx.lastMetro?.onPress()) };
      case "velib":
        return { title: t(meta.short), onPress: () => go("/carte?want=lines&layer=velib") };
      case "walk":
        return { title: t(meta.short), onPress: () => go("/reglages/marche?from=home") };
      case "widgets":
        return { title: t(meta.short), onPress: () => go("/widgets?from=home") };
    }
  };
  // V11 (D18) : Mes transports — des carrés de couleur, le nom dessous ; un raccourci agrandi prend deux places et porte
  // son nom dedans. Appui long : le menu (Changer, Déplacer, Retirer) et le coin à tirer. Quatre places au plus.
  // V11 suite, points 7 et 8 : trois tailles — normal (une place), large (deux places, la réponse tout de suite) et grand
  // (deux places, deux fois plus haut : un petit tableau). Quatre places au plus ; agrandir pousse le voisin.
  const [grandRaw, saveGrand] = useStoredList(GRAND_KEY, []);
  const grand = grandRaw as ShortcutKey[];
  const sizeOf = (k: ShortcutKey): 0 | 1 | 2 => (grand.includes(k) ? 2 : wide.includes(k) ? 1 : 0);
  const units = (k: ShortcutKey) => (sizeOf(k) ? 2 : 1);
  const used = keys.reduce((n, k) => n + units(k), 0);
  const setSize = (k: ShortcutKey, size: 0 | 1 | 2) => {
    springLayout();
    const nextWide = size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k);
    const nextGrand = size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k);
    if (size) {
      // plus assez de place : le voisin dans lequel il s'agrandit laisse la sienne (il n'est pas supprimé, seulement retiré)
      let list = [...keys];
      const cost = (l: ShortcutKey[]) => l.reduce((n, x) => n + (nextWide.includes(x) || nextGrand.includes(x) ? 2 : 1), 0);
      while (cost(list) > MAX_SHORTCUTS && list.length > 1) {
        const at = list.indexOf(k);
        const drop = list[at + 1] ?? list[at - 1];
        if (!drop) break;
        list = list.filter((x) => x !== drop);
      }
      if (list.length !== keys.length) setKeys(list);
    }
    saveWide(nextWide);
    saveGrand(nextGrand);
  };
  // ce qu'un raccourci agrandi dit tout de suite (maquette « Un raccourci agrandi montre plus », validée)
  const first = (v?.transit ?? []).find((e) => e.visible !== false && e.state === "ok" && e.minutes != null);
  const lines = (v?.transit ?? []).filter((e) => e.visible !== false).slice(0, 3);
  const alertList = ctx.alerts?.list ?? [];
  const homePlace = m.device?.places?.find((x) => x.icon === "house") ?? m.device?.places?.[0];
  const homeAddr = homePlace?.address ?? homeAddress(m.device);
  const wantHome = keys.includes("home") && sizeOf("home") > 0 && !!homeAddr;
  const wantVelib = keys.includes("velib") && sizeOf("velib") > 0;
  const wantWidgets = keys.includes("widgets") && sizeOf("widgets") > 0;
  const [extra, setExtra] = useState<Extra>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!wantHome && !wantVelib && !wantWidgets) return;
    const id = setInterval(() => setTick((n) => n + 1), 5 * 60000);
    return () => clearInterval(id);
  }, [wantHome, wantVelib, wantWidgets]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const me = wantHome || wantVelib ? await hereNow() : null;
      if (wantHome && homeAddr && me && metersBetween(me, homeAddr) > 400) {
        const from = `${me.lon.toFixed(5)};${me.lat.toFixed(5)}`;
        const r = await cached(`home:${from}`, 5 * 60000, () => fetchJourney(from, `${homeAddr.lon.toFixed(5)};${homeAddr.lat.toFixed(5)}`)).catch(() => null);
        const j = r && !r.demo ? r.journeys?.[0] : undefined;
        const codes = (j?.legs ?? []).flatMap((l) => (l.kind === "ride" ? [l.line.code] : []));
        if (alive) setExtra((x) => ({ ...x, home: j ? { min: j.minutes, dep: j.dep, codes } : null }));
      } else if (alive) setExtra((x) => ({ ...x, home: null }));
      const at = me ?? homeAddr;
      if (wantVelib && at) {
        const r = await cached(`velib:${at.lat.toFixed(3)}:${at.lon.toFixed(3)}`, 60000, () => api<{ demo: boolean; stations: VelibStation[] }>(`/velib/nearby?lat=${at.lat}&lon=${at.lon}`)).catch(() => null);
        const st = r && !r.demo ? r.stations?.[0] : undefined;
        if (alive) setExtra((x) => ({ ...x, velib: st && (st.distance_m ?? 0) < 1500 ? { bikes: st.mechanical + st.ebike, docks: st.docks, m: st.distance_m ?? 0 } : null }));
      }
      if (wantWidgets) {
        const n = (await placedWidgets().catch(() => [])).length;
        if (alive) setExtra((x) => ({ ...x, widgets: n }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [wantHome, wantVelib, wantWidgets, homeAddr?.lat, homeAddr?.lon, tick]);
  const rich = (k: ShortcutKey): { head: string; sub: string } => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "leave": {
        if (!first || first.leave == null) return { head: t(meta.short), sub: ctx.leave?.sub ?? t(meta.sub) };
        const at = hm(Date.now() + Math.max(0, first.leave) * 60000);
        return { head: first.leave <= 0 ? t("Partez maintenant") : `${t("Dans")} ${first.leave} min`, sub: ctx.leave?.on ? ctx.leave.sub : `${t("Partez à")} ${at}` };
      }
      case "alerts": {
        const n = ctx.alerts?.count ?? 0;
        if (!n) return { head: t("Trafic normal"), sub: t("Sur vos lignes") };
        const a = alertList[0];
        const codes = a?.line_codes?.length ? a.line_codes.join(", ") : "";
        return { head: n > 1 ? `${n} ${t("perturbations")}` : codes ? `${codes} ${t(ALERT_SHORT[a?.level ?? 1])}` : t("Perturbation"), sub: a?.title ?? "" };
      }
      case "timetables":
        return first ? { head: `${first.line.code} · ${first.time ?? `${first.minutes} min`}`, sub: first.following?.length ? `${t("puis")} ${first.following.slice(0, 2).join(" · ")}` : first.station } : { head: t(meta.short), sub: t(meta.sub) };
      case "map":
        return { head: t(meta.short), sub: first?.station ?? t("Autour de vous") };
      case "weather": {
        const wx = v?.weather;
        return wx ? { head: `${Math.round(wx.temperature)}°`, sub: t(wx.precip ?? "Pas de pluie dans les 12 heures") } : { head: t(meta.short), sub: t(meta.sub) };
      }
      case "lastmetro":
        return { head: ctx.lastMetro ? `${t("Vers")} ${ctx.lastMetro.at}` : t(meta.short), sub: ctx.lastMetro?.on ? t("Rappel 30 min avant ✓") : t("Toucher : rappel 30 min avant") };
      case "walk": {
        const p = m.profile;
        const w = p?.station ? Math.max(1, p.walk_auto + p.walk_adjust) : null;
        return { head: w != null ? `${w} min` : t(meta.short), sub: t("Temps de marche") };
      }
      case "home": {
        const h = extra.home;
        if (h) return { head: `${h.min} min`, sub: `${t("Départ")} ${h.dep}${h.codes.length ? ` · ${h.codes.slice(0, 3).join(` ${t("puis")} `)}` : ""}` };
        return { head: t(meta.short), sub: homePlace?.name ?? t("L’itinéraire depuis là où vous êtes") };
      }
      case "share":
        return trip ? { head: t("En route"), sub: `${t("Arrivée")} ${trip.arr} · ${t("toucher pour partager")}` } : { head: t(meta.short), sub: t(meta.sub) };
      case "velib": {
        const b = extra.velib;
        return b ? { head: `${b.bikes} ${t(b.bikes > 1 ? "vélos" : "vélo")}`, sub: `${t("à")} ${b.m} m · ${b.docks} ${t(b.docks > 1 ? "places libres" : "place libre")}` } : { head: t(meta.short), sub: t(meta.sub) };
      }
      case "widgets": {
        const n = extra.widgets ?? 0;
        return n ? { head: `${n} ${t(n > 1 ? "posés" : "posé")}`, sub: t("Touchez pour en créer un") } : { head: t(meta.short), sub: t(meta.sub) };
      }
      default:
        return { head: t(meta.short), sub: t(meta.sub) };
    }
  };
  // en grand : un petit tableau (maquette « Grand (4 places) » : l'icône et le nom en haut, la réponse au milieu,
  // le détail en bas ; la carte remplit toute la tuile)
  const dot = (e: TransitEntry, d = 16, ring = false) => (
    <View key={e.id} style={[{ width: d, height: d, borderRadius: d / 2, backgroundColor: e.line.color ?? "#1C1C1E", alignItems: "center", justifyContent: "center" }, ring && { borderWidth: 2, borderColor: "#FFFFFF", width: d + 4, height: d + 4, borderRadius: d / 2 + 2 }]}>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: d * 0.56, lineHeight: d * 0.7, color: e.line.text_color ?? "#FFFFFF" }}>{e.line.code}</Text>
    </View>
  );
  const grandBody = (k: ShortcutKey) => {
    if (k === "leave" && first && first.leave != null) {
      const at = hm(Date.now() + Math.max(0, first.leave) * 60000);
      return (
        <>
          {first.leave <= 0 ? (
            <Text style={s.grandHead} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{t("Partez")}</Text>
          ) : (
            <Text style={s.grandBig} numberOfLines={1}>
              {String(first.leave)}
              <Text style={s.grandBigUnit}> min</Text>
            </Text>
          )}
          <Text style={s.grandFoot} numberOfLines={1}>{`${t("Partez à")} ${at} · ${first.line.code} ${first.station}`}</Text>
        </>
      );
    }
    if (k === "alerts" && lines.length) {
      const bad = lines.filter((e) => alertList.some((a) => a.line_codes?.includes(e.line.code)));
      const ok = lines.filter((e) => !bad.includes(e));
      const and = (xs: TransitEntry[]) => xs.map((e) => e.line.code).join(xs.length === 2 ? ` ${t("et")} ` : ", ");
      const level = alertList.find((a) => a.line_codes?.includes(bad[0]?.line.code ?? ""))?.level ?? 1;
      return (
        <>
          <View style={{ flexDirection: "row", gap: 4 }}>{lines.map((e) => dot(e, 16, true))}</View>
          <Text style={s.grandLines} numberOfLines={2}>
            {bad.length ? `${and(bad)} : ${t(ALERT_SHORT[level])}` : t("Trafic normal")}
            {bad.length && ok.length ? <Text style={{ opacity: 0.85, fontFamily: fonts.medium }}>{`\n${and(ok)} : ${t("normal")}`}</Text> : null}
          </Text>
        </>
      );
    }
    if (k === "timetables" && lines.length) {
      const two = lines.slice(0, 2);
      return (
        <>
          <View style={{ gap: 3 }}>
            {two.map((e) => (
              <View key={e.id} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                {dot(e, 14)}
                <Text style={s.grandLines} numberOfLines={1}>{[e.time, ...(e.following ?? []).slice(0, 1)].filter(Boolean).join(" · ")}</Text>
              </View>
            ))}
          </View>
          <Text style={[s.grandFoot, { opacity: 0.85 }]} numberOfLines={1}>{[...new Set(two.map((e) => e.station))].join(" · ")}</Text>
        </>
      );
    }
    const r = rich(k);
    return (
      <>
        <Text style={s.grandHead} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{r.head}</Text>
        <Text style={s.grandFoot} numberOfLines={1}>{r.sub}</Text>
      </>
    );
  };
  const solidTile = (k: ShortcutKey, still = false) => {
    const meta = shortcutMeta(k);
    const x = tile(k);
    const size = sizeOf(k);
    const ring = x.on && !still ? { borderWidth: 3, borderColor: colors.onSurface } : null;
    if (size === 2) {
      if (k === "map") {
        const place = m.device?.places?.[0]?.address ?? homeAddress(m.device);
        return (
          <View style={[s.solidTile, s.solidGrand, { backgroundColor: "#E9F0E6", padding: 0, overflow: "hidden" }, ring]}>
            {place ? (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <MiniMap at={{ lat: place.lat, lon: place.lon }} zoom={15} height={122} radius={0} labels={false} halo={false} />
              </View>
            ) : null}
            <View style={s.grandChip}>
              <Text style={s.grandChipText} numberOfLines={1}>{first?.station ?? t(x.title)}</Text>
            </View>
          </View>
        );
      }
      return (
        <View style={[s.solidTile, s.solidGrand, { backgroundColor: meta.tint }, ring]}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Lucide name={(x.icon ?? meta.icon) as any} size={20} color="#FFFFFF" />
            <Text style={s.grandTitle} numberOfLines={1}>{x.title}</Text>
          </View>
          {grandBody(k)}
        </View>
      );
    }
    if (size === 1) {
      const r = rich(k);
      return (
        <View style={[s.solidTile, s.solidWide, { backgroundColor: meta.tint }, ring]}>
          <Lucide name={(x.icon ?? meta.icon) as any} size={22} color="#FFFFFF" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.solidWideText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{r.head}</Text>
            <Text style={s.solidWideSub} numberOfLines={1}>{r.sub}</Text>
          </View>
        </View>
      );
    }
    return (
      <View style={[s.solidTile, { backgroundColor: meta.tint }, ring]}>
        <Lucide name={(x.icon ?? meta.icon) as any} size={24} color="#FFFFFF" />
      </View>
    );
  };
  // V11 suite, point 7 : la modification au doigt (comme iOS et HyperOS)
  const units2 = (k: ShortcutKey, size: number) => (size ? 2 : 1);
  const resize = (k: ShortcutKey, size: number, live: boolean) => {
    const cost = keys.reduce((n, x) => n + (x === k ? units2(x, size) : units(x)), 0);
    if (live && cost > MAX_SHORTCUTS) return false; // pendant le geste, jamais un voisin retiré : seulement au lever du doigt
    setSize(k, size as 0 | 1 | 2);
    return true;
  };
  useEffect(() => {
    if (editing) setTileAdd(openAdd, used < MAX_SHORTCUTS && rest.length > 0);
  }, [editing, used, rest.length, openAdd]);
  const cellOf = (k: ShortcutKey, still: boolean) => {
    const x = tile(k);
    const big = sizeOf(k) > 0;
    const off = !!ctx.offline && k === "alerts";
    const body = (
      <>
        <View ref={still ? undefined : (r: any) => { refs.current[k] = r; }} collapsable={false} style={[{ width: big ? "100%" : undefined }, off && { opacity: 0.35 }]}>
          {solidTile(k, still)}
        </View>
        {big ? null : <Text style={[s.solidLabel, off && { opacity: 0.4 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{x.title}</Text>}
      </>
    );
    if (still) return <View style={s.solidInner}>{body}</View>;
    return (
      <PressableScale testID={`phone-${k}`} disabled={off} onPress={x.onPress} onLongPress={() => lift(k)} scaleTo={0.94} style={s.solidInner}>
        {body}
      </PressableScale>
    );
  };
  return (
    <>
      <EditTiles
        keys={keys}
        editing={editing}
        testID={testID}
        style={s.solidRow}
        radius={15}
        cellStyle={(k) => ({ flex: sizeOf(k) ? 2 : 1, minWidth: 0 })}
        frameOf={(k, c) => (sizeOf(k) === 2 ? { x: 0, y: 0, w: c.w, h: 122 } : sizeOf(k) === 1 ? { x: 0, y: 0, w: c.w, h: 50 } : { x: (c.w - 50) / 2, y: 0, w: 50, h: 50 })}
        render={cellOf}
        onReorder={setKeys}
        onRemove={(k) => keys.length > 1 && setKeys(keys.filter((x) => x !== k))}
        canRemove={keys.length > 1}
        size={sizeOf}
        maxSize={2}
        onResize={resize}
        trailing={
          used < MAX_SHORTCUTS ? (
            <PressableScale testID={`${testID}-add`} onPress={openAdd} scaleTo={0.94} style={[s.solidCell, { flex: MAX_SHORTCUTS - used }]}>
              <View style={[s.solidTile, s.solidAdd, { borderColor: colors.border }]}>
                <Lucide name="plus" size={22} color={colors.muted} />
              </View>
              <Text style={[s.solidLabel, { color: colors.muted }]} numberOfLines={1}>{t("Ajouter")}</Text>
            </PressableScale>
          ) : null
        }
      />
      <LiftMenu
        anchor={menu}
        radius={15}
        tile={menu ? <View style={{ flex: 1 }}>{solidTile(menu.k, true)}</View> : null}
        canRemove={keys.length > 1}
        onClose={() => setMenu(null)}
        onSelect={(what) => {
          const k = menu!.k;
          setMenu(null);
          if (what === "change") setPicker({ replace: k });
          else if (what === "edit") startTileEdit("phone");
          else if (keys.length > 1) {
            haptic("select");
            setKeys(keys.filter((x) => x !== k));
          }
        }}
      />
      <Sheet visible={!!picker} title={t(picker?.replace ? "Changer de raccourci" : "Ajouter un raccourci")} onClose={() => setPicker(null)} testID="shortcut-picker">
        {rest.length ? (
          <Group>
            {rest.map((x) => (
              <Row key={x.key} testID={`shortcut-pick-${x.key}`} icon={x.icon} tint={x.tint} label={x.label} sub={x.sub} chevron={false} onPress={() => choose(x.key)} />
            ))}
          </Group>
        ) : null}
      </Sheet>
      {keys.includes("weather") ? <WeatherSheet visible={weather} onClose={() => setWeather(false)} cardBg={g.card} /> : null}
    </>
  );
}

// L'appui long : la page s'efface, la tuile reste à sa place un peu soulevée, le menu juste dessous (ou dessus s'il
// n'y a pas la place)
// V11 (D18, maquettes « sc3-* ») : sur le raccourci soulevé, un petit coin en bas à droite ; on le tire vers la droite
// pour l'agrandir (deux places), vers la gauche pour le réduire (un toucher fait l'un ou l'autre). Pas d'icônes qui
// tremblent, pas de badges. « Retirer » est grisé s'il ne reste qu'un raccourci.
export function LiftMenu({ anchor, tile, onSelect, onClose, resize, canRemove = true, radius }: { anchor: { x: number; y: number; w: number; h: number } | null; tile: React.ReactNode; onSelect: (what: "edit" | "change" | "remove") => void; onClose: () => void; resize?: { size: number; max: number; onChange: (size: 0 | 1 | 2) => void }; canRemove?: boolean; radius?: number }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const win = useWindowDimensions();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!anchor) return;
    a.setValue(reduceMotionNow() ? 1 : 0);
    Animated.timing(a, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [anchor, a]);
  const live = useRef(resize);
  live.current = resize;
  // V11 suite, point 7 : la tuile soulevée s'étire sous le doigt quand on tire son coin, puis tout se pose d'un ressort
  const stretch = useRef(new Animated.Value(0)).current;
  const anchorW = useRef(0);
  anchorW.current = anchor?.w ?? 0;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          const w = anchorW.current;
          stretch.setValue(Math.max(-w * 0.4, Math.min(g.dx + Math.max(0, g.dy) * 0.6, w * 1.1)));
        },
        onPanResponderRelease: (_e, g) => {
          const r = live.current;
          Animated.spring(stretch, { toValue: 0, useNativeDriver: false, speed: 18, bounciness: 6 }).start();
          if (!r) return;
          haptic("medium");
          const up = Math.max(0, g.dy) > 40 && r.size >= 1; // vers le bas : la tuile large devient grande
          let next = r.size;
          if (Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8) next = r.size >= r.max ? 0 : r.size + 1; // un toucher : la taille d'après
          else if (g.dx > 20 || up) next = Math.min(r.max, r.size + 1);
          else if (g.dx < -20) next = Math.max(0, r.size - 1);
          if (next !== r.size) r.onChange(next as 0 | 1 | 2);
        },
      }),
    [stretch],
  );
  if (!anchor) return null;
  const W = Math.max(Math.min(anchor.w, 260) + 40, 232);
  const H = 3 * 52;
  const left = Math.max(12, Math.min(anchor.x, win.width - W - 12));
  const below = anchor.y + anchor.h + 12 + H + 24 < win.height;
  const top = below ? anchor.y + anchor.h + 12 : Math.max(24, anchor.y - 12 - H);
  // V11 suite, point 7 (maquette « 12-flux ») : Modifier les raccourcis (le mode où l'on glisse et agrandit), Changer, Retirer
  const items: { key: "edit" | "change" | "remove"; label: string; icon: string; danger?: boolean }[] = [
    { key: "edit", label: "Modifier les raccourcis", icon: "grip" },
    { key: "change", label: "Changer", icon: "chevron-right" },
    { key: "remove", label: "Retirer", icon: "x", danger: true },
  ];
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} testID="shortcut-menu-backdrop">
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: g.page, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0, 0.86] }) }]} />
        <Animated.View
          pointerEvents="none"
          style={[s.lifted, radius != null && { borderRadius: radius }, { left: anchor.x, top: anchor.y, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }) }] }]}
        >
          <Animated.View style={{ width: Animated.add(anchor.w, stretch), height: anchor.h }}>{tile}</Animated.View>
        </Animated.View>
        {resize ? (
          <Animated.View
            {...pan.panHandlers}
            testID="shortcut-resize"
            accessibilityRole="button"
            accessibilityLabel={t(resize.size >= resize.max ? "Réduire" : "Agrandir")}
            style={[s.corner, { left: anchor.x + anchor.w - 18, top: anchor.y + anchor.h - 18, backgroundColor: scheme === "dark" ? "#3A3A3C" : "#FFFFFF", transform: [{ translateX: stretch }] }]}
          >
            <View style={[s.cornerMark, { borderColor: colors.brandPrimary }]} />
          </Animated.View>
        ) : null}
        <Animated.View
          testID="shortcut-menu"
          style={[
            s.menu,
            { left, top, width: W, backgroundColor: scheme === "dark" ? "#2C2C2E" : "#FFFFFF" },
            { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [below ? -8 : 8, 0] }) }, { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] },
          ]}
        >
          {items.map((o, i) => (
            <Pressable
              key={o.key}
              testID={`shortcut-menu-${o.key}`}
              onPress={() => (o.key === "remove" && !canRemove ? undefined : onSelect(o.key))}
              style={({ pressed }: { pressed: boolean }) => [s.menuItem, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }, pressed && { backgroundColor: colors.surfaceTertiary }, o.key === "remove" && !canRemove && { opacity: 0.35 }]}
            >
              <Text style={[s.menuLabel, o.danger && { color: "#FF3B30" }]} numberOfLines={1}>
                {t(o.label)}
              </Text>
              <Lucide name={o.icon as any} size={19} color={o.danger ? "#FF3B30" : colors.onSurface} />
            </Pressable>
          ))}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

export function PhoneCard({ icon, tint, title, sub, on, ring, onPress, onLongPress, testID, style }: { icon: string; tint: string; title: string; sub?: string; on?: boolean; ring?: string; onPress?: () => void; onLongPress?: () => void; testID: string; style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale testID={testID} onPress={onPress} onLongPress={onLongPress} disabled={!onPress && !onLongPress} scaleTo={0.96} style={[s.card, { backgroundColor: on ? tint : g.card }, ring ? { borderColor: ring } : null, style]}>
      <View style={[s.icon, { backgroundColor: on ? "rgba(255,255,255,0.25)" : tint }]}>
        <Lucide name={icon as any} size={18} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.title, on && { color: "#FFFFFF" }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {title}
        </Text>
        {sub ? (
          <Text style={[s.sub, on && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}

// « Météo de l'heure » : maintenant, la pluie à venir, puis les huit prochaines heures
export function WeatherSheet({ visible, onClose, cardBg }: { visible: boolean; onClose: () => void; cardBg: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const m = useMetro();
  const wx = m.v?.weather;
  return (
    <Sheet visible={visible} title={t("Météo de l’heure")} onClose={onClose} testID="weather-sheet">
      {wx ? (
        <View style={{ gap: 14, paddingBottom: 6 }}>
          <View style={s.wxNow}>
            <Lucide name={weatherIcon(wx.weather_code)} size={40} color={colors.onSurface} />
            <Text style={s.wxTemp}>{`${Math.round(wx.temperature)}°`}</Text>
            {wx.day ? <Text style={s.wxDay}>{`${wx.day.min}° / ${wx.day.max}°`}</Text> : null}
          </View>
          <Text style={s.wxRain}>{t(wx.precip ?? "Pas de pluie dans les 12 heures")}</Text>
          {wx.hourly?.length ? (
            <View style={[s.wxHours, { backgroundColor: cardBg }]} testID="weather-hours">
              {wx.hourly.slice(0, 8).map((h, i) => (
                <View key={i} style={s.wxHour}>
                  <Text style={s.wxLabel}>{h.label ?? ""}</Text>
                  <Lucide name={weatherIcon(h.weather_code)} size={20} color={colors.onSurface} />
                  <Text style={s.wxHourTemp}>{`${Math.round(h.temperature)}°`}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={s.wxRain}>{t("La météo arrive dès que l’objet a une adresse.")}</Text>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  solidRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  solidCell: { flex: 1, alignItems: "center", gap: 8 },
  solidInner: { width: "100%", alignItems: "center", gap: 8 },
  solidTile: { width: 50, height: 50, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  solidAdd: { borderWidth: 1.5, borderStyle: "dashed" },
  solidLabel: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface, opacity: 0.82, textAlign: "center" },
  cell: { flexBasis: "45%", flexGrow: 1, minWidth: 0 },
  card: { flexGrow: 1, minHeight: 62, borderRadius: radii.tile, borderWidth: 1.5, borderColor: "transparent", paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  add: { borderStyle: "dashed", backgroundColor: "transparent" },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  moveHint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, marginBottom: -2 },
  moveText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  moveCancel: { fontFamily: fonts.semibold, fontSize: 14.5, paddingVertical: 4, paddingLeft: 8 },
  corner: { position: "absolute", width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 6 },
  cornerMark: { width: 10, height: 10, borderRightWidth: 2.5, borderBottomWidth: 2.5, borderBottomRightRadius: 3, marginLeft: -2, marginTop: -2 },
  solidWide: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, width: "100%" },
  solidWideText: { fontFamily: fonts.semibold, fontSize: 15, color: "#FFFFFF" },
  solidWideSub: { fontFamily: fonts.regular, fontSize: 12, color: "rgba(255,255,255,0.9)" },
  solidGrand: { width: "100%", height: 122, alignItems: "stretch", justifyContent: "space-between", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16 },
  grandTitle: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 12, color: "#FFFFFF" },
  grandHead: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 34, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandBig: { fontFamily: fonts.bold, fontSize: 38, lineHeight: 40, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandBigUnit: { fontFamily: fonts.bold, fontSize: 14, color: "#FFFFFF" },
  grandFoot: { fontFamily: fonts.semibold, fontSize: 12, color: "#FFFFFF" },
  grandLines: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  grandChip: { position: "absolute", left: 8, bottom: 8, maxWidth: "85%", backgroundColor: "#FFFFFF", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  grandChipText: { fontFamily: fonts.semibold, fontSize: 12, color: "#000000" },
  lifted: { position: "absolute", borderRadius: radii.tile, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  menu: { position: "absolute", borderRadius: 14, overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  menuItem: { height: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  menuLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  wxNow: { flexDirection: "row", alignItems: "center", gap: 12 },
  wxTemp: { fontFamily: fonts.semibold, fontSize: 40, color: c.onSurface, fontVariant: ["tabular-nums"] },
  wxDay: { marginLeft: "auto", fontFamily: fonts.regular, fontSize: 16, color: c.muted, fontVariant: ["tabular-nums"] },
  wxRain: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  wxHours: { flexDirection: "row", borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6 },
  wxHour: { flex: 1, alignItems: "center", gap: 6 },
  wxLabel: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  wxHourTemp: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
