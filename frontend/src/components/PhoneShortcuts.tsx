// Les raccourcis de Mes transports (src/shortcuts.ts) : des carrés de couleur, le nom dessous.
// V11 suite n°2 (planches A à F, HyperOS 3) : une grille de 4 × 2 places (TileGrid) ; appui long : le raccourci se
// soulève et l'accueil devient flou ; on bouge sans lâcher pour le déplacer, ou on lâche pour le menu (Changer,
// Modifier l'accueil, Retirer) et l'arc de taille. « Ajouter » seulement dans « Modifier l'accueil ».
// Ce que fait chaque tuile vient de l'appli ; « Me prévenir » et « Trafic » dépendent de l'accueil, qui les passe dans
// `ctx`. Une tuile « allumée » (rappel prévu, message sur l'objet, mode nuit…) prend sa couleur.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleProp, StyleSheet, useWindowDimensions, View, ViewStyle } from "react-native";

import * as Location from "expo-location";

import { Alert, api, fetchJourney, homeAddress, Line, TransitEntry, VelibStation, weatherIcon } from "@/src/api";
import { badOf, ShortcutTile, TileData, tileBg } from "@/src/components/ShortcutTiles";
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
import { FULL_KEY, GRAND_KEY, HUGE_KEY, MAX_SHORTCUTS, POS_KEY, readPos, SHORTCUTS, ShortcutKey, shortcutAvailable, shortcutMeta, useShortcuts, useStoredList, WIDE_KEY, writePos } from "@/src/shortcuts";
import { shareActiveTrip, useActiveTrip } from "@/src/trip";
import { fonts, makeStyles, useTheme, radii, fs, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { TileGrid } from "@/src/components/TileGrid";
import { TilePicker } from "@/src/components/TilePicker";
import { canAddAt, phoneGridFor, resizeAt } from "@/src/tileGrid";
import { TimetableTileSheet } from "@/src/components/TimetableTileSheet";
import { useTimetableTile } from "@/src/timetableTile";
import { setTileAdd, tapOnFocusedTile, tilePressBlocked, useTileEdit } from "@/src/tileEdit";

// V14 (vidéo de Malo du 20/12, 19 h 07 : un appui très long ouvrait Fiches horaires en levant le doigt) : le bouton de
// la tuile a son propre « appui long », qui ne fait rien. Sa seule utilité : un appui long n'est plus jamais suivi d'un
// toucher au moment où le doigt se lève (le système le garantit, au lieu du délai de 0,7 s qui s'écoulait pendant que
// le doigt restait posé). L'appui long lui-même reste celui de la grille (menu, taille, déplacement).
const NO_LONG_PRESS = () => undefined;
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
type Extra = { home?: { min: number; dep: string; codes: string[]; lines?: Line[] } | null; velib?: { name: string; bikes: number; docks: number; m: number }[] | null; widgets?: number };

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
const SIZE_NAMES = ["Petit · 1 place", "Large · 2 places", "Grand · 4 places", "Tout le long · 8 places", "Très grand · 16 places"];
// V12.0.3 : seule la carte va « tout le long » (toute la largeur, deux rangées), comme sur la maquette
// V14 (HOR-05) : la tuile Horaires aussi, et jusqu'à « Très grand » (toute la largeur, quatre rangées)
const maxSizeOf = (k: ShortcutKey) => (k === "timetables" ? 4 : k === "map" ? 3 : 2);
export function PhoneShortcuts({ ctx = {}, testID = "phone-shortcuts", onToast }: { ctx?: ShortcutCtx; testID?: string; solid?: boolean; onToast?: (text: string, undo?: () => void) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const m = useMetro();
  // V13 (10/12) : le cadre ajusté — 12 points de marge, des cases carrées séparées de 10 points
  const win = useWindowDimensions();
  const [gw, setGw] = useState(() => win.width - 32 - 24);
  const cw = Math.max(40, (gw - 3 * 10) / 4);
  const [weather, setWeather] = useState(false);
  const [labo] = useLabo();
  const trip = useActiveTrip();
  const account = useAccount();
  // V14 (HOR-05) : la tuile Horaires (le tableau de ta gare) et sa feuille de réglage (A2)
  const [ttSheet, setTtSheet] = useState(false);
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
  const tt = useTimetableTile(m.device, keys.includes("timetables") || !!picker);
  const rest = SHORTCUTS.filter((x) => !keys.includes(x.key) && shortcutAvailable(x.key, labo));
  const choose = (k: ShortcutKey, size = 0) => {
    haptic("select");
    const was = picker?.replace;
    setPicker(null);
    if (was) {
      // même place, même taille
      const sz = Math.min(sizeOf(was), maxSizeOf(k)); // un autre raccourci à la place de la carte « tout le long » : Grand
      // la grille garde sa hauteur : un raccourci plus petit à la place d'un « Très grand » laisse ses voisins en place
      setKeys(keys.map((x) => (x === was ? k : x)));
      if (pos[was]) savePos({ ...pos, [k]: pos[was], [was]: undefined }); // V13 : le nouveau prend sa place
      saveWide(sz === 1 ? [...wide.filter((x) => x !== was && x !== k), k] : wide.filter((x) => x !== was && x !== k));
      saveGrand(sz === 2 ? [...grand.filter((x) => x !== was && x !== k), k] : grand.filter((x) => x !== was && x !== k));
      saveFull(sz === 3 ? [...full.filter((x) => x !== was && x !== k), k] : full.filter((x) => x !== was && x !== k));
      saveHuge(sz === 4 ? [...huge.filter((x) => x !== was && x !== k), k] : huge.filter((x) => x !== was && x !== k));
    } else {
      setKeys([...keys, k]);
      saveWide(size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k));
      saveGrand(size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k));
      saveFull(full.filter((x) => x !== k));
      saveHuge(huge.filter((x) => x !== k));
    }
  };
  const openAdd = useCallback(() => setPicker({}), []);

  const tile = (k: ShortcutKey): Tile => {
    const meta = shortcutMeta(k);
    switch (k) {
      case "timetables":
        return { title: t(meta.short), onPress: () => go(tt.href) };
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
        return { title: t(meta.short), onPress: () => (ctx.alerts ? ctx.alerts.onOpen() : go("/carte?want=lines")) }; // V13 (11/12) : toujours l'info trafic, même quand tout roule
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
  const [hugeRaw, saveHuge] = useStoredList(HUGE_KEY, []);
  const huge = hugeRaw as ShortcutKey[];
  // V13 (point 11) : la place posée à la main de chaque raccourci (cases vides comprises)
  const [posRaw, savePosRaw] = useStoredList(POS_KEY, []);
  const pos = readPos(posRaw) as Partial<Record<ShortcutKey, { c: number; r: number }>>;
  const savePos = (o: Partial<Record<ShortcutKey, { c: number; r: number }>>) => savePosRaw(writePos(o));
  const sizeOf = (k: ShortcutKey): 0 | 1 | 2 | 3 | 4 =>
    huge.includes(k) && k === "timetables" ? 4 : full.includes(k) && (k === "map" || k === "timetables") ? 3 : grand.includes(k) ? 2 : wide.includes(k) ? 1 : 0;
  // V14 (HOR-05) : la grille grandit avec ses grandes tuiles (les autres raccourcis gardent leurs 8 places)
  const gridFor = (sz: (k: ShortcutKey) => number) => phoneGridFor(keys.map(sz));
    // V11 suite n°2, point 1 (bug 7) et planche D : jamais un voisin retiré en douce ; la grille ne demande qu'une taille qui tient
  const setSize = (k: ShortcutKey, size: 0 | 1 | 2 | 3 | 4) => {
    // V13 (point 11) : après un changement de taille, chacun garde la place où on le voit
    // V13 (09/12) : le raccourci agrandi reste où il est, ce sont les voisins qui se poussent
    if (size > maxSizeOf(k)) return false;
    const next = resizeAt(keys, sizeOf, gridFor((x) => (x === k ? size : sizeOf(x))), pos, k, size);
    if (!next) return false;
    savePos(next);
    saveWide(size === 1 ? [...wide.filter((x) => x !== k), k] : wide.filter((x) => x !== k));
    saveGrand(size === 2 ? [...grand.filter((x) => x !== k), k] : grand.filter((x) => x !== k));
    saveFull(size === 3 ? [...full.filter((x) => x !== k), k] : full.filter((x) => x !== k));
    saveHuge(size === 4 ? [...huge.filter((x) => x !== k), k] : huge.filter((x) => x !== k));
    return true;
  };
  // ce qu'un raccourci agrandi dit tout de suite (maquette « Un raccourci agrandi montre plus », validée)
  const first = (v?.transit ?? []).find((e) => e.visible !== false && e.state === "ok" && e.minutes != null);
  const lines = (v?.transit ?? []).filter((e) => e.visible !== false).slice(0, 3);
  const alertList = ctx.alerts?.list ?? [];
  const homePlace = m.device?.places?.find((x) => x.icon === "house") ?? m.device?.places?.[0];
  const homeAddr = homePlace?.address ?? homeAddress(m.device);
  const wantHome = (keys.includes("home") || !!picker) && !!homeAddr;
  const wantVelib = keys.includes("velib") || !!picker;
  const wantWidgets = keys.includes("widgets") || !!picker;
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
        const rides = (j?.legs ?? []).flatMap((l) => (l.kind === "ride" ? [l.line as Line] : []));
        if (alive) setExtra((x) => ({ ...x, home: j ? { min: j.minutes, dep: j.dep, codes, lines: rides } : null }));
      } else if (alive) setExtra((x) => ({ ...x, home: null }));
      const at = me ?? homeAddr;
      if (wantVelib && at) {
        const r = await cached(`velib:${at.lat.toFixed(3)}:${at.lon.toFixed(3)}`, 60000, () => api<{ demo: boolean; stations: VelibStation[] }>(`/velib/nearby?lat=${at.lat}&lon=${at.lon}`)).catch(() => null);
        const near = (r && !r.demo ? r.stations ?? [] : []).filter((st) => (st.distance_m ?? 0) < 1500).slice(0, 3);
        if (alive) setExtra((x) => ({ ...x, velib: near.length ? near.map((st) => ({ name: st.name, bikes: st.mechanical + st.ebike, docks: st.docks, m: st.distance_m ?? 0 })) : null }));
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
  // V11 suite n°2 : « + » n'existe que dans « Modifier l'accueil » (TileGrid) ; il reste une place pour un petit ?
  const roomFor = (size: number) => canAddAt(keys, sizeOf, size, gridFor(sizeOf), "__new" as ShortcutKey, pos);
  useEffect(() => {
    if (editing) setTileAdd(openAdd, roomFor(0) && rest.length > 0);
  }, [editing, keys.join("|"), wide.join("|"), grand.join("|"), posRaw.join("|"), rest.length, openAdd]); // eslint-disable-line react-hooks/exhaustive-deps
  // V13 (10/12, catalogue validé) : chaque raccourci est une case gris clair qui remplit sa place, son nom dedans
  const tdata: TileData = {
    first,
    entries: (v?.transit ?? []).filter((e) => e.visible !== false && e.state === "ok"),
    alerts: alertList,
    lastMetro: ctx.lastMetro ? { at: ctx.lastMetro.at, on: ctx.lastMetro.on } : undefined,
    weather: (v?.weather as TileData["weather"]) ?? null,
    home: extra.home ?? null,
    homeName: homePlace?.name,
    velib: extra.velib ?? null,
    widgets: extra.widgets,
    walkStation: typeof (m.profile as any)?.station === "string" ? (m.profile as any).station : ((m.profile as any)?.station?.name ?? null),
    trip: trip ? { arr: trip.arr, lines: trip.lines as Line[] } : null,
    mapAt: (m.device?.places?.[0]?.address ?? homeAddress(m.device)) || null,
    mapLabel: first?.station,
    cell: cw,
    tt: tt.data,
  };
  // V14 (point 8) : le dessin suit la taille VISÉE sous le doigt (celle que la grille passe pendant le geste), pas la
  // taille enregistrée (qui ne change qu'au lâcher) : avant, le raccourci gardait son ancien dessin, recadré, jusqu'au lâcher
  const cellOf = (k: ShortcutKey, size: number = sizeOf(k)) => {
    const x = tile(k);
    const off = !!ctx.offline && k === "alerts";
    // V14 (point 2, maquette « Un souci ») : en cas de souci sur une de tes lignes, la tuile Trafic prend un fond orange
    // (rouge si une ligne est coupée), en même temps que la ligne dans Mes lignes
    const bad = k === "alerts" && !off ? badOf(tdata) : null;
    const warnBg = bad?.color ? bad.color + (scheme === "dark" ? "33" : "1F") : null;
    return (
      <PressableScale testID={`phone-${k}`} accessibilityRole="button" accessibilityLabel={t(k === "leave" ? (ctx.leave?.sub ?? x.title) : x.title)} disabled={off} onLongPress={NO_LONG_PRESS} onPress={() => (tilePressBlocked() ? void tapOnFocusedTile() : (pressed.current = cellRefs.current[k] ?? null, x.onPress()))} scaleTo={0.96} style={{ width: "100%", height: "100%" }}>
        <View ref={(r) => void (cellRefs.current[k] = r)} collapsable={false} style={[s.cellBox, { backgroundColor: warnBg ?? tileBg(colors, scheme === "dark") }, off && { opacity: 0.35 }]}>
          <ShortcutTile k={k} size={size} d={tdata} title={k === "leave" ? (ctx.leave?.sub ?? x.title) : x.title} />
        </View>
      </PressableScale>
    );
  };
  const remove = (k: ShortcutKey) => {
    if (keys.length <= 1) return;
    const before = { keys, wide, grand, full, huge };
    setKeys(keys.filter((x) => x !== k));
    onToast?.(`${t(shortcutMeta(k).short)} ${t("retiré")}`, () => {
      save([...before.keys, ...all.filter((x) => !shortcutAvailable(x, labo))]);
      saveWide(before.wide);
      saveGrand(before.grand);
      saveFull(before.full);
      saveHuge(before.huge);
    });
  };
  const items = rest.length || picker ? SHORTCUTS.filter((x) => shortcutAvailable(x.key, labo)).map((x) => ({ key: x.key, label: x.short, icon: x.icon, tint: x.tint })) : [];
  return (
    <>
      <View style={{ paddingHorizontal: 12 }} onLayout={(e) => setGw(Math.round(e.nativeEvent.layout.width - 24))}>
      <TileGrid
        owner="phone"
        keys={keys}
        spec={gridFor(sizeOf)}
        specOf={gridFor}
        canSettings={(k) => k === "timetables"}
        onSettings={() => setTtSheet(true)}
        rowH={cw}
        gapX={10}
        gapY={10}
        radius={12}
        sizeOf={sizeOf}
        render={(k, size) => cellOf(k, size)}
        frameOf={(_size, w, h) => ({ x: 0, y: 0, w, h })}
        onOrder={setKeys}
        pos={pos}
        onPlace={savePos}
        onSize={(k, n) => void setSize(k, n as 0 | 1 | 2 | 3 | 4)}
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
      <TimetableTileSheet
        visible={ttSheet}
        onClose={() => setTtSheet(false)}
        size={sizeOf("timetables")}
        onSize={(n) => setSize("timetables", n)}
        data={tdata}
        cell={cw}
      />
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
        cell={cw}
        gap={10}
        tileBg={tileBg(colors, scheme === "dark")}
        renderTile={(k, size) => <ShortcutTile k={k as ShortcutKey} size={size} d={tdata} title={t(shortcutMeta(k as ShortcutKey).short)} />}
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
        <Lucide name={icon as any} size={18} color={ink.white} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.title, on && { color: ink.white }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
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
  cellBox: { width: "100%", height: "100%", borderRadius: radii.chip, overflow: "hidden" },
  solidTile: { width: 50, height: 50, borderRadius: radii.tile, alignItems: "center", justifyContent: "center" },
  solidAdd: { borderWidth: 1.5, borderStyle: "dashed" },
  solidLabel: { fontFamily: fonts.medium, fontSize: fs.small, color: c.onSurface, opacity: 0.82, textAlign: "center" },
  cell: { flexBasis: "45%", flexGrow: 1, minWidth: 0 },
  card: { flexGrow: 1, minHeight: 62, borderRadius: radii.tile, borderWidth: 1.5, borderColor: "transparent", paddingVertical: 12, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  add: { borderStyle: "dashed", backgroundColor: "transparent" },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.semibold, fontSize: fs.body, lineHeight: 20, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  moveHint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, marginBottom: -2 },
  moveText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  moveCancel: { fontFamily: fonts.semibold, fontSize: fs.text, paddingVertical: 4, paddingLeft: 8 },
  corner: { position: "absolute", width: 30, height: 30, borderRadius: radii.round, alignItems: "center", justifyContent: "center", shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 6 },
  cornerMark: { width: 10, height: 10, borderRightWidth: 2.5, borderBottomWidth: 2.5, borderBottomRightRadius: 3, marginLeft: -2, marginTop: -2 },
  solidWide: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, width: "100%" },
  solidWideText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white },
  solidWideSub: { fontFamily: fonts.regular, fontSize: fs.small, color: "rgba(255,255,255,0.9)" },
  solidGrand: { width: "100%", height: GRAND_H, alignItems: "stretch", justifyContent: "space-between", paddingVertical: 10, paddingHorizontal: 12, borderRadius: radii.tile },
  grandTitle: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: fs.small, color: ink.white },
  grandHead: { fontFamily: fonts.bold, fontSize: fs.large, lineHeight: 34, color: ink.white, fontVariant: ["tabular-nums"] },
  grandBig: { fontFamily: fonts.bold, fontSize: 38, lineHeight: 40, color: ink.white, fontVariant: ["tabular-nums"] },
  grandBigUnit: { fontFamily: fonts.bold, fontSize: fs.text, color: ink.white },
  grandFoot: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.white },
  grandLines: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: fs.small, lineHeight: 17, color: ink.white, fontVariant: ["tabular-nums"] },
  grandChip: { position: "absolute", left: 8, bottom: 8, maxWidth: "85%", backgroundColor: ink.white, borderRadius: radii.chip, paddingHorizontal: 8, paddingVertical: 3 },
  grandChipText: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.black },
  lifted: { position: "absolute", borderRadius: radii.tile, shadowColor: ink.black, shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  menu: { position: "absolute", borderRadius: radii.tile, overflow: "hidden", shadowColor: ink.black, shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 },
  menuItem: { height: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  menuLabel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  wxNow: { flexDirection: "row", alignItems: "center", gap: 12 },
  wxTemp: { fontFamily: fonts.semibold, fontSize: 40, color: c.onSurface, fontVariant: ["tabular-nums"] },
  wxDay: { marginLeft: "auto", fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, fontVariant: ["tabular-nums"] },
  wxRain: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted },
  wxHours: { flexDirection: "row", borderRadius: radii.card, paddingVertical: 12, paddingHorizontal: 6 },
  wxHour: { flex: 1, alignItems: "center", gap: 6 },
  wxLabel: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  wxHourTemp: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
