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
import { Hit, usePlaceSearch } from "@/src/placeSearch";
import { PlaceCard, SearchResults } from "@/src/components/SearchResults";
import { router, useLocalSearchParams } from "expo-router";
import * as Location from "expo-location";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNativeGesture, usePanGesture } from "react-native-gesture-handler";
import { ActivityIndicator, Animated, Keyboard, Linking, PanResponder, Platform, Pressable, ScrollView, Share, View, StyleSheet, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchTripPlan } from "@/src/api";
import { OtherCard, orderBySafety, otherTitle } from "@/src/components/JourneyParts";
import { VectorMap, VectorMapHandle } from "@/src/components/VectorMap";
import { useMapLook } from "@/src/map/LayersSheet";
import { getLang } from "@/src/i18n";
import { fetchJourney, Journey, JourneyProfile, MODE_LABEL, useDevice } from "@/src/api";
import { ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Rect } from "@/src/components/ZoomPage";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { calmOf, relaxed, verdict10 } from "@/src/calm";
import { haversine } from "@/src/geo";
import { lucideOf, PLACE_TINT } from "@/src/places";
import { fonts, useTheme, fs, ink } from "@/src/theme";
import { putHomeTrip, ridesOf, sendToObject, shareActiveTrip, startTrip, stopTrip, useActiveTrip } from "@/src/trip";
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
import { quiet, noteQuiet } from "@/src/quiet";
import { useStyles } from "@/src/journey/styles";
import { AVOIDS, FAVS, PROFILES, RECENT, cardOf, coordEnd, endOfHit, frameOf, friseKey, hhmm, lineFeatures, llOf, lookOf, mineOf, pad, placeEnd, sameDay, shapeOf, type CardPlace, type End, type When } from "@/src/journey/common";
import { InlineTime, PLAN_KEY, PREPS, TimeSheet, WakePlan, WarnSheet } from "@/src/journey/sheets";
import { HeroCard, ListDrag, PlaceTile, RoundActs, RouteThumb, TripLine } from "@/src/journey/cards";
import { JourneyBody } from "@/src/journey/detail";

export default function JourneyPage() {
  const params = useLocalSearchParams<{ from?: string; to?: string; pick?: string; here?: string; who?: string; at?: string; sans?: string; sansCode?: string }>();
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
  const [avoid, setAvoid] = useState<string[]>(() => (/^line:IDFM:C\d{5}$/.test(params.sans ?? "") ? [params.sans!] : [])); // V14 (ALERTE-02) : « Trajet sans la ligne A »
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
        } catch (err) { noteQuiet("itineraire:useEffect", err); }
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
        // V14 (parcours 4) : juste après le premier réglage il n'y a pas encore de « lieu », mais l'adresse, si
        else if (home) setFrom((f) => f ?? coordEnd(t("Domicile"), home.lat, home.lon, { icon: "house" }));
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
      } catch (err) { noteQuiet("itineraire:useEffect", err); }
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
    } catch (err) { noteQuiet("itineraire:myPosition", err); } finally {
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
    storage.getItem(PLAN_KEY, "{}").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (PREPS.includes(v.prep)) setPrepState(v.prep);
      } catch (err) { noteQuiet("itineraire:useEffect", err); }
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
        <Lucide name="chevron-left" size={22} color={ink.night} />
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
                  <Text style={s.sheetSubtitle} numberOfLines={1}>{`${mapJ.minutes} min${to ? ` · ${t(`vers ${t(to.name)}`)}` : ""}`}</Text>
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
                <Lucide name="map-pin" size={15} color={ink.red} />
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
                                <Lucide name="x" size={11} color={ink.white} />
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
                    <View style={[s.suggestIcon, { backgroundColor: ink.pink }]}>
                      <Lucide name="calendar-clock" size={18} color={ink.white} />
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
                  <PlaceTile icon="map" tint={ink.teal} name={t("Sur la carte")} onPress={onMap} testID="journey-tile-map" />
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
                    <Text style={{ color: colors.brandPrimary, fontSize: fs.body, fontWeight: "600" }}>{t("Réessayer")}</Text>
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
                    <Lucide name="coffee" size={18} color={ink.white} />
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
                    <Lucide name={walk.kind === "bike" ? "bike" : "footprints"} size={18} color={ink.white} />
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
        {from && to ? <ToggleRow icon="star" tint={ink.orange} label="Trajet favori" sub="En haut de la liste quand vous cherchez" value={fav} onChange={toggleFav} testID="journey-fav-toggle" /> : null}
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
          {[...(params.sans ? [{ v: params.sans, label: `Ligne ${(params.sansCode ?? "").slice(0, 6)}`, icon: "route" }] : []), ...AVOIDS].map((a) => {
            const on = avoid.includes(a.v);
            return (
              <Pressable key={a.v} testID={`journey-avoid-${a.v}`} onPress={() => setAvoid(on ? avoid.filter((x) => x !== a.v) : [...avoid, a.v])} style={[s.chip, { backgroundColor: on ? colors.error : colors.surfaceTertiary }]}>
                <Lucide name={(on ? "ban" : a.icon) as any} size={15} color={on ? ink.white : colors.onSurface} />
                <Text style={[s.chipText, { color: on ? ink.white : colors.onSurface }]}>{t(a.label)}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[s.sheetNote, { marginTop: 6 }]}>{t("Les options s’appliquent en Île-de-France ; ailleurs, le trajet le plus direct est proposé.")}</Text>
      </Sheet>
      <WarnSheet j={warn} dest={to?.name ?? ""} ends={from && to ? { from, to } : null} onClose={() => setWarn(null)} onObject={(j) => toObject(j)} onDone={(msg) => (setWarn(null), flash(msg))} />
      <Sheet visible={homeSheet} title={t("Prévenir la maison")} onClose={() => setHomeSheet(false)} testID="journey-home-sheet">
        <View style={{ marginHorizontal: -16 }}>
          <ToggleRow icon="house" tint={ink.orange} label="Prévenir la maison" sub="L’objet de l’entrée montre ton arrivée" value={homeOn} onChange={setHome} testID="journey-home-sheet-toggle" />
        </View>
        <Text style={s.sheetNote}>{t(toHome ? "Pas de lien à envoyer : la maison voit ton arrivée sur l’objet, et ça s’efface quand tu arrives." : "Pour les trajets vers ton premier lieu (Maison) : la maison voit ton arrivée sur l’objet, sans lien à envoyer.")}</Text>
      </Sheet>
    </View>
  );
}
