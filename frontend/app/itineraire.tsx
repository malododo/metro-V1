// Itinéraire (10.0, refait) : d'un lieu, d'une station ou d'une adresse à une autre — maintenant, en partant à une heure
// ou pour arriver à une heure. En haut, Départ et Arrivée dans une seule carte (un bouton pour les inverser), puis
// « Partir maintenant ▾ ». Chaque trajet tient sur une carte de trois lignes : l'heure de départ en grand avec « → arrivée
// · durée », les lignes reliées par de fines flèches (et la marche), puis un verdict en une phrase, calculé en comparant
// les trajets proposés (src/calm.ts › verdict10 : « Le plus rapide », « Plus court, mais correspondance serrée »…).
// Toucher un trajet le choisit et ouvre son détail, une feuille qui glisse du bas : la frise verticale aux couleurs des
// lignes, les heures, la voiture où monter quand on la connaît, les arrêts repliés. Une seule action : « Partir »
// (src/trip.ts) — le trajet s'affiche sur l'objet, le téléphone prévient quand partir puis deux arrêts avant de
// descendre, et le serveur le garde comme « trajet en cours » ; il reste en haut de la page, avec « Arrêter ».
// Gardés : favoris, récents, options (profil, modes à éviter), « Rien ne presse », à pied ou à vélo, le prochain
// rendez-vous de l'agenda, le réveil pour ce trajet, le partage, l'empreinte carbone.
// Île-de-France (calculateur d'IDFM, temps réel), Suisse, trajets directs des réseaux en données ouvertes.
import { SPRING } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { pickOnMap } from "@/src/mapPick";
import { Image as ExpoImage } from "expo-image";
import { Hit, Mine, usePlaceSearch } from "@/src/placeSearch";
import { PlaceCard, SearchResults } from "@/src/components/SearchResults";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GestureDetector, useNativeGesture, usePanGesture } from "react-native-gesture-handler";
import { ActivityIndicator, Animated, Keyboard, Linking, Modal, PanResponder, Platform, Pressable, ScrollView, Share, View, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchTripPlan } from "@/src/api";
import { LegChainSmall, OtherCard, orderBySafety, otherTitle, SafeBadge } from "@/src/components/JourneyParts";
import { VectorMap, VectorMapHandle } from "@/src/components/VectorMap";
import { useMapLook } from "@/src/map/LayersSheet";
import { getLang } from "@/src/i18n";
import { fetchJourney, Journey, JourneyProfile, MODE_LABEL, placeIcon, searchAddress, searchStations, SearchStation, TransitMode, useDevice, searchRefetch } from "@/src/api";
import { Group, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { measureRect, Rect } from "@/src/components/ZoomPage";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PressableScale, Segmented } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { locale, t } from "@/src/i18n";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { Calm, calmLine, calmOf, relaxed, Verdict10, verdict10, verdictText, wakeFor } from "@/src/calm";
import { haversine } from "@/src/geo";
import { tomorrow } from "@/src/dates";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { RamePos } from "@/src/components/RamePos";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { putHomeTrip, ridesOf, scheduleLeave, scheduleWake, sendToObject, shareActiveTrip, startTrip, stopTrip, useActiveTrip } from "@/src/trip";
import { Crowd, crowding } from "@/src/crowding";
import { useLabo } from "@/src/labo";
import { useAccount } from "@/src/account";
import { useMetro } from "@/src/useMetro";
import { useAgenda } from "@/src/usePhone";
import { storage } from "@/src/utils/storage";
import { GlassButton } from "@/src/components/GlassButton";
import { haptic } from "@/src/a11y";
import { useBackInside } from "@/src/backStack";
import { usePlaceTimes } from "@/src/placeTimes";
import { somePosition } from "@/src/position";
import { quiet } from "@/src/quiet";

type End = { id: string; name: string; sub?: string; icon?: string };
type When = { mode: "now" | "depart" | "arrive"; at: Date };
const RECENT = "journey_recent_v1";
const FAVS = "journey_favs_v1";
const PROFILES: { v: JourneyProfile; label: string; icon: string }[] = [
  { v: "best", label: "Conseillé", icon: "sparkles" },
  { v: "fast", label: "Plus rapide", icon: "zap" },
  { v: "less_walk", label: "Moins de marche", icon: "footprints" },
  { v: "less_transfers", label: "Moins de correspondances", icon: "git-merge" },
  { v: "accessible", label: "Accessible", icon: "accessibility" },
];
const AVOIDS: { v: string; label: string; icon: string }[] = [
  { v: "bus", label: "Bus", icon: "bus" },
  { v: "rer", label: "RER", icon: "train-front" },
  { v: "train", label: "Train", icon: "train-track" },
  { v: "tram", label: "Tram", icon: "tram-front" },
  { v: "metro", label: "Métro", icon: "train-front-tunnel" },
];
const MODE_ICON_OF: Record<TransitMode, string> = { metro: "train-front-tunnel", rer: "train-front", train: "train-track", tram: "tram-front", bus: "bus" };
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${d.getHours()}:${pad(d.getMinutes())}`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
// Un lieu ou une adresse : ses coordonnées (« lon;lat », comprises par le calculateur d'Île-de-France)
const coordEnd = (name: string, lat: number, lon: number, extra: Partial<End> = {}): End => ({ id: `${lon.toFixed(5)};${lat.toFixed(5)}`, name, ...extra });
// La couleur d'une ligne sur la frise (le noir des lignes « sans couleur » passe en couleur du texte, lisible en sombre)
const railOf = (c: string, fallback: string) => (!c || /^#0{3,6}$/i.test(c) ? fallback : c);
const walkOf = (j: Journey) => j.walk_minutes ?? j.legs.reduce((a, l) => a + (l.kind === "walk" ? l.minutes : 0), 0);

export default function JourneyPage() {
  const params = useLocalSearchParams<{ from?: string; to?: string; pick?: string; here?: string; who?: string; at?: string }>();
  // V13 (point 32) : ouvert depuis Réglages › La maison pour régler le trajet du matin de quelqu'un
  const whoParam = (params.who ?? "").slice(0, 30);
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const { data: device } = useDevice();
  const places = device?.places ?? [];
  const home = places[0]?.address ?? device?.profiles?.home?.address ?? null;
  // ouvert depuis un favori de l'accueil : départ et arrivée déjà choisis
  const parse = (x?: string): End | null => {
    try {
      return x ? (JSON.parse(x) as End) : null;
    } catch {
      return null;
    }
  };
  const [from, setFrom] = useState<End | null>(() => parse(params.from));
  const [to, setTo] = useState<End | null>(() => parse(params.to));
  // V13 (11/12, maquette v13-trajet-beau, choisie par Malo) : une seule page « Trajet ». Les deux champs sont dans la
  // page (plus de page de recherche par-dessus, qui ramenait ailleurs au retour) ; on choisit, la réponse arrive dessous.
  const [editing, setEditing] = useState<"from" | "to" | null>(params.pick === "to" ? "to" : null);
  const [query, setQuery] = useState("");
  const [deb, setDeb] = useState("");
  useEffect(() => {
    const h = setTimeout(() => setDeb(query.trim()), 220);
    return () => clearTimeout(h);
  }, [query]);
  const refFrom = useRef<any>(null);
  const refTo = useRef<any>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [when, setWhen] = useState<When>(() => {
    // « arrive:2026-12-11T09:00 » ou « depart:… » (liens de l'appli, aperçus)
    const at = /^(arrive|depart):(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/.exec(params.at ?? "");
    if (at) {
      const d = new Date(at[2]);
      if (!isNaN(d.getTime())) return { mode: at[1] as "arrive" | "depart", at: d };
    }
    if (!params.who) return { mode: "now", at: new Date() };
    const d = new Date(Date.now() + 86400000);
    d.setHours(8, 30, 0, 0);
    return { mode: "arrive", at: d };
  });
  const [profile, setProfile] = useState<JourneyProfile>("best");
  const [avoid, setAvoid] = useState<string[]>([]);
  const [sheet, setSheet] = useState<null | "time" | "options">(null);
  const [recent, setRecent] = useState<[End, End][]>([]);
  const [favs, setFavs] = useState<[End, End][]>([]);
  const [sel, setSel] = useState(0); // le trajet choisi : bordure bleue, et c'est lui que « Partir » lance
  const [detail, setDetail] = useState<number | null>(null); // le trajet dont le détail est ouvert
  const [detailFrom, setDetailFrom] = useState<Rect | null>(null); // la carte d'où sort la page du détail (planche 14)
  const [later, setLater] = useState<Date | null>(null); // « Plus tard » : après le dernier trajet affiché
  // V11 (P05) : « Arriver avant 9:00 » garde une marge (réglable, retenue sur ce téléphone)
  const [margin, setMarginState] = useState(10);
  useEffect(() => {
    storage.getItem("journey_margin", "10").then((x) => setMarginState(Math.max(0, Math.min(30, Number(x) || 0)))).catch(quiet("itineraire:146"));
  }, []);
  const setMargin = (n: number) => {
    setMarginState(n);
    storage.setItem("journey_margin", String(n)).catch(quiet("itineraire:150"));
  };
  const [toast, setToast] = useState<string | null>(null);
  const [plan, setPlan] = useState<Journey | null>(null); // « Réveil pour ce trajet »
  const active = useActiveTrip();
  const [labo] = useLabo();
  const account = useAccount();
  const flash = (x: string) => {
    setToast(x);
    setTimeout(() => setToast(null), 4000);
  };
  useEffect(() => {
    for (const [k, set] of [[RECENT, setRecent], [FAVS, setFavs]] as const)
      storage.getItem(k, "[]").then((x) => {
        try {
          set(JSON.parse(String(x)));
        } catch {}
      });
  }, []);
  // ouvert depuis l'accueil (« Où allez-vous ? », un lieu) : on part d'ici, là où est le téléphone
  useEffect(() => {
    if (params.here !== "1" || params.from) return;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) throw new Error("no permission");
        const pos = await somePosition(10 * 60000); // V14 (MAP-06) : 10 s au plus
        if (!pos) throw new Error("no position");
        setFrom((f) => f ?? coordEnd(t("Ma position"), pos.coords.latitude, pos.coords.longitude, { icon: "locate" }));
      } catch {
        if (places[0]) setFrom((f) => f ?? placeEnd(places[0]));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // par défaut : du premier lieu au deuxième (Domicile → Travail) ; vers un lieu choisi : depuis un autre de vos lieux.
  // Ouvert par « Où allez-vous ? » : le départ est déjà rempli (ma position, sinon le premier lieu) et l'on écrit
  // l'arrivée — les deux champs restent visibles et modifiables.
  useEffect(() => {
    if (!from && places[0] && params.here !== "1") setFrom(placeEnd(places.find((p) => !to || placeEnd(p).id !== to.id) ?? places[0]));
    if (!to && places[1] && params.pick !== "to") setTo(placeEnd(places[1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places.length]);

  const arriveBy = when.mode === "arrive" && !later;
  const at = later ?? (when.mode === "now" ? null : arriveBy ? new Date(when.at.getTime() - margin * 60000) : when.at);
  // une heure déjà passée : la machine à remonter le temps est en panne (clin d'œil)
  const past = when.mode !== "now" && !later && when.at.getTime() < Date.now() - 2 * 60000;
  const q = useQuery({
    queryKey: ["journey", from?.id, to?.id, at?.getTime() ?? 0, when.mode, profile, avoid.join(","), margin],
    enabled: !!from && !!to && from.id !== to.id && !past,
    queryFn: () => fetchJourney(from!.id, to!.id, from!.name, to!.name, { at, arrive: !later && when.mode === "arrive", profile, avoid }),
    refetchInterval: (qq) => (qq.state.data?.loading ? 6000 : when.mode === "now" && !later ? 60000 : false),
    // V14 (Malo, 13/12 : « Itinéraire indisponible » juste après avoir vu la 12) : le serveur qui redémarre (une mise à
    // jour) ne répond pas pendant une minute ; on réessaie plus longtemps (2, 4, 8, 15, 30 s) avant de parler d'erreur
    retry: 5,
    retryDelay: (n) => [2000, 4000, 8000, 15000, 30000][Math.min(n, 4)],
  });
  // …et on garde la dernière réponse du MÊME trajet (même départ, même arrivée) tant que la nouvelle n'est pas là : un
  // raté passager ne vide plus la page
  const goodKey = `${from?.id ?? ""}|${to?.id ?? ""}`;
  const lastGood = useRef<{ pair: string; data: NonNullable<typeof q.data> } | null>(null);
  if (q.data?.journeys?.length) lastGood.current = { pair: goodKey, data: q.data };
  const shownData = q.data ?? (lastGood.current?.pair === goodKey ? lastGood.current.data : undefined);
  useEffect(() => {
    if (!q.isSuccess || !from || !to) return;
    const next = [[from, to] as [End, End], ...recent.filter(([a, b]) => !(a.id === from.id && b.id === to.id))].slice(0, 4);
    setRecent(next);
    storage.setItem(RECENT, JSON.stringify(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.isSuccess, from?.id, to?.id]);
  useEffect(() => {
    setLater(null);
    setSel(0);
  }, [from?.id, to?.id, when.mode, when.at.getTime(), profile, avoid.join(",")]);
  const js = useMemo(() => shownData?.journeys ?? [], [shownData]);
  const cur = sel >= 0 && sel < js.length ? sel : 0;
  const verdicts = useMemo(() => js.map((_, i) => verdict10(js, i)), [js]);
  // V11 (P01) : plusieurs départs du même parcours (mêmes lignes, dans le même ordre) : un seul bloc, « Même trajet à
  // 8:17 · 8:22 » dessous, au lieu de trajets qui ont l'air différents
  const groups = useMemo(() => {
    const sig = (j: Journey) => j.legs.map((l) => (l.kind === "ride" ? l.line.code : "")).filter(Boolean).join(">") || "walk";
    const out: { i: number; same: number[] }[] = [];
    js.forEach((j, i) => {
      const g0 = out.find((g) => sig(js[g.i]) === sig(j));
      if (g0) g0.same.push(i);
      else out.push({ i, same: [] });
    });
    return out;
  }, [js]);
  // l'heure de la porte : le trajet compte la marche jusqu'au lieu choisi (une adresse, un lieu), pas seulement la station
  const toPlace = !!to && /^-?\d+(\.\d+)?;-?\d+(\.\d+)?$/.test(to.id);
  const fromPlace = !!from && /^-?\d+(\.\d+)?;-?\d+(\.\d+)?$/.test(from.id);
  const easy = useMemo(() => (when.mode === "arrive" && !later ? null : relaxed(js)), [js, when.mode, later]);
  // 8.0 : « À pied, c'est presque pareil » — quand marcher ne prend guère plus de temps que le meilleur trajet (et moins
  // de 35 min), on le dit, avec de quoi suivre le chemin dans l'appli de plans du téléphone
  const walk = useMemo(() => {
    const at = (e: End | null) => {
      const m = e ? /^(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)$/.exec(e.id) : null;
      return m ? { lon: Number(m[1]), lat: Number(m[2]) } : null;
    };
    const a = at(from), b = at(to);
    if (!a || !b || !js.length) return null;
    const d = haversine(a.lat, a.lon, b.lat, b.lon) * 1.3; // le chemin réel, un peu plus long que la ligne droite
    const minutes = Math.max(1, Math.round(d / 80));
    const best = Math.min(...js.map((j) => j.minutes));
    if (minutes <= 35 && minutes <= best + 4) return { kind: "walk" as const, minutes, a, b, faster: minutes <= best };
    // à vélo (15 km/h, plus 3 min pour prendre et poser le vélo) : proposé s'il fait gagner au moins 5 min
    const bike = Math.round(d / 250) + 3;
    if (d < 9000 && bike <= best - 5) return { kind: "bike" as const, minutes: bike, a, b, faster: true };
    return null;
  }, [from, to, js]);
  const fav = !!from && !!to && favs.some(([a, b]) => a.id === from.id && b.id === to.id);
  const toggleFav = () => {
    if (!from || !to) return;
    const next = fav ? favs.filter(([a, b]) => !(a.id === from.id && b.id === to.id)) : [[from, to] as [End, End], ...favs].slice(0, 6);
    setFavs(next);
    storage.setItem(FAVS, JSON.stringify(next));
    haptic("select");
  };

  // Prochain rendez-vous de l'agenda avec un lieu (dans les 12 h) : y aller en un toucher
  const agenda = useAgenda();
  const nextEvent = useMemo(
    () => (agenda.data?.events ?? []).find((e) => e.location && !e.allDay && e.start > Date.now() + 10 * 60000 && e.start < Date.now() + 12 * 3600000),
    [agenda.data],
  );

  const whenLabel =
    when.mode === "now"
      ? t("Partir maintenant")
      : `${t(when.mode === "depart" ? "Partir à" : "Arriver à")} ${hhmm(when.at)}${sameDay(when.at, new Date()) ? "" : ` · ${when.at.toLocaleDateString(locale(), { weekday: "short", day: "numeric" })}`}`;
  const optCount = (profile !== "best" ? 1 : 0) + avoid.length;

  // « Partir » : sur l'objet, au serveur (trajet en cours), et les deux rappels du téléphone (src/trip.ts)
  const go = async (j: Journey) => {
    if (!from || !to) return;
    rememberUsual(j);
    setDetail(null);
    haptic("success");
    const r = await startTrip(j, from.name, to.name, (text, minutes) => m.sendMessage(text, minutes), nextOf(j));
    const leaveAt = new Date(j.dep_ts * 1000 - 2 * 60000);
    if (!r.notified) flash(t("Le trajet est sur l’objet. Autorisez les notifications pour être prévenu."));
    else flash(leaveAt.getTime() > Date.now() ? t(`C’est parti : le trajet est sur l’objet. Rappel à ${hhmm(leaveAt)}.`) : t("C’est parti : le trajet est sur l’objet. Partez maintenant !"));
  };
  const share = (j: Journey) => {
    const lines = ridesOf(j).map((l) => l.line.code).join(" → ");
    Share.share({ message: `${t("Je pars à")} ${j.dep} (${lines}), ${t("arrivée vers")} ${j.arr} · ${to?.name ?? ""}` }).catch(quiet("itineraire:297"));
  };
  // V14 (Malo, 13/12) : toucher un trajet (le conseillé, sa carte, un autre trajet) l'ouvre sur la carte, SEUL, avec
  // son déroulé dans la feuille (avant : une feuille de détail à part, et la carte agrandie mélangeait tous les trajets)
  const open = (i: number) => {
    haptic("select");
    setDetail(null);
    setSel(i);
    setExpanded(true);
  };
  const easyRef = useRef<React.ComponentRef<typeof View>>(null);

  // V11 (P02) : le parcours habituel d'un trajet (celui lancé par « Partir » les dernières fois), pour dire quand le
  // meilleur trajet du moment est différent
  const sigOf = (j: Journey) => ridesOf(j).map((l) => l.line.code).join(" › ");
  const pairKey = from && to ? `${from.id}|${to.id}` : "";
  const [usual, setUsual] = useState<Record<string, string>>({});
  useEffect(() => {
    storage.getItem("usual_routes_v1", "{}").then((x) => {
      try {
        setUsual(JSON.parse(String(x)) || {});
      } catch {}
    });
  }, []);
  const rememberUsual = (j: Journey) => {
    if (!pairKey) return;
    const next = { ...usual, [pairKey]: sigOf(j) };
    setUsual(next);
    storage.setItem("usual_routes_v1", JSON.stringify(next)).catch(quiet("itineraire:325"));
  };
  // V11 (P03) : une correspondance de 3 min ou moins : le plan B, le trajet suivant qui ne la prend pas
  const tightOf = (j: Journey) => {
    const rides = ridesOf(j);
    for (let k = 1; k < rides.length; k++) {
      const a = rides[k - 1], b = rides[k];
      if (a.arr_ts && b.dep_ts && (b.dep_ts - a.arr_ts) / 60 <= 3) return { at: a.to, min: Math.max(0, Math.round((b.dep_ts - a.arr_ts) / 60)) };
    }
    return null;
  };
  const notesFor = (j: Journey) => {
    const out: { strong: string; text: string; tone: "warn" | "info"; testID: string }[] = [];
    const u = pairKey ? usual[pairKey] : undefined;
    if (u && sigOf(j) && u !== sigOf(j)) out.push({ strong: "Différent d’habitude :", text: `${sigOf(j)} au lieu de ${u}.`, tone: "warn", testID: "journey-unusual" });
    const tight = tightOf(j);
    if (tight) {
      const b = js.find((x) => x.dep_ts > j.dep_ts && !tightOf(x));
      const r = b ? ridesOf(b)[0] : null;
      out.push({
        strong: "Correspondance serrée",
        text: `à ${tight.at} (${tight.min} min).${b && r ? ` Plan B : ${t(MODE_LABEL[r.line.mode] ?? "")} ${r.line.code} de ${b.dep}, arrivée ${b.arr}.` : ""}`,
        tone: "info",
        testID: "journey-planb",
      });
    }
    return out;
  };
  // V11 (P04) : « Vérifier mon retour » — le dernier trajet du retour ce soir (marche comprise, service après minuit
  // compris) : on demande les trajets de 23:00, puis on avance après le dernier trouvé, tant qu'il y en a
  const [returnText, setReturnText] = useState<string | null>(null);
  useEffect(() => setReturnText(null), [detail]);
  // Mission P0.3 (12/12) : la réponse d'une recherche lancée pour un AUTRE trajet (on a changé de départ ou d'arrivée
  // entre-temps) n'écrase pas le texte du trajet affiché
  const returnFor = useRef("");
  useEffect(() => {
    returnFor.current = "";
    setReturnText(null);
  }, [from?.id, to?.id]);
  const checkReturn = async () => {
    if (!from || !to) return;
    const mine = `${from.id}>${to.id}@${Date.now()}`;
    returnFor.current = mine;
    const setReturnTextIfMine = (x: string | null) => returnFor.current === mine && setReturnText(x);
    setReturnText(t("Recherche du dernier retour…"));
    try {
      let at = new Date();
      at.setHours(23, 0, 0, 0);
      if (at.getTime() < Date.now()) at = new Date(Date.now() + 60000);
      let last: Journey | null = null;
      for (let k = 0; k < 4; k++) {
        const r = await fetchJourney(to.id, from.id, to.name, from.name, { at });
        const after = (r.journeys ?? []).filter((x) => !last || x.dep_ts > last.dep_ts);
        if (!after.length) break;
        last = after[after.length - 1];
        at = new Date(last.dep_ts * 1000 + 60000);
      }
      setReturnTextIfMine(last ? t(`Dernier retour possible ce soir : ${last.dep}, arrivée ${last.arr}, marche comprise.`) : t("Aucun retour trouvé après 23:00 : vérifiez les horaires du réseau."));
    } catch {
      setReturnTextIfMine(t("Retour indisponible pour l’instant : réessayez dans un moment."));
    }
  };
  const shown = detail != null && detail < js.length ? js[detail] : null;

  // ------------------------------------------------------------------ V13 (point 32) : l'itinéraire sur la carte
  const deadlineTs = arriveBy ? Math.round(when.at.getTime() / 1000) : null;
  const order = useMemo(() => orderBySafety(js, deadlineTs), [js, deadlineTs]);
  useEffect(() => {
    if (order.length) setSel(order[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [js]);
  const answer = order.length ? js[order[0]] : null;
  const shownJ = js[cur] ?? answer;
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [from?.id, to?.id, when.mode]);
  const [warn, setWarn] = useState<Journey | null>(null);
  const [homeSheet, setHomeSheet] = useState(false);
  const { height: winH, width: winW } = useWindowDimensions();
  const mapRef = useRef<VectorMapHandle>(null);
  const insets = useSafeAreaInsets();
  const [look] = useMapLook();
  const { scheme } = useTheme();
  // V13 (idée B, choisie le 10 déc.) : l'itinéraire est une page ; la carte du trajet est une vignette dans la réponse,
  // qu'on agrandit (la carte en grand, avec la réponse et Partir dessous)
  const [expanded, setExpanded] = useState(false);
  // V14 (13/12) : en ouvrant ou en refermant la carte agrandie, elle repart du trajet conseillé (un trajet touché sur la
  // carte agrandie ne reste pas affiché une fois revenu à la page)
  useEffect(() => {
    if (!expanded && order.length) setSel(order[0]);
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps
  // V13 : le retour (bouton ou geste) referme d'abord la carte agrandie, puis revient de « Vers … » à « Itinéraire »
  useBackInside(true, () => {
    if (expanded && pos !== "mid") return sheetTo("mid"), true;
    if (expanded) return setExpanded(false), true;
    if (editing && from && to) return setEditing(null), setQuery(""), Keyboard.dismiss(), true;
    return false;
  });
  const fromLL = llOf(from);
  const toLL = llOf(to);
  // V13 : la durée vers chacun de vos lieux, sur leurs pastilles (depuis le départ choisi)
  const searching = editing !== null || !from || !to;
  const field: "from" | "to" = editing ?? (!from ? "from" : "to");
  const placeTimes = usePlaceTimes(fromLL, places.map((p) => ({ id: p.id, lat: p.address.lat, lon: p.address.lon })), searching);
  // la durée vers les arrivées récentes (celles qui ont une position)
  const recentEnds = useMemo(() => {
    const seen = new Set<string>();
    return recent.filter(([, b]) => !seen.has(b.id) && (seen.add(b.id), true));
  }, [recent]);
  const recentTimes = usePlaceTimes(fromLL, recentEnds.flatMap(([, b]) => {
    const ll = llOf(b);
    return ll ? [{ id: b.id, lat: ll.lat, lon: ll.lon }] : [];
  }), searching);
  const near = fromLL ?? (home ? { lat: home.lat, lon: home.lon } : null);
  // V14, point 1 : une seule liste — vos lieux et vos récents (dès la première lettre), puis les stations, puis les
  // lieux et adresses — qui ne se vide plus à chaque lettre (src/placeSearch.ts)
  const mine = useMemo(() => mineOf(places.map(placeEnd), recentEnds.flatMap(([a, b]) => [b, a])), [places, recentEnds]);
  const found = usePlaceSearch(deb, near, mine.list, searching);
  // un lieu ou une adresse : sa fiche d'abord (la petite carte, « Déplacer le point »), puis « Y aller »
  const [card, setCard] = useState<CardPlace | null>(null);
  const pickHit = (h: Hit) => {
    if (h.type === "place") return haptic("select"), Keyboard.dismiss(), setCard(cardOf(h));
    pick(endOfHit(h, mine.ends));
  };
  const startEdit = (f: "from" | "to") => {
    haptic("select");
    setEditing(f);
    setQuery("");
    setDeb("");
    setTimeout(() => (f === "from" ? refFrom : refTo).current?.focus?.(), 40);
  };
  const pick = (e: End) => {
    haptic("select");
    const na = field === "from" ? e : from;
    const nb = field === "to" ? e : to;
    setFrom(na);
    setTo(nb);
    setQuery("");
    setDeb("");
    if (!(field === "from" ? nb : na)) {
      const f = field === "from" ? "to" : "from";
      setEditing(f);
      setTimeout(() => (f === "from" ? refFrom : refTo).current?.focus?.(), 60);
    } else {
      setEditing(null);
      Keyboard.dismiss();
    }
  };
  const myPosition = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await somePosition(5 * 60000); // V14 (MAP-06) : 10 s au plus
      if (!pos) return;
      pick(coordEnd(t("Ma position"), pos.coords.latitude, pos.coords.longitude, { icon: "locate" }));
    } catch {
    } finally {
      setLocating(false);
    }
  };
  const onMap = async () => {
    const f = field;
    Keyboard.dismiss();
    const c = home ?? undefined;
    const r = await pickOnMap(router, { want: "any", lat: c?.lat, lon: c?.lon, title: t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?") });
    if (!r) return;
    // une station de la carte part de sa position (les calculateurs d'itinéraire les comprennent toutes)
    pick(r.kind === "station" ? coordEnd(r.name, r.lat, r.lon, { sub: t("Station choisie sur la carte") }) : coordEnd(r.label, r.lat, r.lon, { sub: r.city || t("Choisi sur la carte") }));
  };
  const setMode = (v: When["mode"]) => {
    haptic("select");
    if (v === "now") {
      setWhen({ mode: "now", at: new Date() });
      setTimeOpen(false);
    } else if (v === when.mode) setTimeOpen((o) => !o);
    else {
      const base = when.mode === "now" ? new Date(Math.ceil((Date.now() + 15 * 60000) / 300000) * 300000) : when.at;
      setWhen({ mode: v, at: base });
      setTimeOpen(true);
    }
  };
  const [center] = useState(() => fromLL ?? toLL ?? (home ? { lat: home.lat, lon: home.lon } : { lat: 48.8566, lon: 2.3522 }));
  // A1 · « Arriver à » un autre jour (ou dans plus de 2 h) : le réveil et le départ, calculés ensemble par le serveur
  const [prep, setPrepState] = useState(45);
  useEffect(() => {
    storage.getItem(PLAN_KEY, "").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (PREPS.includes(v.prep)) setPrepState(v.prep);
      } catch {}
    });
  }, []);
  const setPrep = (n: number) => {
    setPrepState(n);
    storage.setItem(PLAN_KEY, JSON.stringify({ prep: n })).catch(quiet("itineraire:519"));
  };
  const wakeWorth = arriveBy && when.at.getTime() - Date.now() > 2 * 3600000;
  const dayKey = `${when.at.getFullYear()}-${pad(when.at.getMonth() + 1)}-${pad(when.at.getDate())}`;
  const arriveHm = `${pad(when.at.getHours())}:${pad(when.at.getMinutes())}`;
  const tp = useQuery({
    queryKey: ["trip_plan", from?.id, to?.id, dayKey, arriveHm, prep],
    enabled: !!from && !!to && !!wakeWorth && from.id !== to.id,
    queryFn: () => fetchTripPlan({ from: from!, to: to!, arriveBy: arriveHm, day: dayKey, prep }),
  });
  // A1 : quand le réveil est proposé, la réponse est le trajet du plan (le même départ que le réveil : pas deux heures)
  const planJ = wakeWorth ? tp.data?.journey ?? null : null;
  const best = planJ ?? answer;
  const rest = planJ ? order.filter((i) => js[i].dep_ts !== planJ.dep_ts) : order.slice(1);
  const mapJ = planJ && cur === order[0] ? planJ : shownJ;
  const shape = useMemo(() => shapeOf(mapJ), [mapJ]);
  // V13 (Malo, 10/12) : sur la carte du trajet, seulement ses lignes (métro, bus, RER…), pas tout le réseau
  // V13 (11/12, Malo : « le tracé doit suivre la ligne qu'on prend ») : quand chaque morceau en métro/bus a son tracé,
  // seul le trajet est dessiné : de la montée à la descente, sur la ligne prise
  const tripLook = useMemo(() => lookOf(look, mapJ), [look, mapJ]);
  // V14 (Malo, 13/12, capture : « Conseillé » par la 2, mais la vignette montrait la 30 d'un autre trajet) : la vignette
  // est DANS la carte « Conseillé » : elle montre toujours le trajet conseillé, jamais celui touché ailleurs (le détail
  // d'un autre trajet, ou un trajet choisi sur la carte agrandie)
  const thumbShape = useMemo(() => shapeOf(best), [best]);
  const thumbLook = useMemo(() => lookOf(look, best), [look, best]);
  const saveWake = async () => {
    const pl = tp.data?.plan;
    if (!pl || !from || !to) return;
    const today = new Date();
    const who = whoParam || (account.data?.name ?? "").slice(0, 30);
    const alarmId = `trip-${(whoParam || "moi").normalize("NFD").replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toLowerCase() || "moi"}`;
    const keep = m.alarms.filter((a) => a.id !== alarmId && !(a.once && a.once < `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`));
    if (keep.length >= 4) return flash(t("Quatre réveils au plus : libérez-en un dans Réveils"));
    const [rh, rm] = pl.ring_hm.split(":").map(Number);
    const ring = new Date(when.at);
    ring.setHours(rh, rm, 0, 0);
    m.saveAlarms([
      ...keep,
      {
        id: alarmId,
        label: (whoParam ? `${whoParam} · ${to.name}` : to.name).slice(0, 30),
        enabled: true,
        time: `${pad(rh)}:${pad(rm)}`,
        days: [(ring.getDay() + 6) % 7],
        once: dayKey,
        snooze_minutes: 9,
        gentle: true,
        traffic_advance: 20,
        trip: { from_id: from.id, from_name: from.name.slice(0, 80), to_id: to.id, to_name: to.name.slice(0, 80), arrive_by: arriveHm, prep, max_advance: 20, on_object: !whoParam, who, ring: !whoParam },
      },
    ]);
    haptic("success");
    flash(t(`Réveil à ${pl.ring_hm} et départ à ${pl.dep}. Le réveil peut sonner jusqu’à 20 min plus tôt si la ligne est perturbée.`));
  };
  // le train d'après par les mêmes lignes (« sinon 8:19 · arrivée 8:52, encore sûr » sur l'objet)
  const nextOf = (j: Journey) => {
    const sig = (x: Journey) => ridesOf(x).map((l) => l.line.code).join(">");
    const n = js.filter((x) => x.dep_ts > j.dep_ts && sig(x) === sig(j)).sort((a, b) => a.dep_ts - b.dep_ts)[0];
    if (!n) return {};
    const okBy = deadlineTs ? (n.safe?.safe_by_ts ?? (n.arr_ts ?? n.dep_ts) + 300) <= deadlineTs : n.safe?.verdict === "sur";
    return { next_dep_ts: n.dep_ts, next_arr_ts: n.arr_ts ?? n.dep_ts + n.minutes * 60, next_ok: !!okBy };
  };
  const toObject = async (j: Journey) => {
    if (!from || !to) return;
    const ok = await sendToObject(j, from.name, to.name, (text, minutes) => m.sendMessage(text, minutes), nextOf(j));
    haptic("success");
    flash(ok ? t("Sur l’objet : le compte à rebours jusqu’au départ.") : t("Le trajet est sur l’objet en message (serveur injoignable)."));
  };
  const [homeOn, setHomeOn] = useState(false);
  useEffect(() => {
    storage.getItem("home_notify_v1", "0").then((x) => setHomeOn(String(x) === "1")).catch(quiet("itineraire:589"));
  }, []);
  const setHome = (v: boolean) => {
    setHomeOn(v);
    storage.setItem("home_notify_v1", v ? "1" : "0").catch(quiet("itineraire:593"));
  };
  const toHome = !!to && !!places[0] && to.id === placeEnd(places[0]).id;
  const goAll = async (j: Journey) => {
    await go(j);
    if (homeOn && toHome && from && to) putHomeTrip(j, from.name, to.name, account.data?.name ?? "").catch(quiet("itineraire:598"));
  };
  // V13 (11/12, Malo : « on perd la feuille qui est grande ») : sur la carte agrandie, la feuille a trois hauteurs : à
  // mi-écran (à l'ouverture), tout en haut (le conseil agrandi : tout le trajet, les autres trajets…), ou réduite à sa
  // pilule (la carte prend tout l'écran). On la tire, ou on touche la pilule.
  const midH = Math.round(winH * 0.46);
  const sheetH = Math.max(midH, winH - insets.top - 64);
  const PEEK = 44 + insets.bottom;
  type Pos = "full" | "mid" | "down";
  const Y = { full: 0, mid: sheetH - midH, down: sheetH - PEEK };
  const [pos, setPos] = useState<Pos>("mid");
  const down = pos === "down";
  const sheetDy = useRef(new Animated.Value(sheetH - midH)).current;
  const posRef = useRef<Pos>("mid");
  posRef.current = pos;
  const yRef = useRef(Y);
  yRef.current = Y;
  const listRef = useRef<any>(null);
  const sheetTo = (d: Pos) => {
    setPos(d);
    haptic("select");
    // hors du haut, la liste ne défile pas : elle repart de son début (rien de caché sous le haut de la feuille)
    if (d !== "full" && expanded) (listRef.current?.scrollTo({ y: 0, animated: true }), (listTop.current = true));
    Animated.spring(sheetDy, { toValue: yRef.current[d], useNativeDriver: true, ...SPRING }).start();
  };
  const listTop = useRef(true); // la liste de la feuille est-elle tout en haut ?
  useLayoutEffect(() => {
    setPos("mid");
    sheetDy.setValue(Y.mid);
    listTop.current = true;
  }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mission P0.4 (12/12) : l'écran change de taille (rotation, fenêtre) : la feuille reste à sa hauteur, pas hors écran
  useEffect(() => {
    if (expanded) sheetDy.setValue(yRef.current[posRef.current]);
  }, [sheetH, midH, PEEK]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mission P0.4 : un geste qui reprend la feuille en pleine animation part de là où elle EST (avant : de sa cible,
  // d'où un saut sous le doigt)
  const grabY = useRef(0);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
          grabY.current = yRef.current[posRef.current];
          sheetDy.stopAnimation((v) => (grabY.current = v));
        },
        onPanResponderMove: (_e, g) => {
          const y = yRef.current;
          sheetDy.setValue(Math.max(0, Math.min(y.down, grabY.current + g.dy)));
        },
        onPanResponderRelease: (_e, g) => {
          const y = yRef.current;
          const cur = posRef.current;
          // un toucher sur la pilule : réduite → mi-écran ; sinon → réduite
          if (Math.abs(g.dy) < 6 && Math.abs(g.vy) < 0.2) return sheetTo(cur === "down" ? "mid" : "down");
          const at = Math.max(0, Math.min(y.down, grabY.current + g.dy)) + g.vy * 140;
          const all: Pos[] = ["full", "mid", "down"];
          sheetTo(all.reduce((a, b) => (Math.abs(y[b] - at) < Math.abs(y[a] - at) ? b : a)));
        },
        onPanResponderTerminate: () => sheetTo(posRef.current),
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // V14 (Malo, 13/12, vidéo : « si je veux descendre la feuille comme auparavant, ça ne marche plus ») : la feuille de
  // la carte se tire aussi par sa liste, comme les autres feuilles de l'appli. Liste tout en haut + doigt qui descend :
  // c'est la feuille qui descend (puis elle se pose à la hauteur la plus proche) ; sinon la liste défile normalement.
  // La pilule garde son geste à elle (tirer, ou toucher pour réduire / remonter).
  const cDrag = useRef<{ ok: boolean; base: number | null; grab: number }>({ ok: false, base: null, grab: 0 });
  const listGesture = useNativeGesture({});
  const listPan = usePanGesture({
    runOnJS: true,
    // V14 (Malo, 13/12 : « je veux agrandir et réduire la feuille en glissant dedans, pas avec la pilule » ; « toute
    // petite, je peux encore faire défiler dedans ») : comme Plans — tant que la feuille n'est pas tout en haut, glisser
    // n'importe où dedans la monte ou la descend (sa liste ne défile pas) ; tout en haut, la liste défile, et la
    // feuille ne redescend que si l'on tire vers le bas avec la liste revenue tout en haut
    activeOffsetY: [-10, 10],
    failOffsetX: [-24, 24],
    simultaneousWith: listGesture,
    onBegin: () => {
      cDrag.current.ok = posRef.current !== "full" || listTop.current;
      cDrag.current.base = null;
    },
    onUpdate: (e: { translationY: number }) => {
      const c = cDrag.current;
      if (!c.ok) return;
      if (c.base == null) {
        // feuille tout en haut : un geste qui commence vers le haut fait défiler la liste (la feuille ne bouge pas)
        if (posRef.current === "full" && e.translationY < 0) return void (c.ok = false);
        c.base = e.translationY;
        c.grab = yRef.current[posRef.current];
        sheetDy.stopAnimation((v) => (c.grab = v));
      }
      const y = yRef.current;
      sheetDy.setValue(Math.max(0, Math.min(y.down, c.grab + e.translationY - c.base)));
    },
    onDeactivate: (e: { translationY: number; velocityY: number }) => {
      const c = cDrag.current;
      if (c.base == null) return;
      const y = yRef.current;
      const at = Math.max(0, Math.min(y.down, c.grab + e.translationY - c.base)) + (e.velocityY / 1000) * 140;
      c.base = null;
      const all: Pos[] = ["full", "mid", "down"];
      sheetTo(all.reduce((a, b) => (Math.abs(y[b] - at) < Math.abs(y[a] - at) ? b : a)));
    },
    // un geste repris en route : la feuille se repose toujours à une hauteur (jamais entre deux)
    onFinalize: () => {
      if (cDrag.current.base == null) return;
      cDrag.current.base = null;
      sheetTo(posRef.current);
    },
  });
  const mapBottom = down ? PEEK - 20 : midH - 24;

  // la carte cadre le trajet (ou les deux bouts) dans la partie visible, au-dessus de la fiche
  // V14 (Malo, 13/12 : « quand je ferme la feuille, ça fait bouger la carte ») : la carte ne se recadre plus quand la
  // feuille change de hauteur (comme Plans ou Google Maps, la feuille glisse sur une carte immobile) ; seulement à
  // l'ouverture et quand on choisit un autre trajet, pour la partie visible à ce moment-là
  // V14 (Malo, 13/12 : « les mouvements sur la carte sont presque bloqués ») : la carte se recadrait à chaque petit
  // changement — ma position qui bouge de quelques mètres, le trajet recalculé chaque minute (tracé à peine différent) —
  // et ramenait la vue au trajet pendant qu'on la déplaçait. Elle ne se cadre plus qu'à l'ouverture d'un trajet (ses
  // lignes, ses arrêts, son arrivée) ; ensuite on la bouge librement.
  const frameKey = mapJ ? `${toLL ? `${toLL.lat.toFixed(4)},${toLL.lon.toFixed(4)}` : ""}|${mapJ.legs.map((l) => (l.kind === "ride" ? `${l.line.code}:${l.from}>${l.to}` : l.kind)).join("|")}` : "";
  useEffect(() => {
    const pts: [number, number][] = [];
    if (shape) for (const f of lineFeatures(shape)) pts.push(...f.geometry.coordinates);
    if (fromLL) pts.push([fromLL.lon, fromLL.lat]);
    if (toLL) pts.push([toLL.lon, toLL.lat]);
    if (!pts.length || !expanded) return;
    const v = frameOf(pts, winW, winH, insets.top + 64, 36, mapBottom + 28);
    const id = setTimeout(() => mapRef.current?.flyTo(v.center, v.zoom), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameKey, expanded]);

  return (
    <View style={s.mapPage} testID="journey">
      {expanded && best ? (
        <>
      {/* V14 (Malo, 13/12, capture : une bande grise entre la carte et la feuille) : la carte va jusqu'en bas de l'écran,
          sous la feuille, quelle que soit sa hauteur (avant, elle s'arrêtait au-dessus de la feuille à mi-écran : une
          feuille entre deux hauteurs laissait voir le fond gris) ; le trajet reste cadré dans la partie visible */}
      <View style={StyleSheet.absoluteFill}>
        <VectorMap
          ref={mapRef}
          initial={center}
          initialZoom={14}
          dark={scheme === "dark"}
          lang={getLang()}
          look={tripLook}
          attrBottom={mapBottom + 26}
          stops={[]}
          selected={null}
          me={fromLL}
          pin={toLL}
          shape={shape}
          testID="journey-map"
        />
      </View>
      <Pressable onPress={() => (haptic("select"), setExpanded(false))} style={[s.glass, { top: insets.top + 8, left: 16 }]} testID="journey-map-close" accessibilityRole="button" accessibilityLabel={t("Retour")}>
        <Lucide name="chevron-left" size={22} color="#1C1C1E" />
      </Pressable>

        </>
      ) : (
        // V13 (11/12) : la barre de la page Trajet : Retour (vers là d'où l'on vient), le titre, les préférences
        // V14 (NAV-03) : la bulle ronde du retour, le titre au centre, les préférences dans une bulle à droite
        <View style={[s.tNav, { paddingTop: insets.top + 6 }]}>
          <GlassButton testID="journey-back" icon="chevron-left" size={24} label={t("Retour")} onPress={() => router.back()} />
          <Text style={s.tNavTitle} pointerEvents="none">{t("Trajet")}</Text>
          {!searching ? (
            <GlassButton testID="journey-options" icon="sliders-horizontal" size={19} label={t("Préférences")} tint={optCount || fav ? colors.brandPrimary : undefined} onPress={() => setSheet("options")} style={{ marginLeft: "auto" }}>
              <Lucide name="sliders-horizontal" size={19} color={optCount || fav ? colors.brandPrimary : colors.onSurface} />
              {optCount || fav ? <View style={[s.tNavDot, { backgroundColor: colors.brandPrimary }]} /> : null}
            </GlassButton>
          ) : null}
        </View>
      )}

      {/* V14 (Malo, 13/12, vidéo : carte agrandie → feuille montée, liste défilée, feuille redescendue → retour = un grand
          vide en haut de la page) : la page réutilisait la même vue que la feuille de la carte, avec son décalage
          (animation native) et la position de défilement de sa liste. Une vue neuve pour chaque mode (« key ») : en
          revenant de la carte, la page repart d'en haut, sans rien garder de la feuille */}
      <Animated.View key={expanded && best ? "map-sheet" : "page"} style={expanded && best ? [s.mapSheet, { height: sheetH, backgroundColor: colors.surfaceSecondary, transform: [{ translateY: sheetDy }] }] : { flex: 1 }} testID="journey-sheet">
        {expanded && best ? (
          <View style={[s.grabZone, { paddingTop: 10, paddingBottom: 12 }]} {...pan.panHandlers}
            testID="journey-grab"
            accessibilityRole="adjustable"
            accessibilityLabel={t(down ? "Remonter la feuille" : "Descendre la feuille")}
            // Mission P0.4 : au lecteur d'écran, glisser vers le haut / le bas change la hauteur (avant : rien)
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={(e) => sheetTo(e.nativeEvent.actionName === "increment" ? (pos === "down" ? "mid" : "full") : pos === "full" ? "mid" : "down")}
          >
            <View style={[s.grab, { backgroundColor: colors.border }]} />
          </View>
        ) : null}
        {/* Mission P0.4 : à mi-hauteur, le bas de la feuille est sous le bord de l'écran ; la liste gagne cette hauteur en
            bas, pour que les derniers trajets restent atteignables sans monter la feuille */}
        <ListDrag on={!!(expanded && best)} pan={listPan} list={listGesture}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: expanded && best ? 0 : 8, paddingBottom: insets.bottom + 28 + (expanded && best ? Y[pos] : 0) }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={!(expanded && best)}
          scrollEnabled={!(expanded && best) || pos === "full"}
          ref={listRef}
          scrollEventThrottle={16}
          onScroll={(e) => (listTop.current = e.nativeEvent.contentOffset.y <= 2)}
        >
          {expanded && best && mapJ ? (
            // la feuille de la carte : le trajet ouvert, seul (ses heures, vers où ; partager ; fermer), puis son déroulé
            <>
              <View style={s.sheetTitleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.sheetTitle} numberOfLines={1}>{`${mapJ.dep} → ${mapJ.arr}`}</Text>
                  {to ? <Text style={s.sheetSubtitle} numberOfLines={1}>{`${t("Vers")} ${t(to.name)}`}</Text> : null}
                </View>
                <Pressable testID="journey-share" accessibilityRole="button" accessibilityLabel={t("Partager")} onPress={() => share(mapJ)} hitSlop={8} style={[s.dShare, { backgroundColor: g.card, marginRight: 10 }]}>
                  <Lucide name="share" size={17} color={colors.brandPrimary} />
                </Pressable>
                <Pressable onPress={() => (haptic("select"), setExpanded(false))} hitSlop={10} style={[s.closeBtn, { backgroundColor: colors.surfaceTertiary }]} testID="journey-close" accessibilityLabel={t("Fermer")}>
                  <Lucide name="x" size={16} color={colors.muted} />
                </Pressable>
              </View>
              <JourneyBody
                key={friseKey(mapJ)}
                j={mapJ}
                v={verdicts[cur] ?? null}
                calm={calmOf(js, cur)}
                from={from ? (from.icon === "locate" ? t("Ma position") : t(from.name)) : ""}
                to={to ? t(to.name) : ""}
                onGo={goAll}
                onPlan={(j) => setPlan(j)}
                notes={notesFor(mapJ)}
                onReturn={() => checkReturn()}
                returnText={returnText}
              />
            </>
          ) : (
          <>
          {/* le trajet lancé par « Partir », tant qu'on n'est pas arrivé */}
          {active && !(expanded && best) ? (
            <View style={[s.active, { marginTop: 0, marginBottom: 12, backgroundColor: colors.success + "1A" }]} testID="journey-active">
              <View style={[s.activeDot, { backgroundColor: colors.success }]} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.activeTitle} numberOfLines={1}>{t(`En route vers ${active.to}`)}</Text>
                <View style={s.chain}>
                  {active.lines.slice(0, 4).map((l, k) => (
                    <LineBadge key={k} line={{ id: `${k}`, code: l.code, color: l.color, text_color: l.text_color, mode: l.mode }} />
                  ))}
                  <Text style={s.activeSub} numberOfLines={1}>{`${t("Départ")} ${active.dep} · ${t("arrivée")} ${active.arr}`}</Text>
                </View>
              </View>
              <Pressable testID="journey-share" hitSlop={10} onPress={() => shareActiveTrip(account.data?.name ?? "").then((ok) => !ok && flash(t("Partage impossible pour l’instant. Réessayez dans un moment.")))} style={[s.activeStop, { backgroundColor: g.card }]} accessibilityRole="button" accessibilityLabel={t("Partager mon trajet")}>
                <Lucide name="share-2" size={16} color={colors.brandPrimary} />
              </Pressable>
              <Pressable testID="journey-stop" hitSlop={10} onPress={() => stopTrip((ours) => (m.device?.message?.text === ours ? m.clearMessage() : undefined))} style={[s.activeStop, { backgroundColor: g.card }]}>
                <Text style={[s.activeStopText, { color: colors.error }]}>{t("Arrêter")}</Text>
              </Pressable>
            </View>
          ) : null}

          {/* V13 (11/12, maquette v13-trajet-beau) : Départ / Arrivée, reliés par un rail (rond bleu, pointillés, épingle
              rouge) ; le champ qu'on remplit est bleu, on y écrit directement ; le bouton pour inverser à droite */}
          {!expanded ? (
            <View style={[s.tCard, { backgroundColor: g.card }]} testID="journey-ends">
              <View style={s.qRail} pointerEvents="none">
                <View style={[s.tRing, { borderColor: colors.brandPrimary }]} />
                {[0, 1, 2, 3, 4, 5].map((k) => (
                  <View key={k} style={[s.qDot, { backgroundColor: colors.border }]} />
                ))}
                <Lucide name="map-pin" size={15} color="#FF3B30" />
              </View>
              <View style={{ flex: 1 }}>
                {(["from", "to"] as const).map((f) => {
                  const on = searching && field === f;
                  const end = f === "from" ? from : to;
                  return (
                    <React.Fragment key={f}>
                      {f === "to" ? <View style={[s.tSep, { backgroundColor: colors.divider }]} /> : null}
                      <Pressable onPress={() => startEdit(f)} testID={`journey-${f}`} style={[s.tField, on && { backgroundColor: colors.brandHalo, borderColor: colors.brandPrimary }]}>
                        <Text style={[s.tLabel, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]}>{t(f === "from" ? "Départ" : "Arrivée")}</Text>
                        {on ? (
                          <View style={s.tInputRow}>
                            <TextInput
                              ref={f === "from" ? refFrom : refTo}
                              testID={`route-${f}-input`}
                              value={query}
                              onChangeText={setQuery}
                              autoFocus={editing === f}
                              placeholder={end ? t(end.name) : t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}
                              placeholderTextColor={colors.muted}
                              style={[s.tInput, { color: colors.onSurface }]}
                              underlineColorAndroid="transparent"
                              autoCorrect={false}
                              returnKeyType="search"
                            />
                            {query ? (
                              <Pressable onPress={() => setQuery("")} hitSlop={10} style={[s.tClear, { backgroundColor: colors.muted }]} testID="route-clear" accessibilityLabel={t("Effacer")}>
                                <Lucide name="x" size={11} color="#FFFFFF" />
                              </Pressable>
                            ) : null}
                          </View>
                        ) : (
                          <View style={s.tInputRow}>
                            {end?.icon === "locate" ? <Lucide name="navigation" size={14} color={colors.brandPrimary} /> : null}
                            <Text style={[s.tValue, !end && { color: colors.muted, fontFamily: fonts.regular }]} numberOfLines={1}>
                              {end ? t(end.name) : t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}
                            </Text>
                          </View>
                        )}
                      </Pressable>
                    </React.Fragment>
                  );
                })}
              </View>
              <Pressable testID="journey-swap" accessibilityLabel={t("Inverser le départ et l’arrivée")} onPress={() => (haptic("select"), setFrom(to), setTo(from))} hitSlop={8} style={[s.tSwap, { backgroundColor: colors.surfaceTertiary }]}>
                <Lucide name="arrow-up-down" size={19} color={colors.brandPrimary} />
              </Pressable>
            </View>
          ) : null}

          {/* l'heure : Maintenant · Partir à… · Arriver à…, en pilule ; le choix s'ouvre dans la page */}
          {!expanded && !(searching && deb) ? (
            <View style={[s.tPills, { backgroundColor: colors.surfaceTertiary }]} testID="journey-mode">
              {(["now", "depart", "arrive"] as const).map((v) => {
                const on = when.mode === v;
                const label = v === "now" ? t("Maintenant") : on ? `${t(v === "depart" ? "Partir à" : "Arriver à")} ${hhmm(when.at)}` : t(v === "depart" ? "Partir à…" : "Arriver à…");
                return (
                  <Pressable key={v} onPress={() => setMode(v)} testID={`journey-mode-${v}`} style={[s.tPill, on && [s.tPillOn, { backgroundColor: g.card }]]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                    <Text style={[s.tPillText, { color: colors.onSurface, fontFamily: on ? fonts.semibold : fonts.medium }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {!expanded && timeOpen && when.mode !== "now" && !(searching && deb) ? (
            <InlineTime value={when.at} onChange={(d) => setWhen({ mode: when.mode, at: d })} />
          ) : null}

          {searching && !expanded ? (
            deb ? (
              <>
                {/* on tape : une seule liste — vos lieux, les stations, puis les lieux et adresses (V14, point 1) */}
                <Text style={s.tHead}>{t("Résultats")}</Text>
                <SearchResults hits={found.hits} q={deb} loading={found.loading} nothing={found.nothing} card={g.card} onPick={pickHit} testID="route" />
              </>
            ) : (
              <>
                {nextEvent && field === "to" ? (
                  <PressableScale
                    testID="journey-event"
                    onPress={() => {
                      setWhen({ mode: "arrive", at: new Date(nextEvent.start - 5 * 60000) });
                      setQuery(nextEvent.location ?? "");
                      startEdit("to");
                      setTimeout(() => setQuery(nextEvent.location ?? ""), 60);
                    }}
                    scaleTo={0.98}
                    style={[s.suggest, { backgroundColor: g.card }]}
                  >
                    <View style={[s.suggestIcon, { backgroundColor: "#FF2D55" }]}>
                      <Lucide name="calendar-clock" size={18} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.suggestTitle} numberOfLines={1}>{`${nextEvent.title} · ${hhmm(new Date(nextEvent.start))}`}</Text>
                      <Text style={s.suggestSub} numberOfLines={1}>{`${t("Y aller")} · ${nextEvent.location}`}</Text>
                    </View>
                    <Lucide name="chevron-right" size={18} color={colors.muted} />
                  </PressableScale>
                ) : null}

                {/* tes lieux en grandes cases, avec le temps pour y aller ; « Sur la carte » au bout */}
                <View style={s.tHeadRow}>
                  <Text style={s.tHeadText}>{t("Tes lieux")}</Text>
                  <Pressable onPress={() => router.push("/departs")} hitSlop={8} testID="journey-places-edit">
                    <Text style={[s.tHeadLink, { color: colors.brandPrimary }]}>{t("Modifier")}</Text>
                  </Pressable>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tTiles} style={{ marginHorizontal: -16 }} keyboardShouldPersistTaps="handled">
                  {field === "from" ? (
                    <PlaceTile icon="locate" tint={colors.brandPrimary} name={t("Ma position")} busy={locating} onPress={myPosition} testID="journey-tile-here" />
                  ) : null}
                  {places.map((p, i) => {
                    const other = field === "from" ? to : from;
                    if (other && placeEnd(p).id === other.id) return null;
                    const mins = placeTimes[p.id];
                    return (
                      <PlaceTile key={p.id} icon={lucideOf(p.icon)} tint={PLACE_TINT[p.icon] ?? colors.brandPrimary} name={p.name} mins={mins && field === "to" ? mins : undefined} onPress={() => pick(placeEnd(p))} testID={`journey-place-${i}`} />
                    );
                  })}
                  <PlaceTile icon="map" tint="#30B0C7" name={t("Sur la carte")} onPress={onMap} testID="journey-tile-map" />
                </ScrollView>

                {favs.length ? (
                  <>
                    <View style={s.tHeadRow}>
                      <Text style={s.tHeadText}>{t("Favoris")}</Text>
                    </View>
                    <View style={[s.tList, { backgroundColor: g.card }]}>
                      {favs.map(([a, b], i) => (
                        <TripLine key={`f-${a.id}-${b.id}`} first={i === 0} icon="star" a={a} b={b} onPress={() => (haptic("select"), setFrom(a), setTo(b), setEditing(null), Keyboard.dismiss())} />
                      ))}
                    </View>
                  </>
                ) : null}
                {recentEnds.length ? (
                  <>
                    <View style={s.tHeadRow}>
                      <Text style={s.tHeadText}>{t("Récents")}</Text>
                      <Pressable onPress={() => (haptic("select"), setRecent([]), storage.setItem(RECENT, "[]"))} hitSlop={8} testID="journey-recents-clear">
                        <Text style={[s.tHeadLink, { color: colors.brandPrimary }]}>{t("Effacer")}</Text>
                      </Pressable>
                    </View>
                    <View style={[s.tList, { backgroundColor: g.card }]}>
                      {recentEnds.slice(0, 5).map(([a, b], i) => (
                        <TripLine key={`r-${a.id}-${b.id}`} first={i === 0} icon="history" a={a} b={b} mins={recentTimes[b.id]} onPress={() => (haptic("select"), setFrom(a), setTo(b), setEditing(null), Keyboard.dismiss())} />
                      ))}
                    </View>
                  </>
                ) : null}
                {!places.length && !recentEnds.length && !favs.length ? <Text style={s.lead}>{t("Choisissez un départ et une arrivée : un de vos lieux, une station ou une adresse.")}</Text> : null}
              </>
            )
          ) : (
            <>
              {past ? <Text style={s.lead} testID="journey-past">{t("Pas encore de machine à remonter le temps : cette heure est passée. Choisissez une heure à venir.")}</Text> : null}
              {from && to && from.id === to.id ? <Text style={s.lead} testID="journey-same">{t("Vous y êtes déjà ! Le trajet le plus rapide : ne pas bouger.")}</Text> : null}
              {(q.isLoading && !js.length) || (wakeWorth && tp.isLoading) ? <ActivityIndicator color={colors.muted} style={{ marginTop: 30 }} /> : null}
              {q.isError && !js.length ? (
                <>
                  <Text style={s.lead}>{t("Itinéraire indisponible entre ces deux points (réseaux différents, ou serveur injoignable).")}</Text>
                  {/* Mission P0.3 (12/12) : après un échec réseau, on peut réessayer sans tout ressaisir */}
                  <Pressable onPress={() => (haptic("select"), q.refetch())} hitSlop={10} style={{ alignSelf: "center", marginTop: 10, paddingVertical: 8, paddingHorizontal: 16 }} testID="journey-retry" accessibilityRole="button">
                    <Text style={{ color: colors.brandPrimary, fontSize: 16, fontWeight: "600" }}>{t("Réessayer")}</Text>
                  </Pressable>
                </>
              ) : null}
              {q.data?.loading ? <Text style={s.lead}>{t("Lecture des horaires de ce réseau, une petite minute…")}</Text> : null}
              {q.isSuccess && !js.length && !q.data?.loading ? <Text style={s.lead}>{t(q.data?.direct_only ? "Aucun trajet direct à cette heure (ici, seuls les trajets sans correspondance sont calculés)." : "Aucun trajet trouvé à cette heure.")}</Text> : null}

              {/* la réponse : « Partez dans 2 min » en grand, la marge, l'arrivée, le trajet, la vignette de la carte */}
              {best ? (
                <>
                  <HeroCard
                    j={best}
                    deadline={deadlineTs}
                    arriveAt={arriveBy ? when.at : null}
                    from={from ? (from.icon === "locate" ? t("Ma position") : t(from.name)) : ""}
                    to={to ? t(to.name) : ""}
                    onPress={() => open(order[0])}
                    thumb={
                      !expanded && !wakeWorth ? (
                        <RouteThumb shape={thumbShape} a={fromLL} b={toLL} look={thumbLook} dark={scheme === "dark"} width={winW - 64} height={118} onPress={() => open(order[0])} />
                      ) : null
                    }
                  />
                  {wakeWorth && !expanded ? (
                    <>
                      <PressableScale testID="journey-wake-save" onPress={saveWake} disabled={!tp.data?.plan} scaleTo={0.97} style={[s.go, { backgroundColor: colors.brandPrimary, marginTop: 12, opacity: tp.data?.plan ? 1 : 0.5 }]}>
                        <Text style={[s.goText, { color: colors.onBrandPrimary }]}>{t("Me réveiller et me prévenir")}</Text>
                      </PressableScale>
                      {tp.data?.plan ? (
                        <Pressable onPress={() => (haptic("select"), setPrep(PREPS[(PREPS.indexOf(prep) + 1) % PREPS.length]))} hitSlop={6} testID="journey-wake-prep">
                          <Text style={s.foot}>{t(`Réveil à ${tp.data.plan.ring_hm} · ${prep} min pour te préparer (touchez pour changer).`)}</Text>
                        </Pressable>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <PressableScale testID="journey-go" onPress={() => goAll(best)} scaleTo={0.97} style={[s.go, { backgroundColor: colors.brandPrimary, marginTop: 12, flexDirection: "row", gap: 8 }]}>
                        <Lucide name="navigation" size={18} color={colors.onBrandPrimary} />
                        <Text style={[s.goText, { color: colors.onBrandPrimary }]}>{t("Partir")}</Text>
                      </PressableScale>
                      <RoundActs
                        acts={[
                          { icon: "bell", label: "Me prévenir", onPress: () => setWarn(best), testID: "journey-act-warn" },
                          { icon: "monitor", label: "Sur l’objet", onPress: () => toObject(best), testID: "journey-act-object" },
                          { icon: "house", label: "La maison", onPress: () => setHomeSheet(true), on: homeOn && toHome, testID: "journey-act-home" },
                          { icon: "share", label: "Partager", onPress: () => share(best), testID: "journey-act-share" },
                        ]}
                      />
                    </>
                  )}
                  {rest.length ? (
                    <View testID="journey-others">
                      <Text style={s.tHead}>{t("Autres trajets")}</Text>
                      {rest.slice(0, more ? rest.length : 3).map((i) => (
                        <OtherCard key={`${js[i].dep_ts}-${i}`} j={js[i]} title={otherTitle(js, i, order[0])} deadline={deadlineTs} onPress={() => open(i)} testID={`journey-other-${i}`} />
                      ))}
                      {rest.length > 3 && !more ? (
                        <Pressable testID="journey-more" onPress={() => (haptic("select"), setMore(true))} style={s.later} hitSlop={6}>
                          <Text style={[s.laterText, { color: colors.brandPrimary }]}>{t(`${rest.length - 3} de plus`)}</Text>
                          <Lucide name="chevron-down" size={16} color={colors.brandPrimary} />
                        </Pressable>
                      ) : (
                        <Pressable testID="journey-later" onPress={() => setLater(new Date(js[js.length - 1].dep_ts * 1000 + 60000))} style={s.later} hitSlop={6}>
                          <Text style={[s.laterText, { color: colors.brandPrimary }]}>{t("Plus tard")}</Text>
                          <Lucide name="chevron-down" size={16} color={colors.brandPrimary} />
                        </Pressable>
                      )}
                      <Text style={s.foot}>{t("« Sûr » et « juste » : d’après ce que notre serveur relève chaque jour sur ces lignes.")}</Text>
                    </View>
                  ) : null}
                </>
              ) : null}

              {easy ? (
                <PressableScale testID="journey-easy" onPress={() => open(easy.i)} scaleTo={0.98} style={[s.easy, { backgroundColor: colors.success + "1A" }]}>
                  <View style={[s.suggestIcon, { backgroundColor: colors.success }]}>
                    <Lucide name="coffee" size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.suggestTitle, { color: colors.success }]}>{t("Rien ne presse")}</Text>
                    <Text style={s.easyText}>{t(`Partez à ${js[easy.i].dep}, ${easy.gain} min plus tard : vous arriverez aussi à ${js[easy.i].arr}.`)}</Text>
                  </View>
                </PressableScale>
              ) : null}
              {walk ? (
                <PressableScale
                  testID="journey-walk"
                  onPress={() => {
                    const bike = walk.kind === "bike";
                    const web = `https://www.google.com/maps/dir/?api=1&origin=${walk.a.lat},${walk.a.lon}&destination=${walk.b.lat},${walk.b.lon}&travelmode=${bike ? "bicycling" : "walking"}`;
                    const url = Platform.OS === "android" ? `google.navigation:q=${walk.b.lat},${walk.b.lon}&mode=${bike ? "b" : "w"}` : web;
                    Linking.openURL(url).catch(() => Linking.openURL(web).catch(quiet("itineraire:1123")));
                  }}
                  scaleTo={0.98}
                  style={[s.easy, { backgroundColor: colors.brandHalo }]}
                >
                  <View style={[s.suggestIcon, { backgroundColor: colors.brandPrimary }]}>
                    <Lucide name={walk.kind === "bike" ? "bike" : "footprints"} size={18} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.suggestTitle, { color: colors.brandPrimary }]}>{t(walk.kind === "bike" ? "Plus rapide à vélo" : walk.faster ? "Plus rapide à pied" : "À pied, c’est presque pareil")}</Text>
                    <Text style={s.easyText}>{walk.kind === "bike" ? t(`Environ ${walk.minutes} min à vélo, avec un vélo en libre-service.`) : t(`Environ ${walk.minutes} min de marche, sans attendre ni changer.`)}</Text>
                  </View>
                  <Lucide name="external-link" size={16} color={colors.brandPrimary} />
                </PressableScale>
              ) : null}
              {js.length && toPlace && to && !expanded ? <Text style={s.foot}>{(/^[aeiouyhàâéèêëîïôûAEIOUYHÀÂÉÈÊËÎÏÔÛ]/.test(to.name) ? t(`Heures à la porte d’${to.name}, marche comprise.`) : t(`Heures à la porte de ${to.name}, marche comprise.`))}</Text> : null}
              {q.data?.demo ? <Text style={s.foot}>{t("Démonstration : ajoutez la clé PRIM pour les vrais trajets.")}</Text> : null}
              {js.length && when.mode === "now" && !later && !expanded ? <Text style={s.foot}>{t("Mis à jour chaque minute. Temps réel quand le réseau le fournit.")}</Text> : null}
            </>
          )}
          </>
          )}
          {toast ? <Text style={[s.toast, { color: colors.brandPrimary }]} testID="journey-toast">{toast}</Text> : null}
        </ScrollView>
        </ListDrag>
      </Animated.View>

      <WakePlan j={plan} dest={to?.name ?? ""} onClose={() => setPlan(null)} onDone={(msg) => (setPlan(null), flash(t(msg)))} />
      <PlaceCard
        place={card}
        action={t(field === "from" ? "Partir d’ici" : "Y aller")}
        onClose={() => setCard(null)}
        onConfirm={(p) => {
          const c = card;
          setCard(null);
          if (c) pick(coordEnd(c.name, p.lat, p.lon, { sub: c.sub }));
        }}
      />
      <TimeSheet visible={sheet === "time"} value={when} onClose={() => setSheet(null)} onSave={(w) => (setWhen(w), setSheet(null))} />
      <Sheet visible={sheet === "options"} title={t("Options")} onClose={() => setSheet(null)} testID="journey-options-sheet">
        {from && to ? <ToggleRow icon="star" tint="#FF9500" label="Trajet favori" sub="En haut de la liste quand vous cherchez" value={fav} onChange={toggleFav} testID="journey-fav-toggle" /> : null}
        <Text style={s.sheetHead}>{t("Trajet")}</Text>
        <View style={s.chips}>
          {PROFILES.map((p) => {
            const on = profile === p.v;
            return (
              <Pressable key={p.v} testID={`journey-profile-${p.v}`} onPress={() => setProfile(p.v)} style={[s.chip, { backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]}>
                <Lucide name={lucideOf(p.icon) as any} size={15} color={on ? colors.onBrandPrimary : colors.onSurface} />
                <Text style={[s.chipText, { color: on ? colors.onBrandPrimary : colors.onSurface }]}>{t(p.label)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[s.sheetHead, { marginTop: 10 }]}>{t("Éviter")}</Text>
        <View style={s.chips}>
          {AVOIDS.map((a) => {
            const on = avoid.includes(a.v);
            return (
              <Pressable key={a.v} testID={`journey-avoid-${a.v}`} onPress={() => setAvoid(on ? avoid.filter((x) => x !== a.v) : [...avoid, a.v])} style={[s.chip, { backgroundColor: on ? colors.error : colors.surfaceTertiary }]}>
                <Lucide name={(on ? "ban" : a.icon) as any} size={15} color={on ? "#FFFFFF" : colors.onSurface} />
                <Text style={[s.chipText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(a.label)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[s.sheetNote, { marginTop: 6 }]}>{t("Les options s’appliquent en Île-de-France ; ailleurs, le trajet le plus direct est proposé.")}</Text>
      </Sheet>
      <WarnSheet j={warn} dest={to?.name ?? ""} ends={from && to ? { from, to } : null} onClose={() => setWarn(null)} onObject={(j) => toObject(j)} onDone={(msg) => (setWarn(null), flash(msg))} />
      <Sheet visible={homeSheet} title={t("Prévenir la maison")} onClose={() => setHomeSheet(false)} testID="journey-home-sheet">
        <View style={{ marginHorizontal: -16 }}>
          <ToggleRow icon="house" tint="#FF9500" label="Prévenir la maison" sub="L’objet de l’entrée montre ton arrivée" value={homeOn} onChange={setHome} testID="journey-home-sheet-toggle" />
        </View>
        <Text style={s.sheetNote}>{t(toHome ? "Pas de lien à envoyer : la maison voit ton arrivée sur l’objet, et ça s’efface quand tu arrives." : "Pour les trajets vers ton premier lieu (Maison) : la maison voit ton arrivée sur l’objet, sans lien à envoyer.")}</Text>
      </Sheet>
    </View>
  );
}

// ------------------------------------------------------------------ V13 (11/12) : les morceaux de la page Trajet
const distTxt = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
const fold = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** le nom, avec ce qu'on a tapé en gras */
function bolden(name: string, q: string, bold: any): React.ReactNode {
  const i = fold(name).indexOf(fold(q));
  if (!q || i < 0) return name;
  return (
    <>
      {name.slice(0, i)}
      <Text style={bold}>{name.slice(i, i + q.length)}</Text>
      {name.slice(i + q.length)}
    </>
  );
}
// V14 (Malo, 13/12 : « Maison de vacances » rapetissait pour tenir, et l'adresse coupée ne se lisait pas) : le nom seul,
// à la même taille pour tous, sur deux lignes si besoin ; la durée (quand on la connaît) en pastille à côté de l'icône
function PlaceTile({ icon, tint, name, mins, busy, onPress, testID }: { icon: string; tint: string; name: string; mins?: number; busy?: boolean; onPress: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale onPress={onPress} scaleTo={0.96} style={[s.tTile, { backgroundColor: g.card }]} testID={testID} accessibilityLabel={mins ? `${name}, ${mins} min` : name}>
      <View style={s.tTileTop}>
        <View style={[s.tTileIcon, { backgroundColor: tint }]}>
          <Lucide name={icon as any} size={19} color="#FFFFFF" />
        </View>
        {mins ? (
          <View style={[s.tTileChip, { backgroundColor: tint + "24" }]}>
            <Text style={[s.tTileChipText, { color: tint }]} numberOfLines={1}>{`${mins} min`}</Text>
          </View>
        ) : busy ? (
          <ActivityIndicator size="small" color={tint} />
        ) : null}
      </View>
      <Text style={s.tTileName} numberOfLines={2}>{name}</Text>
    </PressableScale>
  );
}
function TripLine({ first, icon, a, b, mins, onPress }: { first: boolean; icon: string; a: End; b: End; mins?: number; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.qRow, !first && [s.tRowSep, { borderTopColor: colors.divider }], pressed && { backgroundColor: colors.surfaceTertiary }]} testID={`journey-trip-${b.id}`}>
      <View style={[s.tRound, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={17} color={icon === "star" ? "#FF9500" : colors.muted} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.tRowTitle} numberOfLines={1}>{t(b.name)}</Text>
        <Text style={s.tRowSub} numberOfLines={1}>{`${t("Depuis")} ${a.icon === "locate" ? t("ma position") : t(a.name)}`}</Text>
      </View>
      {mins ? <Text style={[s.tRowRight, { color: colors.onSurface, fontFamily: fonts.semibold }]}>{`${mins} min`}</Text> : null}
    </Pressable>
  );
}
/** « Partir à » / « Arriver à » : le jour en pastilles, l'heure à la roue, dans la page ; la réponse se recalcule dessous */
function InlineTime({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const dayOf = (d: Date) => Math.max(0, Math.min(6, Math.round((new Date(d.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000)));
  const [day, setDay] = useState(dayOf(value));
  const [h, setH] = useState(value.getHours());
  const [mi, setMi] = useState(Math.round(value.getMinutes() / 5) % 12);
  const apply = (dd: number, hh: number, mm: number) => {
    const d = new Date();
    d.setDate(d.getDate() + dd);
    d.setHours(hh, mm * 5, 0, 0);
    onChange(d);
  };
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return i === 0 ? t("Aujourd’hui") : i === 1 ? t("Demain") : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  });
  return (
    <View style={[s.qTime, { backgroundColor: g.card }]} testID="journey-time-inline">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map((d, i) => (
          <Pressable key={i} onPress={() => (haptic("select"), setDay(i), apply(i, h, mi))} style={[s.tDay, { backgroundColor: day === i ? colors.onSurface : colors.surfaceTertiary }]} testID={`journey-day-${i}`}>
            <Text style={[s.tDayText, { color: day === i ? colors.surface : colors.onSurface }]}>{d}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ marginTop: 6 }}>
        <WheelGroup>
          <Wheel testID="journey-hour" labels={Array.from({ length: 24 }, (_, i) => pad(i))} value={h} onChange={(x) => (setH(x), apply(day, x, mi))} />
          <Text style={s.colon}>:</Text>
          <Wheel testID="journey-minute" labels={Array.from({ length: 12 }, (_, i) => pad(i * 5))} value={mi} onChange={(x) => (setMi(x), apply(day, h, x))} />
        </WheelGroup>
      </View>
    </View>
  );
}
/** la réponse : la marge, « Partez dans 2 min » en grand, l'arrivée à droite, le trajet, la vignette de la carte */
// Mission P1.1 : la frise repart fermée pour un AUTRE trajet (même à la même heure de départ), et garde ses arrêts
// dépliés quand le même trajet est seulement rafraîchi
const friseKey = (j: Journey) => `${j.dep_ts}|${j.legs.map((l) => (l.kind === "ride" ? `${l.line.code}:${l.from}` : l.kind)).join(">")}`;
function HeroCard({ j, deadline, arriveAt, from, to, onPress, thumb }: { j: Journey; deadline: number | null; arriveAt: Date | null; from: string; to: string; onPress: () => void; thumb: React.ReactNode }) {
  const s = useStyles();
  const { colors } = useTheme();
  // V14 (Malo, 13/12 : « Le détail » ne faisait que répéter la ligne du dessus) : plus de détail déplié ici ; toucher la
  // réponse (ou sa carte) ouvre ce trajet sur la carte, avec son déroulé dans la feuille
  const n = ridesOf(j).length;
  const mins = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  const arrTs = (j as any).arr_ts ?? j.dep_ts + j.minutes * 60;
  const dayWord = (d: Date) => (sameDay(d, new Date()) ? "" : sameDay(d, tomorrow()) ? ` ${t("demain")}` : ` ${d.toLocaleDateString(locale(), { weekday: "long" })}`);
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} style={[s.hero, { backgroundColor: colors.surface }]} testID="journey-answer">
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <SafeBadge j={j} testID="journey-answer-badge" />
            <Text style={s.heroTag}>{t("Conseillé")}</Text>
          </View>
          {arriveAt ? (
            <>
              <Text style={s.heroPre}>{`${t(`Pour arriver à ${hhmm(arriveAt)}`)}${dayWord(arriveAt)}`}</Text>
              <Text style={s.heroBig2} numberOfLines={1} adjustsFontSizeToFit>{t(`Partez à ${j.dep}`)}</Text>
            </>
          ) : mins <= 0 ? (
            <Text style={[s.heroBig2, { marginTop: 8 }]}>{t("Partez maintenant")}</Text>
          ) : mins >= 60 ? (
            <>
              <Text style={s.heroPre}>{t("Partez à")}</Text>
              <Text style={s.heroBig}>{j.dep}</Text>
            </>
          ) : (
            <>
              <Text style={s.heroPre}>{t("Partez dans")}</Text>
              <Text style={s.heroBig}>{`${mins} min`}</Text>
            </>
          )}
        </View>
        {!arriveAt ? (
          <View style={{ alignItems: "flex-end", paddingTop: 2 }}>
            <Text style={s.heroSmall}>{t("Arrivée")}</Text>
            <Text style={s.heroArr}>{j.arr}</Text>
            <Text style={s.heroSmall}>{`${j.minutes} min · ${n <= 1 ? t("direct") : `${n - 1} ${t(n > 2 ? "changements" : "changement")}`}`}</Text>
          </View>
        ) : null}
      </View>
      <View style={s.heroChain}>
        <LegChainSmall j={j} />
        <Text style={s.heroChainText} numberOfLines={1}>
          {arriveAt && deadline ? `· ${t("arrivée")} ${j.arr} · ${Math.max(0, Math.round((deadline - arrTs) / 60))} ${t("min de marge")}` : `· ${t("départ")} ${j.dep}`}
        </Text>
      </View>
      {thumb ? <View style={{ marginTop: 12 }}>{thumb}</View> : null}
    </PressableScale>
  );
}
/** Me prévenir · Sur l'objet · La maison · Partager : des ronds, le nom dessous */
function RoundActs({ acts }: { acts: { icon: string; label: string; onPress: () => void; on?: boolean; testID: string }[] }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.rActs}>
      {acts.map((a) => (
        <Pressable key={a.testID} testID={a.testID} onPress={() => (haptic("select"), a.onPress())} style={s.rAct} accessibilityRole="button" accessibilityLabel={t(a.label)}>
          <View style={[s.rActCircle, { backgroundColor: a.on ? colors.brandHalo : colors.surface }]}>
            <Lucide name={a.icon as any} size={20} color={colors.brandPrimary} />
          </View>
          <Text style={[s.rActText, { color: colors.onSurface }]} numberOfLines={1}>{t(a.label)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// V14 : sur la carte agrandie, la liste de la feuille tire aussi la feuille ; sur la page, rien ne change
function ListDrag({ on, pan, list, children }: { on: boolean; pan: any; list: any; children: React.ReactElement }) {
  if (!on) return children;
  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1 }} collapsable={false}>
        <GestureDetector gesture={list}>{children}</GestureDetector>
      </View>
    </GestureDetector>
  );
}

// le tracé d'un trajet (marche en pointillés bleus, chaque ligne à sa couleur)
function shapeOf(j: Journey | null | undefined) {
  if (!j) return null;
  const features: object[] = [];
  for (const l of j.legs) {
    if (l.kind === "wait" || !l.path || l.path.length < 2) continue;
    features.push({ type: "Feature", geometry: { type: "LineString", coordinates: l.path }, properties: l.kind === "walk" ? { walk: 1, color: "#0A84FF" } : { color: railOf(l.line.color, "#0A84FF") } });
  }
  // V14 : les arrêts du trajet — la montée et la descente de chaque ligne (les changements compris), au-dessus des traits
  for (const l of j.legs) {
    if (l.kind !== "ride" || !l.path || l.path.length < 2) continue;
    const color = railOf(l.line.color, "#0A84FF");
    for (const c of [l.path[0], l.path[l.path.length - 1]]) features.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { color } });
  }
  return features.length ? { type: "FeatureCollection", features } : null;
}
// V14 (Malo, 13/12, capture : les lignes 12 et 8 dessinées de bout en bout sous le trajet) : toujours le trajet SEUL —
// jamais une ligne entière (avant : il suffisait qu'un morceau n'ait pas son vrai tracé pour que toutes les lignes du
// trajet soient dessinées en entier) ; et aucune station du réseau : seulement les arrêts du trajet (« stopsOf »)
// les traits d'un tracé (sans les ronds des arrêts) : pour cadrer la carte
const lineFeatures = (shape: any): any[] => (shape?.features ?? []).filter((f: any) => f.geometry?.type === "LineString");
function lookOf(look: any, j: Journey | null | undefined) {
  const rides = j ? j.legs.filter((l) => l.kind === "ride") : [];
  const codes = [...new Set(rides.flatMap((l) => (l.line?.code ? [String(l.line.code)] : [])))];
  return { ...look, only: ["__trajet__"], stopsOf: codes };
}

// V13 (idée B) : la carte du trajet en vignette, au-dessus de la réponse ; on la touche pour l'agrandir.
// V14 (MAP-08, vidéo du 20/12 à 11 h 54 : la vignette disparaît environ 30 ms à chaque toucher d'une action sous
// « Partir ») : un toucher redessinait la vignette avec de nouvelles sources d'image ; elle ne se redessine plus que si
// ce qu'elle montre change (le trajet, les deux bouts, le mode sombre, la taille), et ses photos gardent leur source.
const RouteThumb = memo(RouteThumbIn, (p, q) =>
  p.shape === q.shape && p.dark === q.dark && Math.round(p.width) === Math.round(q.width) && p.height === q.height &&
  JSON.stringify([p.a, p.b, p.look]) === JSON.stringify([q.a, q.b, q.look]),
);
const THUMB_PHOTOS = new Map<string, string>(); // V14 (MAP-08) : clé du trajet → photo, le temps de la session

function RouteThumbIn({ shape, a, b, look, dark, width, height = 176, onPress }: { shape: object | null; a: { lat: number; lon: number } | null; b: { lat: number; lon: number } | null; look: any; dark: boolean; width: number; height?: number; onPress: () => void }) {
  const s = useStyles();
  const ref = useRef<VectorMapHandle>(null);
  const H = height;
  // V14 (Malo, 13/12 : « la photo de l'itinéraire conseillé grésille et bug quelquefois ») : chaque petit changement
  // refaisait la photo — la position du téléphone qui bouge de quelques mètres, ou le trajet recalculé chaque minute
  // (mêmes lignes, tracé à peine différent) : la vraie carte remontait par-dessus le temps d'une nouvelle photo, d'où le
  // grésillement. Maintenant la photo n'est refaite que si le trajet change vraiment (d'autres lignes, une autre arrivée)
  // ou si l'on s'est déplacé de plus de 120 m ; et l'ancienne photo reste dessous pendant que la nouvelle s'affiche.
  const aRef = useRef(a);
  if (!a) aRef.current = null;
  else if (!aRef.current || metersApart(a, aRef.current) > 120) aRef.current = a;
  const sa = aRef.current;
  const sig = shape
    ? lineFeatures(shape)
        .map((f: any) => {
          const c = f.geometry.coordinates;
          const e = c[c.length - 1];
          return `${f.properties.walk ? "w" : f.properties.color}:${e[0].toFixed(3)},${e[1].toFixed(3)}`;
        })
        .join("|")
    : "";
  const key = sa || b || sig ? [sa ? `${sa.lat.toFixed(4)},${sa.lon.toFixed(4)}` : "", b ? `${b.lat.toFixed(4)},${b.lon.toFixed(4)}` : "", sig, dark ? 1 : 0, Math.round(width), H].join(";") : "";
  const v = useMemo(() => {
    const pts: [number, number][] = [];
    if (shape) for (const f of lineFeatures(shape)) pts.push(...f.geometry.coordinates);
    if (sa) pts.push([sa.lon, sa.lat]);
    if (b) pts.push([b.lon, b.lat]);
    return pts.length ? frameOf(pts, width, H, 22, 22) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // V14 (Malo, 13/12, vidéo : la vignette se dédouble et saute quand on fait défiler la page) : la vraie carte dessine
  // sur sa propre surface, qui ne suit pas le défilement d'une page (même souci que le raccourci Carte en V13). Comme le
  // raccourci : la carte est montée le temps de se dessiner, au bon cadrage, puis on en prend une photo, et c'est la
  // photo qu'on voit (et qui défile avec la page). Un autre trajet : une nouvelle carte, une nouvelle photo.
  // V14 (MAP-08, vidéo du 21/12 à 10 h 28 en 120 i/s : à l'ouverture de Trajet, la vignette passe par une carte vide,
  // puis le tracé seul, puis les rues qui arrivent par morceaux, avant la photo) : la carte se dessine maintenant sous un
  // cache uni, et l'on ne voit que la photo finie, d'un coup. Les photos déjà faites sont gardées le temps de la session :
  // rouvrir le même trajet la montre tout de suite.
  const [photo, setPhoto] = useState<{ key: string; uri: string } | null>(() => (THUMB_PHOTOS.has(key) ? { key, uri: THUMB_PHOTOS.get(key)! } : null));
  const [prev, setPrev] = useState<string | null>(null); // la photo d'avant, gardée dessous pendant que la nouvelle s'affiche
  const [readyKey, setReadyKey] = useState("");
  const live = !!v && photo?.key !== key;
  const photoSrc = useMemo(() => (photo ? { uri: photo.uri } : null), [photo?.uri]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevSrc = useMemo(() => (prev ? { uri: prev } : null), [prev]);
  const press = useRef(onPress);
  press.current = onPress;
  useEffect(() => {
    // une photo déjà faite pour ce trajet (dans cette session) : tout de suite, sans redessiner la carte
    if (photo?.key !== key && THUMB_PHOTOS.has(key)) (setPrev(photo?.uri ?? null), setPhoto({ key, uri: THUMB_PHOTOS.get(key)! }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!v || readyKey !== key || photo?.key === key) return;
    let tries = 0;
    let id: any;
    const take = async () => {
      const raw = await Promise.resolve(ref.current?.snap?.()).catch(() => null);
      if (raw) {
        const uri = /^(file|data|https?):/.test(raw) ? raw : `file://${raw}`;
        THUMB_PHOTOS.set(key, uri);
        if (THUMB_PHOTOS.size > 12) THUMB_PHOTOS.delete(THUMB_PHOTOS.keys().next().value as string);
        setPrev(photo?.uri ?? null);
        setPhoto({ key, uri });
      }
      else if (tries++ < 2) id = setTimeout(take, 1500);
    };
    id = setTimeout(take, 1400); // le temps que les tuiles arrivent
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, readyKey]);
  if (!v) return null;
  return (
    <Pressable onPress={() => press.current()} style={[s.thumb, { height: H, marginBottom: H < 176 ? 0 : 10 }]} testID="journey-thumb" accessibilityRole="button" accessibilityLabel={t("Agrandir la carte")}>
      {live ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <VectorMap key={key} ref={ref} initial={v.center} initialZoom={v.zoom} dark={dark} lang={getLang()} look={look} stops={[]} selected={null} me={sa} pin={b} shape={shape} onReady={() => setReadyKey(key)} testID="journey-thumb-map" />
        </View>
      ) : null}
      {live && !prevSrc ? (
        // le cache uni, au-dessus de la carte qui se dessine (une vue posée dessus la cache, même sur sa propre surface)
        <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "#1C1C1E" : "#EFEDE8" }]} pointerEvents="none" testID="journey-thumb-wait" />
      ) : null}
      {prevSrc ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <ExpoImage source={prevSrc} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} recyclingKey={prevSrc.uri} />
        </View>
      ) : null}
      {photoSrc ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <ExpoImage source={photoSrc} style={StyleSheet.absoluteFill} contentFit="cover" transition={prevSrc ? 0 : 180} recyclingKey={photoSrc.uri} testID="journey-thumb-photo" />
        </View>
      ) : null}
      <View style={s.thumbChip} pointerEvents="none">
        <Lucide name="maximize-2" size={13} color="#0A84FF" />
        <Text style={s.thumbChipText}>{t("Agrandir")}</Text>
      </View>
    </Pressable>
  );
}

// la distance (en mètres, à peu près) entre deux points proches
function metersApart(p: { lat: number; lon: number }, q: { lat: number; lon: number }) {
  const k = 111320;
  return Math.hypot((p.lat - q.lat) * k, (p.lon - q.lon) * k * Math.cos((p.lat * Math.PI) / 180));
}

// le centre et le zoom (tuiles de 256 px, comme flyTo) qui montrent tous ces points dans une vue de w × h, avec des
// marges (en haut le bouton retour)
function frameOf(pts: [number, number][], w: number, h: number, top: number, side: number, bottom = 28) {
  const mx = (lon: number) => (lon + 180) / 360;
  const my = (lat: number) => {
    const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
  };
  const xs = pts.map((p) => mx(p[0]));
  const ys = pts.map((p) => my(p[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const aw = Math.max(60, w - 2 * side), ah = Math.max(60, h - top - bottom);
  const span = Math.max((x1 - x0) / aw, (y1 - y0) / ah, 1e-9);
  const zoom = Math.max(10, Math.min(16, Math.log2(1 / (256 * span))));
  const scale = 256 * Math.pow(2, zoom);
  // le milieu de la boîte, décalé pour tomber au milieu de la partie libre (le haut est réservé au bouton)
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2 - (top - bottom) / 2 / scale;
  const lon = cx * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180) / Math.PI;
  return { center: { lat, lon }, zoom };
}

const llOf = (e: End | null) => {
  const r = e ? /^(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)$/.exec(e.id) : null;
  return r ? { lon: Number(r[1]), lat: Number(r[2]) } : null;
};
const placeEnd = (p: { name: string; icon: string; address: { lat: number; lon: number; label?: string } }): End =>
  coordEnd(p.name, p.address.lat, p.address.lon, { icon: p.icon, sub: p.address.label });

// V14, point 1 : vos lieux et vos récents pour la liste de recherche, et ce qu'on garde quand on en choisit un
function mineOf(placeEnds: End[], recentEnds: End[]) {
  const ends = new Map<string, End>();
  const list: Mine[] = [];
  const all: [End, boolean][] = [...placeEnds.map((e): [End, boolean] => [e, false]), ...recentEnds.map((e): [End, boolean] => [e, !e.icon])];
  for (const [e, recent] of all) {
    if (ends.has(e.id) || e.icon === "locate") continue; // « Ma position » d'hier n'est plus là où vous êtes
    ends.set(e.id, e);
    const ll = llOf(e);
    list.push({ id: e.id, name: e.name, sub: e.sub, icon: e.icon, lat: ll?.lat, lon: ll?.lon, recent });
  }
  return { list, ends };
}
type CardPlace = { name: string; sub?: string; lat: number; lon: number; dist: number | null };
const cardOf = (h: Extract<Hit, { type: "place" }>): CardPlace => ({ name: h.p.street || h.p.label, sub: h.p.city, lat: h.p.lat, lon: h.p.lon, dist: h.dist });
function endOfHit(h: Hit, ends: Map<string, End>): End {
  if (h.type === "mine") return ends.get(h.mine.id) ?? { id: h.mine.id, name: h.mine.name, sub: h.mine.sub, icon: h.mine.icon };
  if (h.type === "station") return { id: h.st.id, name: h.st.name, sub: [h.st.city, h.st.network_label].filter(Boolean).join(" · ") };
  return coordEnd(h.p.street || h.p.label, h.p.lat, h.p.lon, { sub: h.p.city });
}

// Une ligne de la carte Départ / Arrivée : le rond bleu du départ, le carré rouge de l'arrivée, le nom, l'adresse
function EndRow({ kind, end, onPress, testID }: { kind: "from" | "to"; end: End | null; onPress: () => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const tint = end?.icon ? PLACE_TINT[end.icon] : undefined;
  return (
    <Pressable testID={testID} onPress={onPress} style={s.endRow} accessibilityLabel={`${t(kind === "from" ? "Départ" : "Arrivée")} : ${end?.name ?? t("Choisir…")}`}>
      <View style={[kind === "from" ? s.endDot : s.endSquare, { backgroundColor: kind === "from" ? colors.brandPrimary : colors.error }]} />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {end?.icon ? <Lucide name={lucideOf(end.icon) as any} size={14} color={tint ?? colors.muted} /> : null}
          <Text style={[s.endName, !end && { color: colors.muted, fontFamily: fonts.regular }]} numberOfLines={1}>{end?.name ?? t(kind === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}</Text>
        </View>
        {end?.sub && end.sub !== end.name ? <Text style={s.endSub} numberOfLines={1}>{end.sub}</Text> : null}
      </View>
    </Pressable>
  );
}

function TripRow({ a, b, icon, onPress }: { a: End; b: End; icon: string; onPress: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={[s.recent, { backgroundColor: g.card }]} testID={`journey-${icon === "star" ? "fav" : "recent"}-${a.id}-${b.id}`}>
      <Lucide name={icon as any} size={16} color={icon === "star" ? colors.brandPrimary : colors.muted} />
      <Text style={s.recentText} numberOfLines={1}>{a.name} → {b.name}</Text>
      <Lucide name="chevron-right" size={16} color={colors.border} />
    </PressableScale>
  );
}

// Les lignes d'un trajet, reliées par de fines flèches, puis la marche (« 12 › 6 › 🚶 7 min »)
function LegChain({ j }: { j: Journey }) {
  const s = useStyles();
  const { colors } = useTheme();
  const rides = ridesOf(j);
  const w = walkOf(j);
  return (
    <View style={s.chain}>
      {rides.map((l, k) => (
        <React.Fragment key={k}>
          {k ? <Lucide name="chevron-right" size={12} color={colors.muted} /> : null}
          <View>
            <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
            {l.disruption ? <View style={[s.warnDot, { backgroundColor: colors.warning, borderColor: colors.surface }]} /> : null}
          </View>
        </React.Fragment>
      ))}
      {w ? (
        <>
          {rides.length ? <Lucide name="chevron-right" size={12} color={colors.muted} /> : null}
          <View style={s.walk} accessibilityLabel={t(`${w} min à pied`)}>
            <Lucide name="footprints" size={13} color={colors.muted} />
            <Text style={s.walkText}>{`${w} min`}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

function VerdictLine({ v, big }: { v: Verdict10 | null; big?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  if (!v || !v.parts.length) return null;
  return (
    <View style={s.verdict} testID="journey-verdict">
      <Lucide name="sparkle" size={13} color={v.warn ? colors.warning : colors.muted} />
      <Text style={[s.verdictText, big && { fontSize: 16 }, { color: v.warn ? colors.warning : colors.onSurface }]} numberOfLines={2}>{verdictText(v)}</Text>
    </View>
  );
}

// Un trajet en trois lignes : « 8:42 → 9:08 · 26 min », les lignes, le verdict. Le trajet choisi a sa bordure bleue.
// V11 (D04 · P05 · P01, maquette « itin-v11 ») : avec « Arriver avant », l'avance à la porte (marche comprise) ; les
// autres départs du même parcours en une ligne « Même trajet à 8:17 · 8:22 ».
function JourneyCard({ j, v, on, onPress, testID, deadline, place, same = [], onSame }: { j: Journey; v: Verdict10; on: boolean; onPress: (from: Rect | null) => void; testID: string; deadline?: Date | null; place?: string | null; same?: { dep: string; k: number }[]; onSame?: (k: number) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const leave = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  return (
    <View ref={ref} collapsable={false}>
    <PressableScale onPress={() => measureRect(ref, onPress)} scaleTo={0.98} style={[s.jcard, { backgroundColor: g.card, borderColor: on ? colors.brandPrimary : "transparent" }]} testID={testID}>
      <View style={s.jtop}>
        <Text style={s.jdep}>{j.dep}</Text>
        <Text style={s.jarr} numberOfLines={1}>{`→ ${j.arr} · ${j.minutes} min`}</Text>
        <View style={{ flex: 1 }} />
        {leave < 60 ? <Text style={[s.jleave, leave <= 2 && { color: colors.error }]}>{leave <= 0 ? t("Maintenant") : t(`Dans ${leave} min`)}</Text> : null}
      </View>
      <LegChain j={j} />
      {deadline && j.arr_ts ? (
        (() => {
          const adv = Math.round((deadline.getTime() / 1000 - j.arr_ts) / 60);
          const late = adv < 0;
          return (
            <Text style={[s.jadv, { color: late ? colors.warning : colors.success }]} numberOfLines={2} testID={`${testID}-advance`}>
              {late
                ? t(`Arrivée à ${j.arr} : ${-adv} min trop tard`)
                : `${place ? t(`Arrivée à ${place} à ${j.arr}`) : t(`Arrivée à ${j.arr}`)} · ${t(`${adv} min d’avance`)}`}
            </Text>
          );
        })()
      ) : (
        <VerdictLine v={v} />
      )}
      {same.length ? (
        <View style={[s.jsame, { borderTopColor: colors.divider }]}>
          <Text style={s.jsameText}>{t("Même trajet à")} </Text>
          {same.slice(0, 3).map((x, n) => (
            <Pressable key={x.k} onPress={() => onSame?.(x.k)} hitSlop={6} testID={`${testID}-same-${n}`}>
              <Text style={[s.jsameText, { fontFamily: fonts.semibold, color: colors.onSurface }]}>{`${n ? " · " : ""}${x.dep}`}</Text>
            </Pressable>
          ))}
          <Lucide name="chevron-right" size={15} color={colors.brandPrimary} />
        </View>
      ) : null}
    </PressableScale>
    </View>
  );
}

// Le détail d'un trajet, en feuille qui glisse du bas : la frise verticale aux couleurs des lignes, les heures, la voiture
// où monter, les arrêts repliés, puis « Partir ». Partager en haut, le réveil pour ce trajet en lien discret.
// 10.0 (Labo, « Affluence estimée ») : l'affluence attendue dans cette ligne, et les voitures les plus calmes
function CrowdChip({ c, testID }: { c: Crowd; testID: string }) {
  const s = useStyles();
  const tint = [TINT.green, TINT.gray, TINT.orange, TINT.red][c.level];
  return (
    <View testID={testID} style={{ gap: 2 }}>
      <View style={s.crowd}>
        <Lucide name="users" size={14} color={tint} />
        <Text style={[s.crowdText, { color: tint }]}>{`${t(c.label)} · ${t("estimé")}`}</Text>
      </View>
      {c.cars ? <Text style={s.tSub}>{t(c.cars)}</Text> : null}
    </View>
  );
}

/** V13 (11/12) : la frise d'un trajet (les heures, la marche, la ligne, où monter, les arrêts à déplier) ; dans la feuille
 *  du détail, et dépliée sous la réponse de la page Trajet (« Le détail ») */
function JourneyFrise({ j, from, to }: { j: Journey; from: string; to: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [stopsOpen, setStopsOpen] = useState<number | null>(null);
  const [lab] = useLabo();
  useEffect(() => setStopsOpen(null), [j?.dep_ts]);
  const gray = colors.muted + "59";
  const legs = j.legs;
  // la couleur du rail juste avant / juste après une étape : la ligne prise, ou le gris de la marche
  const colorAt = (k: number) => {
    const l = legs[k];
    return !l ? null : l.kind === "ride" ? railOf(l.line.color, colors.onSurface) : gray;
  };
  const rows: React.ReactNode[] = [];
  const firstRide = legs[0]?.kind === "ride";
  const lastRide = legs[legs.length - 1]?.kind === "ride";
  if (!firstRide)
    rows.push(
      <TRow key="start" time={j.dep} dot={colors.brandPrimary} down={colorAt(0)}>
        <Text style={s.tTitle} numberOfLines={1}>{from}</Text>
      </TRow>,
    );
  legs.forEach((l, k) => {
    if (l.kind !== "ride") {
      const transfer = k > 0 && k < legs.length - 1;
      rows.push(
        <TRow key={k} down={gray} thin>
          <View style={s.tWalk}>
            <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={14} color={colors.muted} />
            <Text style={s.tSub}>
              {l.kind === "wait" ? t(`${l.minutes} min d’attente`) : transfer ? t(`Correspondance : ${l.minutes} min à pied`) : t(l.to ? `${l.minutes} min à pied jusqu’à ${l.to}` : `${l.minutes} min à pied`)}
            </Text>
          </View>
        </TRow>,
      );
      return;
    }
    const c = railOf(l.line.color, colors.onSurface);
    const isLast = k === legs.length - 1;
    const isFirst = k === 0;
    const n = l.stop_list?.length ? l.stop_list.length - 1 : l.stops;
    rows.push(
      <TRow key={`${k}-d`} time={l.dep} dot={isFirst ? colors.brandPrimary : c} ring={c} up={isFirst ? null : colorAt(k - 1)} down={c}>
        <View style={s.tRide}>
          <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
          <Text style={s.tTitle}>{l.from}</Text>
          <Text style={s.tDir}>{`→ ${l.direction}`}</Text>
        </View>
        {isFirst && from ? <Text style={s.tSub} numberOfLines={1}>{t(`Depuis ${from}`)}</Text> : null}
      </TRow>,
    );
    rows.push(
      <TRow key={`${k}-m`} down={c}>
        <View style={{ gap: 8 }}>
          {l.position ? <RamePos p={l.position} color={l.line.color} testID={`journey-rame-${k}`} /> : null}
          {lab.crowding && l.dep_ts ? <CrowdChip c={crowding(l.line.mode, l.dep_ts)} testID={`journey-crowd-${k}`} /> : null}
          {n ? (
            <Pressable testID={`journey-stops-${k}`} onPress={() => setStopsOpen(stopsOpen === k ? null : k)} disabled={!l.stop_list?.length} hitSlop={6} style={s.tStops}>
              <Text style={s.tSub}>{`${n} ${t(n > 1 ? "arrêts" : "arrêt")} · ${l.minutes} min`}</Text>
              {l.stop_list?.length ? <Lucide name={stopsOpen === k ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} /> : null}
            </Pressable>
          ) : null}
          {stopsOpen === k
            ? (l.stop_list ?? []).slice(1, -1).map((st) => (
                <Text key={`${st.ts}-${st.name}`} style={s.stopItem}>{`${st.time}  ${st.name}`}</Text>
              ))
            : null}
          {l.disruption ? (
            <View style={[s.disrupt, { backgroundColor: colors.warning + "1F" }]}>
              <Lucide name="triangle-alert" size={13} color={colors.warning} />
              <Text style={[s.disruptText, { color: colors.warning }]} numberOfLines={3}>{l.disruption}</Text>
            </View>
          ) : null}
        </View>
      </TRow>,
    );
    rows.push(
      <TRow key={`${k}-a`} time={l.arr} dot={isLast ? colors.error : c} ring={c} square={isLast} up={c} down={isLast ? null : colorAt(k + 1)}>
        <Text style={s.tTitle} numberOfLines={1}>{l.to}</Text>
        {isLast && to ? <Text style={s.tSub} numberOfLines={1}>{to}</Text> : null}
      </TRow>,
    );
  });
  if (!lastRide)
    rows.push(
      <TRow key="end" time={j.arr} dot={colors.error} square up={colorAt(legs.length - 1)}>
        <Text style={s.tTitle} numberOfLines={1}>{to}</Text>
      </TRow>,
    );
  return <>{rows}</>;
}

// V14 (Malo, 13/12 : « chaque trajet, quand on le choisit, on peut l'ouvrir sur la carte ») : le déroulé d'un trajet
// n'est plus une feuille à part : c'est la feuille de la carte de CE trajet (la durée et ce que dit le verdict, la
// frise, « Partir » et « Vérifier mon retour », le CO₂, le réveil)
function JourneyBody({ j, v, calm, from, to, onGo, onPlan, notes = [], onReturn, returnText }: {
  j: Journey; v: Verdict10 | null; calm: Calm | null; from: string; to: string; onGo: (j: Journey) => void; onPlan: (j: Journey) => void;
  notes?: { strong: string; text: string; tone: "warn" | "info"; testID: string }[]; onReturn?: () => void; returnText?: string | null;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const far = j.dep_ts * 1000 - Date.now() > 50 * 60000;
  return (
    <View style={{ gap: 14, paddingBottom: 6 }}>
      <View style={[s.dGroup, { backgroundColor: g.card }]} testID="journey-detail-summary">
        <View style={s.dRow}>
          <View style={[s.dTile, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="clock" size={17} color="#FFFFFF" />
          </View>
          <Text style={s.dRowTitle}>{`${j.minutes} min`}</Text>
          <View style={{ flex: 1 }} />
          {to ? <Text style={s.dRowRight} numberOfLines={1}>{to}</Text> : null}
        </View>
        {v && v.parts.length ? (
          <>
            <View style={[s.dSep, { backgroundColor: colors.divider }]} />
            <View style={s.dRow} testID="journey-verdict">
              <View style={[s.dTile, { backgroundColor: v.warn ? colors.warning : "#AF52DE" }]}>
                <Lucide name="sparkle" size={16} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.dRowTitle, v.warn && { color: colors.warning }]} numberOfLines={2}>{verdictText(v)}</Text>
                {calm && calmLine(calm) ? <Text style={s.dRowSub} testID="journey-calm">{calmLine(calm)}</Text> : null}
              </View>
            </View>
          </>
        ) : calm && calmLine(calm) ? (
          <>
            <View style={[s.dSep, { backgroundColor: colors.divider }]} />
            <View style={s.dRow}>
              <View style={[s.dTile, { backgroundColor: "#AF52DE" }]}>
                <Lucide name="sparkle" size={16} color="#FFFFFF" />
              </View>
              <Text style={[s.dRowSub, { flex: 1, marginTop: 0, fontSize: 15 }]} testID="journey-calm">{calmLine(calm)}</Text>
            </View>
          </>
        ) : null}
      </View>
      {/* V11 (P02 · P03) : ce qui change d'habitude, et le plan B d'une correspondance serrée */}
      {notes.map((n) => (
        <View key={n.testID} testID={n.testID} style={[s.note11, { backgroundColor: n.tone === "warn" ? (colors.warning + "1A") : (colors.brandPrimary + "14") }]}>
          <Text style={s.note11Text}>
            <Text style={{ fontFamily: fonts.semibold }}>{t(n.strong)}</Text>
            {` ${t(n.text)}`}
          </Text>
        </View>
      ))}
      <View style={[s.dCard, { backgroundColor: g.card }]} testID="journey-timeline"><JourneyFrise key={friseKey(j)} j={j} from={from} to={to} /></View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <PressableScale testID="journey-detail-go" onPress={() => onGo(j)} scaleTo={0.97} style={[s.go, { flex: 1, backgroundColor: colors.brandPrimary }]}>
          <Text style={[s.goText, { color: colors.onBrandPrimary }]}>{t("Partir")}</Text>
        </PressableScale>
        {onReturn ? (
          <PressableScale testID="journey-return" onPress={onReturn} scaleTo={0.97} style={[s.go, { flex: 1, backgroundColor: g.card }]}>
            <Text style={[s.goText, { color: colors.brandPrimary }]}>{t("Vérifier mon retour")}</Text>
          </PressableScale>
        ) : null}
      </View>
      {returnText ? <Text style={[s.goNote, { marginTop: -6 }]} testID="journey-return-text">{returnText}</Text> : null}
      {j.co2_g != null ? (
        <View style={[s.co2, { justifyContent: "center" }]}>
          <Lucide name="leaf" size={13} color={colors.success} />
          <Text style={[s.co2Text, { color: colors.success }]}>{`${j.co2_g < 1000 ? `${j.co2_g} g` : `${(j.co2_g / 1000).toFixed(1).replace(".", ",")} kg`} ${t("de CO₂, environ dix fois moins qu’en voiture")}`}</Text>
        </View>
      ) : null}
      {far ? (
        <Pressable testID="journey-plan" onPress={() => onPlan(j)} hitSlop={6} style={s.planLink}>
          <Lucide name="alarm-clock" size={15} color={colors.brandPrimary} />
          <Text style={[s.planLinkText, { color: colors.brandPrimary }]}>{t("Régler mon réveil pour ce trajet")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// Une ligne de la frise : l'heure à gauche, le rail (la couleur de la ligne au-dessus et au-dessous du point), le contenu.
// Sans point, le rail traverse toute la hauteur (fin et gris pour la marche).
function TRow({ time, dot, ring, square, up, down, thin, children }: {
  time?: string; dot?: string; ring?: string; square?: boolean; up?: string | null; down?: string | null; thin?: boolean; children: React.ReactNode;
}) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <View style={s.tRow}>
      <Text style={s.tTime}>{time ?? ""}</Text>
      <View style={s.tRail}>
        {dot ? (
          <>
            {up ? <View style={[s.tUp, { backgroundColor: up }]} /> : null}
            {down ? <View style={[s.tDown, { backgroundColor: down }]} /> : null}
            {square ? (
              // V14, point 1 bis : l'arrivée prend l'épingle rouge de la carte Départ / Arrivée (avant : un petit carré)
              <View style={[s.tPin, { backgroundColor: g.card }]}>
                <Lucide name="map-pin" size={16} color="#FF3B30" />
              </View>
            ) : (
              <View style={[s.tDot, { borderColor: ring ?? dot, backgroundColor: ring && ring !== dot ? dot : g.card }]} />
            )}
          </>
        ) : down ? (
          <View style={[s.tFull, { backgroundColor: down }, thin && { width: 2, left: 8 }]} />
        ) : null}
      </View>
      <View style={[s.tBody, !dot && { paddingVertical: 6 }]}>{children}</View>
    </View>
  );
}

// Réveil pour ce trajet : on part de l'heure du trajet et on remonte (la marge, le temps de se préparer) jusqu'à l'heure
// du réveil, qui se règle sur l'objet pour ce jour-là seulement. Rien de tel dans une appli de cartes : elle n'a pas de
// réveil sur la table de nuit.
const PREPS = [20, 30, 45, 60];
const MARGINS = [0, 5, 10, 15];
const PLAN_KEY = "wake_plan_v1";
function WakePlan({ j, dest, onClose, onDone }: { j: Journey | null; dest: string; onClose: () => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const m = useMetro();
  const [prep, setPrep] = useState(45);
  const [margin, setMargin] = useState(5);
  const [remind, setRemind] = useState(true);
  useEffect(() => {
    storage.getItem(PLAN_KEY, "").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (PREPS.includes(v.prep)) setPrep(v.prep);
        if (MARGINS.includes(v.margin)) setMargin(v.margin);
      } catch {}
    });
  }, []);
  if (!j) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const wake = wakeFor(j.dep_ts, prep, margin);
  const leave = new Date((j.dep_ts - margin * 60) * 1000);
  const dayWord = sameDay(wake, new Date()) ? t("aujourd’hui") : sameDay(wake, tomorrow()) ? t("demain") : wake.toLocaleDateString(locale(), { weekday: "long", day: "numeric" });
  const tooLate = wake.getTime() < Date.now() + 2 * 60000;
  const save = async () => {
    storage.setItem(PLAN_KEY, JSON.stringify({ prep, margin }));
    const today = new Date();
    const keep = m.alarms.filter((a) => a.id !== "trip" && !(a.once && a.once < `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`));
    if (keep.length >= 4) return onDone("Quatre réveils au plus : libérez-en un dans Réveils");
    const once = `${wake.getFullYear()}-${pad(wake.getMonth() + 1)}-${pad(wake.getDate())}`;
    m.saveAlarms([...keep, { id: "trip", label: "Trajet", enabled: true, time: `${pad(wake.getHours())}:${pad(wake.getMinutes())}`, days: [(wake.getDay() + 6) % 7], once, snooze_minutes: 9, gentle: true, traffic_advance: 10 }]);
    if (remind && (await askNotifications()))
      await replaceScheduled("trip-leave-", [{ id: "trip-leave-1", title: t("C’est l’heure de partir"), body: `${j.dep} → ${j.arr} · ${dest}`, date: new Date(leave.getTime() - 60000), channel: "traffic" }]);
    haptic("success");
    onDone(`${t("Réveil à")} ${hhmm(wake)} · ${dayWord}`);
  };
  const Step = ({ icon, label, value, big }: { icon: string; label: string; value: string; big?: boolean }) => (
    <View style={s.planStep}>
      <View style={[s.planIcon, { backgroundColor: big ? colors.brandPrimary : colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={16} color={big ? colors.onBrandPrimary : colors.onSurface} />
      </View>
      <Text style={[s.planLabel, big && { fontFamily: fonts.semibold }]}>{t(label)}</Text>
      <Text style={[s.planValue, big && s.planValueBig]}>{value}</Text>
    </View>
  );
  const Chips = ({ list, value, onPick, unit, testID }: { list: number[]; value: number; onPick: (n: number) => void; unit: string; testID: string }) => (
    <View style={s.chips}>
      {list.map((n) => (
        <Pressable key={n} testID={`${testID}-${n}`} onPress={() => (haptic("select"), onPick(n))} style={[s.chip, { backgroundColor: value === n ? colors.brandPrimary : colors.surfaceTertiary }]}>
          <Text style={[s.chipText, { color: value === n ? colors.onBrandPrimary : colors.onSurface }]}>{n ? `${n} ${unit}` : t("Aucune")}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <Sheet visible={!!j} title={t("Réveil pour ce trajet")} onClose={onClose} testID="journey-plan-sheet">
      <View style={s.planTimeline}>
        <Step icon="alarm-clock" label="Réveil" value={`${hhmm(wake)}`} big />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="coffee" label="Se préparer" value={`${prep} min`} />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="door-open" label={margin ? "Partir (avec la marge)" : "Partir"} value={hhmm(leave)} />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="map-pin" label={dest || "Arrivée"} value={j.arr} />
      </View>
      <Text style={s.sheetHead}>{t("Pour me préparer")}</Text>
      <Chips list={PREPS} value={prep} onPick={setPrep} unit="min" testID="plan-prep" />
      <Text style={[s.sheetHead, { marginTop: 8 }]}>{t("Marge en plus")}</Text>
      <Chips list={MARGINS} value={margin} onPick={setMargin} unit="min" testID="plan-margin" />
      <View style={{ marginTop: 6, marginHorizontal: -16 }}>
        <ToggleRow icon="bell" tint={colors.brandPrimary} label="Me prévenir pour partir" value={remind} onChange={setRemind} testID="plan-remind" />
      </View>
      <Text style={s.sheetNote}>{t("Le réveil sonne sur l’objet ce jour-là seulement, puis s’efface. Si le trafic est perturbé, il sonne 10 min plus tôt.")}</Text>
      <PressableScale testID="plan-save" onPress={save} disabled={tooLate} scaleTo={0.97} style={[s.planSave, { backgroundColor: tooLate ? colors.border : colors.brandPrimary }]}>
        <Text style={[s.planSaveText, { color: colors.onBrandPrimary }]}>{tooLate ? t("Trop tard pour ce réveil") : `${t("Réveil à")} ${hhmm(wake)} · ${dayWord}`}</Text>
      </PressableScale>
    </Sheet>
  );
}


// V13 (point 32) · « Prévenir » : pour partir, pour descendre, si le trajet change ; son ou vibreur ; et le compte à
// rebours sur l'objet (maquette « Me prévenir »). « Si le trajet change » : la vérification de fond (src/background.ts)
// regarde le trajet toutes les 15 min environ et prévient si le départ change de 3 min ou plus, ou si une ligne est perturbée.
const WATCH_KEY = "trip_watch_v1";
function WarnSheet({ j, dest, ends, onClose, onObject, onDone }: { j: Journey | null; dest: string; ends: { from: End; to: End } | null; onClose: () => void; onObject: (j: Journey) => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [leave, setLeave] = useState(true);
  const [alight, setAlight] = useState(true);
  const [change, setChange] = useState(true);
  const [how, setHow] = useState<"son" | "vibrer" | "deux">("deux");
  const [obj, setObj] = useState(true);
  useEffect(() => {
    storage.getItem("trip_warn_prefs_v1", "").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (typeof v.leave === "boolean") setLeave(v.leave);
        if (typeof v.alight === "boolean") setAlight(v.alight);
        if (typeof v.change === "boolean") setChange(v.change);
        if (v.how) setHow(v.how);
        if (typeof v.obj === "boolean") setObj(v.obj);
      } catch {}
    });
  }, []);
  if (!j) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const rides = ridesOf(j);
  const last = rides[rides.length - 1];
  const leaveAt = new Date(j.dep_ts * 1000 - 3 * 60000);
  const save = async () => {
    storage.setItem("trip_warn_prefs_v1", JSON.stringify({ leave, alight, change, how, obj })).catch(quiet("itineraire:2024"));
    const ok = await askNotifications();
    if (ok) {
      if (leave) await scheduleLeave(j, dest);
      else await replaceScheduled("trip-leave-", []);
      if (alight) await scheduleWake(j);
      else await replaceScheduled("trip-wake-", []);
    }
    if (change && ends)
      storage.setItem(WATCH_KEY, JSON.stringify({ from: { id: ends.from.id, name: ends.from.name }, to: { id: ends.to.id, name: ends.to.name }, dep_ts: j.dep_ts, arr_ts: j.arr_ts ?? null, dest, lines: rides.map((l) => l.line.code), how })).catch(quiet("itineraire:2033"));
    else storage.removeItem(WATCH_KEY).catch(quiet("itineraire:2034"));
    if (obj) onObject(j);
    haptic("success");
    onDone(ok ? t(`C’est noté : prévenu à ${hhmm(leaveAt)} pour partir.`) : t("Autorisez les notifications pour être prévenu."));
  };
  const Row = ({ icon, tint, label, sub, value, onChange, testID }: { icon: string; tint: string; label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; testID: string }) => (
    <ToggleRow icon={icon} tint={tint} label={label} sub={sub} value={value} onChange={onChange} testID={testID} />
  );
  return (
    // V14 (inventaire 8) : la feuille passe en fond gris avec des blocs blancs, comme Personnaliser ; les petites phrases
    // se raccourcissent ; « Comment » est un petit titre gris au-dessus de la pilule, « Aussi sur mon écran » a son bloc
    <Sheet visible={!!j} title={t("Me prévenir")} onClose={onClose} grouped testID="journey-warn-sheet">
      <Text style={s.warnSub} numberOfLines={1}>{`${dest} · ${j.dep} → ${j.arr}`}</Text>
      <View style={{ marginTop: -18 }}>
        <Group>
          <Row icon="clock" tint="#FF9500" label="Pour partir" sub={hhmm(leaveAt)} value={leave} onChange={setLeave} testID="warn-leave" />
          <Row icon="arrow-down" tint="#34C759" label="Pour descendre" value={alight} onChange={setAlight} testID="warn-alight" />
          <Row icon="triangle-alert" tint="#FF3B30" label="Si le trajet change" value={change} onChange={setChange} testID="warn-change" />
        </Group>
      </View>
      <Text style={s.warnHead}>{t("Comment")}</Text>
      <Segmented
        options={[
          { value: "son", label: t("Son") },
          { value: "vibrer", label: t("Vibrer") },
          { value: "deux", label: t("Les deux") },
        ]}
        value={how}
        onChange={(v) => setHow(v as typeof how)}
        testID="warn-how"
      />
      <View style={{ marginTop: -6 }}>
        <Group>
          <Row icon="monitor" tint="#AF52DE" label="Aussi sur mon écran" value={obj} onChange={setObj} testID="warn-object" />
        </Group>
      </View>
      <PressableScale testID="warn-ok" onPress={save} scaleTo={0.97} style={[s.planSave, { backgroundColor: colors.brandPrimary }]}>
        <Text style={[s.planSaveText, { color: colors.onBrandPrimary }]}>{t("OK")}</Text>
      </PressableScale>
    </Sheet>
  );
}

// Heure du trajet : maintenant, partir à, arriver à — un jour (aujourd'hui, demain…) et une heure à la roue
function TimeSheet({ visible, value, onClose, onSave }: { visible: boolean; value: When; onClose: () => void; onSave: (w: When) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [mode, setMode] = useState<When["mode"]>(value.mode);
  const [day, setDay] = useState(0);
  const [h, setH] = useState(value.at.getHours());
  const [mi, setMi] = useState(Math.round(value.at.getMinutes() / 5) % 12);
  useEffect(() => {
    if (!visible) return;
    setMode(value.mode);
    const base = value.mode === "now" ? new Date(Date.now() + 15 * 60000) : value.at;
    setH(base.getHours());
    setMi(Math.round(base.getMinutes() / 5) % 12);
    setDay(Math.max(0, Math.min(6, Math.round((new Date(base.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000))));
  }, [visible]);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return i === 0 ? t("Aujourd’hui") : i === 1 ? t("Demain") : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  });
  const save = () => {
    if (mode === "now") return onSave({ mode, at: new Date() });
    const d = new Date();
    d.setDate(d.getDate() + day);
    d.setHours(h, mi * 5, 0, 0);
    onSave({ mode, at: d });
  };
  return (
    <Sheet visible={visible} title={t("Quand ?")} onClose={onClose} testID="journey-time-sheet">
      <Segmented
        testID="journey-when-mode"
        value={mode}
        onChange={(v: When["mode"]) => setMode(v)}
        options={[
          { value: "now", label: t("Maintenant") },
          { value: "depart", label: t("Partir à") },
          { value: "arrive", label: t("Arriver à") },
        ]}
      />
      {mode !== "now" ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>
            {days.map((d, i) => (
              <Pressable key={i} onPress={() => setDay(i)} style={[s.chip, { backgroundColor: day === i ? colors.brandPrimary : colors.surfaceTertiary }]}>
                <Text style={[s.chipText, { color: day === i ? colors.onBrandPrimary : colors.onSurface }]}>{d}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ backgroundColor: g.page, borderRadius: 18, paddingVertical: 6 }}>
            <WheelGroup>
              <Wheel testID="journey-hour" labels={Array.from({ length: 24 }, (_, i) => pad(i))} value={h} onChange={setH} />
              <Text style={s.colon}>:</Text>
              <Wheel testID="journey-minute" labels={Array.from({ length: 12 }, (_, i) => pad(i * 5))} value={mi} onChange={setMi} />
            </WheelGroup>
          </View>
        </>
      ) : (
        <Text style={s.sheetNote}>{t("Les trajets se mettent à jour chaque minute, avec le temps réel.")}</Text>
      )}
      <PressableScale testID="journey-time-ok" onPress={save} scaleTo={0.97} style={[s.okBtn, { backgroundColor: colors.brandPrimary }]}>
        <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("Valider")}</Text>
      </PressableScale>
    </Sheet>
  );
}

// Choisir le trajet (7.0), en plein écran : les deux champs, Départ et Arrivée, sont toujours là, l'un sous l'autre,
// comme dans une appli de cartes. On écrit dans celui qu'on veut ; une fois l'un choisi, on passe tout seul à l'autre
// s'il est vide, sinon le trajet se calcule. Sous les champs : ma position, mes lieux, les récents, puis les stations
// (avec leur ville et leurs lignes, pour ne pas confondre deux « Abbesses ») et les adresses exactes.
const TINT_MAP = "#34C759";
const RE_ROW = 58; // hauteur d'un champ Départ / Arrivée

function RouteEditor({ visible, from, to, field, initial, places, recents, near, onDone, onClose, onMap }: {
  visible: boolean; from: End | null; to: End | null; field: "from" | "to"; initial: string; places: End[]; recents: End[];
  near: { lat: number; lon: number } | null; onDone: (from: End | null, to: End | null) => void; onClose: () => void;
  onMap: (field: "from" | "to", from: End | null, to: End | null) => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [a, setA] = useState<End | null>(from);
  const [b, setB] = useState<End | null>(to);
  const [active, setActive] = useState<"from" | "to">(field);
  const [q, setQ] = useState("");
  const [deb, setDeb] = useState("");
  const [locating, setLocating] = useState(false);
  const refA = React.useRef<any>(null);
  const refB = React.useRef<any>(null);
  const halo = React.useRef(new Animated.Value(field === "from" ? 0 : 1)).current;
  useEffect(() => {
    if (!visible) return;
    setA(from);
    setB(to);
    setActive(field);
    setQ(initial);
    const h = setTimeout(() => (field === "from" ? refA : refB).current?.focus?.(), 250);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => {
    const h = setTimeout(() => setDeb(q.trim()), 220);
    return () => clearTimeout(h);
  }, [q]);
  const res = useQuery({ queryKey: ["search", deb, near?.lat], enabled: deb.length >= 2, queryFn: () => searchStations(deb, near?.lat, near?.lon), refetchInterval: searchRefetch, staleTime: 60000 });
  const addr = useQuery({ queryKey: ["search-addr", deb], enabled: deb.length >= 3, queryFn: () => searchAddress(deb), staleTime: 60000 });
  const focus = (f: "from" | "to") => {
    setActive(f);
    setQ("");
    setDeb("");
  };
  const pick = (e: End) => {
    haptic("select");
    const na = active === "from" ? e : a;
    const nb = active === "to" ? e : b;
    if (active === "from") setA(e);
    else setB(e);
    setQ("");
    setDeb("");
    const other = active === "from" ? nb : na;
    if (!other) {
      const f = active === "from" ? "to" : "from";
      setActive(f);
      setTimeout(() => (f === "from" ? refA : refB).current?.focus?.(), 60);
    } else onDone(na, nb);
  };
  const myPosition = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return;
      const pos = await somePosition(5 * 60000); // V14 (MAP-06) : 10 s au plus
      if (!pos) return;
      pick(coordEnd(t("Ma position"), pos.coords.latitude, pos.coords.longitude, { icon: "locate" }));
    } catch {
    } finally {
      setLocating(false);
    }
  };
  const stations: SearchStation[] = res.data?.stations ?? [];
  const other = active === "from" ? b : a;
  // 8.0 : une fonction de rendu (et non un composant recréé à chaque frappe, qui remontait le champ et faisait sauter le
  // halo et le clavier) ; le halo est une pastille arrondie qui glisse d'un champ à l'autre
  const renderField = (f: "from" | "to", end: End | null, r: any) => {
    const on = active === f;
    return (
      <Pressable onPress={() => (focus(f), setTimeout(() => r.current?.focus?.(), 30))} style={s.reField}>
        <Text style={s.reLabel}>{t(f === "from" ? "Départ" : "Arrivée")}</Text>
        <TextInput
          ref={r}
          testID={`route-${f}-input`}
          value={on ? q : end ? t(end.name) : ""}
          onChangeText={setQ}
          onFocus={() => active !== f && focus(f)}
          placeholder={on && end ? t(end.name) : t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?")}
          placeholderTextColor={on && end ? colors.onSurface + "99" : colors.muted}
          style={[s.reInput, { color: colors.onSurface }]}
          underlineColorAndroid="transparent"
          autoCorrect={false}
          returnKeyType="search"
        />
      </Pressable>
    );
  };
  useEffect(() => {
    Animated.spring(halo, { toValue: active === "from" ? 0 : 1, useNativeDriver: true, ...SPRING }).start();
  }, [active, halo]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.picker, { backgroundColor: g.page, paddingTop: insets.top + 8 }]} testID="end-picker">
        <View style={s.reHead}>
          <Pressable onPress={onClose} hitSlop={10} style={s.pickerBack} testID="route-close">
            <Lucide name="chevron-left" size={26} color={colors.brandPrimary} />
          </Pressable>
          <Text style={s.reTitle}>{t("Trajet")}</Text>
          <View style={{ width: 34 }} />
        </View>
        <View style={[s.reCard, { backgroundColor: g.card }]}>
          <View style={s.rail}>
            <View style={[s.dot, { borderColor: colors.brandPrimary, backgroundColor: g.card }]} />
            <View style={[s.railLine, { backgroundColor: colors.border }]} />
            <View style={[s.dot, { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]} />
          </View>
          <View style={{ flex: 1 }}>
            <Animated.View pointerEvents="none" style={[s.reHalo, { backgroundColor: colors.surfaceTertiary, transform: [{ translateY: halo.interpolate({ inputRange: [0, 1], outputRange: [0, RE_ROW] }) }] }]} />
            <View style={s.reRow}>{renderField("from", a, refA)}</View>
            <View style={s.reRow}>{renderField("to", b, refB)}</View>
          </View>
          <Pressable testID="route-swap" onPress={() => (setA(b), setB(a))} hitSlop={8} style={[s.round, { backgroundColor: colors.surfaceTertiary }]}>
            <Lucide name="arrow-up-down" size={18} color={colors.onSurface} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 40, paddingHorizontal: 16 }}>
          {!deb ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              <PickRow icon="locate" tint={colors.brandPrimary} title={t("Ma position")} sub={locating ? t("Recherche…") : t("Là où vous êtes")} onPress={myPosition} />
              <PickRow icon="map" tint={TINT_MAP} title={t("Sur la carte")} sub={t("Une station, ou n’importe quel point")} onPress={() => onMap(active, a, b)} />
              {places
                .filter((p) => p.id !== other?.id)
                .map((p) => (
                  <PickRow key={p.id} icon={lucideOf(p.icon)} tint={PLACE_TINT[p.icon ?? ""] ?? colors.brandPrimary} title={p.name} sub={p.sub} onPress={() => pick(p)} />
                ))}
              {recents
                .filter((p) => p.id !== other?.id)
                .map((p) => (
                  <PickRow key={p.id} icon="history" tint={colors.muted} title={p.name} sub={p.sub} onPress={() => pick(p)} />
                ))}
            </View>
          ) : null}
          {a && b && !deb ? (
            <PressableScale testID="route-go" onPress={() => onDone(a, b)} scaleTo={0.97} style={[s.okBtn, { backgroundColor: colors.brandPrimary, marginTop: 16 }]}>
              <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("Voir les trajets")}</Text>
            </PressableScale>
          ) : null}
          {deb && (res.isFetching || addr.isFetching) && !stations.length && !(addr.data ?? []).length ? <ActivityIndicator color={colors.muted} style={{ marginVertical: 18 }} /> : null}
          {stations.length ? <Text style={s.pickHead}>{t("Stations et arrêts")}</Text> : null}
          {stations.length ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              {stations.map((st) => (
                <Pressable key={st.id} onPress={() => pick({ id: st.id, name: st.name, sub: [st.city, st.network_label].filter(Boolean).join(" · ") })} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                  <View style={[s.pickIcon, { backgroundColor: colors.brandHalo }]}>
                    <Lucide name={(MODE_ICON_OF[st.modes?.[0] ?? "metro"] ?? "map-pin") as any} size={17} color={colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={s.pickText} numberOfLines={1}>{st.name}</Text>
                    <Text style={s.pickSub} numberOfLines={1}>{[st.city, st.distance_m != null ? (st.distance_m < 1000 ? `${st.distance_m} m` : `${Math.round(st.distance_m / 100) / 10} km`) : null].filter(Boolean).join(" · ")}</Text>
                    {st.lines?.length ? (
                      <View style={s.pickLines}>
                        {st.lines.slice(0, 5).map((l) => (
                          <LineBadge key={l.id} line={l} />
                        ))}
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          {(addr.data ?? []).length ? <Text style={s.pickHead}>{t("Adresses")}</Text> : null}
          {(addr.data ?? []).length ? (
            <View style={[s.pickCard, { backgroundColor: g.card }]}>
              {(addr.data ?? []).slice(0, 4).map((x) => (
                <PickRow key={x.id} icon={placeIcon(x)} tint={colors.muted} title={x.street || x.label} sub={x.city} onPress={() => pick(coordEnd(x.street || x.label, x.lat, x.lon, { sub: x.city }))} />
              ))}
            </View>
          ) : null}
          {deb.length >= 3 && res.isSuccess && addr.isSuccess && !stations.length && !(addr.data ?? []).length ? <Text style={s.lead}>{t("Rien trouvé. Essayez le nom de la station ou de la rue, puis la ville.")}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

function PickRow({ icon, tint, title, sub, onPress }: { icon: string; tint: string; title: string; sub?: string; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.pickRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[s.pickIcon, { backgroundColor: colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={17} color={tint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.pickText} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={s.pickSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}


const useStyles = makeStyles((c) => ({
  // V13 (point 32) : l'itinéraire sur la carte
  mapPage: { flex: 1, backgroundColor: c.surfaceSecondary },
  // V13 (11/12) : la page Trajet (maquette v13-trajet-beau)
  tNav: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 8, minHeight: 52 },
  tNavTitle: { position: "absolute", left: 72, right: 72, bottom: 19, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  tNavRight: { marginLeft: "auto", width: 40, height: 36, alignItems: "center", justifyContent: "center" },
  tNavDot: { position: "absolute", right: 7, top: 6, width: 7, height: 7, borderRadius: 4 },
  tCard: { flexDirection: "row", alignItems: "center", borderRadius: 22, paddingVertical: 8, paddingLeft: 12, paddingRight: 12, marginTop: 4 },
  qRail: { width: 18, alignItems: "center", marginRight: 6, gap: 3 },
  tRing: { width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  qDot: { width: 2, height: 2, borderRadius: 1 },
  tField: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1.5, borderColor: "transparent" },
  tLabel: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  tInputRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 26 },
  tValue: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  tInput: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, paddingVertical: 0, paddingHorizontal: 0, outlineStyle: "none" } as any,
  tClear: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tSep: { height: StyleSheet.hairlineWidth, marginHorizontal: 12, marginVertical: 2 },
  tSwap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", marginLeft: 8 },
  tPills: { flexDirection: "row", borderRadius: 100, padding: 3, marginTop: 12 },
  tPill: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 8, borderRadius: 100, paddingHorizontal: 4 },
  tPillOn: { shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  tPillText: { fontSize: 15 },
  qTime: { borderRadius: 22, padding: 12, marginTop: 12 },
  tDay: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 100 },
  tDayText: { fontFamily: fonts.semibold, fontSize: 14 },
  tHead: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3, marginTop: 22, marginBottom: 8, marginLeft: 16 },
  tHeadRow: { flexDirection: "row", alignItems: "center", marginTop: 22, marginBottom: 8, paddingHorizontal: 16 },
  tHeadText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  tHeadLink: { fontFamily: fonts.regular, fontSize: 14 },
  tTiles: { gap: 10, paddingHorizontal: 16 },
  tTile: { width: 104, height: 104, borderRadius: 22, padding: 12 },
  tTileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  tTileTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // (la pastille déborde un peu sur la marge de droite : « 45 min » tient à côté de l'icône dans 104 points)
  tTileChip: { borderRadius: 100, paddingHorizontal: 6, paddingVertical: 2.5, marginRight: -6, flexShrink: 0 },
  tTileChipText: { fontFamily: fonts.semibold, fontSize: 11 },
  tTileName: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 18, color: c.onSurface, marginTop: 8 },
  tList: { borderRadius: 22, overflow: "hidden" },
  qRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  tRowSep: { borderTopWidth: StyleSheet.hairlineWidth },
  tRound: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  tRowTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  tRowBold: { fontFamily: fonts.bold },
  tRowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 1 },
  tRowRight: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  hero: { borderRadius: 22, padding: 16, marginTop: 14 },
  heroTag: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  heroPre: { fontFamily: fonts.regular, fontSize: 15, color: c.onSurface, opacity: 0.8, marginTop: 8 },
  heroBig: { fontFamily: fonts.bold, fontSize: 44, letterSpacing: -1.5, lineHeight: 48, color: c.onSurface },
  heroBig2: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -1, lineHeight: 38, color: c.onSurface },
  heroSmall: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  heroArr: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.5, color: c.onSurface },
  heroChain: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12, flexWrap: "wrap" },
  heroMore: { flexDirection: "row", alignItems: "center", gap: 3, alignSelf: "flex-start", marginTop: 10, paddingVertical: 2 },
  heroMoreText: { fontFamily: fonts.semibold, fontSize: 15 },
  heroChainText: { flexShrink: 1, fontFamily: fonts.regular, fontSize: 14, color: c.onSurface, opacity: 0.85 },
  rActs: { flexDirection: "row", justifyContent: "space-between", marginTop: 14, paddingHorizontal: 4 },
  rAct: { width: 78, alignItems: "center" },
  rActCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  rActText: { fontFamily: fonts.regular, fontSize: 12, marginTop: 5 },
  glass: { position: "absolute", width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.94)", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  pageHead: { paddingHorizontal: 16, paddingBottom: 6 },
  backRow: { flexDirection: "row", alignItems: "center", marginLeft: -6, alignSelf: "flex-start", paddingVertical: 4 },
  backText: { fontFamily: fonts.regular, fontSize: 17 },
  pageTitle: { fontFamily: fonts.bold, fontSize: 32, color: c.onSurface, letterSpacing: -0.5, marginTop: 6 },
  thumb: { height: 176, borderRadius: 16, overflow: "hidden", marginBottom: 10 },
  thumbChip: { position: "absolute", right: 8, bottom: 8, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "rgba(255,255,255,0.94)", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 5 },
  thumbChipText: { fontFamily: fonts.semibold, fontSize: 12.5, color: "#0A84FF" },
  mapSheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 30, borderTopRightRadius: 30, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 22, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  grabZone: { alignItems: "center", paddingTop: 8, paddingBottom: 8 },
  grab: { width: 38, height: 5, borderRadius: 3 },
  sheetTitleRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 10, marginTop: 2 },
  sheetTitle: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, letterSpacing: -0.3 },
  sheetSubtitle: { fontFamily: fonts.regular, fontSize: 14, color: c.muted, marginTop: 2 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  placeChips: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  placeChip: { flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 20, paddingLeft: 6, paddingRight: 12, paddingVertical: 6 },
  placeChipIcon: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  placeChipText: { fontFamily: fonts.semibold, fontSize: 14.5, color: c.onSurface },
  placeChipTime: { fontFamily: fonts.regular, fontSize: 14.5, color: c.muted },
  pillRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: -4, marginBottom: 12 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 16, paddingHorizontal: 11, paddingVertical: 6 },
  pillText: { fontFamily: fonts.semibold, fontSize: 14 },
  wakeGroup: { borderRadius: 18, overflow: "hidden" },
  wakeRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14 },
  wakeIcon: { width: 29, height: 29, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  wakeLabel: { fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface },
  wakeSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  wakeValue: { fontFamily: fonts.regular, fontSize: 16.5, color: c.muted },
  wakeSep: { height: 0.5, marginLeft: 55 },
  moreRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 16, paddingHorizontal: 14, minHeight: 48, marginTop: 12 },
  moreText: { fontFamily: fonts.regular, fontSize: 16.5 },
  // trajet en cours
  active: { marginTop: 14, borderRadius: 22, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  activeDot: { width: 10, height: 10, borderRadius: 5 },
  activeTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  activeSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, flexShrink: 1 },
  activeStop: { height: 34, paddingHorizontal: 14, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  activeStopText: { fontFamily: fonts.semibold, fontSize: 15 },
  // Départ et Arrivée
  ends: { marginTop: 16, borderRadius: 22, paddingLeft: 16, paddingRight: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  endRow: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 8 },
  endDot: { width: 10, height: 10, borderRadius: 5 },
  endSquare: { width: 10, height: 10, borderRadius: 2 },
  endName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface, flexShrink: 1 },
  endSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  endSep: { height: 0.5, marginLeft: 24 },
  swap: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  // quand, options, favori
  whenRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  when: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  whenText: { fontFamily: fonts.semibold, fontSize: 15, flexShrink: 1 },
  iconBtn: { height: 36, minWidth: 36, paddingHorizontal: 9, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  iconBtnCount: { fontFamily: fonts.semibold, fontSize: 13 },
  lead: { marginTop: 18, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  foot: { marginTop: 10, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textAlign: "center" },
  head: { marginTop: 20, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  suggest: { marginTop: 12, borderRadius: 22, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  easy: { marginTop: 12, borderRadius: 22, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  easyText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.onSurface },
  suggestIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  suggestTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  suggestSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  recent: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, paddingHorizontal: 14, height: 48, marginBottom: 8 },
  recentText: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  // la carte d'un trajet (trois lignes)
  jcard: { marginTop: 12, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 14, gap: 9, borderWidth: 2 },
  jtop: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  jadv: { fontFamily: fonts.medium, fontSize: 15 },
  jsame: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9 },
  jsameText: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  marginChip: { height: 38, borderRadius: 19, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  marginText: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  jdep: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.6, color: c.onSurface, fontVariant: ["tabular-nums"] },
  jarr: { fontFamily: fonts.regular, fontSize: 16, color: c.muted, flexShrink: 1, fontVariant: ["tabular-nums"] },
  jleave: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  chain: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5 },
  warnDot: { position: "absolute", right: -3, top: -3, width: 9, height: 9, borderRadius: 5, borderWidth: 1.5 },
  walk: { flexDirection: "row", alignItems: "center", gap: 3 },
  walkText: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  verdict: { flexDirection: "row", alignItems: "center", gap: 6 },
  verdictText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  go: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  note11: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginTop: 10 },
  note11Text: { fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 21, color: c.onSurface },
  goText: { fontFamily: fonts.semibold, fontSize: 16 },
  dSub11: { fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  goNote: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted, textAlign: "center", marginTop: -4, paddingHorizontal: 6 },
  later: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 14 },
  laterText: { fontFamily: fonts.semibold, fontSize: 16 },
  toast: { textAlign: "center", fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, paddingVertical: 6, paddingHorizontal: 10 },
  // le détail (feuille)
  dDur: { fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  dShare: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  dBand: { paddingHorizontal: 20, paddingBottom: 16, gap: 18 },
  dBandTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  dPage: { paddingHorizontal: 20, paddingTop: 18, gap: 14 },
  dHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  dTitle: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.6, color: c.onSurface, fontVariant: ["tabular-nums"] },
  dCalm: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, paddingLeft: 19 },
  timeline: { paddingTop: 4 },
  tRow: { flexDirection: "row" },
  tTime: { width: 46, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: c.onSurface, fontVariant: ["tabular-nums"] },
  tRail: { width: 18, alignSelf: "stretch" },
  tUp: { position: "absolute", left: 7, top: 0, height: 11, width: 4 },
  tDown: { position: "absolute", left: 7, top: 11, bottom: 0, width: 4 },
  tFull: { position: "absolute", left: 7, top: 0, bottom: 0, width: 4 },
  tDot: { marginTop: 5, marginLeft: 3, width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  tSquare: { marginTop: 5, marginLeft: 3, width: 12, height: 12, borderRadius: 3 },
  tPin: { marginTop: 1, marginLeft: -1, width: 20, height: 20, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  dGroup: { borderRadius: 22, overflow: "hidden" },
  dRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  dTile: { width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  dRowTitle: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  dRowRight: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, flexShrink: 1, textAlign: "right" },
  dRowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 2 },
  dSep: { height: StyleSheet.hairlineWidth, marginLeft: 56 },
  dCard: { borderRadius: 22, paddingHorizontal: 12, paddingVertical: 14 },
  tBody: { flex: 1, paddingLeft: 10, paddingBottom: 10, gap: 2 },
  tRide: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  tTitle: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: c.onSurface },
  tDir: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted, flexShrink: 1 },
  crowd: { flexDirection: "row", alignItems: "center", gap: 6 },
  crowdText: { fontFamily: fonts.medium, fontSize: 14 },
  tSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  tWalk: { flexDirection: "row", alignItems: "center", gap: 6 },
  tStops: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
  stopItem: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, fontVariant: ["tabular-nums"] },
  disrupt: { flexDirection: "row", gap: 6, alignItems: "flex-start", borderRadius: 10, padding: 8 },
  disruptText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, lineHeight: 17 },
  co2: { flexDirection: "row", alignItems: "center", gap: 6 },
  co2Text: { flex: 1, fontFamily: fonts.medium, fontSize: 13 },
  planLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 4 },
  planLinkText: { fontFamily: fonts.semibold, fontSize: 16 },
  // réveil pour ce trajet
  planTimeline: { paddingVertical: 4, marginBottom: 6 },
  planStep: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  planIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  planLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  planValue: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface, fontVariant: ["tabular-nums"] },
  planValueBig: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.6 },
  planRail: { width: 2, height: 10, marginLeft: 14, borderRadius: 1 },
  planSave: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginTop: 12 },
  planSaveText: { fontFamily: fonts.semibold, fontSize: 16 },
  sheetHead: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3, paddingHorizontal: 4 },
  warnSub: { fontFamily: fonts.regular, fontSize: 15, color: c.muted, paddingHorizontal: 4, marginTop: -6 },
  warnHead: { paddingHorizontal: 16, paddingBottom: 7, marginTop: 24, fontFamily: fonts.medium, fontSize: 13.5, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  sheetNote: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted, paddingHorizontal: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 14 },
  chipText: { fontFamily: fonts.semibold, fontSize: 13 },
  colon: { fontFamily: fonts.bold, fontSize: 28, color: c.onSurface },
  okBtn: { height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginTop: 8 },
  okText: { fontFamily: fonts.semibold, fontSize: 16 },
  // choisir le trajet (plein écran)
  picker: { flex: 1 },
  rail: { alignItems: "center", width: 14, alignSelf: "stretch", paddingVertical: 14 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5 },
  railLine: { flex: 1, width: 2, marginVertical: 3 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  reHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, paddingBottom: 6 },
  reTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  reCard: { marginHorizontal: 16, marginBottom: 6, borderRadius: 22, padding: 10, paddingLeft: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  reRow: { height: RE_ROW, paddingHorizontal: 12, justifyContent: "center" },
  reHalo: { position: "absolute", left: 0, right: 0, top: 0, height: RE_ROW, borderRadius: 14 },
  reField: { paddingVertical: 4 },
  reLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  reInput: { fontFamily: fonts.semibold, fontSize: 16, paddingVertical: 0, paddingHorizontal: 0, minHeight: 26, backgroundColor: "transparent" },
  pickerBack: { width: 34, height: 44, alignItems: "center", justifyContent: "center" },
  pickHead: { marginTop: 18, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  pickCard: { borderRadius: 22, overflow: "hidden", marginTop: 6 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 12 },
  pickIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pickText: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  pickSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  pickLines: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
}));
