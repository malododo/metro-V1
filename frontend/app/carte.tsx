// La carte (8.0, refaite en 9.0) : chercher une station ou un lieu en le voyant, comme sur un plan. On glisse, on pince ;
// les stations apparaissent avec la couleur de leurs lignes ; on en touche une. Un appui long pose une épingle n'importe
// où. 9.0 : une vraie carte vectorielle (VectorMap : nette, les noms partout, fluide) ; l'ancienne carte en images
// (TileMap) reste en secours si le téléphone ne peut pas l'afficher.
// 10.0 : le style « Plans » (src/map/style.ts), les tracés des lignes à leurs couleurs avec les grandes correspondances,
// et le bouton Calques (src/map/LayersSheet.tsx : type de carte, Métro / RER / Tram / Bus / Vélib', détail), qui
// remplace les pastilles de modes ; les choix sont gardés dans le téléphone.
//   want=lines : ajouter une ligne à l'écran (la station → ses lignes → la direction), depuis Mes départs
//   want=place : choisir un lieu (une adresse, un point) ; want=any : un lieu ou une station (itinéraire)
//   for=timetable (avec want=lines) : la ligne touchée ouvre sa fiche horaire au lieu d'être ajoutée (Fiches horaires)
//   layer=velib : les stations Vélib' affichées pour cette visite (raccourci « Vélib' autour »), sans changer les calques
import Lucide from "@react-native-vector-icons/lucide";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { type Hit, type Mine, mergeHits } from "@/src/placeSearch";
import { SearchResults } from "@/src/components/SearchResults";
import { ActivityIndicator, Animated, Easing, Keyboard, Linking, PanResponder, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddressResult, api, Device, fetchMapStops, homeAddress, Line, MapStop, MODE_LABEL, placeIcon, reverseAddress, searchAddress, searchStations, SearchStation, TransitMode, useDevice } from "@/src/api";
import { useQuery } from "@tanstack/react-query";
import { screenLines } from "@/src/components/LineSheet";
import { useLabo } from "@/src/labo";
import type { MovingTrain, NearStops } from "@/src/map/bridge";
import { useMetro } from "@/src/useMetro";
import { StationSheet } from "@/src/components/StationSheet";
import { LatLon, MapMarker, Region, TileMap } from "@/src/components/TileMap";
import { TappedStop, VectorMap, VectorStop } from "@/src/components/VectorMap";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PressableScale, Segmented } from "@/src/components/ui";
import { Sheet } from "@/src/components/Sheet";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { getLang, t } from "@/src/i18n";
import { satelliteHere, velibHere } from "@/src/map/style";
import { DeepSheet, LineSheet, liveState, PanelBody, RameSheet, RideBar, RideStops, useRames } from "@/src/map/RamesUi";
import type { Rame } from "@/src/map/rames";
import { FpsMeter } from "@/src/map/FpsMeter";
import { FollowBar, lineKey, MapLine } from "@/src/map/LinesUi";
import { LayersSheet, useMapLook } from "@/src/map/LayersSheet";
import { useMapPrefs } from "@/src/map/mapPrefs";
import { haversine } from "@/src/geo";
import { freshPosition, within } from "@/src/position";
import { notePerf } from "@/src/perf";
import { useNetDown } from "@/src/netState";
import { lineRank, TRAIN_GROUP_LABEL, trainGroup } from "@/src/trainGroup";
import { answerPick, MapPick } from "@/src/mapPick";
import { requestCarte } from "@/src/map/carteStore";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { useBackInside } from "@/src/backStack";
import { usePlaceTimes } from "@/src/placeTimes";
import { DUR, EASE, move, spring, SPRING } from "@/src/motion";
import { quiet } from "@/src/quiet";

const STOPS_FROM = 13.5; // en dessous, trop d'arrêts : on invite à zoomer (carte en images)
const HUBS_FROM = 10; // carte vectorielle : les grandes correspondances se montrent dès ce zoom (src/map/style.ts, qh-hub)
const STATIONS_FROM = 12.4; // carte vectorielle : les stations se montrent dès ce zoom (les grandes correspondances avant)
const PARIS = { lat: 48.8566, lon: 2.3522 };
const HEAVY: TransitMode[] = ["metro", "rer", "train", "tram"];
// une grande correspondance : au moins deux lignes lourdes différentes (comme le serveur, backend/lines.py › is_hub)
const isHub = (lines: Line[]) => new Set((lines ?? []).filter((l) => HEAVY.includes(l.mode as TransitMode)).map((l) => `${l.mode}:${l.code}`)).size >= 2;
const km = (m: number) => (m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

type Sel = { kind: "stop"; stop: MapStop; at?: LatLon } | { kind: "pin"; at: LatLon; address: AddressResult | null } | null;

// 10.0 (Labo, « Rame en mouvement ») : la prochaine rame de chaque ligne suivie, posée sur le tracé en amont de sa
// station, à la distance que la rame parcourt en ce qu'il reste de minutes (vitesse moyenne du mode, arrêts compris) ;
// elle glisse toutes les 5 secondes, jusqu'à la station. C'est une estimation : le temps réel donne l'heure de passage,
// pas la position des rames.
const SPEED_M_PER_MIN: Record<string, number> = { metro: 450, rer: 750, train: 900, transilien: 800, tram: 300, bus: 250 };
function useMovingTrains(device: Device | undefined, visible = true): MovingTrain[] | undefined {
  const [labo] = useLabo();
  const m = useMetro();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!labo.moving_train || !visible) return; // carte cachée (V11, Q06) : elle ne travaille pas
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [labo.moving_train, visible]);
  const lines = new Map(screenLines(device).map((l) => [l.id, l]));
  const at = (m.v?.clock?.epoch ?? now / 1000) * 1000; // l'heure à laquelle les minutes ont été calculées
  const out: MovingTrain[] = [];
  for (const e of labo.moving_train ? (m.v?.transit ?? []) : []) {
    const l = lines.get(e.id);
    if (!l || e.state !== "ok" || e.minutes == null || e.visible === false || !l.station.lat) continue;
    const left = Math.max(0, e.minutes - (now - at) / 60000);
    if (left > 20) continue; // trop loin pour être utile sur la carte
    out.push({
      id: e.id,
      line: l.line.id,
      color: l.line.color || "#0A84FF",
      label: l.line.code,
      st: { lat: l.station.lat, lon: l.station.lon },
      back: left * (SPEED_M_PER_MIN[l.line.mode ?? "metro"] ?? 400),
      dest: e.destination || l.direction || "",
      ms: 4800,
    });
  }
  const key = JSON.stringify(out);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => out, [key]); // le même envoi tant que rien ne bouge (pas à chaque rendu de la carte)
  return labo.moving_train ? list : undefined;
}

// V11 (M03) : en revenant sur la carte, la même position et le même zoom qu'en la quittant (tant que l'appli est ouverte)
let lastView: { center: LatLon; zoom: number } | null = null;

// V11 (Q06) : la carte reste vivante. La route /carte n'affiche qu'une place vide ; la vraie carte (CarteView) est posée
// au-dessus de l'appli par CarteHost (src/map/CarteHost.tsx), une seule fois, puis cachée quand on la quitte et montrée
// de nouveau quand on revient : pas de page de carte à relancer, les lignes sont déjà là, même endroit, même zoom.
export type CarteParams = { want?: string; place?: string; lat?: string; lon?: string; title?: string; for?: string; layer?: string; pick?: string };

export default function CartePlaceholder() {
  const { colors } = useTheme();
  useEffect(() => requestCarte(), []);
  return <View style={{ flex: 1, backgroundColor: colors.surface }} testID="carte-place" />;
}

export function CarteView({ params, visible: onScreen }: { params: CarteParams; visible: boolean }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const want = (params.want as "lines" | "place" | "any") || "lines";
  // V13 (11/12, Malo : « Choisir sur la carte » doit faire seulement ce qu'on a demandé) : la carte ouverte pour choisir
  // (une ligne à ajouter, une station pour les horaires, un lieu, un départ ou une arrivée) n'a plus les boutons de la
  // carte normale : une barre en bas (ce qu'on choisit, chercher, Annuler), et une station touchée va droit au choix
  const pick = want !== "lines" || params.pick === "1" || params.for === "timetable";
  const { data: device } = useDevice();
  const trains = useMovingTrains(device, onScreen);
  const places = device?.places ?? [];
  const place0 = places.find((p) => p.id === params.place) ?? null;
  const [placeId, setPlaceId] = useState<string | null>(null); // le lieu d'où l'on part (sinon le plus proche de la station)
  const start = useMemo<LatLon>(() => {
    if ((globalThis as any).__MAPSTART) return (globalThis as any).__MAPSTART; // aperçus (captures)
    if (params.lat && params.lon) return { lat: Number(params.lat), lon: Number(params.lon) };
    if (lastView && !params.place) return lastView.center;
    const a = place0?.address ?? homeAddress(device);
    return a ? { lat: a.lat, lon: a.lon } : PARIS;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const map = useRef<{ flyTo: (p: LatLon, zoom?: number) => void; region: () => Region; rotateTo?: (bearing: number, at?: LatLon) => void }>(null);
  const [vector, setVector] = useState(!(globalThis as any).__STATIC); // la carte vectorielle, sinon l'ancienne (secours)
  const [region, setRegionState] = useState<Region | null>(null);
  const setRegion = (r: Region) => {
    lastView = { center: r.center, zoom: r.zoom };
    setRegionState(r);
  };
  const startZoom = useMemo(() => (params.lat ? 16 : lastView && !params.place && !(globalThis as any).__MAPSTART ? lastView.zoom : 15), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [stops, setStops] = useState<Record<string, MapStop>>({});
  const [loading, setLoading] = useState(false);
  const [me, setMe] = useState<LatLon | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ stations: SearchStation[]; places: AddressResult[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [sheetStation, setSheetStation] = useState<{ id: string; name: string; lat: number; lon: number } | null>(null);
  // V11 suite n°2, point 6 : la bulle ouverte à côté de la colonne de droite (Calques ou Lignes)
  const [pop, setPop] = useState<"layers" | "lines" | null>(null);
  // V11 suite (point 15) : le panneau du haut, la rame choisie (suivie, vue de l'intérieur), la ligne isolée, la carte
  // inclinée (bouton 3D) et « Sous la ville »
  const [panel, setPanel] = useState(false);
  const [rameId, setRameId] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [ride, setRide] = useState(false);
  const [iso, setIso] = useState<Rame | null>(null);
  const [tilt, setTilt] = useState(false);
  const [deep, setDeep] = useState<{ k: number; hideStreets: boolean } | null>(null);
  // V11 suite, point 4 : « Lignes sur la carte » ouvert, et la ligne suivie (touchée dans « Autour »)
  const [followed, setFollowed] = useState<Line | null>(null);
  // V13 (refonte de la carte) : la feuille du bas au repos (réduite à la recherche ou non), « Prévenir avant le passage »
  const [restSmall, setRestSmall] = useState(false);
  // V13 : la feuille du bas garde toujours tout son contenu ; réduite, elle glisse vers le bas (sur le fil de l'affichage)
  // jusqu'à ne laisser dépasser que la recherche
  const [restFull, setRestFull] = useState(0);
  const [restTop, setRestTop] = useState(0);
  const restY = useRef(new Animated.Value(0)).current;
  const restOff = !pick && restSmall && restFull && restTop ? Math.max(0, restFull - restTop - insets.bottom - 14) : 0;
  const restH = restFull - restOff;
  useEffect(() => {
    spring(restY, { toValue: restOff, useNativeDriver: true, ...SPRING }).start();
  }, [restOff, restY]);
  const [toast, setToast] = useState<string | null>(null);
  // V14 (MAP-06) : un message peut porter une action (« Ouvrir les réglages ») ; elle ne vaut que pour ce message-là
  const [toastAct, setToastAct] = useState<{ msg: string; label: string; run: () => void } | null>(null);
  const act = toastAct && toastAct.msg === toast ? toastAct : null;
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => (setToast(null), setToastAct(null)), act ? 6000 : 3500);
    return () => clearTimeout(id);
  }, [toast, act]);
  const [warnRow, setWarnRow] = useState<{ line: Line; destination: string; minutes: number[]; station: string; walk: number } | null>(null);
  const metro = useMetro();
  const [labo] = useLabo();
  const [savedLook, saveLook] = useMapLook();
  // « Vélib' autour » : les vélos montrés pour cette visite ; le bouton Calques reprend la main dès qu'on y touche
  const [velibNow, setVelibNow] = useState(params.layer === "velib");
  const look = useMemo(() => (velibNow ? { ...savedLook, show: { ...savedLook.show, velib: true } } : savedLook), [savedLook, velibNow]);
  const setLook = (l: typeof savedLook) => {
    setVelibNow(false);
    saveLook(l);
  };
  const answered = useRef(false);
  // V13 (Réglages › Carte) : le mode sombre de la carte, et où elle s'ouvre (ma position, là où on l'a laissée, la maison)
  const [prefs] = useMapPrefs();
  const mapDark = prefs.dark === "auto" ? scheme === "dark" : prefs.dark === "on";
  const [layersOpen, setLayersOpen] = useState(false);
  const [big, setBig] = useState(false);
  const [lineFilter, setLineFilter] = useState("all");
  // V13 (Malo : « les transitions des feuilles sont moches ») : la fiche d'une station est une seule feuille, de la
  // hauteur de l'écran, qui glisse (sur le fil de l'affichage) entre sa taille courte (mesurée) et l'écran entier ; plus
  // de saut de hauteur. Même principe pour la feuille du bas au repos (réduite : seule la recherche dépasse).
  const { height: winH } = useWindowDimensions();
  const cardTop = insets.top + 56;
  const cardFull = winH - cardTop;
  const [compactH, setCompactH] = useState(0);
  const bigY = useRef(new Animated.Value(winH)).current;
  const placed = useRef<string | null>(null);
  const card = useRef(new Animated.Value(sel ? 1 : 0)).current;
  // V12 suite : les fiches du bas suivent le doigt quand on les tire vers le bas (avant : il fallait toucher la carte)
  // V13 : la fiche se tire vers le haut (la station en grand) et vers le bas (plus petite, puis fermée)
  const stDrag = useSheetDrag({
    onUp: () => sel?.kind === "stop" && setBig(true),
    onDown: () => (big ? setBig(false) : setSel(null)),
    closeOnDown: () => !big,
    shown: sel ? (sel.kind === "stop" ? `s:${sel.stop.id}` : `p:${sel.at.lat},${sel.at.lon}`) : null,
  });
  // V13 (11/12, Malo : la feuille tirée vers le haut se décollait du bas, la carte passait dessous) : elle part de là où
  // le doigt l'a laissée (pas de petit retour en arrière), et ne monte jamais au-dessus de sa hauteur pleine
  // Mission P0.1 (12/12) : à chaque lâcher, la feuille repart vers SA place, même si son état ne change pas. Avant, une
  // feuille déjà réduite tirée encore vers le bas (ou déjà grande tirée vers le haut) restait là où le doigt l'avait
  // laissée : restOff ne changeait pas, l'effet ne relançait pas le ressort. dy est le déplacement VU (le haut freiné).
  const restTarget = (small: boolean) => (!pick && small && restFull && restTop ? Math.max(0, restFull - restTop - insets.bottom - 14) : 0);
  const restLand = (dy: number, small: boolean) => {
    restY.setValue(Math.max(0, restOff + dy));
    restDrag.y.setValue(0);
    setRestSmall(small);
    spring(restY, { toValue: restTarget(small), useNativeDriver: true, ...SPRING }).start();
  };
  const restDrag = useSheetDrag({
    onUp: (dy) => restLand(dy, false),
    onDown: (dy) => restLand(dy, true),
    closeOnDown: () => false,
    shown: "rest",
  });
  const restShift = useMemo(() => Animated.add(restY, restDrag.y).interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: "clamp", extrapolateRight: "extend" }), [restY, restDrag.y]);
  // V13 : la recherche monte du bas en glissant, et redescend de même (« Annuler », retour)
  const panelY = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!panel) return;
    panelY.setValue(winH * 0.5);
    spring(panelY, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
  }, [panel, panelY, winH]);
  const closePanel = () => {
    Keyboard.dismiss();
    move(panelY, { toValue: winH, duration: DUR.close, easing: EASE.in, useNativeDriver: true }).start(() => (setQ(""), setPanel(false)));
  };
  const searchDrag = useSheetDrag({ onDown: () => (Keyboard.dismiss(), setQ(""), setPanel(false)), closeOnDown: () => true, shown: panel ? "search" : null });
  const center = region?.center ?? start;
  const satHere = satelliteHere(center.lat, center.lon);
  const velibOk = velibHere(center.lat, center.lon);

  // en partant sans choisir : la page qui attendait reçoit « rien » (la carte est cachée, pas détruite)
  const wasOnScreen = useRef(onScreen);
  useEffect(() => {
    if (onScreen && !wasOnScreen.current) {
      // de retour sur la carte : une nouvelle visite, avec ce qu'elle demande (un endroit, un lieu, les Vélib')
      answered.current = false;
      leaving.current = false;
      setSel(null);
      setSheetStation(null);
      setQ("");
      setResults(null);
      // Mission P0.2 (12/12) : rien de la visite d'avant ne survit (recherche ouverte, bulles, fiche agrandie,
      // « Prévenir » ouvert) ; en mode choix, ni rame suivie ni ligne isolée ou suivie
      setPanel(false);
      setPop(null);
      setLayersOpen(false);
      setBig(false);
      setWarnRow(null);
      if (want !== "lines" || params.pick === "1" || params.for === "timetable") {
        setRameId(null);
        setFollow(false);
        setIso(null);
        setDeep(null);
        setFollowed(null);
      }
      setVelibNow(params.layer === "velib");
      const p = params.lat && params.lon ? { lat: Number(params.lat), lon: Number(params.lon) } : params.place ? places.find((x) => x.id === params.place)?.address ?? null : null;
      if (p) map.current?.flyTo({ lat: p.lat, lon: p.lon }, params.lat ? 16 : 15);
    }
    if (!onScreen && wasOnScreen.current) {
      if (!answered.current) answerPick(null);
      Keyboard.dismiss();
    }
    if (onScreen && !wasOnScreen.current && !params.lat && !params.place) openWhere();
    wasOnScreen.current = onScreen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onScreen]);
  useEffect(() => () => {
    if (!answered.current) answerPick(null);
  }, []);

  // V13 : « Ouvrir sur » (Réglages › Carte) — ma position (si elle est permise), ou la maison ; sinon là où on l'a laissée
  const openWhere = () => {
    if ((globalThis as any).__MAPSTART) return;
    if (prefs.open === "home") {
      const h = homeAddress(device);
      if (h) map.current?.flyTo({ lat: h.lat, lon: h.lon }, 15);
    } else if (prefs.open === "me") {
      Location.getForegroundPermissionsAsync()
        .then((p) => (p.status === "granted" ? Location.getLastKnownPositionAsync() : null))
        .then((pos) => pos && map.current?.flyTo({ lat: pos.coords.latitude, lon: pos.coords.longitude }, 15.5))
        .catch(quiet("carte:312"));
    }
  };
  const openedOnce = useRef(false);
  useEffect(() => {
    if (openedOnce.current || params.lat || params.place) return;
    const id = setTimeout(() => {
      openedOnce.current = true;
      openWhere();
    }, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.open]);

  // les arrêts autour de la vue (on garde ceux déjà vus : rien ne clignote quand on glisse)
  const mergeStops = (list: MapStop[]) =>
    setStops((old) => {
      // V10 (fluidité) : rien de nouveau (on glisse dans un quartier déjà vu) : pas de nouveau dessin ni d'envoi à la carte
      if (list.every((st) => old[st.id]) && Object.keys(old).length < 500) return old;
      const next = { ...old };
      for (const st of list) {
        delete next[st.id]; // revue : elle repasse en dernier, on oublie d'abord les plus anciennement vues
        next[st.id] = { ...st, modes: st.modes ?? [], lines: st.lines ?? [] }; // 10.0 : un réseau qui ne dit pas ses lignes ne casse pas la carte
      }
      const ids = Object.keys(next);
      if (ids.length > 600) for (const id of ids.slice(0, ids.length - 600)) delete next[id]; // la mémoire reste petite
      return next;
    });
  // V10 : la carte trouve elle-même les arrêts dans le fichier de la région gardé sur le téléphone (src/map/stopsRules.ts) ;
  // quand il couvre tous les réseaux du lieu, on ne demande plus rien au serveur
  const covered = useRef<{ lat: number; lon: number; at: number } | null>(null);
  const onNear = (n: NearStops) => {
    if (n.list) mergeStops(n.list);
    covered.current = n.covered && n.list ? { lat: n.lat, lon: n.lon, at: Date.now() } : null;
    if (n.covered && n.list) setLoading(false);
  };
  // V11 (D09, « la carte recharge à chaque déplacement ») : les zones déjà demandées au serveur (cercles) restent connues
  // 5 minutes ; une vue qui tient dans l'une d'elles ne redemande rien et n'affiche plus le chargement
  const fetched = useRef<{ lat: number; lon: number; r: number; at: number }[]>([]);
  useEffect(() => {
    if (!region || region.zoom < STOPS_FROM) return;
    let live = true;
    const h = setTimeout(() => {
      const c = covered.current;
      if (c && Date.now() - c.at < 3000 && Math.abs(c.lat - region.center.lat) < 0.0005 && Math.abs(c.lon - region.center.lon) < 0.0005) return;
      const want = Math.min(3000, region.radiusM * 1.15);
      const now = Date.now();
      fetched.current = fetched.current.filter((f) => now - f.at < 300000).slice(-30);
      const inside = fetched.current.some((f) => {
        const dy = (f.lat - region.center.lat) * 111320;
        const dx = (f.lon - region.center.lon) * 111320 * Math.cos((region.center.lat * Math.PI) / 180);
        return Math.hypot(dx, dy) + Math.min(want, region.radiusM) <= f.r;
      });
      if (inside) return;
      setLoading(true);
      fetchMapStops(region.center.lat, region.center.lon, want)
        .then((r) => {
          fetched.current.push({ lat: region.center.lat, lon: region.center.lon, r: want, at: Date.now() });
          if (live) mergeStops(r.stations);
        })
        .catch(quiet("carte:372"))
        .finally(() => live && setLoading(false));
    }, 320);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [region]);

  // V14 (21/12, Malo : « extrêmement long pour obtenir les horaires sur les stations ») : une fois la carte immobile
  // (0,8 s), le serveur lit d'avance les horaires des arrêts à l'écran ; le toucher d'une station les trouve prêts.
  // Une même zone n'est redemandée qu'après 10 minutes.
  const warmed = useRef<{ lat: number; lon: number; at: number }[]>([]);
  useEffect(() => {
    if (!region || region.zoom < STOPS_FROM) return;
    const h = setTimeout(() => {
      const now = Date.now();
      warmed.current = warmed.current.filter((w) => now - w.at < 600000).slice(-40);
      const r = Math.min(1500, Math.max(300, region.radiusM));
      const near = warmed.current.some((w) => Math.hypot((w.lat - region.center.lat) * 111320, (w.lon - region.center.lon) * 74000) < r / 2);
      if (near) return;
      warmed.current.push({ lat: region.center.lat, lon: region.center.lon, at: now });
      api(`/stop/warm?lat=${region.center.lat.toFixed(5)}&lon=${region.center.lon.toFixed(5)}&r=${Math.round(r)}`, { timeout: 15000 }).catch(quiet("carte:warm"));
    }, 800);
    return () => clearTimeout(h);
  }, [region]);

  // la carte de sélection monte d'en bas
  useEffect(() => {
    spring(card, { toValue: sel ? 1 : 0, useNativeDriver: true, ...SPRING }).start();
  }, [sel, card]);

  // recherche : stations et lieux, au fil de la frappe
  useEffect(() => {
    const qq = q.trim();
    if (qq.length < 2) {
      setResults(null);
      return;
    }
    let live = true;
    // V11 suite n°2 : les stations s'affichent dès qu'elles arrivent ; les adresses (plus lentes) les rejoignent ensuite
    const h = setTimeout(() => {
      setSearching(true);
      const c = map.current?.region().center ?? start;
      let st: SearchStation[] | null = null;
      let pl: AddressResult[] | null = qq.length >= 3 ? null : [];
      const show = () => {
        if (!live) return;
        // V14, point 1 : tant que les nouvelles réponses ne sont pas là, on garde les anciennes (la liste ne saute plus)
        setResults((prev) => ({ stations: st ?? prev?.stations ?? [], places: pl ? pl.slice(0, 5) : prev?.places ?? [] }));
        if (st && pl) setSearching(false);
      };
      const ask = (left: number) =>
        searchStations(qq, c.lat, c.lon)
          .then((r) => {
            // V11 : une liste partielle (source lente côté serveur) se complète d'elle-même 2,5 s plus tard
            if (r.partial && left > 0) setTimeout(() => live && ask(left - 1), 2500);
            return r.stations.slice(0, 8); // V14 : de quoi écarter les arrêts de bus (src/placeRank.ts)
          })
          .catch(() => st ?? ([] as SearchStation[]))
          .then((x) => ((st = x), show()));
      ask(3);
      if (qq.length >= 3)
        searchAddress(qq, c, true)
          .catch(() => [] as AddressResult[])
          .then((x) => ((pl = x), show()));
    }, 220);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q, start]);

  // 12/12 (Malo : « le bouton marche une fois sur deux ») : tout de suite à la dernière position connue, puis à la
  // position fraîche si elle diffère (avant : on attendait une position neuve, parfois plusieurs secondes, ou rien)
  const mapT0 = useRef(Date.now()); // V14 (PERF-01)
  const netDownNow = useNetDown(); // V14 (NET-01)
  const locating = useRef(false);
  const locate = async (): Promise<boolean> => {
    if (locating.current) return false;
    locating.current = true;
    try {
      // V14 (MAP-06) : un refus se dit (avant : rien ne se passait), et l'attente est bornée à 10 s
      const perm = await within<Location.LocationPermissionResponse>(Location.requestForegroundPermissionsAsync());
      if (!perm || perm.status !== "granted") {
        setToast(t("Localisation refusée"));
        setToastAct({ msg: t("Localisation refusée"), label: t("Ouvrir les réglages"), run: () => Linking.openSettings().catch(quiet("carte:438")) });
        return false;
      }
      const zoom = Math.max(16, region?.zoom ?? 16);
      const last = await within<Location.LocationObject | null>(Location.getLastKnownPositionAsync(), 2000);
      let at: LatLon | null = last ? { lat: last.coords.latitude, lon: last.coords.longitude } : me;
      if (at) (setMe(at), map.current?.flyTo(at, zoom));
      const pos = await freshPosition();
      if (!pos) {
        if (!at) setToast(t("Position introuvable pour le moment"));
        return !!at;
      }
      const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      setMe(p);
      if (!at || haversine(at.lat, at.lon, p.lat, p.lon) > 15) map.current?.flyTo(p, zoom);
      at = p;
      return true;
    } catch {
      return false;
    } finally {
      locating.current = false;
    }
  };
  // votre position en arrivant, si elle est déjà permise (sans rien demander)
  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((p) => (p.status === "granted" ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => pos && setMe({ lat: pos.coords.latitude, lon: pos.coords.longitude }))
      .catch(quiet("carte:466"));
  }, []);

  // Mission P0.2 : un seul départ par visite — un double appui (Annuler, une station, « Choisir ce point ») ne fait
  // pas deux retours en arrière (le second quittait aussi la page qui avait ouvert la carte), ni deux réponses
  const leaving = useRef(false);
  const leave = () => {
    if (leaving.current) return;
    leaving.current = true;
    router.back();
  };
  const finish = (r: MapPick) => {
    if (answered.current || leaving.current) return;
    answered.current = true;
    answerPick(r);
    leave();
  };
  // V14 (HOR-04) : la station touchée ouvre ses horaires (une gare : son tableau des trains ; sinon ses passages)
  const seeTimes = (st: MapStop) => {
    haptic("select");
    const json = JSON.stringify({ id: st.id, name: st.name, lat: st.lat, lon: st.lon, lines: st.lines });
    if (st.lines.some((l) => l.mode === "train" || l.mode === "rer")) router.push({ pathname: "/gare", params: { name: st.name, station: json } } as any);
    else router.push(`/horaires?station=${encodeURIComponent(json)}` as any);
  };
  const chooseStop = (st: { id: string; name: string; lat: number; lon: number }) => {
    if (want === "lines") setSheetStation(st);
    else finish({ kind: "station", id: st.id, name: st.name, lat: st.lat, lon: st.lon });
  };
  const dropPin = (at: LatLon) => {
    haptic("medium");
    setSel({ kind: "pin", at, address: null });
    reverseAddress(at.lat, at.lon)
      .then((a) => setSel((cur) => (cur?.kind === "pin" && cur.at === at ? { ...cur, address: a } : cur)))
      .catch(quiet("carte:499"));
  };

  // ------------------------------------------------------------ repères
  // ce que les calques montrent (la carte en images de secours suit les mêmes interrupteurs)
  const shown = useMemo(() => {
    const m = new Set<string>();
    if (look.show.metro) m.add("metro");
    if (look.show.rer) (m.add("rer"), m.add("train"));
    if (look.show.tram) m.add("tram");
    if (look.show.bus && look.detail !== "simple") m.add("bus");
    return m;
  }, [look]);
  const visible = useMemo(() => Object.values(stops).filter((st) => (st.modes ?? []).some((m) => shown.has(m))), [stops, shown]);
  const zoom = region?.zoom ?? 15;
  const mode = shown.size === 1 && shown.has("bus") ? "bus" : "all";
  // les repères de la carte en images : calculés seulement quand elle sert (rien à faire pour la carte vectorielle)
  const markers: MapMarker[] = useMemo(() => {
    const out: MapMarker[] = [];
    if (vector) return out;
    if (zoom >= STOPS_FROM - 0.3)
      for (const st of visible) {
        const big = (st.modes ?? []).some((m) => m !== "bus");
        if (!big && zoom < 15.2 && mode !== "bus") continue; // les arrêts de bus quand on est assez près
        const color = (st.lines.find((l) => l.mode !== "bus") ?? st.lines[0])?.color || colors.brandPrimary;
        out.push({
          id: st.id,
          lat: st.lat,
          lon: st.lon,
          z: big ? 2 : 1,
          w: 30,
          h: 30,
          render: (on, z) => <StopDot big={big} color={color} on={on} name={st.name} showName={on || (big && z >= 16.3)} dark={scheme === "dark"} />,
        });
      }
    if (me) out.push({ id: "me", lat: me.lat, lon: me.lon, z: 3, w: 26, h: 26, render: () => <MeDot /> });
    if (sel?.kind === "pin") out.push({ id: "pin", lat: sel.at.lat, lon: sel.at.lon, z: 4, w: 34, h: 44, anchor: "bottom", render: () => <Pin color={colors.brandPrimary} /> });
    return out;
  }, [vector, visible, zoom, me, sel, colors.brandPrimary, scheme, mode]);

  const vstops: VectorStop[] = useMemo(
    () =>
      Object.values(stops).map((st) => ({
        id: st.id,
        lat: st.lat,
        lon: st.lon,
        name: st.name,
        big: (st.modes ?? []).some((m) => m !== "bus"),
        hub: isHub(st.lines),
        color: (st.lines.find((l) => l.mode !== "bus") ?? st.lines[0])?.color || colors.brandPrimary,
        modes: st.modes.join(","),
      })),
    [stops, colors.brandPrimary],
  );
  const pressStop = (id: string, tapped?: TappedStop | null) => {
    if (id === "me" || id === "pin") return;
    let st: MapStop | undefined = stops[id];
    // une station venue avec les tracés, que la liste des arrêts autour n'a pas encore : on la garde
    if (!st && tapped) {
      const modes = [...new Set(tapped.lines.map((l) => l.mode))] as TransitMode[];
      st = { id, name: tapped.name, lat: tapped.lat, lon: tapped.lon, distance_m: 0, modes, lines: tapped.lines };
      const keep = st;
      setStops((o) => ({ ...o, [id]: o[id] ?? keep }));
    }
    if (!st) return;
    haptic("select");
    setPop(null);
    setFollowed(null);
    // en mode choix : la station touchée, c'est le choix (ses lignes pour en ajouter une, ou la station pour l'itinéraire)
    if (pick && (want === "any" || (want === "lines" && params.for !== "timetable"))) {
      Keyboard.dismiss();
      chooseStop(st);
      return;
    }
    setSel({ kind: "stop", stop: st, at: tapped?.drawn }); // at : la station dessinée sur ses lignes, où poser le rond
    Keyboard.dismiss();
  };

  const selStop = sel?.kind === "stop" ? sel.stop : null;
  useEffect(() => {
    setBig(false);
    setLineFilter("all");
    placed.current = null;
  }, [selStop?.id]);
  useEffect(() => {
    if (!selStop || !compactH) return;
    const off = big ? 0 : Math.max(0, cardFull - (compactH + 18 + insets.bottom + 16));
    if (placed.current !== selStop.id) {
      placed.current = selStop.id; // première mesure de cette station : posée d'emblée (la fiche monte déjà par elle-même)
      bigY.setValue(off);
      return;
    }
    spring(bigY, { toValue: off, useNativeDriver: true, ...SPRING }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [big, compactH, selStop?.id, cardFull]);
  // V11 (C08) : les prochains départs de la station touchée (même lecture qu'« Autour de moi »)
  // V14 (HOR-04, maquette 8A) : en mode « choisir une station » (depuis Fiches horaires), la fiche ne montre pas les
  // passages : le nom, les lignes, la distance et « Voir les horaires »
  const ttMode = want === "lines" && params.for === "timetable";
  const next = useQuery({
    queryKey: ["stop-next", selStop?.id ?? ""],
    enabled: !!selStop && !ttMode,
    queryFn: () =>
      api<{ lines: { line: Line; directions: { destination: string; minutes: number[] }[] }[]; traffic?: { normal: boolean; text?: string } | null; loading?: boolean; partial?: boolean }>("/stop/next", {
        method: "POST",
        body: JSON.stringify({ id: selStop!.id, name: selStop!.name, lat: selStop!.lat, lon: selStop!.lon, distance_m: 0, lines: selStop!.lines }),
        timeout: 20000,
      }),
    staleTime: 30000,
    // 16/12 (Malo, Foch à Lyon) : un réseau de province qui charge encore les horaires de l'arrêt répond « loading » ;
    // la fiche redemande toute seule toutes les 3 s (au plus 2 min), comme si les horaires étaient là d'emblée à Paris
    // V14 (PERF-02) : une réponse en partie (les lignes déjà prêtes tout de suite, les autres en lecture) : redemandée
    // aussi, pour compléter la fiche sans faire attendre les premières
    refetchInterval: (q: any) => ((q.state.data?.loading || q.state.data?.partial) && q.state.dataUpdateCount < 80 ? 1500 : false),
  });
  const nextLoading = !!next.data?.loading;
  // V14 (TRAIN-02) : rangés par sorte (métro, RER, Transilien, tram, TER, grandes lignes, bus) ; une gare où passent
  // plusieurs sortes de trains montre jusqu'à six passages, sous un titre par sorte
  const cardRows = (next.data?.lines ?? []).flatMap((l) => l.directions.filter((d) => d.minutes.length).map((d) => ({ line: l.line, ...d })));
  const groupsHere = new Set(cardRows.map((r) => trainGroup(r.line)).filter(Boolean));
  const nextRows = cardRows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => lineRank(a.r.line) - lineRank(b.r.line) || a.i - b.i)
    .map((x) => x.r)
    .slice(0, groupsHere.size > 1 ? 6 : 4);
  // V13 : la marche jusqu'à la station touchée (depuis ma position), et le meilleur passage : celui qu'on attrape en partant le plus tôt
  const walkTo = (p: { lat: number; lon: number } | null) => {
    if (!me || !p) return null;
    const m = Math.hypot((p.lat - me.lat) * 111000, (p.lon - me.lon) * 111000 * Math.cos((me.lat * Math.PI) / 180));
    const w = Math.max(1, Math.round((m * 1.25) / 80));
    return w <= 30 ? { m, w } : null;
  };
  // 16/12 (Malo : « Partez dans… » à Lyon alors qu'il est à Paris) : on part de MA position si la station est à moins de
  // 30 min à pied, sinon du lieu enregistré le plus proche (Domicile, Travail…) s'il en est à moins de 30 min ; sinon,
  // pas de « Partez dans… » (une station au hasard, trop loin : seulement les passages)
  const selWalk = useMemo(() => {
    const mine = walkTo(selStop);
    if (mine || !selStop) return mine ? { ...mine, from: "" } : null;
    let best: { m: number; w: number; from: string } | null = null;
    for (const p of places) {
      if (!p.address?.lat) continue;
      const m = Math.hypot((p.address.lat - selStop.lat) * 111000, (p.address.lon - selStop.lon) * 111000 * Math.cos((selStop.lat * Math.PI) / 180));
      const w = Math.max(1, Math.round((m * 1.25) / 80));
      if (w <= 30 && (!best || m < best.m)) best = { m, w, from: p.name };
    }
    return best;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selStop?.id, me?.lat, me?.lon, places]);
  const bestRow = useMemo(() => {
    if (!selWalk) return null;
    const w = selWalk.w;
    let out: { i: number; m: number; leave: number } | null = null;
    nextRows.forEach((r, i) => {
      const m = r.minutes.find((x) => x >= w);
      if (m == null) return;
      if (!out || m - w < out.leave) out = { i, m, leave: m - w };
    });
    return out as { i: number; m: number; leave: number } | null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next.data, selWalk?.w]);
  // le lieu de départ d'une ligne ajoutée : celui choisi, sinon le plus proche de la station (le temps de marche part de là)
  const fromPlace = useMemo(() => {
    if (placeId) return places.find((p) => p.id === placeId) ?? null;
    if (!selStop || !places.length) return place0;
    const d = (p: (typeof places)[number]) => Math.hypot(p.address.lat - selStop.lat, (p.address.lon - selStop.lon) * Math.cos((selStop.lat * Math.PI) / 180));
    return [...places].sort((a, b) => d(a) - d(b))[0];
  }, [placeId, places, selStop, place0]);
  const near = useMemo(() => {
    if (sel?.kind !== "pin") return [];
    const { at } = sel;
    const d = (st: MapStop) => Math.hypot((st.lat - at.lat) * 111000, (st.lon - at.lon) * 111000 * Math.cos((at.lat * Math.PI) / 180));
    return Object.values(stops).map((st) => ({ st, d: d(st) })).filter((x) => x.d < 600).sort((a, b) => a.d - b.d).slice(0, 3);
  }, [sel, stops]);

  // V13 : « Près de vous », la station la plus proche de ma position (métro, RER, tram d'abord) et son prochain passage
  const nearest = useMemo(() => {
    if (!me) return null;
    const d = (st: MapStop) => Math.hypot((st.lat - me.lat) * 111000, (st.lon - me.lon) * 111000 * Math.cos((me.lat * Math.PI) / 180));
    const all = Object.values(stops).map((st) => ({ st, d: d(st) })).filter((x) => x.d < 1200);
    const heavy = all.filter((x) => (x.st.modes ?? []).some((m) => m !== "bus"));
    const pick = (heavy.length ? heavy : all).sort((a, b) => a.d - b.d)[0];
    return pick ?? null;
  }, [stops, me]);
  const nearNext = useQuery({
    queryKey: ["stop-next", nearest?.st.id ?? ""],
    enabled: !!nearest && onScreen,
    queryFn: () =>
      api<{ lines: { line: Line; directions: { destination: string; minutes: number[] }[] }[] }>("/stop/next", {
        method: "POST",
        body: JSON.stringify({ id: nearest!.st.id, name: nearest!.st.name, lat: nearest!.st.lat, lon: nearest!.st.lon, distance_m: 0, lines: nearest!.st.lines }),
        timeout: 20000,
      }),
    staleTime: 30000,
  });
  const nearRow = useMemo(() => {
    const w = nearest ? Math.max(1, Math.round((nearest.d * 1.25) / 80)) : 0;
    const rows = (nearNext.data?.lines ?? []).flatMap((l) => l.directions.map((d) => ({ line: l.line, destination: d.destination, m: d.minutes.find((x) => x >= w), more: d.minutes.filter((x) => x >= w).slice(1, 3) })));
    const ok = rows.filter((r) => r.m != null).sort((a, b) => (a.m as number) - (b.m as number));
    return ok[0] ?? null;
  }, [nearNext.data, nearest]);
  const placeTimes = usePlaceTimes(me, places.map((p) => ({ id: p.id, lat: p.address.lat, lon: p.address.lon })), onScreen && want === "lines" && !sel && !panel && !restSmall);
  const goTo = (name: string, lat: number, lon: number, icon = "map-pin") =>
    router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${lon.toFixed(5)};${lat.toFixed(5)}`, name, icon }) } } as any);
  // V13 · 4 « La station en grand » : tous les passages, trois par direction, filtrés par ligne
  const heavyLines = (selStop?.lines ?? []).filter((l) => l.mode !== "bus");
  const filterOpts = heavyLines.length > 1 ? [{ value: "all", label: t("Toutes") }, ...heavyLines.slice(0, 3).map((l) => ({ value: l.id, label: `${t("Ligne")} ${l.code}` }))] : [];
  const allRows = (next.data?.lines ?? [])
    .filter((l) => lineFilter === "all" || l.line.id === lineFilter)
    .flatMap((l) => l.directions.filter((d) => d.minutes.length).map((d) => ({ line: l.line, ...d })))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => lineRank(a.r.line) - lineRank(b.r.line) || a.i - b.i) // V14 (TRAIN-02) : même ordre que la fiche
    .map((x) => x.r);
  const shareStop = (st: MapStop) => {
    const r = bestRow ? nextRows[bestRow.i] : null;
    const msg = r ? `${st.name} · ${t(MODE_LABEL[(r.line.mode ?? "metro") as TransitMode])} ${r.line.code} → ${r.destination} · ${bestRow!.m} min` : st.name;
    Share.share({ message: `${msg}\nhttps://www.google.com/maps/search/?api=1&query=${st.lat},${st.lon}` }).catch(quiet("carte:701"));
  };
  const followOf = (st: MapStop) => (bestRow ? nextRows[bestRow.i]?.line : null) ?? st.lines.find((l) => l.mode !== "bus") ?? st.lines[0] ?? null;

  const title = params.title || (want === "lines" ? t("Choisir une station") : t("Choisir sur la carte"));
  const showResults = !!results && q.trim().length >= 2;
  // V14, point 1 : la même liste que « Où allez-vous ? » (vos lieux, puis les stations, puis les lieux et adresses ;
  // pas d'arrêts de bus sauf si rien d'autre ne correspond ; la distance depuis le milieu de la carte)
  const mineList = useMemo<Mine[]>(() => places.map((p) => ({ id: `place:${p.id}`, name: p.name, sub: p.address.label, icon: p.icon, lat: p.address.lat, lon: p.address.lon })), [places]);
  const hits = useMemo(() => (results && q.trim().length >= 2 ? mergeHits(q.trim(), mineList, results.stations, results.places, center) : []), [results, q, mineList, center]);
  const pickHit = (h: Hit) => {
    Keyboard.dismiss();
    setQ("");
    setPanel(false);
    if (h.type === "station") {
      const st = h.st;
      map.current?.flyTo({ lat: st.lat, lon: st.lon }, 16.5);
      const ms: MapStop = { id: st.id, name: st.name, lat: st.lat, lon: st.lon, distance_m: 0, modes: (st.modes ?? []) as TransitMode[], lines: st.lines ?? [] };
      setStops((o) => ({ ...o, [ms.id]: o[ms.id] ?? ms }));
      if (pick && (want === "any" || (want === "lines" && params.for !== "timetable"))) chooseStop(ms);
      else setSel({ kind: "stop", stop: ms });
      return;
    }
    const a: AddressResult = h.type === "place" ? h.p : { id: h.mine.id, label: h.mine.name, street: h.mine.name, city: h.mine.sub ?? "", lat: h.mine.lat ?? center.lat, lon: h.mine.lon ?? center.lon, kind: "place" };
    const at = { lat: a.lat, lon: a.lon };
    map.current?.flyTo(at, 16.5);
    setSel({ kind: "pin", at, address: a });
  };
  const rames = useRames(onScreen, center, region?.radiusM ?? 1500, zoom, !!iso);
  const live = liveState(rames);
  // V11 suite, point 4 : seulement les rames des lignes choisies (« Lignes sur la carte » ; toutes si rien n'est choisi)
  const ramesAllowed = look.rames == null ? null : new Set(look.rames);
  const rameList = useMemo(
    () => (rames?.feed.rames ?? []).filter((r) => !ramesAllowed || ramesAllowed.has(lineKey(r.mode, r.code))),
    [rames, (look.rames ?? []).join(","), look.rames == null], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const rame = rameId ? rameList.find((r) => r.id === rameId) ?? null : null;
  const isoLine = iso?.line ?? followed?.id ?? null;
  const ramesView = useMemo(
    () =>
      rames || followed
        ? { feed: rames ? { ...rames.feed, rames: rameList } : { at: null, now: Date.now() / 1000, ok: null, why: null, rames: [] }, skew: rames?.skew ?? 0, sel: rame ? rame.id : null, follow: follow && !!rame, ride: ride && !!rame, line: isoLine }
        : null,
    [rames, rameList, rame?.id, follow, ride, isoLine], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // les lignes : les vôtres (Mes lieux), puis celles des stations autour de la vue
  const mineLines = useMemo<MapLine[]>(() => {
    const seen = new Set<string>();
    const out: MapLine[] = [];
    for (const l of screenLines(device)) {
      const k = lineKey(l.line.mode, l.line.code);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ key: k, line: l.line, label: l.both || !l.direction ? l.station.name : `${l.station.name} → ${l.direction}`, mine: true });
    }
    return out;
  }, [device]);
  const aroundLines = useMemo<Line[]>(() => {
    if (!region) return [];
    const ORDER: string[] = ["rer", "train", "metro", "tram", "bus"];
    const c = region.center;
    const r = Math.max(400, region.radiusM);
    const near = Object.values(stops)
      .map((st) => ({ st, d: Math.hypot((st.lat - c.lat) * 111000, (st.lon - c.lon) * 111000 * Math.cos((c.lat * Math.PI) / 180)) }))
      .filter((x) => x.d <= r)
      .sort((a, b) => a.d - b.d);
    const seen = new Set<string>();
    const out: Line[] = [];
    for (const { st } of near)
      for (const l of st.lines ?? []) {
        const k = lineKey(l.mode, l.code);
        if (seen.has(k) || !shown.has(l.mode ?? "metro")) continue;
        seen.add(k);
        out.push(l);
      }
    return out.sort((a, b) => ORDER.indexOf(a.mode ?? "metro") - ORDER.indexOf(b.mode ?? "metro"));
  }, [stops, region, shown]);
  const allLines = useMemo<MapLine[]>(() => {
    const keys = new Set(mineLines.map((x) => x.key));
    return [...mineLines, ...aroundLines.filter((l) => !keys.has(lineKey(l.mode, l.code))).map((l) => ({ key: lineKey(l.mode, l.code), line: l, label: `${t(MODE_LABEL[(l.mode ?? "metro") as TransitMode])} ${l.code}`, mine: false }))];
  }, [mineLines, aroundLines]);
  const closeRame = () => {
    setRameId(null);
    setFollow(false);
    setRide(false);
  };
  const pressRame = (id: string) => {
    haptic("select");
    Keyboard.dismiss();
    setSel(null);
    setPanel(false);
    setDeep(null);
    setRameId(id);
    setFollow(false);
  };
  const rameCount = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of rameList) {
      const k = lineKey(r.mode, r.code);
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  }, [rameList]);
  // V13 (idée A · Position) : un toucher, la carte revient sur vous ; un second, elle suit votre direction ; un troisième,
  // elle revient au nord. Toucher la carte pendant qu'elle suit la direction la remet aussi au nord.
  const [locMode, setLocMode] = useState<0 | 1 | 2>(0);
  const headSub = useRef<{ remove: () => void } | null>(null);
  const lastHead = useRef(-999);
  const stopHeading = (north = true) => {
    headSub.current?.remove();
    headSub.current = null;
    lastHead.current = -999;
    if (north) map.current?.rotateTo?.(0);
  };
  useEffect(() => () => stopHeading(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!onScreen && locMode) (stopHeading(), setLocMode(0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onScreen]);
  // 12/12 : la carte n'est plus centrée sur moi (on l'a déplacée) : le bouton recentre d'abord, comme sur iPhone
  // (avant : il passait au mode boussole, puis « retour au nord », sans jamais revenir sur ma position)
  const offMe = () => {
    const c = map.current?.region()?.center;
    return !me || !c || haversine(c.lat, c.lon, me.lat, me.lon) > 40;
  };
  const pressLocate = async () => {
    haptic("select");
    if (locMode === 0 || !me || offMe()) {
      if (locMode === 2) stopHeading();
      if (await locate()) setLocMode(1);
      return;
    }
    if (locMode === 1) {
      try {
        const sub = await Location.watchHeadingAsync((h) => {
          const deg = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
          if (Math.abs(((deg - lastHead.current + 540) % 360) - 180) < 4) return; // moins de 4° : on ne bouge pas
          lastHead.current = deg;
          map.current?.rotateTo?.(deg, me ?? undefined);
        });
        headSub.current = sub;
        setLocMode(2);
        setToast(t("La carte suit votre direction"));
      } catch {
        setToast(t("Boussole indisponible sur ce téléphone"));
      }
      return;
    }
    stopHeading();
    if (me) map.current?.flyTo(me);
    setLocMode(0);
    setToast(t("Retour au nord"));
  };
  const riding = ride && !!rame;
  // V13 : le retour (bouton ou geste) ferme d'abord ce qui est ouvert sur la carte, une chose à la fois
  useBackInside(onScreen, () => {
    if (warnRow) return setWarnRow(null), true;
    if (layersOpen) return setLayersOpen(false), true;
    if (sheetStation) return setSheetStation(null), true;
    if (panel) return closePanel(), true;
    if (big && sel) return setBig(false), true;
    if (sel) return setSel(null), true;
    if (ride) return setRide(false), setFollow(false), true;
    if (rameId) return closeRame(), true;
    if (iso) return setIso(null), true;
    if (deep) return setDeep(null), true;
    if (followed) return setFollowed(null), true;
    if (pop) return setPop(null), true;
    return false;
  });
  const bottomSheet = riding ? null : deep ? "deep" : iso ? "line" : rame ? "rame" : null;
  // la clé change avec la fiche montrée (fermer la ligne peut laisser la rame) : la nouvelle fiche repart en place
  const btDrag = useDragToClose(() => (bottomSheet === "deep" ? setDeep(null) : bottomSheet === "line" ? setIso(null) : closeRame()), bottomSheet);

  return (
    <View style={[s.page, { backgroundColor: colors.surfaceSecondary }]} testID="map-page">
      {vector ? (
        <VectorMap
          ref={map as any}
          testID="map"
          initial={start}
          initialZoom={startZoom}
          dark={mapDark}
          lang={getLang()}
          look={look}
          satHere={satHere}
          stops={vstops}
          selected={selStop ? { lat: (sel?.kind === "stop" && sel.at ? sel.at : selStop).lat, lon: (sel?.kind === "stop" && sel.at ? sel.at : selStop).lon, name: selStop.name, color: (selStop.lines.find((l) => l.mode !== "bus") ?? selStop.lines[0])?.color || colors.brandPrimary, hide: 360 + insets.bottom, hl: selStop.lines.filter((l) => l.mode !== "bus").map((l) => `${l.mode}:${(l.code ?? "").toUpperCase()}`) } : null}
          me={me}
          pin={sel?.kind === "pin" ? sel.at : null}
          pinColor={colors.brandPrimary}
          onRegion={setRegion}
          onNear={onNear}
          onGesture={() => {
            Keyboard.dismiss();
            if (locMode === 2) stopHeading();
            if (locMode) setLocMode(0);
          }}
          onStopPress={pressStop}
          onPress={() => {
            Keyboard.dismiss();
            setSel(null);
            setPanel(false);
            setPop(null);
            if (!follow && !ride) setRameId(null);
          }}
          onLongPress={dropPin}
          onFail={() => setVector(false)}
          onReady={() => notePerf("map", Date.now() - mapT0.current)} // V14 (PERF-01) : de l'ouverture de la page à la carte dessinée
          trains={rames?.feed.rames.length ? undefined : trains}
          rames={ramesView}
          onRamePress={pressRame}
          tilt={tilt || !!deep}
          rotate={prefs.rotate}
          depth={deep}
        />
      ) : (
        <TileMap
          ref={map as any}
          testID="map"
          initial={start}
          initialZoom={startZoom}
          dark={mapDark}
          bg={scheme === "dark" ? "#242424" : "#E4E4E1"}
          markers={markers}
          selected={selStop?.id ?? null}
          onRegion={setRegion}
          onGesture={() => Keyboard.dismiss()}
          onMarkerPress={pressStop}
          onPress={() => {
            Keyboard.dismiss();
            setSel(null);
          }}
          onLongPress={dropPin}
        />
      )}

      {/* en haut : retour, recherche, filtres */}
      {/* V11 suite (point 15) : en haut, l'heure à la seconde et « Temps réel » ; on la touche : le panneau (chercher, info
          trafic, lignes affichées, Vélib', Sous la ville). Pendant la vue embarquée, seulement sa barre. */}
      {riding && rame ? (
        <>
          <RideBar r={rame} top={insets.top + 8} onQuit={() => (setRide(false), setFollow(false))} />
          <RideStops r={rame} bottom={insets.bottom + 24} />
        </>
      ) : null}
      {/* V13 · 12 : sans réseau, un bandeau jaune en haut (la carte gardée reste là, pas les passages) */}
      {/* V14 (NET-01) : seulement quand le réseau manque vraiment (pas quand une réponse du serveur est lente) */}
      {netDownNow && !riding && !panel && !followed ? (
        <View style={[s.offline, { top: insets.top + 8 }]} pointerEvents="none" testID="map-offline">
          <Lucide name="wifi-off" size={16} color="#8A5A00" />
          <Text style={s.offlineText} numberOfLines={1}>{t("Pas de réseau · passages indisponibles")}</Text>
        </View>
      ) : null}
      {/* V13 (refonte de la carte) : en haut, seulement le bouton retour en verre ; chercher se fait dans la feuille du bas */}
      {!riding && !panel && !followed ? (
        <Pressable onPress={leave} style={[s.glass, { top: insets.top + 8, left: 12, backgroundColor: colors.surface }]} testID="map-back" accessibilityRole="button" accessibilityLabel={t("Retour")}>
          <Lucide name="chevron-left" size={23} color={colors.onSurface} />
        </Pressable>
      ) : null}
      {/* V11 suite n°2, point 6 (maquette « 8-carte-cote ») : à droite, la colonne qui reste la même — Calques, Lignes, 3D,
          Position ; Calques et Lignes ouvrent une bulle à côté. Plus rien en bas au repos. */}
      {!panel && !riding ? (
        <View style={[s.side, { top: insets.top + 8 + (followed ? 56 + 12 : 0), backgroundColor: colors.surface }]}>
          {vector && !pick ? (
            <Pressable onPress={() => (haptic("select"), Keyboard.dismiss(), setSel(null), setPop(null), setLayersOpen(true))} style={[s.sideBtn, s.sideTop]} testID="map-layers" accessibilityRole="button" accessibilityLabel={t("Sur la carte")}>
              <Lucide name="layers" size={21} color={colors.onSurface} />
            </Pressable>
          ) : null}
          {vector && !pick ? <View style={[s.sideSep, { backgroundColor: colors.surfaceTertiary }]} /> : null}
          <Pressable onPress={pressLocate} style={[s.sideBtn, s.sideBottom, locMode === 1 && { backgroundColor: colors.brandHalo }, locMode === 2 && { backgroundColor: colors.brandPrimary }]} testID="map-locate" accessibilityRole="button" accessibilityLabel={t(locMode === 2 ? "Revenir au nord" : locMode === 1 ? "Suivre ma direction" : "Ma position")}>
            <Lucide name={locMode === 2 ? "compass" : "navigation"} size={19} color={locMode === 2 ? "#FFFFFF" : colors.brandPrimary} />
          </Pressable>
        </View>
      ) : null}
      <LayersSheet
        visible={layersOpen}
        look={look}
        onChange={setLook}
        onClose={() => setLayersOpen(false)}
        satHere={satHere}
        velibHere={velibOk}
        ramesHere={rameList.length}
        deepOn={!!deep}
        onDeep={(on) => (on ? (setRameId(null), setIso(null), setLayersOpen(false), setDeep({ k: 1, hideStreets: false })) : setDeep(null))}
        view={deep ? "deep" : tilt ? "tilt" : "flat"}
        onView={(v) =>
          v === "flat"
            ? (setDeep(null), setTilt(false))
            : v === "tilt"
              ? (setDeep(null), setTilt(true))
              : (setRameId(null), setIso(null), setLayersOpen(false), setDeep({ k: 1, hideStreets: false }))
        }
        lines={allLines}
        rameCount={rameCount}
        onFollow={(l) => (setLayersOpen(false), setSel(null), setRameId(null), setPop(null), setFollowed(l))}
      />
      {followed && !panel && !riding ? <FollowBar line={followed} rames={rameList} alerts={(metro.v?.alerts ?? []) as any} center={center} onClose={() => setFollowed(null)} top={insets.top + 8} /> : null}
      {bottomSheet || riding || panel ? null : loading && !visible.length && zoom >= (vector ? STATIONS_FROM : STOPS_FROM) ? (
        <View style={[s.hint, { bottom: (!sel && !panel && !followed ? restH : 0) + 16 + (sel || followed ? insets.bottom + 24 : 0), backgroundColor: colors.surface }]} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.muted} />
          <Text style={s.hintText}>{t("Les arrêts arrivent…")}</Text>
        </View>
      ) : !vector && zoom < STOPS_FROM && !sel ? (
        <View style={[s.hint, { bottom: (!sel && !panel && !followed ? restH : 0) + 16 + (sel || followed ? insets.bottom + 24 : 0), backgroundColor: colors.surface }]} pointerEvents="none">
          <Lucide name="zoom-in" size={15} color={colors.muted} />
          <Text style={s.hintText}>{t("Zoomez pour voir les arrêts")}</Text>
        </View>
      ) : null}

      {/* V13 · 1 « La carte au repos » : la feuille basse — chercher, tes lieux, la station la plus proche. On touche la
          barre pour la réduire à la recherche. */}
      {pick && !panel && !sel && !bottomSheet && !riding ? (
        <View style={[s.rest, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + 14, paddingTop: 14 }]} onLayout={(e) => setRestFull(e.nativeEvent.layout.height)} testID="map-pick-bar">
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.pickTitle} numberOfLines={1}>{title}</Text>
              <Text style={s.resSub} numberOfLines={2}>
                {t(want === "place" ? "Touchez la carte à l’endroit voulu, ou une station." : want === "any" ? "Touchez une station, ou un endroit de la carte." : params.for === "timetable" ? "Touchez une station pour voir ses horaires." : "Touchez une station, puis choisissez sa ligne.")}
              </Text>
            </View>
            <Pressable onPress={() => (haptic("select"), leave())} hitSlop={10} testID="map-pick-cancel" accessibilityRole="button">
              <Text style={[s.pickCancel, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => (haptic("select"), setSel(null), setPop(null), setPanel(true))} style={[s.restSearch, { backgroundColor: colors.surfaceTertiary, marginTop: 12 }]} testID="map-pick-search">
            <Lucide name="search" size={18} color={colors.muted} />
            <Text style={[s.restSearchText, { color: colors.muted }]} numberOfLines={1}>{t(want === "place" ? "Une adresse, une station…" : "Chercher une station")}</Text>
          </Pressable>
        </View>
      ) : null}
      {!pick && !panel && !sel && !bottomSheet && !riding && !followed ? (
        <Animated.View style={[s.rest, { backgroundColor: colors.surfaceSecondary, paddingBottom: insets.bottom + 14, transform: [{ translateY: restShift }] }]} onLayout={(e) => (setRestFull(e.nativeEvent.layout.height), restDrag.onLayout(e))} {...restDrag.panHandlers} testID="map-rest">
          <View onLayout={(e) => setRestTop(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}>
          <Pressable onPress={() => (haptic("select"), setRestSmall((x) => !x))} hitSlop={10} style={{ paddingVertical: 6 }} accessibilityLabel={t(restSmall ? "Agrandir" : "Réduire")}>
            <View style={[s.grab, { backgroundColor: colors.divider, marginTop: 0, marginBottom: 0 }]} />
          </Pressable>
          <Pressable onPress={() => (haptic("select"), setSel(null), setPop(null), setPanel(true))} style={[s.restSearch, { backgroundColor: colors.surfaceTertiary }]} testID="map-rest-search" accessibilityRole="search">
            <Lucide name="search" size={18} color={colors.muted} />
            <Text style={[s.restSearchText, { color: colors.muted }]} numberOfLines={1}>{want === "lines" && params.for !== "timetable" ? t("Où allez-vous ?") : title}</Text>
          </Pressable>
          </View>
          {want === "lines" && places.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={{ marginHorizontal: -16 }}>
              {places.map((p) => (
                <Pressable key={p.id} onPress={() => (haptic("select"), goTo(p.name, p.address.lat, p.address.lon, p.icon || "map-pin"))} style={[s.chip, { backgroundColor: colors.surface }]} testID={`map-place-${p.id}`}>
                  <View style={[s.chipIcon, { backgroundColor: (PLACE_TINT as any)[p.icon] ?? colors.brandPrimary }]}>
                    <Lucide name={lucideOf(p.icon) as any} size={14} color="#FFFFFF" />
                  </View>
                  <Text style={s.chipText} numberOfLines={1}>{p.name}</Text>
                  {placeTimes[p.id] ? <Text style={s.chipTime}>{`${placeTimes[p.id]} min`}</Text> : null}
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {want === "lines" ? (
            <>
              <Text style={s.secHead}>{t("Près de vous")}</Text>
              {!me ? (
                <View style={{ gap: 10 }}>
                  <View style={[s.group, s.nearCard, { backgroundColor: colors.surface }]}>
                    <View style={[s.meIcon, { backgroundColor: colors.brandPrimary }]}>
                      <Lucide name="navigation" size={19} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.resTitle}>{t("Où êtes-vous ?")}</Text>
                      <Text style={s.resSub} numberOfLines={2}>{t("Pour les stations proches et le temps à pied")}</Text>
                    </View>
                  </View>
                  <PressableScale onPress={locate} scaleTo={0.97} style={[s.cta, { marginTop: 0, backgroundColor: colors.brandPrimary }]} testID="map-rest-locate">
                    <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Activer la position")}</Text>
                  </PressableScale>
                </View>
              ) : nearest ? (
                <Pressable onPress={() => (map.current?.flyTo({ lat: nearest.st.lat, lon: nearest.st.lon }, 16.5), pressStop(nearest.st.id))} style={[s.group, s.nearCard, { backgroundColor: colors.surface }]} testID="map-rest-near">
                  {nearRow ? <LineBadge line={nearRow.line} /> : (nearest.st.lines[0] ? <LineBadge line={nearest.st.lines[0]} /> : null)}
                  <View style={{ flex: 1 }}>
                    <Text style={s.resTitle} numberOfLines={1}>{`${nearest.st.name} · ${Math.max(1, Math.round((nearest.d * 1.25) / 80))} ${t("min à pied")}`}</Text>
                    <Text style={s.resSub} numberOfLines={1}>{nearRow ? (nearRow.more.length ? t(`puis ${nearRow.more.join(" et ")} min`) : `→ ${nearRow.destination}`) : nearNext.isLoading ? t("Les passages arrivent…") : t("Pas de passage annoncé")}</Text>
                  </View>
                  {nearRow ? (
                    <Text style={[s.nearMin, { color: colors.success }]}>
                      {nearRow.m}
                      <Text style={s.nearUnit}> min</Text>
                    </Text>
                  ) : null}
                </Pressable>
              ) : (
                <Text style={[s.resSub, { paddingHorizontal: 4 }]}>{t("Les arrêts arrivent…")}</Text>
              )}
            </>
          ) : null}
        </Animated.View>
      ) : null}
      {/* V13 · 2 « Chercher » : la feuille monte en entier ; stations d'abord (avec leurs lignes), puis les adresses ;
          sans texte, l'info trafic et les calques rapides (l'ancien panneau du haut) */}
      {panel ? (
        <Animated.View style={[s.fullSheet, { top: insets.top + 12, backgroundColor: colors.surfaceSecondary, transform: [{ translateY: Animated.add(panelY, searchDrag.y) }] }]} onLayout={searchDrag.onLayout} testID="map-search-sheet">
          <View {...searchDrag.panHandlers} style={{ paddingTop: 8, paddingBottom: 8 }}>
            <View style={[s.grab, { backgroundColor: colors.divider, marginTop: 0, marginBottom: 0 }]} />
          </View>
          <View style={s.searchRow}>
            <View style={[s.search, { flex: 1, minWidth: 0, overflow: "hidden", marginTop: 0, marginHorizontal: 0, backgroundColor: colors.surface, borderColor: colors.brandPrimary, borderWidth: 2 }]}>
              <Lucide name="search" size={18} color={colors.muted} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={want === "lines" && params.for !== "timetable" ? t("Où allez-vous ?") : title}
                placeholderTextColor={colors.muted}
                style={[s.input, { color: colors.onSurface, minWidth: 0 }]}
                returnKeyType="search"
                autoFocus
                testID="map-search"
              />
              {searching ? <ActivityIndicator size="small" color={colors.muted} /> : q ? (
                <Pressable onPress={() => setQ("")} hitSlop={8}>
                  <Lucide name="circle-x" size={18} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>
            <Pressable onPress={closePanel} hitSlop={8} testID="map-search-cancel">
              <Text style={[s.cancel, { color: colors.brandPrimary }]}>{t("Annuler")}</Text>
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
            {!q.trim() ? (
              <View style={[s.panelBody, { backgroundColor: colors.surface }]}>
                <PanelBody
                  alerts={(metro.v?.alerts ?? []) as any}
                  show={look.show}
                  onShow={(k, on) => setLook({ ...savedLook, show: { ...savedLook.show, [k]: on } })}
                  velibHere={velibOk}
                  onDeep={() => (setPanel(false), setRameId(null), setIso(null), setDeep({ k: 1, hideStreets: false }))}
                />
              </View>
            ) : showResults ? (
              <>
                <View style={{ marginTop: 10 }}>
                  <SearchResults hits={hits} q={q.trim()} loading={searching} nothing={!hits.length && !searching} card={colors.surface} onPick={pickHit} testID="map-search" />
                </View>
              </>
            ) : null}
          </ScrollView>
        </Animated.View>
      ) : null}
      {/* en bas : la station ou l'endroit choisi */}
      <Animated.View
        pointerEvents={sel ? "auto" : "none"}
        style={[s.card, selStop && { top: cardTop }, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16, opacity: card, transform: [{ translateY: Animated.add(Animated.add(card.interpolate({ inputRange: [0, 1], outputRange: [260, 0] }), stDrag.y), selStop ? bigY : 0) }] }]}
        onLayout={stDrag.onLayout}
        {...(big && selStop ? {} : stDrag.panHandlers)}
        testID="map-card"
      >
        {selStop ? (
          <View style={big ? { flex: 1, gap: 8 } : { gap: 8 }} onLayout={(e) => !big && setCompactH(e.nativeEvent.layout.height)}>
            {/* V13 · 3 « Une station touchée » : « Partez dans 1 min » pour le meilleur passage (la marche comprise), puis
                les autres directions ; Y aller, Suivre la ligne ; Prévenir, Mon écran, Partager */}
            <View {...(big ? stDrag.panHandlers : {})} style={{ gap: 8 }}>
            <Pressable onPress={() => (haptic("select"), setBig((x) => !x))} hitSlop={14} testID="map-card-grab" accessibilityLabel={t(big ? "Réduire" : "Agrandir")}>
              <View style={[s.grab, { backgroundColor: colors.divider }]} />
            </Pressable>
            <View style={s.cardHead}>
              <Text style={[s.cardTitle, { flex: 1 }, big && { fontSize: 28 }]} numberOfLines={1}>{selStop.name}</Text>
              <Pressable onPress={() => setSel(null)} hitSlop={10} style={[s.closeBtn, { backgroundColor: colors.surfaceTertiary }]} testID="map-card-close" accessibilityLabel={t("Fermer")}>
                <Lucide name="x" size={16} color={colors.muted} />
              </Pressable>
            </View>
            <View style={s.subRow}>
              {selStop.lines.filter((l) => l.mode !== "bus").slice(0, 5).map((l) => <MiniBadge key={l.id} line={l} />)}
              <Text style={[s.cardSub, { flexShrink: 1, minWidth: 0 }]} numberOfLines={1}>
                {[selWalk?.from ? `${t("depuis")} ${selWalk.from}` : "", selWalk ? km(selWalk.m) : "", selWalk ? `${selWalk.w} ${t("min à pied")}` : "", next.data?.traffic?.normal ? t("Trafic normal").toLowerCase() : ""].filter(Boolean).map((x, i) => (i || selStop.lines.some((l) => l.mode !== "bus") ? ` · ${x}` : x)).join("")}
              </Text>
            </View>
            </View>
            {ttMode ? null : next.data?.traffic && !next.data.traffic.normal && next.data.traffic.text ? (
              <Text style={[s.cardSub, { color: scheme === "dark" ? "#FF9F0A" : "#C2410C", marginTop: 2 }]} numberOfLines={2} testID="map-card-traffic">
                {next.data.traffic.text}
              </Text>
            ) : null}
            {ttMode ? null : big && !next.isLoading && nextRows.length ? (
              <ScrollView style={{ flex: 1, marginHorizontal: -4 }} contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: 8 }} testID="map-card-big">
                {filterOpts.length ? (
                  <View style={{ marginTop: 6 }}>
                    <Segmented options={filterOpts} value={lineFilter} onChange={setLineFilter} testID="map-card-filter" />
                  </View>
                ) : null}
                <Text style={s.secHead}>{t("Prochains passages")}</Text>
                <View style={[s.group, { backgroundColor: colors.surfaceSecondary }]}>
                  {allRows.map((r, i) => (
                    <Pressable key={`${r.line.id}-${r.destination}`} onPress={() => setWarnRow({ ...r, station: selStop.name, walk: selWalk?.w ?? 0 })} style={[s.bigRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                      <LineBadge line={r.line} />
                      <Text style={[s.nextDest, { flex: 1 }]} numberOfLines={1}>{r.destination}</Text>
                      <View style={s.bigTimes}>
                        {r.minutes.slice(0, 3).map((m, k) => (
                          <Text key={k} style={k === 0 ? [s.nextMin, { color: colors.success }] : s.nextThen}>{m}</Text>
                        ))}
                      </View>
                    </Pressable>
                  ))}
                </View>
                <Text style={[s.cardSub, { marginTop: 8, paddingHorizontal: 4 }]}>{t("En minutes. Touchez un passage pour être prévenu.")}</Text>
              </ScrollView>
            ) : next.isLoading || nextLoading ? (
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14 }} testID="map-card-loading">
                <ActivityIndicator size="small" color={colors.muted} />
                {nextLoading ? <Text style={s.cardSub}>{t("Horaires en chargement…")}</Text> : null}
              </View>
            ) : nextRows.length ? (
              <>
                {bestRow ? (
                  <Pressable onPress={() => setWarnRow({ ...nextRows[bestRow.i], station: selStop.name, walk: selWalk?.w ?? 0 })} style={[s.bestBox, { backgroundColor: colors.surfaceSecondary }]} testID="map-card-best">
                    <View style={s.subRow}>
                      <MiniBadge line={nextRows[bestRow.i].line} />
                      {/* 16/12 (photos de Malo : la ligne dépassait du cadre) : le terminus se coupe (« … ») s'il est trop long,
                          « passe dans N min » reste toujours entier, et rien ne sort plus du cadre */}
                      <Text style={[s.cardSub, { flexShrink: 1, minWidth: 0 }]} numberOfLines={1}>{`${t("vers")} ${nextRows[bestRow.i].destination}`}</Text>
                      <Text style={[s.cardSub, { flexShrink: 0 }]} numberOfLines={1}>{`· ${t(`passe dans ${bestRow.m} min`)}`}</Text>
                    </View>
                    <Text style={s.bestTitle} numberOfLines={1}>{bestRow.leave <= 0 ? t("Partez maintenant") : t(`Partez dans ${bestRow.leave} min`)}</Text>
                  </Pressable>
                ) : null}
                <View testID="map-card-next">
                  {nextRows.map((r, i) =>
                    bestRow && i === bestRow.i ? null : (
                      <React.Fragment key={`${r.line.id}-${r.destination}`}>
                      {groupsHere.size > 1 && trainGroup(r.line) && (i === 0 || trainGroup(nextRows[i - 1].line) !== trainGroup(r.line)) ? (
                        <Text style={[s.cardSub, { fontFamily: fonts.semibold, marginTop: 10, marginBottom: 2, textTransform: "uppercase", fontSize: 12, letterSpacing: 0.4 }]} testID={`map-card-group-${trainGroup(r.line)}`}>
                          {t(TRAIN_GROUP_LABEL[trainGroup(r.line)!])}
                        </Text>
                      ) : null}
                      <Pressable onPress={() => setWarnRow({ ...r, station: selStop.name, walk: selWalk?.w ?? 0 })} style={[s.nextRow, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                        <LineBadge line={r.line} />
                        <View style={{ flex: 1 }}>
                          <Text style={s.nextDest} numberOfLines={1}>{r.destination}</Text>
                          {r.minutes.length > 1 ? <Text style={s.cardSub}>{t(`puis ${r.minutes.slice(1, 3).join(" et ")} min`)}</Text> : null}
                        </View>
                        <Text style={[s.nextMin, { color: colors.success }]}>
                          {r.minutes[0]}
                          <Text style={s.nextUnit}> min</Text>
                        </Text>
                      </Pressable>
                      </React.Fragment>
                    ),
                  )}
                </View>
                <Pressable onPress={() => (haptic("select"), setBig(true))} style={s.allLink} hitSlop={6} testID="map-card-all">
                  <Text style={[s.allLinkText, { color: colors.brandPrimary }]}>{t("Tous les passages")}</Text>
                  <Lucide name="chevron-right" size={15} color={colors.brandPrimary} />
                </Pressable>
              </>
            ) : (
              // 16/12 : plus de deuxième rangée de pastilles (le « A » en double de Foch) ; les bus seulement, que la
              // ligne du haut ne montre pas, puis une phrase quand aucun passage n'est prévu
              <View style={{ gap: 8 }}>
                {selStop.lines.some((l) => l.mode === "bus") ? <View style={s.cardLines}>{selStop.lines.filter((l) => l.mode === "bus").slice(0, 10).map((l) => <LineBadge key={l.id} line={l} />)}</View> : null}
                {next.data ? <Text style={s.cardSub} testID="map-card-none">{t("Aucun passage prévu pour le moment")}</Text> : null}
              </View>
            )}
            {ttMode ? (
              <PressableScale testID="map-see-times" onPress={() => seeTimes(selStop)} scaleTo={0.97} style={[s.cta, { backgroundColor: colors.brandPrimary }]}>
                <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Voir les horaires")}</Text>
              </PressableScale>
            ) : want === "lines" ? (
              <>
                <View style={s.ctaRow}>
                  <PressableScale testID="map-go" onPress={() => goTo(selStop.name, selStop.lat, selStop.lon, "train-front")} scaleTo={0.97} style={[s.cta, s.ctaIcon, { flex: 1, backgroundColor: colors.brandPrimary }]}>
                    <Lucide name="navigation" size={17} color={colors.onBrandPrimary} />
                    <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Y aller")}</Text>
                  </PressableScale>
                  <PressableScale
                    testID="map-follow-line"
                    onPress={() => {
                      const l = followOf(selStop);
                      if (!l) return;
                      haptic("select");
                      setSel(null);
                      setRameId(null);
                      setPop(null);
                      setFollowed(l);
                    }}
                    scaleTo={0.97}
                    style={[s.cta, { flex: 1, backgroundColor: colors.brandHalo }]}
                  >
                    <Text style={[s.ctaText, { color: colors.brandPrimary }]}>{t("Suivre la ligne")}</Text>
                  </PressableScale>
                </View>
                {big ? null : (
                <View style={s.acts}>
                  {[
                    { icon: "bell", label: "Prévenir", on: () => bestRow && setWarnRow({ ...nextRows[bestRow.i], station: selStop.name, walk: selWalk?.w ?? 0 }), id: "map-act-warn", off: !bestRow },
                    { icon: "monitor", label: "Mon écran", on: () => chooseStop(selStop), id: "map-act-screen", off: false },
                    { icon: "share", label: "Partager", on: () => shareStop(selStop), id: "map-act-share", off: false },
                  ].map((x) => (
                    <PressableScale key={x.id} testID={x.id} onPress={x.off ? undefined : x.on} scaleTo={0.96} style={[s.act, { backgroundColor: colors.surfaceSecondary, opacity: x.off ? 0.45 : 1 }]}>
                      <Lucide name={x.icon as any} size={19} color={colors.brandPrimary} />
                      <Text style={[s.actText, { color: colors.brandPrimary }]} numberOfLines={1}>{t(x.label)}</Text>
                    </PressableScale>
                  ))}
                </View>
                )}
              </>
            ) : (
              <PressableScale testID="map-choose-stop" onPress={() => chooseStop(selStop)} scaleTo={0.97} style={[s.cta, { backgroundColor: colors.brandPrimary }]}>
                <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Choisir cette station")}</Text>
              </PressableScale>
            )}
          </View>
        ) : sel?.kind === "pin" ? (
          <>
            <Text style={s.cardTitle} numberOfLines={1}>{sel.address?.label ?? t("Cet endroit")}</Text>
            <Text style={s.cardSub} numberOfLines={1}>{sel.address ? sel.address.city || " " : t("Recherche de l’adresse…")}</Text>
            {near.length ? (
              <View style={{ gap: 6, marginTop: 4 }}>
                {near.map(({ st, d }) => (
                  <Pressable key={st.id} onPress={() => setSel({ kind: "stop", stop: st })} style={s.nearRow}>
                    <View style={s.resLines}>{st.lines.slice(0, 4).map((l) => <MiniBadge key={l.id} line={l} />)}</View>
                    <Text style={s.nearName} numberOfLines={1}>{st.name}</Text>
                    <Text style={s.cardSub}>{km(d)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {want === "lines" && params.for !== "timetable" && !pick ? (
              <PressableScale testID="map-pin-go" onPress={() => goTo(sel.address?.label ?? t("Cet endroit"), sel.at.lat, sel.at.lon)} scaleTo={0.97} style={[s.cta, s.ctaIcon, { backgroundColor: colors.brandPrimary }]}>
                <Lucide name="navigation" size={17} color={colors.onBrandPrimary} />
                <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Y aller")}</Text>
              </PressableScale>
            ) : null}
            {want !== "lines" ? (
              <PressableScale
                testID="map-choose-place"
                onPress={() => {
                  const a = sel.address;
                  finish({ kind: "place", label: a?.label ?? t("Point sur la carte"), city: a?.city ?? "", lat: sel.at.lat, lon: sel.at.lon });
                }}
                scaleTo={0.97}
                style={[s.cta, { backgroundColor: colors.brandPrimary }]}
              >
                <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Choisir cet endroit")}</Text>
              </PressableScale>
            ) : null}
          </>
        ) : null}
      </Animated.View>

      {bottomSheet ? (
        <Animated.View style={[s.card, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 22, transform: [{ translateY: btDrag.y }] }]} onLayout={btDrag.onLayout} {...btDrag.panHandlers} testID="map-rame-card">
          <View style={[s.grab, { backgroundColor: colors.divider }]} />
          {bottomSheet === "rame" && rame ? (
            <RameSheet
              r={rame}
              follow={follow}
              onFollow={() => setFollow(!follow)}
              onRide={() => (setRide(true), setFollow(true))}
              onIsolate={() => (setIso(rame), closeRame())}
              onClose={closeRame}
            />
          ) : bottomSheet === "line" && iso ? (
            <LineSheet line={iso} rames={rameList} alerts={(metro.v?.alerts ?? []) as any} onAll={() => setIso(null)} />
          ) : bottomSheet === "deep" && deep ? (
            <DeepSheet k={deep.k} hide={deep.hideStreets} onK={(k) => setDeep({ ...deep, k })} onHide={() => setDeep({ ...deep, hideStreets: !deep.hideStreets })} onClose={() => setDeep(null)} />
          ) : null}
        </Animated.View>
      ) : null}
      <PassageWarn row={warnRow} defWhen={prefs.warn} onClose={() => setWarnRow(null)} onDone={(msg) => (setWarnRow(null), setToast(msg))} />
      {toast ? (
        <View style={[s.hint, { bottom: (!sel && !panel && !followed ? restH : 260) + 16, backgroundColor: colors.surface }]} pointerEvents={act ? "box-none" : "none"} testID="map-toast">
          <Lucide name={act ? "map-pin" : "bell"} size={15} color={colors.brandPrimary} />
          <Text style={s.hintText}>{toast}</Text>
          {act ? (
            <Pressable onPress={() => (haptic("select"), act.run(), setToast(null))} hitSlop={10} accessibilityRole="button" testID="map-toast-action">
              <Text style={[s.hintText, { fontFamily: fonts.semibold, color: colors.brandPrimary }]}>{act.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <StationSheet
        station={sheetStation}
        place={fromPlace ? { id: fromPlace.id, lat: fromPlace.address.lat, lon: fromPlace.address.lon } : null}
        onClose={() => setSheetStation(null)}
        onLine={params.for === "timetable" ? (st, l) => router.push({ pathname: "/horaires", params: { any: JSON.stringify({ station: { id: st.id, name: st.name, lat: st.lat, lon: st.lon }, line: l }), via: "map" } } as any) : undefined}
      />
    </View>
  );
}

// V13 · 6 « Prévenir avant le passage » : on choisit le métro (le bon, avec la marche, est coché d'office), puis quand
// être prévenu ; une seule notification, posée sur le téléphone
type WarnRow = { line: Line; destination: string; minutes: number[]; station: string; walk: number };
function PassageWarn({ row, defWhen, onClose, onDone }: { row: WarnRow | null; defWhen: "leave" | "five" | "pass"; onClose: () => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [pick, setPick] = useState(0);
  const [when, setWhen] = useState<"leave" | "five" | "pass">("leave");
  const [base, setBase] = useState(Date.now());
  const times = (row?.minutes ?? []).slice(0, 3);
  useEffect(() => {
    if (!row) return;
    setBase(Date.now());
    const i = row.minutes.slice(0, 3).findIndex((m) => m >= row.walk);
    setPick(i < 0 ? 0 : i);
    setWhen(defWhen === "leave" && row.walk <= 0 ? "five" : defWhen);
  }, [row]);
  if (!row) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const hm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const passAt = (m: number) => new Date(base + m * 60000);
  const m = times[pick] ?? times[0] ?? 0;
  const lead = when === "leave" ? row.walk : when === "five" ? 5 : 0;
  const at = new Date(base + Math.max(0, m - lead) * 60000);
  const tooLate = at.getTime() <= Date.now() + 30000;
  const go = async () => {
    const ok = await askNotifications();
    if (!ok) return onDone(t("Notifications coupées : autorisez-les dans les réglages du téléphone."));
    if (tooLate) return onDone(t("C’est déjà l’heure : partez maintenant !"));
    const body = `${t(MODE_LABEL[(row.line.mode ?? "metro") as TransitMode])} ${row.line.code} · ${row.station} → ${row.destination} · ${t(`passe à ${hm(passAt(m))}`)}`;
    await replaceScheduled("passage-", [{ id: "passage-1", title: when === "leave" ? t("C’est l’heure de partir") : when === "five" ? t("Votre métro passe dans 5 min") : t("Votre métro arrive"), body, date: at, channel: "traffic", data: { url: "/carte" } }]);
    haptic("success");
    onDone(t(`On vous prévient à ${hm(at)}.`));
  };
  return (
    <Sheet visible={!!row} title={t("Prévenir avant le passage")} onClose={onClose} testID="map-warn-sheet">
      <View style={[s.subRow, { marginBottom: 8 }]}>
        <MiniBadge line={row.line} />
        <Text style={s.cardSub} numberOfLines={1}>{`${row.station} · ${t("vers")} ${row.destination}`}</Text>
      </View>
      <Text style={s.secHead}>{t("Quel passage ?")}</Text>
      <View style={[s.group, { backgroundColor: colors.surface }]}>
        {times.map((x, i) => (
          <Pressable key={i} onPress={() => (haptic("select"), setPick(i))} style={[s.res, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]} testID={`map-warn-${i}`}>
            <View style={{ flex: 1 }}>
              <Text style={s.resTitle}>{hm(passAt(x))}</Text>
              <Text style={s.resSub}>{x >= row.walk && row.walk > 0 && i === times.findIndex((y) => y >= row.walk) ? t(`dans ${x} min · le bon si vous partez dans ${Math.max(0, x - row.walk)} min`) : t(`dans ${x} min`)}</Text>
            </View>
            {i === pick ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
          </Pressable>
        ))}
      </View>
      <Text style={s.secHead}>{t("Me prévenir")}</Text>
      <Segmented
        options={[
          { value: "leave", label: t("Quand partir") },
          { value: "five", label: t("5 min avant") },
          { value: "pass", label: t("Au passage") },
        ]}
        value={when}
        onChange={(v) => setWhen(v as typeof when)}
        testID="map-warn-when"
      />
      <Text style={[s.resSub, { marginTop: 8, paddingHorizontal: 4 }]}>
        {when === "leave" ? (row.walk > 0 ? t(`Avec vos ${row.walk} min à pied, on vous prévient à ${hm(at)}.`) : t(`On vous prévient à ${hm(at)}.`)) : t(`On vous prévient à ${hm(at)}.`)}
      </Text>
      <PressableScale onPress={go} scaleTo={0.97} style={[s.cta, s.ctaIcon, { marginTop: 14, backgroundColor: colors.brandPrimary }]} testID="map-warn-go">
        <Lucide name="bell" size={17} color={colors.onBrandPrimary} />
        <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{tooLate ? t("Partez maintenant") : t(`Prévenir à ${hm(at)}`)}</Text>
      </PressableScale>
    </Sheet>
  );
}

// V13 : une feuille qu'on tire au doigt, vers le haut (onUp : elle s'agrandit) comme vers le bas (onDown : elle se réduit,
// ou se ferme si closeOnDown). Elle suit le doigt, puis revient en place ou part, sans rebond.
function useSheetDrag(o: { onUp?: (dy: number) => void; onDown?: (dy: number) => void; closeOnDown: () => boolean; shown: string | null }) {
  const y = useRef(new Animated.Value(0)).current;
  const h = useRef(320);
  const cb = useRef(o);
  cb.current = o;
  const panHandlers = useMemo(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
    // le déplacement affiché : vers le haut, freiné (et borné)
    const seen = (dy: number) => (dy > 0 ? dy : Math.max(-140, dy * (cb.current.onUp ? 0.45 : 0.12)));
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dy) > 14 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(seen(g.dy)),
      onPanResponderRelease: (_e, g) => {
        const up = g.dy < -40 || (g.vy < -0.7 && g.dy < -12);
        const down = g.dy > Math.min(120, h.current / 3) || (g.vy > 0.8 && g.dy > 20);
        if (up && cb.current.onUp) {
          haptic("select");
          cb.current.onUp(seen(g.dy));
          back();
        } else if (down && cb.current.onDown) {
          if (cb.current.closeOnDown()) {
            move(y, { toValue: h.current + 60, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start(() => cb.current.onDown?.(g.dy));
          } else {
            haptic("select");
            cb.current.onDown(seen(g.dy));
            back();
          }
        } else back();
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [y]);
  useEffect(() => {
    if (o.shown) y.setValue(0);
  }, [o.shown, y]);
  return { y, panHandlers, onLayout: (e: any) => (h.current = e.nativeEvent.layout.height) };
}

// V12 suite : une fiche du bas qu'on tire vers le bas (par la barre ou n'importe où) suit le doigt ; au-delà d'un tiers de
// sa hauteur, ou d'un geste vif, elle se ferme, sinon elle revient en douceur
function useDragToClose(onClose: () => void, shown: string | null) {
  const y = useRef(new Animated.Value(0)).current;
  const h = useRef(320);
  const close = useRef(onClose);
  close.current = onClose;
  const panHandlers = useMemo(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(g.dy > 0 ? g.dy : g.dy / 8),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > h.current / 3 || (g.vy > 0.9 && g.dy > 20)) {
          move(y, { toValue: h.current + 60, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start(() => close.current());
        } else back();
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [y]);
  useEffect(() => {
    if (shown) y.setValue(0);
  }, [shown, y]);
  return { y, panHandlers, onLayout: (e: any) => (h.current = e.nativeEvent.layout.height) };
}

// ------------------------------------------------------------ dessins des repères
function StopDot({ big, color, on, name, showName, dark }: { big: boolean; color: string; on: boolean; name: string; showName: boolean; dark: boolean }) {
  const size = on ? 22 : big ? 15 : 10;
  return (
    <View style={{ width: 30, height: 30, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: big || on ? color : "#FFFFFF",
          borderWidth: big || on ? (on ? 4 : 2.5) : 2,
          borderColor: big || on ? "#FFFFFF" : "#7A7A80",
          shadowColor: "#000",
          shadowOpacity: 0.25,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 1 },
          elevation: 3,
        }}
      />
      {showName ? (
        <Text
          numberOfLines={1}
          style={{
            position: "absolute",
            left: 24,
            top: 7,
            width: 150,
            fontFamily: fonts.semibold,
            fontSize: on ? 13 : 11.5,
            color: dark ? "#FFFFFF" : "#1C1C1E",
            textShadowColor: dark ? "rgba(0,0,0,0.9)" : "rgba(255,255,255,0.95)",
            textShadowRadius: 3,
          }}
        >
          {name}
        </Text>
      ) : null}
    </View>
  );
}

function MeDot() {
  const acc = useTheme().colors.brandPrimary; // V11 (Q04) : la couleur de l'appli
  return (
    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: acc + "2E", alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: acc, borderWidth: 2.5, borderColor: "#FFFFFF" }} />
    </View>
  );
}

function Pin({ color }: { color: string }) {
  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: color, borderWidth: 3, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center", elevation: 4, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#FFFFFF" }} />
      </View>
      <View style={{ width: 3, height: 12, backgroundColor: color, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
    </View>
  );
}

function MiniBadge({ line }: { line: Line }) {
  return (
    <View style={{ minWidth: 20, height: 18, paddingHorizontal: 4, borderRadius: line.mode === "metro" ? 9 : line.mode === "bus" ? 3 : 5, backgroundColor: line.color || "#888", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 10.5, color: line.text_color || "#FFF" }} numberOfLines={1}>
        {line.code}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1 },
  top: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 12, gap: 8 },
  bar: { height: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", paddingLeft: 4, elevation: 6, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  barBtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  panel: { borderRadius: 25, paddingTop: 4, paddingBottom: 14, elevation: 8, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 6 } },
  search: { marginTop: 6, marginHorizontal: 14, height: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  side3d: { fontFamily: fonts.bold, fontSize: 15, letterSpacing: -0.2 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, paddingVertical: 0 },
  results: { borderRadius: 20, paddingVertical: 6, elevation: 6, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  res: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 9 },
  resIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  resTitle: { fontFamily: fonts.medium, fontSize: 15.5, color: c.onSurface },
  resSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  resLines: { flexDirection: "row", gap: 4, marginTop: 3, flexWrap: "wrap" },
  empty: { padding: 16, fontFamily: fonts.regular, fontSize: 14, color: c.muted, textAlign: "center" },
  side: { position: "absolute", right: 12, width: 46, borderRadius: 14, elevation: 5, shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  sideBtn: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
  sideTop: { borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  sideBottom: { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  sideDot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5, borderColor: "#FFFFFF" },
  sideSep: { height: StyleSheet.hairlineWidth, marginHorizontal: 9 },
  hint: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, height: 38, paddingHorizontal: 16, borderRadius: 19, elevation: 4, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  hintText: { fontFamily: fonts.medium, fontSize: 13.5, color: c.onSurface },
  card: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 18, gap: 8, elevation: 10, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 18, shadowOffset: { width: 0, height: -2 } },
  cardTitle: { fontFamily: fonts.bold, fontSize: 21, letterSpacing: -0.4, color: c.onSurface },
  cardSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  cardLines: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  offline: { position: "absolute", left: 66, right: 70, height: 44, borderRadius: 22, backgroundColor: "#FFF4D6", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, elevation: 4, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  offlineText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: "#8A5A00" },
  allLink: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-start", paddingVertical: 2 },
  allLinkText: { fontFamily: fonts.medium, fontSize: 14.5 },
  bigRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingHorizontal: 14 },
  bigTimes: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  glass: { position: "absolute", width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", elevation: 5, shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  rest: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 4, elevation: 10, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: -2 } },
  pickTitle: { fontFamily: fonts.bold, fontSize: 19, color: c.onSurface },
  pickCancel: { fontFamily: fonts.regular, fontSize: 17 },
  restSearch: { height: 44, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, marginTop: 4 },
  restSearchText: { fontFamily: fonts.regular, fontSize: 17, flex: 1 },
  chips: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  chip: { flexDirection: "row", alignItems: "center", gap: 7, height: 38, borderRadius: 19, paddingLeft: 5, paddingRight: 13 },
  chipIcon: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  chipText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface, maxWidth: 140 },
  chipTime: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  secHead: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3, paddingHorizontal: 4, marginTop: 16, marginBottom: 7 },
  group: { borderRadius: 14, overflow: "hidden" },
  nearCard: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  nearMin: { fontFamily: fonts.bold, fontSize: 24, fontVariant: ["tabular-nums"] },
  nearUnit: { fontFamily: fonts.semibold, fontSize: 14 },
  meIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  fullSheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, elevation: 14, shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 22, shadowOffset: { width: 0, height: -2 } },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  cancel: { fontFamily: fonts.regular, fontSize: 17 },
  panelBody: { borderRadius: 14, marginTop: 14, paddingVertical: 4 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  subRow: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "nowrap" },
  bestBox: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginTop: 6, gap: 2 },
  bestTitle: { fontFamily: fonts.bold, fontSize: 26, letterSpacing: -0.5, color: c.onSurface },
  ctaIcon: { flexDirection: "row", gap: 8 },
  acts: { flexDirection: "row", gap: 8, marginTop: 4 },
  act: { flex: 1, height: 58, borderRadius: 14, alignItems: "center", justifyContent: "center", gap: 3 },
  actText: { fontFamily: fonts.medium, fontSize: 12.5 },
  cta: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 8 },
  ctaRow: { flexDirection: "row", gap: 10 },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: -10, marginBottom: 2 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  nextBox: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4 },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46 },
  nextDest: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface },
  nextMin: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface, fontVariant: ["tabular-nums"] },
  nextUnit: { fontFamily: fonts.medium, fontSize: 14 },
  nextThen: { width: 26, textAlign: "right", fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  ctaText: { fontFamily: fonts.semibold, fontSize: 16.5 },
  fromRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 },
  fromChip: { flexDirection: "row", alignItems: "center", gap: 5, height: 30, paddingHorizontal: 11, borderRadius: 15 },
  fromText: { fontFamily: fonts.medium, fontSize: 13, maxWidth: 120 },
  nearRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  nearName: { flex: 1, fontFamily: fonts.medium, fontSize: 14.5, color: c.onSurface },
}));
