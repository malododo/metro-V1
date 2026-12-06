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
import { ActivityIndicator, Animated, Easing, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, View } from "react-native";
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
import { LineBadge, PressableScale } from "@/src/components/ui";
import { getLang, t } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { satelliteHere, velibHere } from "@/src/map/style";
import { ClockBar, DeepSheet, LineSheet, liveState, PanelBody, PanelHead, RameSheet, RideBar, RideStops, useRames } from "@/src/map/RamesUi";
import type { Rame } from "@/src/map/rames";
import { FpsMeter } from "@/src/map/FpsMeter";
import { FollowBar, LayersPop, lineKey, LinesPop, MapLine } from "@/src/map/LinesUi";
import { answerPick, MapPick } from "@/src/mapPick";
import { requestCarte } from "@/src/map/carteStore";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { spring } from "@/src/motion";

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
export type CarteParams = { want?: string; place?: string; lat?: string; lon?: string; title?: string; for?: string; layer?: string };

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
  const map = useRef<{ flyTo: (p: LatLon, zoom?: number) => void; region: () => Region }>(null);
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
  const card = useRef(new Animated.Value(sel ? 1 : 0)).current;
  // V12 suite : les fiches du bas suivent le doigt quand on les tire vers le bas (avant : il fallait toucher la carte)
  const stDrag = useDragToClose(() => setSel(null), sel ? (sel.kind === "stop" ? `s:${sel.stop.id}` : `p:${sel.at.lat},${sel.at.lon}`) : null);
  const center = region?.center ?? start;
  const satHere = satelliteHere(center.lat, center.lon);
  const velibOk = velibHere(center.lat, center.lon);

  // en partant sans choisir : la page qui attendait reçoit « rien » (la carte est cachée, pas détruite)
  const wasOnScreen = useRef(onScreen);
  useEffect(() => {
    if (onScreen && !wasOnScreen.current) {
      // de retour sur la carte : une nouvelle visite, avec ce qu'elle demande (un endroit, un lieu, les Vélib')
      answered.current = false;
      setSel(null);
      setSheetStation(null);
      setQ("");
      setResults(null);
      setVelibNow(params.layer === "velib");
      const p = params.lat && params.lon ? { lat: Number(params.lat), lon: Number(params.lon) } : params.place ? places.find((x) => x.id === params.place)?.address ?? null : null;
      if (p) map.current?.flyTo({ lat: p.lat, lon: p.lon }, params.lat ? 16 : 15);
    }
    if (!onScreen && wasOnScreen.current) {
      if (!answered.current) answerPick(null);
      Keyboard.dismiss();
    }
    wasOnScreen.current = onScreen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onScreen]);
  useEffect(() => () => {
    if (!answered.current) answerPick(null);
  }, []);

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
        .catch(() => undefined)
        .finally(() => live && setLoading(false));
    }, 320);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [region]);

  // la carte de sélection monte d'en bas
  useEffect(() => {
    spring(card, { toValue: sel ? 1 : 0, useNativeDriver: true, speed: 16, bounciness: 4 }).start();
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
        setResults({ stations: st ?? [], places: (pl ?? []).slice(0, 5) });
        if (st && pl) setSearching(false);
      };
      const ask = (left: number) =>
        searchStations(qq, c.lat, c.lon)
          .then((r) => {
            // V11 : une liste partielle (source lente côté serveur) se complète d'elle-même 2,5 s plus tard
            if (r.partial && left > 0) setTimeout(() => live && ask(left - 1), 2500);
            return r.stations.slice(0, 5);
          })
          .catch(() => st ?? ([] as SearchStation[]))
          .then((x) => ((st = x), show()));
      ask(3);
      if (qq.length >= 3)
        searchAddress(qq, c)
          .catch(() => [] as AddressResult[])
          .then((x) => ((pl = x), show()));
    }, 220);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q, start]);

  const locate = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      setMe(p);
      map.current?.flyTo(p, Math.max(16, region?.zoom ?? 16));
    } catch {}
  };
  // votre position en arrivant, si elle est déjà permise (sans rien demander)
  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((p) => (p.status === "granted" ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => pos && setMe({ lat: pos.coords.latitude, lon: pos.coords.longitude }))
      .catch(() => undefined);
  }, []);

  const finish = (r: MapPick) => {
    answered.current = true;
    answerPick(r);
    router.back();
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
      .catch(() => undefined);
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
    setSel({ kind: "stop", stop: st, at: tapped?.drawn }); // at : la station dessinée sur ses lignes, où poser le rond
    Keyboard.dismiss();
  };

  const selStop = sel?.kind === "stop" ? sel.stop : null;
  // V11 (C08) : les prochains départs de la station touchée (même lecture qu'« Autour de moi »)
  const next = useQuery({
    queryKey: ["stop-next", selStop?.id ?? ""],
    enabled: !!selStop,
    queryFn: () =>
      api<{ lines: { line: Line; directions: { destination: string; minutes: number[] }[] }[]; traffic?: { normal: boolean; text?: string } | null }>("/stop/next", {
        method: "POST",
        body: JSON.stringify({ id: selStop!.id, name: selStop!.name, lat: selStop!.lat, lon: selStop!.lon, distance_m: 0, lines: selStop!.lines }),
        timeout: 20000,
      }),
    staleTime: 30000,
  });
  const nextRows = (next.data?.lines ?? []).flatMap((l) => l.directions.filter((d) => d.minutes.length).map((d) => ({ line: l.line, ...d }))).slice(0, 4);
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

  const title = params.title || (want === "lines" ? t("Choisir une station") : t("Choisir sur la carte"));
  const showResults = !!results && q.trim().length >= 2;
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
  const riding = ride && !!rame;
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
          dark={scheme === "dark"}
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
          onGesture={() => Keyboard.dismiss()}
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
          trains={rames?.feed.rames.length ? undefined : trains}
          rames={ramesView}
          onRamePress={pressRame}
          tilt={tilt || !!deep}
          depth={deep}
        />
      ) : (
        <TileMap
          ref={map as any}
          testID="map"
          initial={start}
          initialZoom={startZoom}
          dark={scheme === "dark"}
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
      <View style={[s.top, { paddingTop: insets.top + 8 }, riding && { display: "none" }]} pointerEvents="box-none">
        {!panel && followed ? null : !panel ? (
          <ClockBar live={live} onBack={() => router.back()} onOpen={() => (setSel(null), setPanel(true))} onSearch={() => (setSel(null), setPanel(true))} />
        ) : (
          <View style={[s.panel, { backgroundColor: colors.surface }]}>
            <PanelHead live={live} onBack={() => router.back()} onClose={() => (Keyboard.dismiss(), setQ(""), setPanel(false))} />
            <View style={[s.search, { backgroundColor: colors.surfaceSecondary }]}>
              <Lucide name="search" size={18} color={colors.muted} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={want === "lines" || params.title ? title : t("Une station, une ligne, une adresse…")}
                placeholderTextColor={colors.muted}
                style={[s.input, { color: colors.onSurface }]}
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
            {!q.trim() ? (
              <PanelBody
                alerts={(metro.v?.alerts ?? []) as any}
                show={look.show}
                onShow={(k, on) => setLook({ ...savedLook, show: { ...savedLook.show, [k]: on } })}
                velibHere={velibOk}
                onDeep={() => (setPanel(false), setRameId(null), setIso(null), setDeep({ k: 1, hideStreets: false }))}
              />
            ) : (
              <View style={{ height: 10 }} />
            )}
          </View>
        )}
        {panel && showResults ? (
          <View style={[s.results, { backgroundColor: colors.surface }]}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 340 }}>
              {results!.stations.map((st) => (
                <Pressable
                  key={st.id}
                  style={({ pressed }) => [s.res, pressed && { backgroundColor: colors.surfaceSecondary }]}
                  onPress={() => {
                    Keyboard.dismiss();
                    setQ("");
                    map.current?.flyTo({ lat: st.lat, lon: st.lon }, 16.5);
                    const ms: MapStop = { id: st.id, name: st.name, lat: st.lat, lon: st.lon, distance_m: 0, modes: (st.modes ?? []) as TransitMode[], lines: st.lines ?? [] };
                    setStops((o) => ({ ...o, [ms.id]: o[ms.id] ?? ms }));
                    setSel({ kind: "stop", stop: ms });
                  }}
                >
                  <View style={[s.resIcon, { backgroundColor: colors.surfaceSecondary }]}>
                    <Lucide name="train-front" size={17} color={colors.onSurface} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.resTitle} numberOfLines={1}>{st.name}</Text>
                    <View style={s.resLines}>{(st.lines ?? []).slice(0, 6).map((l: Line) => <MiniBadge key={l.id} line={l} />)}</View>
                  </View>
                </Pressable>
              ))}
              {results!.places.map((a) => (
                <Pressable
                  key={a.id}
                  style={({ pressed }) => [s.res, pressed && { backgroundColor: colors.surfaceSecondary }]}
                  onPress={() => {
                    Keyboard.dismiss();
                    setQ("");
                    const at = { lat: a.lat, lon: a.lon };
                    map.current?.flyTo(at, 16.5);
                    setSel({ kind: "pin", at, address: a });
                  }}
                >
                  <View style={[s.resIcon, { backgroundColor: colors.surfaceSecondary }]}>
                    <Lucide name={placeIcon(a) as any} size={17} color={colors.onSurface} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.resTitle} numberOfLines={1}>{a.label}</Text>
                    {a.city ? <Text style={s.resSub} numberOfLines={1}>{a.city}</Text> : null}
                  </View>
                </Pressable>
              ))}
              {!results!.stations.length && !results!.places.length && !searching ? <Text style={s.empty}>{t("Rien trouvé. Essayez un autre nom, ou cherchez sur la carte.")}</Text> : null}
            </ScrollView>
          </View>
        ) : null}
      </View>

      {/* V11 suite n°2, point 6 (maquette « 8-carte-cote ») : à droite, la colonne qui reste la même — Calques, Lignes, 3D,
          Position ; Calques et Lignes ouvrent une bulle à côté. Plus rien en bas au repos. */}
      {!panel && !riding ? (
        <View style={[s.side, { top: insets.top + 8 + (followed ? 56 : 50) + 12, backgroundColor: colors.surface }]}>
          {vector ? (
            <Pressable onPress={() => (haptic("select"), Keyboard.dismiss(), setSel(null), setPop(pop === "layers" ? null : "layers"))} style={[s.sideBtn, s.sideTop, pop === "layers" && { backgroundColor: "#1C1C1E" }]} testID="map-layers" accessibilityRole="button" accessibilityState={{ expanded: pop === "layers" }} accessibilityLabel={t("Calques")}>
              <Lucide name="layers" size={21} color={pop === "layers" ? "#FFFFFF" : colors.onSurface} />
            </Pressable>
          ) : null}
          {vector ? <View style={[s.sideSep, { backgroundColor: colors.surfaceTertiary }]} /> : null}
          {vector ? (
            <Pressable onPress={() => (haptic("select"), Keyboard.dismiss(), setSel(null), setPop(pop === "lines" ? null : "lines"))} style={[s.sideBtn, pop === "lines" && { backgroundColor: "#1C1C1E" }]} testID="map-lines-btn" accessibilityRole="button" accessibilityState={{ expanded: pop === "lines" }} accessibilityLabel={t("Lignes")}>
              {allLines.length ? (
                <View style={{ flexDirection: "row", gap: 2 }}>
                  {allLines.slice(0, 2).map((x) => (
                    <View key={x.key} style={[s.sideDot, { backgroundColor: x.line.color || "#8E8E93" }]} />
                  ))}
                </View>
              ) : (
                <Lucide name="list" size={20} color={pop === "lines" ? "#FFFFFF" : colors.onSurface} />
              )}
            </Pressable>
          ) : null}
          {vector ? <View style={[s.sideSep, { backgroundColor: colors.surfaceTertiary }]} /> : null}
          {vector ? (
            <Pressable
              onPress={() => (haptic("select"), deep ? setDeep(null) : setTilt(!tilt))}
              style={s.sideBtn}
              testID="map-3d"
              accessibilityRole="button"
              accessibilityLabel={t(tilt || deep ? "Carte à plat" : "Carte inclinée")}
            >
              <Text style={[s.side3d, { color: tilt || deep ? colors.brandPrimary : colors.onSurface }]}>{tilt || deep ? "2D" : "3D"}</Text>
            </Pressable>
          ) : null}
          {vector ? <View style={[s.sideSep, { backgroundColor: colors.surfaceTertiary }]} /> : null}
          <Pressable onPress={locate} style={[s.sideBtn, s.sideBottom]} testID="map-locate" accessibilityRole="button" accessibilityLabel={t("Ma position")}>
            <Lucide name="navigation" size={19} color={colors.brandPrimary} />
          </Pressable>
        </View>
      ) : null}
      {!panel && !riding && vector && pop === "layers" ? (
        <LayersPop
          look={look}
          onLook={setLook}
          ramesHere={rameList.length}
          velibHere={velibOk}
          velibOn={look.show.velib}
          onVelib={() => setLook({ ...savedLook, show: { ...savedLook.show, velib: !look.show.velib } })}
          deepOn={!!deep}
          onDeep={(on) => (on ? (setRameId(null), setIso(null), setPop(null), setDeep({ k: 1, hideStreets: false })) : setDeep(null))}
          satHere={satHere}
          top={insets.top + 8 + (followed ? 56 : 50) + 12}
          right={12 + 46 + 8}
        />
      ) : null}
      {!panel && !riding && vector && pop === "lines" ? (
        <LinesPop
          lines={allLines}
          look={look}
          onLook={setLook}
          alerts={(metro.v?.alerts ?? []) as any}
          onFollow={(l) => (setSel(null), setRameId(null), setPop(null), setFollowed(l))}
          top={insets.top + 8 + (followed ? 56 : 50) + 12}
          right={12 + 46 + 8}
        />
      ) : null}
      {followed && !panel && !riding ? <FollowBar line={followed} rames={rameList} alerts={(metro.v?.alerts ?? []) as any} center={center} onClose={() => setFollowed(null)} top={insets.top + 8} /> : null}
      {bottomSheet || riding || panel ? null : loading && !visible.length && zoom >= (vector ? STATIONS_FROM : STOPS_FROM) ? (
        <View style={[s.hint, { bottom: 40 + insets.bottom, backgroundColor: colors.surface }]} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.muted} />
          <Text style={s.hintText}>{t("Les arrêts arrivent…")}</Text>
        </View>
      ) : !vector && zoom < STOPS_FROM && !sel ? (
        <View style={[s.hint, { bottom: 40 + insets.bottom, backgroundColor: colors.surface }]} pointerEvents="none">
          <Lucide name="zoom-in" size={15} color={colors.muted} />
          <Text style={s.hintText}>{t("Zoomez pour voir les arrêts")}</Text>
        </View>
      ) : null}

      {/* en bas : la station ou l'endroit choisi */}
      <Animated.View
        pointerEvents={sel ? "auto" : "none"}
        style={[s.card, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16, opacity: card, transform: [{ translateY: Animated.add(card.interpolate({ inputRange: [0, 1], outputRange: [260, 0] }), stDrag.y) }] }]}
        onLayout={stDrag.onLayout}
        {...stDrag.panHandlers}
        testID="map-card"
      >
        {selStop ? (
          <>
            {/* V11 (C08 · D30, maquette « carte-v11 ») : une fiche courte — le nom, la ligne et la marche, les prochains
                départs de chaque sens, puis « Y aller » et « Suivre la ligne » */}
            <View style={[s.grab, { backgroundColor: colors.divider }]} />
            <View style={s.cardHead}>
              <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={1}>{selStop.name}</Text>
              <Pressable onPress={() => setSel(null)} hitSlop={10} testID="map-card-close" accessibilityLabel={t("Fermer")}>
                <Lucide name="x" size={22} color={colors.muted} />
              </Pressable>
            </View>
            <Text style={s.cardSub} numberOfLines={1}>
              {[
                (() => {
                  const l = selStop.lines.find((x) => x.mode !== "bus") ?? selStop.lines[0];
                  return l ? `${t(MODE_LABEL[(l.mode ?? "metro") as TransitMode])} ${l.code}${selStop.lines.length > 1 ? ` +${selStop.lines.length - 1}` : ""}` : "";
                })(),
                (() => {
                  // la marche seulement quand elle a du sens (moins de 30 min)
                  if (!me) return "";
                  const w = Math.max(1, Math.round(Math.hypot((selStop.lat - me.lat) * 111000, (selStop.lon - me.lon) * 111000 * Math.cos((me.lat * Math.PI) / 180)) / 80));
                  return w <= 30 ? `${w} ${t("min à pied")}` : "";
                })(),
                next.data?.traffic?.normal ? t("Trafic normal").toLowerCase() : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {next.data?.traffic && !next.data.traffic.normal && next.data.traffic.text ? (
              <Text style={[s.cardSub, { color: scheme === "dark" ? "#FF9F0A" : "#C2410C", marginTop: 2 }]} numberOfLines={2} testID="map-card-traffic">
                {next.data.traffic.text}
              </Text>
            ) : null}
            <View style={[s.nextBox, { borderTopColor: colors.divider }]} testID="map-card-next">
              {next.isLoading ? (
                <ActivityIndicator size="small" color={colors.muted} style={{ paddingVertical: 10 }} />
              ) : nextRows.length ? (
                nextRows.map((r, i) => (
                  <View key={`${r.line.id}-${r.destination}`} style={[s.nextRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                    <LineBadge line={r.line} />
                    <Text style={s.nextDest} numberOfLines={1}>{`→ ${r.destination}`}</Text>
                    <Text style={s.nextMin}>
                      {r.minutes[0]}
                      <Text style={s.nextUnit}> min</Text>
                    </Text>
                    <Text style={s.nextThen}>{r.minutes[1] != null ? String(r.minutes[1]) : ""}</Text>
                  </View>
                ))
              ) : (
                <View style={s.cardLines}>{selStop.lines.slice(0, 10).map((l) => <LineBadge key={l.id} line={l} />)}</View>
              )}
            </View>
            {want === "lines" && places.length > 1 ? (
              <View style={s.fromRow}>
                <Text style={[s.cardSub, { flexShrink: 0 }]}>{t("Depuis")}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {places.map((p) => {
                    const on = fromPlace?.id === p.id;
                    return (
                      <Pressable key={p.id} onPress={() => setPlaceId(p.id)} style={[s.fromChip, { backgroundColor: on ? colors.onSurface : colors.surfaceSecondary }]}>
                        <Lucide name={(p.icon || "map-pin") as any} size={13} color={on ? colors.surface : colors.onSurface} />
                        <Text style={[s.fromText, { color: on ? colors.surface : colors.onSurface }]} numberOfLines={1}>{p.name}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
            {want === "lines" ? (
              <View style={s.ctaRow}>
                <PressableScale
                  testID="map-go"
                  onPress={() => router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${selStop.lon.toFixed(5)};${selStop.lat.toFixed(5)}`, name: selStop.name, icon: "train-front" }) } } as any)}
                  scaleTo={0.97}
                  style={[s.cta, { flex: 1, backgroundColor: colors.brandPrimary }]}
                >
                  <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Y aller")}</Text>
                </PressableScale>
                <PressableScale testID="map-choose-stop" onPress={() => chooseStop(selStop)} scaleTo={0.97} style={[s.cta, { flex: 1, backgroundColor: colors.brandHalo }]}>
                  <Text style={[s.ctaText, { color: colors.brandPrimary }]}>{t("Suivre la ligne")}</Text>
                </PressableScale>
              </View>
            ) : (
              <PressableScale testID="map-choose-stop" onPress={() => chooseStop(selStop)} scaleTo={0.97} style={[s.cta, { backgroundColor: colors.brandPrimary }]}>
                <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{t("Choisir cette station")}</Text>
              </PressableScale>
            )}
          </>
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

      {labo.fps ? <FpsMeter top={insets.top + 8 + 50 + 12} /> : null}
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
      <StationSheet
        station={sheetStation}
        place={fromPlace ? { id: fromPlace.id, lat: fromPlace.address.lat, lon: fromPlace.address.lon } : null}
        onClose={() => setSheetStation(null)}
        onLine={params.for === "timetable" ? (st, l) => router.push({ pathname: "/horaires", params: { any: JSON.stringify({ station: { id: st.id, name: st.name, lat: st.lat, lon: st.lon }, line: l }), via: "map" } } as any) : undefined}
      />
    </View>
  );
}

// V12 suite : une fiche du bas qu'on tire vers le bas (par la barre ou n'importe où) suit le doigt ; au-delà d'un tiers de
// sa hauteur, ou d'un geste vif, elle se ferme, sinon elle revient en douceur
function useDragToClose(onClose: () => void, shown: string | null) {
  const y = useRef(new Animated.Value(0)).current;
  const h = useRef(320);
  const close = useRef(onClose);
  close.current = onClose;
  const panHandlers = useMemo(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, damping: 22, stiffness: 260, mass: 0.9 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.4,
      onMoveShouldSetPanResponderCapture: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => y.setValue(g.dy > 0 ? g.dy : g.dy / 8),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > h.current / 3 || (g.vy > 0.9 && g.dy > 20)) {
          Animated.timing(y, { toValue: h.current + 60, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => close.current());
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
