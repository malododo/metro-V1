// Les raccourcis de Mes transports (src/shortcuts.ts) : des carrés de couleur, le nom dessous.
// V11 suite n°2 (planches A à F, HyperOS 3) : une grille de 4 × 2 places (TileGrid) ; appui long : le raccourci se
// soulève et l'accueil devient flou ; on bouge sans lâcher pour le déplacer, ou on lâche pour le menu (Changer,
// Modifier l'accueil, Retirer) et l'arc de taille. « Ajouter » seulement dans « Modifier l'accueil ».
// Ce que fait chaque tuile vient de l'appli ; « Me prévenir » et « Trafic » dépendent de l'accueil, qui les passe dans
// `ctx`. Une tuile « allumée » (rappel prévu, message sur l'objet, mode nuit…) prend sa couleur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import * as Location from "expo-location";

import { Alert, api, fetchJourney, homeAddress, TransitEntry, VelibStation, weatherIcon } from "@/src/api";
import { placedWidgets } from "@/src/widget";
import { hm } from "@/src/agenda";
import { MapSnapshot } from "@/src/components/MapSnapshot";
import { openFrom } from "@/src/components/OpenFrom";
import { Group, Row, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useAccount } from "@/src/account";
import { useLabo } from "@/src/labo";
import { FULL_KEY, GRAND_KEY, MAX_SHORTCUTS, POS_KEY, readPos, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts, useStoredList, WIDE_KEY, writePos } from "@/src/shortcuts";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { TileGrid } from "@/src/components/TileGrid";
import { TilePicker } from "@/src/components/TilePicker";
import { canAddAt, PHONE_GRID, resizeAt } from "@/src/tileGrid";
import { setTileAdd, tilePressBlocked, useTileEdit } from "@/src/tileEdit";
import { haptic } from "@/src/a11y";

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
// V11 suite n°2 (planches A à F) : la grille de 4 × 2 places, les gestes de HyperOS 3 (TileGrid)
export const PHONE_ROW_H = 76;
export const PHONE_GAP_Y = 12;
export const GRAND_H = PHONE_ROW_H + PHONE_GAP_Y + 50;
const SIZE_NAMES = ["Petit · 1 place", "Large · 2 places", "Grand · 4 places", "Tout le long · 8 places"];
// V12.0.3 : seule la carte va « tout le long » (toute la largeur, deux rangées), comme sur la maquette
const maxSizeOf = (k: ShortcutKey) => (k === "map" ? 3 : 2);
export function PhoneShortcuts({ ctx = {}, testID = "phone-shortcuts", onToast }: { ctx?: ShortcutCtx; testID?: string; solid?: boolean; onToast?: (text: string, undo?: () => void) => void }) {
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
    // V11 suite n°2 : la grille anime elle-même (ressort sur le fil de l'affichage)
    save([...list, ...all.filter((k) => !shortcutAvailable(k, labo))]);
  };
  const edit = useTileEdit();
  const editing = edit.owner === "phone";
  const v = m.v;
  // V12 (point 18) : une page ouverte depuis un raccourci grandit depuis sa place (OpenFrom), et y revient en fermant
  const pressed = useRef<any>(null);
  const cellRefs = useRef<Record<string, any>>({});
  const go = (to: string) => openFrom(pressed.current, (u) => router.push(u as any), to);
  const tap = (f: () => void) => () => {
    haptic("select");
    f();
  };
  const [picker, setPicker] = useState<{ replace?: ShortcutKey } | null>(null);
  const rest = SHORTCUTS.filter((x) => !keys.includes(x.key) && shortcutAvailable(x.key, labo));
  const choose = (k: ShortcutKey, size = 0) => {
    haptic("select");
    const was = picker?.replace;
    setPicker(null);
    if (was) {
      // même place, même taille
      const sz = Math.min(sizeOf(was), maxSizeOf(k)); // un autre raccourci à la place de la carte « tout le long » : Grand
      setKeys(keys.map((x) => (x === was ? k : x)));
      if (pos[was]) savePos({ ...pos, [k]: pos[was], [was]: undefined }); // V13 : le nouveau prend sa place
      saveWide(sz === 1 ? [...wide.filter((x) => x !== was && x !== k), k] : wide.filter((x) => x !== was && x !== k));
      saveGrand(sz === 2 ? [...grand.filter((x) => x !== was && x !== k), k] : grand.filter((x) => x !== was && x !== k));
      saveFull(sz === 3 ? [...full.filter((x) => x !== was && x !== k), k] : full.filter((x) => x !== was && x !== k));
    } else {
      setKeys([...keys, k]);
      saveWide(size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k));
      saveGrand(size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k));
      saveFull(full.filter((x) => x !== k));
    }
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
  const [fullRaw, saveFull] = useStoredList(FULL_KEY, []);
  const full = fullRaw as ShortcutKey[];
  // V13 (point 11) : la place posée à la main de chaque raccourci (cases vides comprises)
  const [posRaw, savePosRaw] = useStoredList(POS_KEY, []);
  const pos = readPos(posRaw) as Partial<Record<ShortcutKey, { c: number; r: number }>>;
  const savePos = (o: Partial<Record<ShortcutKey, { c: number; r: number }>>) => savePosRaw(writePos(o));
  const sizeOf = (k: ShortcutKey): 0 | 1 | 2 | 3 => (full.includes(k) && k === "map" ? 3 : grand.includes(k) ? 2 : wide.includes(k) ? 1 : 0);
    // V11 suite n°2, point 1 (bug 7) et planche D : jamais un voisin retiré en douce ; la grille ne demande qu'une taille qui tient
  const setSize = (k: ShortcutKey, size: 0 | 1 | 2 | 3) => {
    // V13 (point 11) : après un changement de taille, chacun garde la place où on le voit
    // V13 (09/12) : le raccourci agrandi reste où il est, ce sont les voisins qui se poussent
    const next = resizeAt(keys, sizeOf, PHONE_GRID, pos, k, size);
    if (!next) return;
    savePos(next);
    saveWide(size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k));
    saveGrand(size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k));
    saveFull(size === 3 ? [...full.filter((x) => x !== k), k] : full.filter((x) => x !== k));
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
    // V12 (point 1) : le raccourci Carte montre la photo de la vraie carte (MapSnapshot) — en Grand (2×2) et « Tout le
    // long » (V12.0.3) : en Petit, un bout de carte ne veut rien dire, c'est l'icône comme les autres
    if (k === "map" && size >= 2) {
      const place = m.device?.places?.[0]?.address ?? homeAddress(m.device);
      return (
        <View style={[s.solidTile, s.solidGrand, { backgroundColor: "#E9F0E6", padding: 0, paddingVertical: 0, paddingHorizontal: 0, overflow: "hidden", justifyContent: "flex-end" }, ring]}>
          {place ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <MapSnapshot at={{ lat: place.lat, lon: place.lon }} height={GRAND_H} />
            </View>
          ) : null}
          <View style={s.grandChip}>
            <Text style={s.grandChipText} numberOfLines={1}>{first?.station ?? t(x.title)}</Text>
          </View>
        </View>
      );
    }
    if (size === 2) {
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
  // V11 suite n°2 : « + » n'existe que dans « Modifier l'accueil » (TileGrid) ; il reste une place pour un petit ?
  const roomFor = (size: number) => canAddAt(keys, sizeOf, size, PHONE_GRID, "__new" as ShortcutKey, pos);
  useEffect(() => {
    if (editing) setTileAdd(openAdd, roomFor(0) && rest.length > 0);
  }, [editing, keys.join("|"), wide.join("|"), grand.join("|"), posRaw.join("|"), rest.length, openAdd]); // eslint-disable-line react-hooks/exhaustive-deps
  const cellOf = (k: ShortcutKey) => {
    const x = tile(k);
    const big = sizeOf(k) > 0;
    const off = !!ctx.offline && k === "alerts";
    return (
      <PressableScale testID={`phone-${k}`} disabled={off} onPress={() => (tilePressBlocked() ? undefined : (pressed.current = cellRefs.current[k] ?? null, x.onPress()))} scaleTo={0.94} style={s.solidInner}>
        <View ref={(r) => void (cellRefs.current[k] = r)} collapsable={false} style={[{ width: big ? "100%" : undefined }, off && { opacity: 0.35 }]}>
          {solidTile(k)}
        </View>
        {big ? null : <Text style={[s.solidLabel, off && { opacity: 0.4 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{x.title}</Text>}
      </PressableScale>
    );
  };
  const remove = (k: ShortcutKey) => {
    if (keys.length <= 1) return;
    const before = { keys, wide, grand };
    setKeys(keys.filter((x) => x !== k));
    onToast?.(`${t(shortcutMeta(k).short)} ${t("retiré")}`, () => {
      save([...before.keys, ...all.filter((x) => !shortcutAvailable(x, labo))]);
      saveWide(before.wide);
      saveGrand(before.grand);
    });
  };
  const items = rest.length || picker ? SHORTCUTS.filter((x) => shortcutAvailable(x.key, labo)).map((x) => ({ key: x.key, label: x.short, icon: x.icon, tint: x.tint })) : [];
  return (
    <>
      <View style={{ paddingHorizontal: 14 }}>
      <TileGrid
        owner="phone"
        keys={keys}
        spec={PHONE_GRID}
        rowH={PHONE_ROW_H}
        gapX={10}
        gapY={PHONE_GAP_Y}
        radius={15}
        sizeOf={sizeOf}
        render={(k) => cellOf(k)}
        frameOf={(size, w, h) => (size >= 2 ? { x: 0, y: 0, w, h: h - (PHONE_ROW_H - 50) } : size === 1 ? { x: 0, y: 0, w, h: 50 } : { x: (w - 50) / 2, y: 0, w: 50, h: 50 })}
        onOrder={setKeys}
        pos={pos}
        onPlace={savePos}
        onSize={(k, n) => setSize(k, n as 0 | 1 | 2 | 3)}
        maxSizeOf={maxSizeOf}
        onRemove={remove}
        onChange={(k) => setPicker({ replace: k })}
        onAdd={openAdd}
        canRemove={keys.length > 1}
        sizeName={(n) => t(SIZE_NAMES[n] ?? SIZE_NAMES[0])}
        addSlots="all"
        canAddMore={roomFor(0) && rest.length > 0}
        testID={testID}
      />
      </View>
      <TilePicker
        visible={!!picker}
        mode={picker?.replace ? "change" : "add"}
        changing={picker?.replace ? t(shortcutMeta(picker.replace).short) : undefined}
        items={items}
        present={keys}
        look="squares"
        sizes={() => [0, 1, 2].map((n) => ({ value: n, label: ["Petit", "Large", "Grand"][n], ok: roomFor(n) }))}
        onPick={(k, size) => choose(k as ShortcutKey, size)}
        onClose={() => setPicker(null)}
        testID="shortcut-picker"
      />
      {keys.includes("weather") ? <WeatherSheet visible={weather} onClose={() => setWeather(false)} cardBg={g.card} /> : null}
    </>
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
  solidGrand: { width: "100%", height: GRAND_H, alignItems: "stretch", justifyContent: "space-between", paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16 },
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
