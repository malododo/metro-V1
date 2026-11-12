// Itinéraire (sur le téléphone) : d'un lieu, d'une station ou d'une adresse à une autre — maintenant, en partant à une
// heure, ou pour arriver avant une heure. Préférences (plus rapide, moins de marche, moins de correspondances,
// accessible, éviter un mode), et ce qu'aucune autre appli ne fait : envoyer le trajet sur l'écran au mur, être prévenu
// quand partir, être réveillé deux arrêts avant de descendre, aller à son prochain rendez-vous de l'agenda.
// Île-de-France (calculateur d'IDFM, temps réel), Suisse, trajets directs des réseaux en données ouvertes.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { pickOnMap } from "@/src/mapPick";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Linking, Modal, Platform, Pressable, ScrollView, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchJourney, Journey, JourneyLeg, JourneyProfile, placeIcon, searchAddress, searchStations, SearchStation, TransitMode, useDevice } from "@/src/api";
import { SubPage, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PressableScale, Segmented } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { locale, t } from "@/src/i18n";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { Calm, CALM_LABEL, calmLine, calmOf, relaxed, verdict, wakeFor } from "@/src/calm";
import { haversine } from "@/src/geo";
import { PLACE_TINT } from "@/src/places";
import { RAME_WHERE, RamePos, rameShort } from "@/src/components/RamePos";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda } from "@/src/usePhone";
import { storage } from "@/src/utils/storage";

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

export default function JourneyPage() {
  const params = useLocalSearchParams<{ from?: string; to?: string; pick?: string; here?: string }>();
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
  const [picking, setPicking] = useState<"from" | "to" | null>(params.pick === "to" ? "to" : null);
  const [pickQuery, setPickQuery] = useState("");
  const [when, setWhen] = useState<When>({ mode: "now", at: new Date() });
  const [profile, setProfile] = useState<JourneyProfile>("best");
  const [avoid, setAvoid] = useState<string[]>([]);
  const [sheet, setSheet] = useState<null | "time" | "options">(null);
  const [recent, setRecent] = useState<[End, End][]>([]);
  const [favs, setFavs] = useState<[End, End][]>([]);
  const [openJ, setOpenJ] = useState<number>(0);
  const [later, setLater] = useState<Date | null>(null); // « Plus tard » : après le dernier trajet affiché
  const [toast, setToast] = useState<string | null>(null);
  const [plan, setPlan] = useState<Journey | null>(null); // « Réveil pour ce trajet »
  const flash = (x: string) => {
    setToast(x);
    setTimeout(() => setToast(null), 3000);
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
        const pos = (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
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

  const at = later ?? (when.mode === "now" ? null : when.at);
  // une heure déjà passée : la machine à remonter le temps est en panne (clin d'œil)
  const past = when.mode !== "now" && !later && when.at.getTime() < Date.now() - 2 * 60000;
  const q = useQuery({
    queryKey: ["journey", from?.id, to?.id, at?.getTime() ?? 0, when.mode, profile, avoid.join(",")],
    enabled: !!from && !!to && from.id !== to.id && !past,
    queryFn: () => fetchJourney(from!.id, to!.id, from!.name, to!.name, { at, arrive: !later && when.mode === "arrive", profile, avoid }),
    refetchInterval: (qq) => (qq.state.data?.loading ? 6000 : when.mode === "now" && !later ? 60000 : false),
  });
  useEffect(() => {
    if (!q.isSuccess || !from || !to) return;
    const next = [[from, to] as [End, End], ...recent.filter(([a, b]) => !(a.id === from.id && b.id === to.id))].slice(0, 4);
    setRecent(next);
    storage.setItem(RECENT, JSON.stringify(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.isSuccess, from?.id, to?.id]);
  useEffect(() => setLater(null), [from?.id, to?.id, when.mode, when.at.getTime(), profile, avoid.join(",")]);
  const js = q.data?.journeys ?? [];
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
    Haptics.selectionAsync().catch(() => undefined);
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
      : `${t(when.mode === "depart" ? "Partir à" : "Arriver avant")} ${hhmm(when.at)}${sameDay(when.at, new Date()) ? "" : ` · ${when.at.toLocaleDateString(locale(), { weekday: "short", day: "numeric" })}`}`;
  const optCount = (profile !== "best" ? 1 : 0) + avoid.length;

  return (
    <SubPage title="Itinéraire" back="Accueil" testID="journey">
      <View style={[s.ends, { backgroundColor: g.card }]}>
        <View style={s.rail}>
          <View style={[s.dot, { borderColor: colors.brandPrimary, backgroundColor: g.card }]} />
          <View style={[s.railLine, { backgroundColor: colors.border }]} />
          <View style={[s.dot, { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }]} />
        </View>
        <View style={{ flex: 1 }}>
          <EndRow label={t("Départ")} end={from} onPress={() => (setPickQuery(""), setPicking("from"))} testID="journey-from" />
          <View style={s.endSep} />
          <EndRow label={t("Arrivée")} end={to} onPress={() => (setPickQuery(""), setPicking("to"))} testID="journey-to" />
        </View>
        <View style={{ gap: 8 }}>
          <Pressable testID="journey-swap" onPress={() => (setFrom(to), setTo(from))} hitSlop={8} style={[s.round, { backgroundColor: colors.surfaceTertiary }]}>
            <Lucide name="arrow-up-down" size={18} color={colors.onSurface} />
          </Pressable>
          {from && to ? (
            <Pressable testID="journey-fav" onPress={toggleFav} hitSlop={8} style={[s.round, { backgroundColor: fav ? colors.brandHalo : colors.surfaceTertiary }]}>
              <Lucide name="star" size={17} color={fav ? colors.brandPrimary : colors.onSurface} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* quand et comment : deux pastilles, comme une appli de cartes, mais plus simples */}
      <View style={s.pills}>
        <PressableScale testID="journey-when" onPress={() => setSheet("time")} scaleTo={0.96} style={[s.pill, { backgroundColor: when.mode === "now" ? g.card : colors.brandHalo }]}>
          <Lucide name="clock" size={15} color={when.mode === "now" ? colors.onSurface : colors.brandPrimary} />
          <Text style={[s.pillText, when.mode !== "now" && { color: colors.brandPrimary }]} numberOfLines={1}>{whenLabel}</Text>
          <Lucide name="chevron-down" size={14} color={colors.muted} />
        </PressableScale>
        <PressableScale testID="journey-options" onPress={() => setSheet("options")} scaleTo={0.96} style={[s.pill, { backgroundColor: optCount ? colors.brandHalo : g.card }]}>
          <Lucide name="sliders-horizontal" size={15} color={optCount ? colors.brandPrimary : colors.onSurface} />
          <Text style={[s.pillText, optCount ? { color: colors.brandPrimary } : null]}>{optCount ? `${t("Options")} · ${optCount}` : t("Options")}</Text>
        </PressableScale>
      </View>

      {nextEvent ? (
        <PressableScale
          testID="journey-event"
          onPress={() => {
            setWhen({ mode: "arrive", at: new Date(nextEvent.start - 5 * 60000) });
            setPickQuery(nextEvent.location ?? "");
            setPicking("to");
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

      {!from || !to ? (
        <>
          {favs.length ? <Text style={s.head}>{t("Favoris")}</Text> : null}
          {favs.map(([a, b]) => (
            <TripRow key={`f-${a.id}-${b.id}`} a={a} b={b} icon="star" onPress={() => (setFrom(a), setTo(b))} />
          ))}
          {recent.length ? <Text style={s.head}>{t("Récents")}</Text> : null}
          {recent.map(([a, b]) => (
            <TripRow key={`r-${a.id}-${b.id}`} a={a} b={b} icon="history" onPress={() => (setFrom(a), setTo(b))} />
          ))}
          {!favs.length && !recent.length ? <Text style={s.lead}>{t("Choisissez un départ et une arrivée : un de vos lieux, une station ou une adresse.")}</Text> : null}
        </>
      ) : null}

      {past ? <Text style={s.lead} testID="journey-past">{t("Pas encore de machine à remonter le temps : cette heure est passée. Choisissez une heure à venir.")}</Text> : null}
      {from && to && from.id === to.id ? <Text style={s.lead} testID="journey-same">{t("Vous y êtes déjà ! Le trajet le plus rapide : ne pas bouger.")}</Text> : null}
      {q.isLoading ? <ActivityIndicator color={colors.muted} style={{ marginTop: 30 }} /> : null}
      {q.isError ? <Text style={s.lead}>{t("Itinéraire indisponible entre ces deux points (réseaux différents, ou serveur injoignable).")}</Text> : null}
      {q.data?.loading ? <Text style={s.lead}>{t("Lecture des horaires de ce réseau, une petite minute…")}</Text> : null}
      {q.isSuccess && !js.length && !q.data?.loading ? <Text style={s.lead}>{t(q.data?.direct_only ? "Aucun trajet direct à cette heure (ici, seuls les trajets sans correspondance sont calculés)." : "Aucun trajet trouvé à cette heure.")}</Text> : null}

      {easy ? (
        <PressableScale testID="journey-easy" onPress={() => setOpenJ(easy.i)} scaleTo={0.98} style={[s.easy, { backgroundColor: colors.success + "1A" }]}>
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
            Linking.openURL(url).catch(() => Linking.openURL(web).catch(() => undefined));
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

      {js.map((j, i) => (
        <JourneyCard
          key={`${j.dep_ts}-${i}`}
          j={j}
          calm={calmOf(js, i)}
          verdict={verdict(js, i)}
          onPlan={() => setPlan(j)}
          open={openJ === i}
          onPress={() => setOpenJ(openJ === i ? -1 : i)}
          first={i === 0}
          arrive={when.mode === "arrive" && !later}
          onScreen={() => {
            const rides = j.legs.filter((l): l is Extract<JourneyLeg, { kind: "ride" }> => l.kind === "ride");
            const lines = rides.map((l) => l.line.code).join(" > ");
            const mins = Math.max(10, Math.round((j.dep_ts * 1000 - Date.now()) / 60000) + 5);
            // Où se placer, sur l'objet aussi : la voiture du premier métro qui en a une (9.0)
            const pos = rides.find((l) => l.position);
            const base = `${t("Départ")} ${j.dep} · ${lines} · ${t("arrivée")} ${j.arr}`;
            const long = pos?.position ? ` · ${pos.line.code} : ${rameShort(pos.position).replace(/^./, (c) => c.toLowerCase())}` : "";
            const short = pos?.position ? ` · ${pos.line.code} : ${t(RAME_WHERE[pos.position.where] ?? "").replace(/^./, (c) => c.toLowerCase())}` : "";
            // l'objet prend 80 caractères au plus : la version longue, sinon la courte, sinon rien
            const text = [base + long, base + short, base].find((x) => x.length <= 80) ?? base.slice(0, 80);
            m.sendMessage(text, Math.min(mins, 600));
            flash("Trajet affiché sur l’écran jusqu’au départ");
          }}
          onRemind={async () => {
            if (!(await askNotifications())) return flash("Autorisez les notifications de Quai d’heure");
            const atMs = j.dep_ts * 1000 - 2 * 60000;
            if (atMs < Date.now()) return flash("C’est maintenant : partez !");
            await replaceScheduled("trip-leave-", [{ id: "trip-leave-1", title: t("C’est l’heure de partir"), body: `${j.dep} → ${j.arr} · ${to?.name ?? ""}`, date: new Date(atMs), channel: "traffic" }]);
            flash(`${t("Rappel à")} ${hhmm(new Date(atMs))}`);
          }}
          onWake={async () => {
            const last = [...j.legs].reverse().find((l): l is Extract<JourneyLeg, { kind: "ride" }> => l.kind === "ride");
            if (!last) return;
            if (!(await askNotifications())) return flash("Autorisez les notifications de Quai d’heure");
            const stops = last.stop_list ?? [];
            const ref = stops.length >= 3 ? stops[stops.length - 3].ts * 1000 : (last.arr_ts ?? j.arr_ts ?? j.dep_ts) * 1000 - 3 * 60000;
            await replaceScheduled("trip-wake-", [{ id: "trip-wake-1", title: `${t("Bientôt")} ${last.to}`, body: t("Plus que deux arrêts : préparez-vous à descendre."), date: new Date(ref), channel: "traffic" }]);
            flash(`${t("Réveil de descente à")} ${hhmm(new Date(ref))}`);
          }}
          onShare={() => {
            const lines = j.legs.filter((l): l is Extract<JourneyLeg, { kind: "ride" }> => l.kind === "ride").map((l) => l.line.code).join(" → ");
            Share.share({ message: `${t("Je pars à")} ${j.dep} (${lines}), ${t("arrivée vers")} ${j.arr} · ${to?.name ?? ""}` }).catch(() => undefined);
          }}
        />
      ))}
      {js.length ? (
        <Pressable testID="journey-later" onPress={() => setLater(new Date(js[js.length - 1].dep_ts * 1000 + 60000))} style={s.later} hitSlop={6}>
          <Text style={[s.laterText, { color: colors.brandPrimary }]}>{t("Plus tard")}</Text>
          <Lucide name="chevron-down" size={16} color={colors.brandPrimary} />
        </Pressable>
      ) : null}
      {toast ? <Text style={[s.toast, { color: colors.brandPrimary }]}>{t(toast)}</Text> : null}
      {q.data?.demo ? <Text style={s.foot}>{t("Démonstration : ajoutez la clé PRIM pour les vrais trajets.")}</Text> : null}
      {js.length && when.mode === "now" && !later ? <Text style={s.foot}>{t("Mis à jour chaque minute. Temps réel quand le réseau le fournit.")}</Text> : null}

      <RouteEditor
        visible={!!picking}
        from={from}
        to={to}
        field={picking ?? "to"}
        initial={pickQuery}
        places={places.map(placeEnd)}
        recents={[...favs, ...recent].flatMap(([a, b]) => [a, b]).filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i && !e.icon).slice(0, 5)}
        near={home}
        onDone={(a, b) => {
          setFrom(a);
          setTo(b);
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
        onMap={async (f, a, b) => {
          // 8.0 : choisir sur la carte (une station ou n'importe quel point) ; l'éditeur se referme le temps du choix
          setPicking(null);
          const c = home ?? undefined;
          const r = await pickOnMap(router, { want: "any", lat: c?.lat, lon: c?.lon, title: t(f === "from" ? "D’où partez-vous ?" : "Où allez-vous ?") });
          // une station de la carte part de sa position (les calculateurs d'itinéraire les comprennent toutes)
          const e: End | null = r ? (r.kind === "station" ? coordEnd(r.name, r.lat, r.lon, { sub: t("Station choisie sur la carte") }) : coordEnd(r.label, r.lat, r.lon, { sub: r.city || t("Choisi sur la carte") })) : null;
          const na = f === "from" ? e ?? a : a, nb = f === "to" ? e ?? b : b;
          setFrom(na);
          setTo(nb);
          if (!na || !nb) setTimeout(() => setPicking(na ? "to" : "from"), 350);
        }}
      />
      <WakePlan j={plan} dest={to?.name ?? ""} onClose={() => setPlan(null)} onDone={(msg) => (setPlan(null), flash(msg))} />
      <TimeSheet visible={sheet === "time"} value={when} onClose={() => setSheet(null)} onSave={(w) => (setWhen(w), setSheet(null))} />
      <Sheet visible={sheet === "options"} title={t("Options")} onClose={() => setSheet(null)} testID="journey-options-sheet">
        <Text style={s.sheetHead}>{t("Trajet")}</Text>
        <View style={s.chips}>
          {PROFILES.map((p) => {
            const on = profile === p.v;
            return (
              <Pressable key={p.v} testID={`journey-profile-${p.v}`} onPress={() => setProfile(p.v)} style={[s.chip, { backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]}>
                <Lucide name={p.icon as any} size={15} color={on ? colors.onBrandPrimary : colors.onSurface} />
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
    </SubPage>
  );
}

const placeEnd = (p: { name: string; icon: string; address: { lat: number; lon: number; label?: string } }): End =>
  coordEnd(p.name, p.address.lat, p.address.lon, { icon: p.icon, sub: p.address.label });

function EndRow({ label, end, onPress, testID }: { label: string; end: End | null; onPress: () => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={s.endRow}>
      <Text style={s.endLabel}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {end?.icon ? <Lucide name={end.icon as any} size={15} color={PLACE_TINT[end.icon] ?? colors.brandPrimary} /> : null}
        <Text style={[s.endName, !end && { color: colors.muted }]} numberOfLines={1}>{end?.name ?? t("Choisir…")}</Text>
      </View>
      {end?.sub ? <Text style={s.endSub} numberOfLines={1}>{end.sub}</Text> : null}
    </Pressable>
  );
}

function TripRow({ a, b, icon, onPress }: { a: End; b: End; icon: string; onPress: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} style={[s.recent, { backgroundColor: g.card }]}>
      <Lucide name={icon as any} size={16} color={icon === "star" ? colors.brandPrimary : colors.muted} />
      <Text style={s.recentText} numberOfLines={1}>{a.name} → {b.name}</Text>
      <Lucide name="chevron-right" size={16} color={colors.border} />
    </PressableScale>
  );
}

// Le trajet conseillé, en grand, en tête de sa carte : « Partez à 8:42 », le compte à rebours, l'arrivée
function HeroHead({ j, arrive }: { j: Journey; arrive: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [, tick] = useState(0);
  useEffect(() => {
    const h = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(h);
  }, []);
  const left = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  const late = left <= 2;
  return (
    <View style={[s.hero, { backgroundColor: late ? colors.error : colors.brandPrimary }]} testID="journey-hero">
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.heroCap, { color: colors.onBrandPrimary }]}>{t(arrive ? "Pour arriver à l’heure, partez à" : "Partez à")}</Text>
        <Text style={[s.heroTime, { color: colors.onBrandPrimary }]}>{j.dep}</Text>
        <Text style={[s.heroSub, { color: colors.onBrandPrimary }]}>{`${t("Arrivée")} ${j.arr} · ${j.minutes} min`}</Text>
      </View>
      <View style={[s.heroLeft, { backgroundColor: "rgba(255,255,255,0.18)" }]}>
        <Text style={[s.heroLeftNum, { color: colors.onBrandPrimary }]}>{left <= 0 ? "0" : left > 99 ? "99+" : String(left)}</Text>
        <Text style={[s.heroLeftUnit, { color: colors.onBrandPrimary }]}>min</Text>
      </View>
    </View>
  );
}

function JourneyCard({ j, calm, verdict: say, onPlan, open, onPress, first, arrive, onScreen, onRemind, onWake, onShare }: {
  j: Journey; calm: Calm; verdict?: string | null; onPlan: () => void; open: boolean; onPress: () => void; first: boolean; arrive: boolean; onScreen: () => void; onRemind: () => void; onWake: () => void; onShare: () => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [stopsOpen, setStopsOpen] = useState<number | null>(null);
  const leave = Math.round((j.dep_ts * 1000 - Date.now()) / 60000);
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} style={[s.jcard, { backgroundColor: g.card }, first ? s.jcardFirst : open && { borderColor: colors.brandPrimary }]} testID="journey-card">
      {first ? (
        <HeroHead j={j} arrive={arrive} />
      ) : (
        <View style={s.jtop}>
          <Text style={s.jtime}>{j.dep} → {j.arr}</Text>
          <Text style={s.jdur}>{j.minutes} min</Text>
        </View>
      )}
      {/* 9.0 : le trajet en une phrase, comparé aux autres */}
      {say ? (
        <View style={s.verdict} testID="journey-verdict">
          <Lucide name="sparkle" size={13} color={colors.brandPrimary} />
          <Text style={[s.verdictText, { color: colors.brandPrimary }]} numberOfLines={2}>{say}</Text>
        </View>
      ) : null}
      <View style={s.jlegs}>
        {j.legs.map((l, k) => (
          <React.Fragment key={k}>
            {k ? <Lucide name="chevron-right" size={13} color={colors.border} /> : null}
            {l.kind === "ride" ? (
              <View>
                <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
                {l.disruption ? <View style={[s.warnDot, { backgroundColor: colors.warning }]} /> : null}
              </View>
            ) : (
              <View style={s.walk}>
                <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={12} color={colors.muted} />
                <Text style={s.walkText}>{l.minutes}</Text>
              </View>
            )}
          </React.Fragment>
        ))}
      </View>
      <Text style={s.meta}>
        {[
          j.label && !first ? t(j.label) : null,
          first ? null : leave <= 0 ? t("Départ maintenant") : leave < 120 ? `${t("Départ dans")} ${leave} min` : null,
          j.transfers ? `${j.transfers} ${t(j.transfers > 1 ? "correspondances" : "correspondance")}` : t("direct"),
          j.walk_minutes ? `${j.walk_minutes} min ${t("à pied")}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      {/* Serein, juste ou tendu : ce que coûte un départ raté, ou la correspondance qui se joue à la minute */}
      <View style={s.calmRow} testID="journey-calm">
        <View style={[s.calmPill, { backgroundColor: calmColor(colors, calm.level) + "1F" }]}>
          <View style={[s.calmDot, { backgroundColor: calmColor(colors, calm.level) }]} />
          <Text style={[s.calmLabel, { color: calmColor(colors, calm.level) }]}>{t(CALM_LABEL[calm.level])}</Text>
        </View>
        {calmLine(calm) ? <Text style={s.calmText} numberOfLines={1}>{calmLine(calm)}</Text> : null}
      </View>
      {first && j.dep_ts * 1000 - Date.now() > 50 * 60000 ? (
        <PressableScale testID="journey-plan" onPress={onPlan} scaleTo={0.97} style={[s.planBtn, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="alarm-clock" size={17} color={colors.brandPrimary} />
          <Text style={[s.planText, { color: colors.brandPrimary }]}>{t("Régler mon réveil pour ce trajet")}</Text>
        </PressableScale>
      ) : null}
      {open ? (
        <View style={s.steps}>
          {j.legs.map((l, k) =>
            l.kind === "ride" ? (
              <View key={k} style={s.step}>
                <View style={[s.stepBar, { backgroundColor: l.line.color === "#000000" ? colors.onSurface : l.line.color }]} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.stepTitle}>{l.dep} · {l.from}</Text>
                  <Pressable onPress={() => setStopsOpen(stopsOpen === k ? null : k)} disabled={!l.stop_list?.length} hitSlop={4}>
                    <Text style={s.stepSub}>
                      {`${t("Direction")} ${l.direction}`}
                      {l.stops ? ` · ${l.stops} ${t(l.stops > 1 ? "arrêts" : "arrêt")}${l.stop_list?.length ? (stopsOpen === k ? " ▴" : " ▾") : ""}` : ""}
                    </Text>
                  </Pressable>
                  {l.position ? <RamePos p={l.position} color={l.line.color} testID={`journey-rame-${k}`} /> : null}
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
                  <Text style={s.stepTitle}>{l.arr} · {l.to}</Text>
                </View>
              </View>
            ) : (
              <View key={k} style={[s.step, { alignItems: "center" }]}>
                <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={15} color={colors.muted} />
                <Text style={s.stepSub}>{l.kind === "walk" ? `${l.minutes} min ${t("à pied")}${l.to ? ` · ${l.to}` : ""}` : `${l.minutes} min ${t("d’attente")}`}</Text>
              </View>
            ),
          )}
          {j.co2_g != null ? (
            <View style={s.co2}>
              <Lucide name="leaf" size={14} color={colors.success} />
              <Text style={[s.co2Text, { color: colors.success }]}>{`${j.co2_g < 1000 ? `${j.co2_g} g` : `${(j.co2_g / 1000).toFixed(1).replace(".", ",")} kg`} ${t("de CO₂, environ dix fois moins qu’en voiture")}`}</Text>
            </View>
          ) : null}
          <View style={s.actions}>
            <Action icon="monitor" label="Sur l’écran" onPress={onScreen} testID="journey-on-screen" />
            <Action icon="bell" label="Me prévenir" onPress={onRemind} testID="journey-remind" />
            <Action icon="bell-ring" label="Descente" onPress={onWake} testID="journey-wake" />
            <Action icon="share" label="Partager" onPress={onShare} testID="journey-share" />
          </View>
        </View>
      ) : null}
    </PressableScale>
  );
}

const calmColor = (c: any, l: Calm["level"]) => (l === "calm" ? c.success : l === "tight" ? c.warning : c.error);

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
  const dayWord = sameDay(wake, new Date()) ? t("aujourd’hui") : sameDay(wake, new Date(Date.now() + 86400000)) ? t("demain") : wake.toLocaleDateString(locale(), { weekday: "long", day: "numeric" });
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
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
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
        <Pressable key={n} testID={`${testID}-${n}`} onPress={() => (Haptics.selectionAsync().catch(() => undefined), onPick(n))} style={[s.chip, { backgroundColor: value === n ? colors.brandPrimary : colors.surfaceTertiary }]}>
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

function Action({ icon, label, onPress, testID }: { icon: string; label: string; onPress: () => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <PressableScale testID={testID} onPress={onPress} scaleTo={0.92} style={s.action}>
      <View style={[s.actionIcon, { backgroundColor: colors.brandHalo }]}>
        <Lucide name={icon as any} size={18} color={colors.brandPrimary} />
      </View>
      <Text style={s.actionText} numberOfLines={1}>{t(label)}</Text>
    </PressableScale>
  );
}

// Heure du trajet : maintenant, partir à, arriver avant — un jour (aujourd'hui, demain…) et une heure à la roue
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
          { value: "arrive", label: t("Arriver avant") },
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
    const h = setTimeout(() => setDeb(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  const res = useQuery({ queryKey: ["search", deb, near?.lat], enabled: deb.length >= 2, queryFn: () => searchStations(deb, near?.lat, near?.lon), staleTime: 60000 });
  const addr = useQuery({ queryKey: ["search-addr", deb], enabled: deb.length >= 3, queryFn: () => searchAddress(deb), staleTime: 60000 });
  const focus = (f: "from" | "to") => {
    setActive(f);
    setQ("");
    setDeb("");
  };
  const pick = (e: End) => {
    Haptics.selectionAsync().catch(() => undefined);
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
      const pos = (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60000 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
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
    Animated.spring(halo, { toValue: active === "from" ? 0 : 1, useNativeDriver: true, speed: 22, bounciness: 3 }).start();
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
                  <PickRow key={p.id} icon={p.icon ?? "map-pin"} tint={PLACE_TINT[p.icon ?? ""] ?? colors.brandPrimary} title={p.name} sub={p.sub} onPress={() => pick(p)} />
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
  verdict: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  verdictText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13.5 },
  calmRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  calmPill: { flexDirection: "row", alignItems: "center", gap: 5, height: 22, paddingHorizontal: 8, borderRadius: 11 },
  calmDot: { width: 6, height: 6, borderRadius: 3 },
  calmLabel: { fontFamily: fonts.semibold, fontSize: 12.5 },
  calmText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  planBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 42, borderRadius: 21, marginTop: 12 },
  planText: { fontFamily: fonts.semibold, fontSize: 15 },
  planTimeline: { paddingVertical: 4, marginBottom: 6 },
  planStep: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  planIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  planLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 15.5, color: c.onSurface },
  planValue: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface, fontVariant: ["tabular-nums"] },
  planValueBig: { fontFamily: fonts.bold, fontSize: 30, letterSpacing: -0.6 },
  planRail: { width: 2, height: 10, marginLeft: 14, borderRadius: 1 },
  planSave: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 12 },
  planSaveText: { fontFamily: fonts.semibold, fontSize: 16.5 },
  lead: { marginTop: 18, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  foot: { marginTop: 10, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 12.5, color: c.muted, textAlign: "center" },
  head: { marginTop: 20, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  ends: { marginTop: 16, borderRadius: 18, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  rail: { alignItems: "center", width: 14, alignSelf: "stretch", paddingVertical: 14 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5 },
  railLine: { flex: 1, width: 2, marginVertical: 3 },
  endRow: { paddingVertical: 6, gap: 2 },
  endLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  endName: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, flexShrink: 1 },
  endSub: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
  endSep: { height: 0.5, backgroundColor: c.border, marginVertical: 4 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  pills: { flexDirection: "row", gap: 8, marginTop: 10 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 19, flexShrink: 1 },
  pillText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface, flexShrink: 1 },
  suggest: { marginTop: 12, borderRadius: 16, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  easy: { marginTop: 14, borderRadius: 16, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  easyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.onSurface },
  suggestIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  suggestTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  suggestSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  recent: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, paddingHorizontal: 14, height: 48, marginBottom: 8 },
  recentText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  hero: { margin: -16, marginBottom: 2, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 },
  jcardFirst: { marginTop: 16, overflow: "hidden", borderWidth: 0 },
  heroCap: { fontFamily: fonts.medium, fontSize: 14, opacity: 0.85 },
  heroTime: { fontFamily: fonts.bold, fontSize: 44, letterSpacing: -1, fontVariant: ["tabular-nums"] },
  heroSub: { fontFamily: fonts.medium, fontSize: 14, opacity: 0.9 },
  heroLeft: { width: 74, height: 74, borderRadius: 37, alignItems: "center", justifyContent: "center" },
  heroLeftNum: { fontFamily: fonts.bold, fontSize: 26, fontVariant: ["tabular-nums"] },
  heroLeftUnit: { fontFamily: fonts.medium, fontSize: 12, marginTop: -4 },
  jcard: { marginTop: 10, borderRadius: 18, padding: 16, gap: 10, borderWidth: 1.5, borderColor: "transparent" },
  jtop: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  jtime: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface, letterSpacing: -0.4 },
  jdur: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  jlegs: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  warnDot: { position: "absolute", right: -3, top: -3, width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: "#FFFFFF" },
  walk: { flexDirection: "row", alignItems: "center", gap: 2 },
  walkText: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  meta: { fontFamily: fonts.medium, fontSize: 13.5, color: c.muted },
  steps: { gap: 12, paddingTop: 10, borderTopWidth: 0.5, borderTopColor: c.border },
  step: { flexDirection: "row", gap: 10 },
  stepBar: { width: 4, borderRadius: 2 },
  stepTitle: { fontFamily: fonts.semibold, fontSize: 14.5, color: c.onSurface },
  stepSub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  stopItem: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, paddingLeft: 6, fontVariant: ["tabular-nums"] },
  disrupt: { flexDirection: "row", gap: 6, alignItems: "flex-start", borderRadius: 10, padding: 8 },
  disruptText: { flex: 1, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17 },
  co2: { flexDirection: "row", alignItems: "center", gap: 6 },
  co2Text: { flex: 1, fontFamily: fonts.medium, fontSize: 12.5 },
  actions: { flexDirection: "row", justifyContent: "space-between", paddingTop: 4 },
  action: { width: "24%", alignItems: "center", gap: 6 },
  actionIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  actionText: { fontFamily: fonts.medium, fontSize: 12, color: c.onSurface },
  later: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 14 },
  laterText: { fontFamily: fonts.semibold, fontSize: 15 },
  toast: { textAlign: "center", fontFamily: fonts.semibold, fontSize: 14, paddingVertical: 6 },
  sheetHead: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4, paddingHorizontal: 4 },
  sheetNote: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted, paddingHorizontal: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 18 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14 },
  colon: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface },
  okBtn: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 8 },
  okText: { fontFamily: fonts.semibold, fontSize: 17 },
  picker: { flex: 1 },
  pickerHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingBottom: 10 },
  reHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, paddingBottom: 6 },
  reTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  reCard: { marginHorizontal: 16, marginBottom: 6, borderRadius: 18, padding: 10, paddingLeft: 14, flexDirection: "row", alignItems: "center", gap: 10 },
  reRow: { height: RE_ROW, paddingHorizontal: 12, justifyContent: "center" },
  reHalo: { position: "absolute", left: 0, right: 0, top: 0, height: RE_ROW, borderRadius: 14 },
  reField: { paddingVertical: 4 },
  reLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  reInput: { fontFamily: fonts.semibold, fontSize: 17, paddingVertical: 0, paddingHorizontal: 0, minHeight: 26, backgroundColor: "transparent" },
  pickerBack: { width: 34, height: 44, alignItems: "center", justifyContent: "center" },
  field: { flex: 1, height: 46, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  input: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, paddingVertical: 0 },
  pickHead: { marginTop: 18, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  pickCard: { borderRadius: 16, overflow: "hidden", marginTop: 6 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 12 },
  pickIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pickText: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  pickSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  pickLines: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
}));
