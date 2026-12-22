// Accueil (V10, point 9, maquette « A · L'objet ») : la bannière d'une perturbation (petite, sous le titre), l'objet dans
// son cadre en noyer (on le fait glisser : Transport, Horloge, Maison ; un toucher ouvre son réglage), « Au mur · vu il y
// a … », le choix de l'écran, une liste façon Réglages d'iPhone (Affichage, Mes lieux, Programme, Écran) et 4 bulles
// (Message, Dessin, Réveil, Fond noir) qui montrent leur état.
// 10.5 « vert Guimard » : sur la page Écran, l'en-tête et l'aperçu (dans son cadre en noyer) sont dans un bandeau vert,
// la pilule Transport · Horloge · Maison est à cheval sur son bas, et les 4 raccourcis sont des tuiles blanches en 2 × 2. Chaque changement d'écran ou de fond noir s'annule pendant
// 5 s. Puis la page Téléphone (itinéraire, me prévenir, alertes, widgets). La roue crantée ouvre les réglages de l'appli.
import Lucide from "@react-native-vector-icons/lucide";
import { GUIMARD, lineBand } from "@/src/guimard";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "@/src/account";
import { Animated, BackHandler, Platform, Pressable, StatusBar as RNStatusBar, useWindowDimensions, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { ArcBand, arcOverlap } from "@/src/components/ArcBand";
import { planPaths, useHomeBg, useHomePlan } from "@/src/homeBg";
import { FitText } from "@/src/components/FitText";
import { Text } from "@/src/components/TText";
import { initialWindowMetrics, useSafeAreaInsets } from "react-native-safe-area-context";
import { WideHome } from "@/src/home/WideHome";
import { useWide } from "@/src/web";
import { ShakeTrain } from "@/src/components/ShakeTrain";
import { HomeTour, tourPending, tourRef } from "@/src/components/HomeTour";
import { OpenFromLayer } from "@/src/components/OpenFrom";
import { NEWS_VERSION, useNewsCard } from "@/src/news";
import { useActiveTrip } from "@/src/trip";
import { PhoneShortcuts, WeatherSheet } from "@/src/components/PhoneShortcuts";
import { PhoneHomeSheet } from "@/src/components/PhoneHomeSheet";
import { usePhoneHome } from "@/src/phoneHome";
import { useLabo } from "@/src/labo";
import { hm } from "@/src/agenda";
import { useQuery } from "@tanstack/react-query";
import { ALERT_COLORS, alertLabels, ALERT_LEVEL_LABEL, api, homeAddress, CLOCK_STYLES, DashboardView, removeDrawing, DEFAULT_CLOCK_OPTIONS, DisplayMode, faceOptions, markLastDevice, SCREEN_PRESETS, switchDevice, updateDevice, useFreshDevice, useMyDevices } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { Group, PopMenu, Row, TINT, useGrouped } from "@/src/components/IosList";
import { nextPhoneAlarm } from "@/modules/app-icon";
import { iosAlert } from "@/src/components/Dialog";
import { dayWink } from "@/src/easter";
import { followAvailable, followingPhone, setFollowingPhone } from "@/src/phoneAlarm";
import { Sheet } from "@/src/components/Sheet";
import { locale, t } from "@/src/i18n";
import { PressableScale, Segmented, Toggle } from "@/src/components/ui";
import { HomeHScroll, type Scroller } from "@/src/components/HomeSwipe";
import { lucideOf } from "@/src/places";
import { HomeTabs, PILL_TOP } from "@/src/components/HomeTabs";
import { makePullGate, PullScroll } from "@/src/components/PullScroll";
import { ScreenPager } from "@/src/components/ScreenPager";
import { screenLines } from "@/src/components/LineSheet";
import { loadNotifPrefs, replaceScheduled } from "@/src/notify";
import { storage } from "@/src/utils/storage";
import { useTheme, radii, fs, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useTransportStyle } from "@/src/transportStyle";
import { DEFAULT_SCREEN_TILES, MAX_SCREEN_TILES, SCREEN_TILES, ScreenTileKey, TILE_FAMILY, useStoredList, WIDE_KEY } from "@/src/shortcuts";
import { GridReserve, TileGrid } from "@/src/components/TileGrid";
import { TileFocusLayer } from "@/src/components/TileFocusLayer";
import { TilePicker } from "@/src/components/TilePicker";
import { canAdd as gridCanAdd, SCREEN_GRID } from "@/src/tileGrid";
import { closeTileFocus, setTileAdd, stopTileEdit, tapOnFocusedTile, tilePressBlocked, useTileEdit } from "@/src/tileEdit";
import { objectConfirm } from "@/src/phoneAlarm";
import { sortByNext, daysUntil, tileWhen } from "@/src/birthdays";
import { usePlace } from "@/src/usePlace";
import { haptic, textScale } from "@/src/a11y";
import { DUR, EASE, move, spring, SPRING } from "@/src/motion";
import { quiet, noteQuiet } from "@/src/quiet";
import { markHomeReady, scrollFps, watchMemory } from "@/src/perf";
import { useStyles } from "@/src/home/styles";
import { Appear, MiniPicture, OfflineLine, ShortcutTile, StatusFade, SyncLine, lastMetroTime, mixHex } from "@/src/home/parts";
import { AlertBanner, Around, PhoneAlert, PhoneLines, phoneLineRows } from "@/src/home/PhoneParts";

const NO_LONG_PRESS = () => undefined;

type UiState = "ok" | "no_metro" | "offline" | "nowifi" | "network";

// Rien à toucher : l'appli réessaie toute seule (toutes les 5 s) et tout revient dès que le serveur répond.
const RECOVERY: Record<Exclude<UiState, "ok">, { icon: string; title: string; desc: string; status: string }> = {
  no_metro: { icon: "train-front", title: "Aucun départ trouvé", desc: "Aucun départ dans cette direction pour le moment.", status: "Pas de départ pour l’instant" },
  offline: { icon: "monitor-off", title: "Écran hors ligne", desc: "Il ne s’est pas connecté depuis un moment : est-il allumé ?", status: "Aperçu en pause · Écran hors ligne" },
  nowifi: { icon: "wifi-off", title: "Pas de Wi‑Fi sur l’écran", desc: "Il réessaie tout seul. Vérifiez la box si ça dure.", status: "Aperçu en pause · Pas de Wi‑Fi" },
  // V10, point 7 : sans réseau, plus de carte « Reconnexion… » : une seule ligne « Hors ligne » (OfflineLine), et
  // l'aperçu garde les dernières données, minutes recomptées dans le téléphone (src/recount.ts)
  network: { icon: "wifi-off", title: "Hors ligne", desc: "", status: "Hors ligne" },
};

export default function Dashboard() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  useEffect(() => watchMemory(), []); // V14 (STAB-02)
  // V12 (point 18) : les pages ouvertes à l'avance — Réglages et Horaires préparés quand l'accueil est au repos (la Carte
  // l'est déjà, CarteHost), pour s'ouvrir sans attente
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        (router as any).prefetch?.("/settings");
        (router as any).prefetch?.("/horaires");
      } catch (err) { noteQuiet("dashboard:useEffect", err); }
    }, 4000);
    return () => clearTimeout(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const safe = useSafeAreaInsets();
  // V11 suite n°2, bug 1 : l'accueil est dessiné avant que la hauteur de la barre d'état soit connue (marge 0) ; on prend
  // la plus grande des trois mesures, pour que le titre ne passe jamais sous l'heure du téléphone
  const topIn = Math.max(safe.top, initialWindowMetrics?.insets.top ?? 0, Platform.OS === "android" ? RNStatusBar.currentHeight ?? 0 : 0);
  const insets = { ...safe, top: topIn };
  const [laboFlags] = useLabo(); // V11 suite n°2, point 5 : le compteur d'images par seconde, aussi sur l'accueil
  const m = useMetro();
  const { device, profile, v, dash } = m;
  // V14 (PERF-01) : le premier contenu de l'accueil (l'écran et sa vue sont là), mesuré une fois par lancement
  useEffect(() => {
    if (device && v) markHomeReady();
  }, [device, v]);
  const fps = useRef(scrollFps()).current;
  useEffect(() => () => fps.stop(), [fps]);
  const [refreshing, setRefreshing] = useState(false);
  const titleRef = useRef<any>(null); // vue native (measureInWindow)
  const [titleMenu, setTitleMenu] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [seenAlerts, setSeenAlerts] = useState<Record<string, number> | null>(null);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  const [newsCard, dismissNews] = useNewsCard(); // V11 : le résumé de la version, une seule fois
  const activeTrip = useActiveTrip();
  const { data: screens = [] } = useMyDevices();
  // V11 suite (point 11) : le compte retient l'écran ouvert ; dans le menu du titre, « le dernier ouvert »
  const { data: account } = useAccount();
  useEffect(() => {
    if (account && device?.device_id) markLastDevice(device.device_id);
  }, [account?.email, device?.device_id]); // eslint-disable-line react-hooks/exhaustive-deps
  // La roue crantée tourne quand on l'ouvre, et revient en place au retour
  const spin = useRef(new Animated.Value(0)).current;
  // la page à l'écran : la rame qu'on secoue (ShakeTrain) n'écoute l'accéléromètre que pendant ce temps
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      spring(spin, { toValue: 0, useNativeDriver: true, ...SPRING }).start();
      return () => setFocused(false);
    }, [spin]),
  );
  const openSettings = () => {
    move(spin, { toValue: 1, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start();
    setTimeout(() => router.push("/settings"), 120);
  };
  const cur = screens.findIndex((x) => x.id === device?.device_id);
  const screenName = screens[cur]?.name ?? "Mon écran";

  // Perturbations : le bandeau reste en haut tant qu'il y en a une ; « × » le cache 8 heures (pas pour toujours)
  useEffect(() => {
    storage.getItem("seen_alerts_v2", "{}").then((x) => {
      try {
        setSeenAlerts(JSON.parse(String(x)));
      } catch {
        setSeenAlerts({});
      }
    });
  }, []);
  const dismissAlert = (id: string) => {
    const now = Date.now();
    const next = Object.fromEntries(Object.entries({ ...(seenAlerts ?? {}), [id]: now }).filter(([, t0]) => now - t0 < 7 * 86400000));
    setSeenAlerts(next);
    storage.setItem("seen_alerts_v2", JSON.stringify(next));
  };
  const wide = useWide(); // V14 (SITE-02) : un ordinateur
  const fresh = useFreshDevice().data;
  const { info: asked } = useLocalSearchParams<{ info?: string }>();
  const [alertsOpen, setAlertsOpen] = useState(asked === "trafic"); // l'ancienne page « Info trafic » du site mène ici
  const [homeSheet, setHomeSheet] = useState(false); // « Personnaliser cette page »
  const [phoneHome] = usePhoneHome();
  // page de l'accueil (Écran / Téléphone), retrouvée à la prochaine ouverture
  const [homePage, setHomePage] = useState(0);
  useEffect(() => {
    storage.getItem("home_page", "0").then((x) => setHomePage(String(x) === "1" ? 1 : 0));
  }, []);
  // V10, point 16 : la présentation en trois bulles, sur la page Écran, juste après le premier réglage (ou relancée
  // depuis Réglages › Revoir la présentation)
  const [tour, setTour] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let h: any;
      tourPending().then((yes) => {
        if (!yes) return;
        setHomePage(0); // V11 suite (point 14) : la présentation commence sur Mon écran, puis passe à Mes transports
        h = setTimeout(() => setTour(true), 900);
      });
      return () => clearTimeout(h);
    }, []),
  );
  // l'accueil suit la présentation : la bonne page, et défilée jusqu'aux raccourcis de l'écran
  const pageScroll = useRef<(Scroller | null)[]>([]);
  // V12.5.6 : un doigt posé sur l'aperçu (Transport, Horloge, Maison) ne lance pas « tirer pour mettre à jour »
  const pullGate = useRef(makePullGate()).current;
  // V12 (point 11) : où en est le défilement de Mon écran, et la rangée de ses raccourcis (pour la montrer au-dessus de
  // la feuille « Remplacer », où l'aperçu se pose à sa place)
  const screenY = useRef(0);
  // V13 (bug de l'accueil, capture du 7/12) : la page défilée passait sous l'heure du téléphone (le titre « Mon écran »
  // et la roue sur l'heure et la batterie). Une fois la page défilée, la barre d'état prend la couleur du bandeau.
  const [underBar, setUnderBar] = useState<[boolean, boolean]>([false, false]);
  const underRef = useRef<[boolean, boolean]>([false, false]);
  // V13 (09/12, Malo) : la bande sous l'heure (en haut) n'apparaît qu'une fois le bandeau entièrement passé dessous.
  // Avant, elle se posait dès 2 points de défilement, d'une couleur unie : elle coupait le grand rond clair du bandeau,
  // et sur Mes transports elle était plus foncée que le haut du dégradé — une ligne nette en haut des deux accueils.
  const bandH = useRef<[number, number]>([0, 0]);
  // V14 (point 2) : la taille du bandeau de Mes transports, pour dessiner son bas en arc
  const [bandBox, setBandBox] = useState({ w: 0, h: 0 });
  const winW = useWindowDimensions().width;
  const noteTop = (i: number, y: number) => {
    // V13 (09/12, Malo : « le haut de l'écran avec l'heure et les notifications, ça rend moche ») : dès que la page
    // défile, un fondu de la couleur du bandeau passe sous l'heure, comme sur iOS et HyperOS — ce qui défile dessous
    // s'efface en douceur au lieu de passer sous les icônes. (Un vrai flou demande un module de plus dans l'APK.)
    const u = y > 2;
    if (underRef.current[i] === u) return;
    underRef.current = (i === 0 ? [u, underRef.current[1]] : [underRef.current[0], u]) as [boolean, boolean];
    setUnderBar(underRef.current);
  };
  const tilesBox = useRef<any>(null);
  const showTilesAbove = () =>
    setTimeout(
      () =>
        tilesBox.current?.measureInWindow?.((_x: number, y: number) => {
          const want = insets.top + 72;
          if (Math.abs(y - want) > 8) pageScroll.current[0]?.scrollTo({ y: Math.max(0, screenY.current + y - want), animated: true });
        }),
      60,
    );
  const onTourStep = useCallback((page: 0 | 1, id: string) => {
    setHomePage(page);
    const sv = pageScroll.current[page];
    if (id === "tiles") sv?.scrollToEnd({ animated: true });
    else sv?.scrollTo({ y: 0, animated: true });
  }, []);
  const wink = useMemo(() => dayWink(), []);
  const [phoneOffer, setPhoneOffer] = useState<{ at: number; label: string } | null>(null);
  useEffect(() => {
    if (!followAvailable()) return;
    storage.getItem("phone_alarm_offer", "").then(async (done) => {
      if (String(done) === "done" || (await followingPhone())) return;
      const at = nextPhoneAlarm();
      if (at) setPhoneOffer({ at, label: new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) });
    });
  }, []);
  const [info, setInfo] = useState<{ title: string; full?: string; tint: string; icon: string } | null>(null);
  const allAlerts = [...(v?.alerts ?? [])].sort((a, b) => (b.level ?? 1) - (a.level ?? 1));
  const newAlert = allAlerts.find((a) => !(seenAlerts?.[a.id] && Date.now() - seenAlerts[a.id] < 8 * 3600000));

  // Écran Maison (quand il est activé) : son contenu vient d'une lecture à part, plus espacée
  const homeOn = true; // V11 (D23) : Maison disponible d’origine, sans interrupteur
  const homeQ = useQuery({
    queryKey: ["dashboard", device?.device_id, device?.active_profile ?? "home", "home"],
    enabled: !!device,
    queryFn: () => api<DashboardView>(`/dashboard/${device!.device_id}?profile=${device!.active_profile ?? "home"}&screen=home`),
    refetchInterval: homeOn ? 120000 : false, // V10 : Maison pas activé, l'aperçu est lu une fois (plus toutes les 2 min)
  });
  // Aperçu en pages (Transport, Horloge, Maison) qui suivent le doigt ; chaque page montre son écran tel quel
  const views = useMemo(
    () => ({
      transport: v ? { ...v, display_mode: "transport" as DisplayMode } : v,
      clock: v ? { ...v, display_mode: "clock" as DisplayMode } : v,
      home: homeQ.data ? { ...homeQ.data, display_mode: "home" as DisplayMode } : v ? { ...v, widgets: [], display_mode: "home" as DisplayMode } : v,
    }),
    [v, homeQ.data],
  );

  let state: UiState = "ok";
  // V10 : hors ligne aussi quand la lecture est « en pause » faute de réseau (sur le web, la bibliothèque des requêtes
  // n'essaie même pas : il n'y avait donc jamais d'erreur, et jamais « Hors ligne »)
  if (dash.isError || dash.fetchStatus === "paused") state = "network";
  else if (v?.device.paired && v.device.online === false) state = "offline";
  else if (v?.device.paired && v.device.wifi_ok === false) state = "nowifi";
  else if (v?.state === "no_metro") state = "no_metro";
  // V10 : « aucun départ » ne concerne que l'écran Transport (l'objet en Horloge ou en Maison n'en dit rien), et la nuit
  // c'est la fin du service, pas une panne
  const night = new Date().getHours() < 5;
  const cut = [...(v?.alerts ?? [])].find((a) => (a.level ?? 1) >= 3 && !a.upcoming);
  const rec =
    state === "ok" || (state === "no_metro" && m.mode !== "transport")
      ? null
      : state === "no_metro" && night
        ? { ...RECOVERY.no_metro, icon: "moon", title: "Fin du service", desc: "Plus de départ cette nuit dans cette direction : reprise au premier passage du matin." }
        : state === "no_metro" && cut
          ? { ...RECOVERY.no_metro, icon: "octagon-x", title: "Trafic interrompu", desc: cut.title } // V14 (22/12) : la vraie raison, pas « aucun départ »
          : RECOVERY[state];
  // hors ligne : l'aperçu montre les dernières données (minutes recomptées) ; « Hors ligne » seulement s'il ne reste rien
  const offline = state === "network";
  const previewStatus = offline ? (!v || v.next_minutes == null ? t("Hors ligne") : undefined) : rec?.status;

  const refresh = async () => {
    setRefreshing(true);
    await m.refresh();
    setRefreshing(false);
  };

  // « Me prévenir » : la prochaine ligne du lieu où vous êtes (Domicile le matin, Travail le soir…)
  const myPlaces = device?.places ?? [];
  const place = usePlace(myPlaces[0]?.address ?? profile?.address ?? profile?.station, myPlaces[1]?.address);
  const hour = new Date().getHours();
  const herePlace = place === "home" ? myPlaces[0]?.id ?? "home" : place === "work" ? myPlaces[1]?.id : place === "unknown" && hour >= 5 && hour < 10 ? myPlaces[0]?.id ?? "home" : null;
  const here = (v?.transit ?? [])
    .filter((e) => e.state === "ok" && e.leave != null && e.minutes != null && !e.far && (e.place_id ?? "home") === herePlace)
    .sort((a, b) => (a.leave ?? 99) - (b.leave ?? 99))[0];
  const leaveIn = here?.leave ?? null;
  const remind = async () => {
    if (!here || leaveIn == null) return;
    // V11 (D15) : « Me prévenir de partir » coupé dans Notifications : on y mène plutôt que d'ignorer le toucher
    if ((await loadNotifPrefs()).leave === false) return router.push("/reglages/notifications?from=home" as any);
    const at = new Date(Date.now() + Math.max(0, leaveIn - 0.25) * 60000);
    await replaceScheduled("leave-", [
      { id: "leave-now", title: t("C’est l’heure de partir"), body: `${here.line?.code ? `${here.line.code} · ` : ""}${here.station ?? ""}${here.time ? ` · ${t("départ à")} ${here.time}` : ""}`, date: at, channel: "traffic" },
    ]);
    setRemindAt(hm(at.getTime()));
  };

  // Dernier métro : le soir, loin de la maison (horaires habituels du métro parisien, à quelques minutes près)
  const late = new Date();
  const lastMetro = lastMetroTime(late);
  const minsToLast = Math.round((lastMetro.getTime() - late.getTime()) / 60000);
  const showLastMetro = state === "ok" && place === "away" && minsToLast > 0 && minsToLast <= 120;
  const [lastRemind, setLastRemind] = useState<string | null>(null);
  const remindLast = async () => {
    const at = new Date(lastMetro.getTime() - 30 * 60000);
    if (at.getTime() <= Date.now()) return setLastRemind("Dans moins de 30 min");
    await replaceScheduled("lastmetro-", [{ id: "lastmetro-tonight", title: t("Dernier métro dans 30 min"), body: t(`Vers ${hm(lastMetro.getTime())} : pensez à rentrer.`), date: at, channel: "traffic" }]);
    setLastRemind(hm(at.getTime()));
  };

  // Rappel automatique (Réglages › Notifications › Dernier métro) : programmé dès que l'appli voit que vous êtes sorti
  useEffect(() => {
    if (!showLastMetro || lastRemind) return;
    loadNotifPrefs().then((p) => {
      if (p.last_metro) remindLast().catch(quiet("dashboard:362"));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLastMetro]);

  // Le bouton « Réveil » : le premier réveil, allumé ou éteint d'un toucher
  const firstAlarm = m.alarms[0];
  const alarmOn = !!firstAlarm?.enabled;
  const toggleAlarm = () => {
    if (!firstAlarm) return router.push("/reglages/reveils?from=home");
    m.saveAlarms(m.alarms.map((a, i) => (i === 0 ? { ...a, enabled: !a.enabled } : a)));
  };
  // trajets favoris de l'itinéraire (étoile), en raccourcis sur la page Téléphone
  const [favTrips, setFavTrips] = useState<any[]>([]);
  useFocusEffect(
    useCallback(() => {
      storage.getItem("journey_favs_v1", "[]").then((x) => {
        try {
          setFavTrips(JSON.parse(String(x)).slice(0, 6));
        } catch (err) { noteQuiet("dashboard:useFocusEffect", err); }
      });
    }, []),
  );
  const drawingOn = v?.picture?.kind === "drawing";
  // V10, point 9 : une bulle en bas, 5 s ; « Annuler » quand le geste se défait (écran choisi, fond noir)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastTimer = useRef<any>(null);
  const flash = (text: string, undo?: () => void) => {
    // V12.5.9 (Malo : plus de pilules qui apparaissent en bas de l'accueil quand on change un raccourci ou l'écran) :
    // seules les erreurs (« Impossible… ») restent montrées ; le reste se voit déjà sur la page
    if (!/impossible/i.test(text)) return;
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? 5000 : 2600);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  // Fond noir : celui choisi, ou celui de la nuit (du coucher au lever du soleil) — le bouton montre ce que l'écran affiche
  // 10.0 : en mode Horloge, le fond noir est celui du cadran affiché (chaque cadran a le sien)
  const darkSet = m.mode === "clock" ? faceOptions(device?.clock_options, m.clockStyle).dark : !!device?.transport_dark;
  const nightDark = !!v?.sun?.night && device?.auto_dark === "sun";
  const dark = darkSet || nightDark;
  const setDark = (on: boolean) => {
    if (m.mode === "clock") {
      const all = { ...DEFAULT_CLOCK_OPTIONS, ...(device?.clock_options ?? {}) };
      const o = { ...all, faces: { ...(all.faces ?? {}), [m.clockStyle]: { ...(all.faces?.[m.clockStyle] ?? {}), dark: on } } };
      m.patchDevice({ clock_options: o }, { clock_options: o });
    } else m.patchDevice({ transport_dark: on }, { transport_dark: on });
  };
  const toggleDark = () => {
    if (darkSet) return setDark(false), flash("Fond noir retiré", () => setDark(true));
    if (nightDark)
      return iosAlert("Fond noir de la nuit", "L’écran passe en fond noir du coucher au lever du soleil. Le garder blanc la nuit ?", [
        { text: "Annuler", style: "cancel" },
        { text: "Garder blanc", onPress: () => m.patchDevice({ auto_dark: "off" }, { auto_dark: "off" }) },
      ]);
    setDark(true);
    flash("Fond noir activé", () => setDark(false));
  };

  const tStyle = useTransportStyle();
  // V11 (D18) : les tuiles de Mon écran, leur ordre et leur taille (gardés sur ce téléphone)
  const [tilesRaw, saveTilesRaw] = useStoredList("screen_tiles_v1", DEFAULT_SCREEN_TILES);
  const screenTiles = (tilesRaw as ScreenTileKey[]).filter((k) => SCREEN_TILES.some((x) => x.key === k)).slice(0, MAX_SCREEN_TILES);
  const saveTiles = (l: ScreenTileKey[]) => saveTilesRaw(l); // V11 suite n°2 : la grille anime elle-même
  const [wideTiles, saveWideTiles] = useStoredList(WIDE_KEY.screen, []);
  const [tilePicker, setTilePicker] = useState<{ replace?: ScreenTileKey } | null>(null);
  // V12 (point 11) : le raccourci touché dans « Remplacer », posé à la place de celui qu'on change pendant qu'on choisit
  const [tilePreview, setTilePreview] = useState<ScreenTileKey | null>(null);
  const screenSize = (k: ScreenTileKey) => (wideTiles.includes(k) ? 1 : 0);
  const screenRoom = (size: number) => gridCanAdd(screenTiles, screenSize, size, SCREEN_GRID, "__new" as ScreenTileKey);
  // V11 suite, point 7 : le mode modification (une page à la fois) ; « + » en haut ouvre la liste des raccourcis
  const tileEdit = useTileEdit();
  const openTileAdd = useCallback(() => setTilePicker({}), []);
  const tilesLeft = SCREEN_TILES.filter((x) => !screenTiles.includes(x.key)).length;
  // le bouton retour d'Android et le départ de l'accueil quittent la modification
  useEffect(() => {
    if (!tileEdit.owner) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (stopTileEdit(), true));
    return () => sub.remove();
  }, [tileEdit.owner]);
  useEffect(() => () => stopTileEdit(), []);
  useEffect(() => {
    if (tileEdit.owner === "screen") setTileAdd(openTileAdd, screenRoom(0) && tilesLeft > 0);
  }, [tileEdit.owner, screenTiles.join("|"), wideTiles.join("|"), tilesLeft, openTileAdd]); // eslint-disable-line react-hooks/exhaustive-deps
  const pausedLeft = (v as any)?.pause_minutes_left ?? null;
  // V11 suite, points 6, 8 et 9 : les raccourcis de l'écran ; agrandi (toute la largeur), chacun montre plus
  const [timerSheet, setTimerSheet] = useState(false);
  const [wxSheet, setWxSheet] = useState(false);
  // le texte se lit sur l'encre (pas d'émoji : les polices de l'objet ne l'ont pas)
  const TIMER_PREFIX = `${t("Minuteur")} · `;
  const timerOn = !!v?.message?.text && v.message.text.startsWith(TIMER_PREFIX);
  const startTimer = (min: number) => {
    setTimerSheet(false);
    const end = Date.now() + min * 60000;
    m.sendMessage(`${TIMER_PREFIX}${t("fin à")} ${hm(end)}`, min);
    replaceScheduled("timer-", [{ id: "timer-end", title: t("Minuteur terminé"), body: t(`${min} min`), date: new Date(end), channel: "traffic" }]).catch(quiet("dashboard:457"));
    flash(`${t("Minuteur")} : ${min} min`);
  };
  const stopTimer = () => {
    m.clearMessage();
    replaceScheduled("timer-", []).catch(quiet("dashboard:462"));
    flash("Minuteur arrêté");
  };
  const nextBday = sortByNext(device?.birthdays ?? [])[0];
  const bdayIn = nextBday ? daysUntil(nextBday) : null;
  const wxNow = v?.weather;
  const alarmConfirm = firstAlarm ? objectConfirm(device) : null;
  // une tuile agrandie : le dessin du raccourci à gauche (ou un petit écran), deux lignes, une action à droite
  const bigTile = (o: { testID: string; icon: string; color: string; on: boolean; title: string; sub: string; mini?: React.ReactNode; right?: React.ReactNode; onPress: () => void; onLongPress?: () => void; bigText?: boolean }) => (
    <PressableScale testID={o.testID} onPress={o.onPress} onLongPress={o.onLongPress} style={[s.sc, s.scBig, { backgroundColor: g.card }]} scaleTo={0.98} accessibilityLabel={`${t(o.title)}, ${o.sub}`}>
      {o.mini ?? (
        <View style={[s.scCircle, { backgroundColor: o.on ? o.color : scheme === "dark" ? GUIMARD.offDark : GUIMARD.off }]}>
          <Lucide name={o.icon as any} size={21} color={o.on ? ink.white : o.color} />
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={o.bigText ? s.scTime : s.scLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{o.title}</Text>
        <FitText text={o.sub} style={[s.scState, { color: colors.muted }]} />
      </View>
      {o.right}
    </PressableScale>
  );
  const pill = (label: string, onPress: () => void, testID: string) => (
    <Pressable testID={testID} onPress={onPress} hitSlop={6} style={[s.scPill, { backgroundColor: scheme === "dark" ? ink.nightField : ink.paleGray }]}>
      <Text style={[s.scPillText, { color: colors.brandPrimary }]} numberOfLines={1}>{t(label)}</Text>
    </Pressable>
  );
  // le petit écran en noyer d'une tuile agrandie (Message, Fond noir)
  const miniScreen = (txt: string, inverted = false) => (
    <View style={[s.miniWalnut]}>
      <View style={[s.miniInk, inverted && { backgroundColor: ink.black }]}>
        <Text style={[s.miniText, inverted && { color: ink.white }]} numberOfLines={2}>{txt}</Text>
      </View>
    </View>
  );
  // V12 (point 11) : l'état de chaque raccourci en deux mots, pour la feuille « Remplacer »
  const tileSubs: Record<string, string> = {
    message: !!v?.message?.text && !v?.message?.daily && !timerOn ? "Retirer" : "Écrire",
    drawing: drawingOn ? "Effacer" : "Dessiner",
    alarm: firstAlarm ? `${firstAlarm.time.replace(/^0(\d)/, "$1")} · ${t(alarmOn ? "demain" : "éteint")}` : "Ajouter",
    dark: dark ? "Allumé" : "Éteint",
    pause: pausedLeft != null ? `Encore ${pausedLeft} min` : "Une heure",
    photo: "Une image",
    refresh: "Maintenant",
    timer: timerOn ? "En cours" : "Choisir",
    birthday: nextBday ? nextBday.name : "Ajouter",
    weather: wxNow ? `${Math.round(wxNow.temperature)}°` : "Bientôt",
  };
  const quickTile = (k: ScreenTileKey, still = false, bigAs?: boolean): React.ReactNode => {
    const meta = SCREEN_TILES.find((x) => x.key === k)!;
    const big = bigAs ?? wideTiles.includes(k);
    // V11 suite n°2 : l'appui long est suivi par la grille (TileGrid) ; un toucher qui finit un appui long n'ouvre rien
    // V14 (20/12) : un appui long « qui ne fait rien » : le doigt qui se lève après un appui long n'ouvre jamais la tuile
    const lp = NO_LONG_PRESS;
    const pick = (f: () => void) => (still ? () => undefined : () => (tilePressBlocked() ? void tapOnFocusedTile() : f()));
    if (k === "message") {
      const msgOn = !!v?.message?.text && !v?.message?.daily && !timerOn;
      const go = pick(msgOn ? () => (m.clearMessage(), flash("Message retiré de l’écran")) : () => router.push("/reglages/envoyer?tab=message&from=home"));
      if (big)
        return bigTile({ testID: "quick-message", icon: "message-square", color: meta.tint, on: msgOn, title: t("Message"), sub: msgOn ? t("À l’écran") : t("Rien à l’écran"), mini: miniScreen(msgOn ? v!.message!.text : "…"), right: pill(msgOn ? "Retirer" : "Écrire", go, "quick-message-go"), onPress: pick(() => router.push("/reglages/envoyer?tab=message&from=home")), onLongPress: lp });
      return <ShortcutTile testID="quick-message" icon={v?.message?.text && msgOn ? "message-square-x" : "message-square"} label="Message" state={msgOn ? "Retirer" : "Écrire"} color={meta.tint} on={msgOn} onPress={go} onLongPress={lp} />;
    }
    if (k === "drawing") {
      const go = pick(drawingOn ? () => (removeDrawing().then(() => m.refresh()).catch(quiet("dashboard:525")), flash("Dessin effacé de l’écran")) : () => router.push("/reglages/envoyer?tab=dessin&from=home"));
      if (big)
        return bigTile({ testID: "quick-drawing", icon: drawingOn ? "eraser" : "pencil", color: meta.tint, on: drawingOn, title: t("Dessin"), sub: drawingOn ? t("À l’écran") : t("Rien à l’écran"), mini: drawingOn ? <MiniPicture kind="drawing" v={v?.picture?.v} /> : undefined, right: pill(drawingOn ? "Effacer" : "Dessiner", go, "quick-drawing-go"), onPress: pick(() => router.push("/reglages/envoyer?tab=dessin&from=home")), onLongPress: lp });
      return <ShortcutTile testID="quick-drawing" icon={drawingOn ? "eraser" : "pencil"} label="Dessin" state={drawingOn ? "Effacer" : "Dessiner"} color={meta.tint} on={drawingOn} onPress={go} onLongPress={lp} />;
    }
    if (k === "alarm") {
      const time = firstAlarm?.time.replace(/^0(\d)/, "$1");
      if (big && firstAlarm)
        // en grand : l'heure, l'interrupteur, et ce que l'objet a reçu
        return bigTile({
          testID: "quick-alarm", icon: "alarm-clock", color: meta.tint, on: alarmOn, bigText: true, title: time ?? "",
          sub: alarmOn ? `${t("Demain")}${alarmConfirm ? (alarmConfirm.ok ? ` · ${t("reçu par l’objet")} ✓` : ` · ${t("envoi…")}`) : ""}` : t("Éteint"),
          right: <Toggle label="Réveil" testID="quick-alarm-toggle" value={alarmOn} onChange={() => (still ? undefined : toggleAlarm())} />,
          onPress: pick(() => router.push("/reglages/reveils?from=home")), onLongPress: lp,
        });
      // V11 suite, point 9 : l'heure et « demain » sur une seule ligne, jamais une lettre par ligne
      return <ShortcutTile testID="quick-alarm" icon="alarm-clock" label="Réveil" state={firstAlarm ? `${time} · ${t(alarmOn ? "demain" : "éteint")}` : "Ajouter"} color={meta.tint} on={alarmOn} onPress={pick(toggleAlarm)} onLongPress={lp} />;
    }
    if (k === "dark") {
      if (big)
        return bigTile({ testID: "quick-dark", icon: "moon", color: meta.tint, on: dark, title: t("Fond noir"), sub: t(dark ? "Allumé" : "Éteint"), mini: miniScreen(profile?.station?.name ?? "OptiGo", true), right: <Toggle label="Fond noir" testID="quick-dark-toggle" value={dark} onChange={() => (still ? undefined : toggleDark())} />, onPress: pick(toggleDark), onLongPress: lp });
      return <ShortcutTile testID="quick-dark" icon="moon" label="Fond noir" state={dark ? "Allumé" : "Éteint"} color={meta.tint} on={dark} onPress={pick(toggleDark)} onLongPress={lp} />;
    }
    if (k === "pause") {
      const go = pick(() => m.pause(pausedLeft != null ? 0 : 60));
      if (big)
        return bigTile({ testID: "quick-pause", icon: "pause", color: meta.tint, on: pausedLeft != null, title: t("Pause"), sub: pausedLeft != null ? t(`Encore ${pausedLeft} min`) : t("L’écran en veille une heure"), right: pill(pausedLeft != null ? "Reprendre" : "1 h", go, "quick-pause-go"), onPress: go, onLongPress: lp });
      return <ShortcutTile testID="quick-pause" icon="pause" label="Pause" state={pausedLeft != null ? t(`Encore ${pausedLeft} min`) : "Une heure"} short={pausedLeft != null ? [`${pausedLeft} min`] : undefined} color={meta.tint} on={pausedLeft != null} onPress={go} onLongPress={lp} />;
    }
    if (k === "refresh") {
      const go = pick(() => (m.patchDevice({}, { clean_now: true }), haptic("success"), flash("L’écran se redessine à son prochain passage")));
      if (big) return bigTile({ testID: "quick-refresh", icon: "refresh-cw", color: meta.tint, on: false, title: t("Rafraîchir"), sub: t("Redessiner l’écran, sans traces"), right: pill("Rafraîchir", go, "quick-refresh-go"), onPress: go, onLongPress: lp });
      return <ShortcutTile testID="quick-refresh" icon="refresh-cw" label="Rafraîchir" state="Encre nette" color={meta.tint} on={false} onPress={go} onLongPress={lp} />;
    }
    if (k === "timer") {
      const go = pick(timerOn ? stopTimer : () => setTimerSheet(true));
      const state = timerOn ? t("En cours") : t("Choisir");
      if (big) return bigTile({ testID: "quick-timer", icon: "timer", color: meta.tint, on: timerOn, title: timerOn ? v!.message!.text.slice(TIMER_PREFIX.length) : t("Minuteur"), sub: timerOn ? t("Sur l’écran") : t("Un compte à rebours sur l’écran"), right: pill(timerOn ? "Arrêter" : "Lancer", go, "quick-timer-go"), onPress: go, onLongPress: lp });
      return <ShortcutTile testID="quick-timer" icon="timer" label="Minuteur" state={state} color={meta.tint} on={timerOn} onPress={go} onLongPress={lp} />;
    }
    if (k === "birthday") {
      const go = pick(() => router.push("/reglages/anniversaires?from=home"));
      if (big && nextBday) return bigTile({ testID: "quick-birthday", icon: "cake", color: meta.tint, on: bdayIn === 0, bigText: true, title: nextBday.name, sub: t(tileWhen(bdayIn ?? 0)), onPress: go, onLongPress: lp });
      // V14 (UX-09, maquette 17) : en titre, le prénom du prochain anniversaire ; dessous, quand
      return <ShortcutTile testID="quick-birthday" icon="cake" label={nextBday ? nextBday.name : "Anniversaire"} state={nextBday ? tileWhen(bdayIn ?? 0) : "Ajouter"} short={nextBday && bdayIn != null && bdayIn > 1 && bdayIn < 31 ? [`${bdayIn} jours`] : undefined} color={meta.tint} on={bdayIn === 0} onPress={go} onLongPress={lp} />;
    }
    if (k === "weather") {
      const go = pick(() => setWxSheet(true));
      const sub = wxNow ? `${Math.round(wxNow.temperature)}°` : t("Bientôt");
      if (big && wxNow) return bigTile({ testID: "quick-weather", icon: "cloud-sun", color: meta.tint, on: false, bigText: true, title: `${Math.round(wxNow.temperature)}°`, sub: t(wxNow.precip ?? "Pas de pluie dans les 12 heures"), onPress: go, onLongPress: lp });
      return <ShortcutTile testID="quick-weather" icon="cloud-sun" label="Météo" state={sub} color={meta.tint} on={false} onPress={go} onLongPress={lp} />;
    }
    const goPhoto = pick(() => router.push("/reglages/envoyer?tab=photo&from=home"));
    // V11 suite, point 7 (proposé) : la photo à l'écran en vignette, et « Changer »
    const photoOn = v?.picture?.kind === "photo";
    if (big) return bigTile({ testID: "quick-photo", icon: "image", color: meta.tint, on: photoOn, title: t("Photo"), sub: photoOn ? t("À l’écran") : t("Envoyer une photo à l’écran"), mini: photoOn ? <MiniPicture kind="photo" v={v?.picture?.v} /> : undefined, right: pill(photoOn ? "Changer" : "Envoyer", goPhoto, "quick-photo-go"), onPress: goPhoto, onLongPress: lp });
    return <ShortcutTile testID="quick-photo" icon="image" label="Photo" state="Envoyer" color={meta.tint} on={false} onPress={goPhoto} onLongPress={lp} />;
  };
  const preset = m.custom ? SCREEN_PRESETS.find((x) => {
    const want = x.widgets().map((w) => `${w.type}${w.x}${w.y}${w.w}${w.h}`).sort().join("|");
    return want === (profile?.widgets ?? []).map((w) => `${w.type}${w.x}${w.y}${w.w}${w.h}`).sort().join("|");
  }) : undefined;
  // Programme des écrans : ce qui est prévu, en une ligne
  const sch = device?.screen_schedule;
  const NAME: Record<string, string> = { transport: "Transport", clock: "Horloge", home: "Maison" };
  const schSub = sch?.enabled
    ? [{ screen: sch.screen ?? "transport", start: sch.start, end: sch.end }, ...(sch.slots ?? [])]
        .map((x) => `${t(NAME[x.screen ?? "transport"])} ${x.start}–${x.end}`)
        .join(" · ")
    : t("Changer d’écran tout seul, à vos heures");
  const away = v?.away ?? null;
  const battery = v?.device.paired ? v.battery : undefined;
  // V13 (point 12) : la nuit, l'objet garde l'horloge, mais tout se règle : l'aperçu montre l'écran du matin, et ce
  // bandeau le dit. « Voir maintenant » : l'objet montre son écran un quart d'heure, puis la nuit reprend.
  const nightNow = !!v?.device.paired && !!v?.quiet_now && v.toggles?.screen !== false && v.pause_minutes_left == null;
  const nightSkip = v?.night_skip_left ?? null;
  const [nightBusy, setNightBusy] = useState(false);
  const skipNight = (min: number) => {
    if (nightBusy) return;
    setNightBusy(true);
    haptic("select");
    updateDevice({ night_skip_minutes: min })
      .then(() => (m.refresh(), flash(min ? "L’écran le montre un quart d’heure" : "La nuit reprend")))
      .catch(() => flash("Impossible pour le moment"))
      .finally(() => setNightBusy(false));
  };
  const nightBand = nightNow
    ? { title: t("La nuit, l’écran garde l’horloge"), sub: t("Vos changements s’afficheront au matin."), label: t("Voir maintenant"), icon: "eye", go: () => skipNight(15) }
    : nightSkip
      ? { title: t("L’écran est montré un moment"), sub: t("La nuit reprend dans un quart d’heure."), label: t("Remettre la nuit"), icon: "moon", go: () => skipNight(0) }
      : null;

  // Une seule carte du moment, la plus utile
  type Card = { key: string; tint: string; icon: string; title: string; sub: string; full?: string; action?: { label: string; icon: string; done?: string | null; onPress?: () => void }; onPress?: () => void; onClose?: () => void };
  const cards: Card[] = [];
  if (away) cards.push({ key: "away", tint: TINT.teal, icon: "plane", title: "Bon voyage", sub: `${away.text}. L’écran se rallume tout seul.`, onPress: () => router.push("/departs") });
  if (showLastMetro)
    cards.push({
      key: "last",
      tint: ink.night,
      icon: "moon-star",
      title: `Dernier métro vers ${hm(lastMetro.getTime())}`,
      sub: `Dans ${minsToLast < 60 ? `${minsToLast} min` : `${Math.floor(minsToLast / 60)} h ${String(minsToLast % 60).padStart(2, "0")}`} · horaires habituels, à quelques minutes près`,
      action: { label: "30 min avant", icon: "bell", done: lastRemind, onPress: remindLast },
    });
  if (battery?.low && battery.level != null)
    cards.push({ key: "battery", tint: TINT.orange, icon: "battery-low", title: `Batterie à ${battery.level} %`, sub: "Rechargez l’objet bientôt. Il espace déjà ses mises à jour pour tenir.", onPress: () => router.push("/reglages/batterie?from=home") });
  // Premier lancement : le téléphone a déjà un réveil → le proposer à l'objet (sans tout ressaisir)
  if (phoneOffer && !cards.length)
    cards.push({
      key: "phone-alarm",
      tint: TINT.orange,
      icon: "alarm-clock",
      title: `${t("Votre téléphone sonne à")} ${phoneOffer.label}`,
      sub: t("L’objet peut sonner en même temps, et suivre vos changements."),
      action: {
        label: t("Oui"),
        icon: "check",
        onPress: () => {
          // relié comme l'agenda : l'objet suit désormais chaque changement de l'appli Horloge
          setFollowingPhone(true);
          storage.setItem("phone_alarm_offer", "done");
          setPhoneOffer(null);
        },
      },
      onClose: () => (storage.setItem("phone_alarm_offer", "done"), setPhoneOffer(null)),
    });
  const card = cards.find((c) => c.key !== "away" && c.key !== "battery");
  const screenCard = cards.find((c) => c.key === "away" || c.key === "battery");

  // ---------------------------------------------------------------- page « Écran » : ce que montre l'objet au mur
  // V10, point 9 : la liste façon Réglages d'iPhone. « Affichage » règle ce que montre l'écran choisi.
  const AFFICHAGE: Record<DisplayMode, { icon: string; tint: string; route: string; value: string }> = {
    transport: {
      icon: "train-front",
      tint: TINT.blue,
      route: "/reglages/transport?from=home",
      value: m.custom
        ? preset?.label ?? "Sur mesure"
        : [...new Set(screenLines(device).filter((l) => l.visible).map((l) => l.station.name))].slice(0, 2).join(", ") || profile?.station?.name || "",
    },
    clock: { icon: "clock", tint: TINT.orange, route: "/reglages/horloge?from=home", value: CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? "" },
    home: { icon: "house", tint: TINT.green, route: "/screen-editor?screen=home", value: homeOn ? `${homeQ.data?.widgets?.filter((w) => !w.hidden).length ?? 0} ${t("cases")}` : "À activer" },
  };
  const aff = AFFICHAGE[m.mode] ?? AFFICHAGE.transport;
  // V11 (C03) : les valeurs de la liste — le style de l'écran choisi, les heures du programme, l'état de l'objet
  const affValue = m.mode === "transport" ? t(m.custom ? preset?.label ?? "Sur mesure" : tStyle.info.label) : AFFICHAGE[m.mode]?.value;
  const schValue = sch?.enabled ? `${sch.start} – ${sch.end}` : t("Non");
  const objValue = !v?.device.paired ? t("À relier") : v.device.online === false ? t("Hors ligne") : t("Connecté");
  // la perturbation que montre l'objet ; sinon la plus grave en cours sur les lignes suivies (pas les travaux à venir)
  const onWall = state === "ok" ? v?.alert_banner ?? allAlerts.find((a) => !a.upcoming && a.kind !== "travaux") ?? null : null;
  const banner = onWall && !(seenAlerts?.[onWall.id] && Date.now() - seenAlerts[onWall.id] < 8 * 3600000) ? onWall : null;
  // l'en-tête (titre de l'écran, Démo, roue) : en haut de la page Écran, ou dans le bandeau de la page Téléphone
  // V11 (D02 · C01) : « Mes transports » a son propre titre (sans menu d'écran) ; les deux en-têtes sont identiques
  // (même marge, même taille, même roue) : seul le texte change quand on glisse d'une page à l'autre
  // V11 suite, point 8 : la ligne en tête de la liste (Mes lieux) donne sa couleur au bandeau de Mon écran
  const headLine = screenLines(device).find((l) => l.visible)?.line;
  const bandPalette = useMemo(() => lineBand(headLine?.color), [headLine?.color]);
  // V14 (QA-04, captures du 21/12 en 360 points et en texte Très grand : « Mon éc… ») : le titre rapetisse pour tenir
  // en entier (jusqu'à 22 points) ; « Démo » ne garde que son icône quand la place manque
  const tight = winW < 380 || textScale() > 1.15;
  const titleFit = (name: string, base: number, demo: boolean) => {
    const avail = winW - 32 - (demo ? (tight ? 44 : 96) : 0) - 52 - 30;
    const est = Math.max(1, name.length) * 0.56 * base * textScale();
    return est > avail ? Math.max(22, Math.floor((base * avail) / est)) : base;
  };
  const header = (onBand: string | null, tour = false, big = false, fixedTitle?: string) => (
      <View style={s.header}>
        {fixedTitle ? (
          <Text testID="phone-title" style={[s.title, onBand ? { color: onBand, fontSize: big ? fs.hero : fs.hero, letterSpacing: -0.8 } : null]} numberOfLines={1}>
            {t(fixedTitle)}
          </Text>
        ) : (
        <Pressable
          testID="screen-title"
          ref={titleRef}
          collapsable={false}
          onPress={() => titleRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setTitleMenu({ x, y, w: 264, h }))}
          style={s.titleBtn}
          hitSlop={6}
        >
          <Text style={[s.title, onBand ? { color: onBand, fontSize: big ? fs.hero : fs.hero, letterSpacing: -0.8 } : null, { fontSize: titleFit(screenName ?? "", onBand ? (big ? 34 : 32) : 34, !!v?.demo) }]} numberOfLines={1}>
            {screenName}
          </Text>
          <Lucide name="chevron-down" size={onBand ? 20 : 22} color={onBand ? "rgba(255,255,255,0.85)" : colors.muted} />
        </Pressable>
        )}
        {tileEdit.owner === (fixedTitle ? "phone" : "screen") ? (
          // V12.5.9 : « OK » est descendu sous les raccourcis (TileGrid), à côté de « Ajouter » ; rien en haut
          <View style={s.headRight} />
        ) : (
        <View style={s.headRight}>
        {v?.demo && !fixedTitle ? (
          <Pressable testID="demo-why" accessibilityRole="button" accessibilityLabel={t("Démo")} onPress={() => router.push("/reglages/donnees?from=home")} hitSlop={8} style={[s.demoPill, { backgroundColor: onBand ? "rgba(255,255,255,0.22)" : TINT.orange + "22" }]}>
            <Lucide name="flask-conical" size={14} color={onBand ?? TINT.orange} />
            {tight ? null : <Text style={[s.demoText, { color: onBand ?? TINT.orange }]}>{t("Démo")}</Text>}
          </Pressable>
        ) : null}
        <View ref={tour ? tourRef("settings") : undefined} collapsable={false}>
        <PressableScale testID="open-settings" onPress={openSettings} hitSlop={10} style={[s.gear, onBand ? (big ? s.gearBig : s.gearBand) : { backgroundColor: g.card }]} accessibilityLabel={t("Réglages")}>
          <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] }}>
            <Lucide name="settings" size={onBand ? 19 : 21} color={onBand ?? colors.onSurface} />
          </Animated.View>
        </PressableScale>
        </View>
        </View>
        )}
      </View>
  );
  // les lignes « Affichage, Mes lieux, Programme, L'objet » : les mêmes sur le téléphone et sur l'ordinateur
  const screenList = (
            <Group testID="home-list">
              {/* V11 (C03, maquette « ecran-v11 ») : chaque ligne porte sa valeur ; « Écran » devient « L'objet » */}
              <Row testID="open-display" icon={aff.icon} tint={aff.tint} label="Affichage" value={affValue} onPress={() => router.push(aff.route as any)} />
              <Row
                testID="open-departures"
                icon="map-pin"
                tint={TINT.teal}
                label="Mes lieux"
                value={[...new Set(screenLines(device).filter((l) => l.visible).map((l) => l.station.name))][0] || profile?.station?.name || undefined}
                onPress={() => router.push("/departs")}
              />
              <Row testID="open-planning" icon="calendar-clock" tint={TINT.purple} label="Programme" value={schValue} onPress={() => router.push("/reglages/planning?from=home")} />
              <Row testID="open-screen-settings" icon="rectangle-horizontal" tint={TINT.gray} label="L’objet" value={objValue} onPress={() => router.push("/mon-ecran")} />
            </Group>
  );
  const screenNotes = (
    <>
      {banner ? (
        <Appear key={`screen-alert-${banner.id}`} delay={0}>
          <AlertBanner a={banner} onOpen={() => setAlertsOpen(true)} onClose={() => dismissAlert(banner.id)} />
        </Appear>
      ) : null}
      {screenCard ? (
        <Appear key={screenCard.key} delay={0}>
          <Pressable onPress={screenCard.onPress} disabled={!screenCard.onPress} style={[s.card, { backgroundColor: screenCard.tint }]} testID={`moment-${screenCard.key}`}>
            <Lucide name={screenCard.icon as any} size={21} color={ink.white} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.cardTitle} numberOfLines={1}>{screenCard.title}</Text>
              <Text style={s.cardSub} numberOfLines={2}>{screenCard.sub}</Text>
            </View>
          </Pressable>
        </Appear>
      ) : null}

      {nightBand ? (
        <Appear key={nightNow ? "night" : "night-skip"} delay={0}>
          <View style={[s.card, { backgroundColor: ink.night }]} testID="moment-night">
            <Lucide name="moon-star" size={21} color={ink.white} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.cardTitle}>{nightBand.title}</Text>
              <Text style={s.cardSub}>{nightBand.sub}</Text>
            </View>
            <PressableScale testID="moment-night-action" onPress={nightBand.go} style={[s.cardBtn, nightBusy && { opacity: 0.5 }]} hitSlop={6}>
              <Lucide name={nightBand.icon as any} size={15} color={ink.night} />
              <Text style={[s.cardBtnText, { color: ink.night }]}>{nightBand.label}</Text>
            </PressableScale>
          </View>
        </Appear>
      ) : null}
      {rec && !offline ? (
        <View style={[s.status, { backgroundColor: g.card }]} testID={`dashboard-state-${state}`}>
          <Lucide name={rec.icon as any} size={20} color={colors.muted} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={s.statusTitle}>{rec.title}</Text>
            <Text style={s.statusDesc}>{rec.desc}</Text>
          </View>
        </View>
      ) : null}
    </>
  );
  const screenTilesBlock = (
        <Appear delay={160}>
          {/* V11 (D18, maquette « sc3-ec ») : les tuiles de Mon écran, à votre main — appui long : Changer, Déplacer,
              Retirer, et le coin à tirer pour une tuile en grand (le Réveil montre alors l'heure et son interrupteur) */}
          {/* V11 suite, point 7 : en modification (« Modifier les raccourcis »), on glisse une tuile et on tire son coin */}
          <View
            ref={(r) => {
              tourRef("tiles")(r);
              tilesBox.current = r;
            }}
            collapsable={false}
          >
            <TileGrid
              owner="screen"
              keys={screenTiles}
              spec={SCREEN_GRID}
              rowH={68}
              gapX={10}
              gapY={10}
              radius={24}
              sizeOf={screenSize}
              // V14 (point 8) : le dessin de la taille visée pendant le geste (n), pas celle enregistrée au lâcher
              render={(k, n) =>
                tilePreview && tilePicker?.replace === k ? (
                  // l'aperçu en place : le raccourci choisi, à la même place et à la même taille, entouré de bleu
                  <View style={{ borderRadius: radii.tile, borderWidth: 2, borderStyle: "dashed", borderColor: colors.brandPrimary, padding: 2 }} testID="tile-preview">
                    {quickTile(tilePreview, true, wideTiles.includes(k))}
                  </View>
                ) : (
                  quickTile(k, false, n > 0)
                )
              }
              frameOf={(_n, w, h) => ({ x: 0, y: 0, w, h })}
              onOrder={saveTiles}
              onSize={(k, n) => saveWideTiles(n ? [...wideTiles.filter((x) => x !== k), k] : wideTiles.filter((x) => x !== k))}
              onRemove={(k) => {
                if (screenTiles.length <= 1) return;
                const before = { tiles: screenTiles, wide: wideTiles };
                saveTiles(screenTiles.filter((x) => x !== k));
                flash(`${t(SCREEN_TILES.find((x) => x.key === k)!.label)} ${t("retiré")}`, () => (saveTilesRaw(before.tiles), saveWideTiles(before.wide)));
              }}
              onChange={(k) => (setTilePicker({ replace: k }), showTilesAbove())}
              onAdd={openTileAdd}
              canRemove={screenTiles.length > 1}
              sizeName={(n) => t(n ? "Large · toute la ligne" : "Petit · une demi-ligne")}
              addSlots="first"
              canAddMore={screenRoom(0) && tilesLeft > 0}
              testID="screen-tiles"
            />
          </View>
          {/* V11 suite, point 6 : le minuteur (un message qui dit l'heure de fin, et une alerte sur le téléphone) */}
          <Sheet visible={timerSheet} title={t("Minuteur")} onClose={() => setTimerSheet(false)} testID="timer-sheet">
            <Group>
              {[5, 10, 15, 20, 30, 45, 60].map((n) => (
                <Row key={n} testID={`timer-${n}`} icon="timer" tint={TINT.red} label={`${n} min`} chevron={false} onPress={() => startTimer(n)} />
              ))}
            </Group>
          </Sheet>
          <WeatherSheet visible={wxSheet} onClose={() => setWxSheet(false)} cardBg={g.card} />
          <TilePicker
            visible={!!tilePicker}
            mode={tilePicker?.replace ? "change" : "add"}
            changing={tilePicker?.replace ? t(SCREEN_TILES.find((x) => x.key === tilePicker.replace)!.label) : undefined}
            items={SCREEN_TILES.map((x) => ({ key: x.key, label: x.label, icon: x.icon, tint: x.tint }))}
            present={screenTiles}
            look="rows"
            families={TILE_FAMILY}
            subs={tileSubs}
            onPreview={(k) => setTilePreview(k as ScreenTileKey | null)}
            sizes={() => [0, 1].map((n) => ({ value: n, label: n ? "Large" : "Petit", ok: screenRoom(n) }))}
            onPick={(key, size) => {
              const k = key as ScreenTileKey;
              const was = tilePicker?.replace;
              setTilePicker(null);
              if (was) {
                const big = wideTiles.includes(was);
                saveTiles(screenTiles.map((y) => (y === was ? k : y)));
                saveWideTiles(big ? [...wideTiles.filter((x) => x !== was && x !== k), k] : wideTiles.filter((x) => x !== was && x !== k));
              } else {
                saveTiles([...screenTiles, k]);
                saveWideTiles(size ? [...wideTiles.filter((x) => x !== k), k] : wideTiles.filter((x) => x !== k));
              }
            }}
            onClose={() => (setTilePicker(null), setTilePreview(null))}
            testID="screen-tile-picker"
          />
        </Appear>
  );
  const screenPage = (
    <>
          <ScreenPager
            onBandLayout={(h) => {
              bandH.current[0] = h;
            }}
            pullGate={pullGate}
            palette={bandPalette}
            header={
              <>
                {/* l'en-tête reprend toute la largeur du bandeau (le bandeau a déjà 16 de marge) */}
                <View style={{ marginHorizontal: -16 }}>{header(ink.white, false, true)}</View>
                {wink ? (
                  <Text style={[s.wink, { color: "rgba(255,255,255,0.85)", paddingHorizontal: 4 }]} testID="day-wink" numberOfLines={2}>
                    {t(wink)}
                  </Text>
                ) : null}
              </>
            }
            topInset={insets.top}
            mode={m.mode}
            onChange={(to) => {
              // Maison pas encore activé : on montre la page et de quoi l'activer, sans rien changer sur l'objet
              if (to === "home" && !homeOn) return;
              // V12.5.6 : plus de bulle « Horloge choisie · Annuler » (Malo : inutile) — la pilule suffit
              m.setScreen(to, m.clockStyle);
            }}
            renderPage={(p) => (
              // un peu de marge dessous : l'ombre du cadre n'est pas coupée par le défilement
              <View style={{ paddingBottom: 14 }}>
                {/* l'objet tel qu'il est au mur : son cadre en noyer ; un toucher ouvre le réglage de cet écran */}
                <View ref={p === m.mode ? tourRef("preview") : undefined} collapsable={false}>
                <Pressable
                  testID={`frame-${p}`}
                  onPress={() => router.push(AFFICHAGE[p].route as any)}
                  accessibilityRole="button"
                  style={({ pressed }: { pressed: boolean }) => [s.walnut, { opacity: pressed ? 0.92 : 1 }]}
                >
                  <View style={{ opacity: scheme === "dark" ? 0.94 : 1 }}>
                  <EinkPreview
                    showPicture
                    view={views[p]}
                    fallback={{ station: profile?.station?.name, line: profile?.line, direction: profile?.both_directions ? null : profile?.direction }}
                    unavailableStatus={p === "transport" || offline ? previewStatus : undefined}
                  />
                  </View>
                </Pressable>
                </View>
                {p === "home" && !homeOn ? (
                  <View style={s.homeOffer} testID="home-offer">
                    <View style={[s.homeOfferCard, { backgroundColor: g.card }]}>
                      <View style={[s.allIcon, { backgroundColor: TINT.green }]}>
                        <Lucide name="house" size={17} color={ink.white} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.allTitle}>{t("L’écran Maison")}</Text>
                        <Text style={s.allSub} numberOfLines={2}>{t("Agenda, météo, tâches, mails et messages")}</Text>
                      </View>
                      <PressableScale
                        testID="home-offer-on"
                        scaleTo={0.94}
                        onPress={() => updateDevice({ home_enabled: true }).then(() => (m.setScreen("home", m.clockStyle), m.refresh())).catch(() => flash("Impossible pour le moment"))}
                        style={[s.offerBtn, { backgroundColor: colors.brandPrimary }]}
                      >
                        <Text style={[s.offerBtnText, { color: colors.onBrandPrimary }]}>{t("Activer")}</Text>
                      </PressableScale>
                    </View>
                  </View>
                ) : null}
              </View>
            )}
            between={!rec && v ? <SyncLine lastSeen={v.device.last_seen} paired={v.device.paired} onBand /> : offline ? <OfflineLine onBand /> : null}
          />

      {screenNotes}
        <Appear delay={135}>
          {/* V11 (C01) : la liste suit la pilule (ou la carte du dessus) sans grand vide. V13 (point 10) : les 30 points
              d'un groupe d'iPhone annulés en entier ; il ne reste que l'écart de la page (14 points) sous la pilule */}
          <View style={{ marginTop: -30 }}>
            {screenList}
          </View>
        </Appear>

        {screenTilesBlock}

    </>
  );

  // ---------------------------------------------------------------- page « Téléphone » : ses blocs (8.0 : à la carte)
  // V10.5 (maquette C3) : sur la page Téléphone, le bandeau bleu monte jusqu'en haut, sous le titre et la roue
  const visibleBlocks = phoneHome.order.filter((k) => !phoneHome.hidden.includes(k));
  // V10.5 : chaque page a son en-tête, qui glisse avec elle ; celui du Téléphone est dans le bandeau
  const band = visibleBlocks[0] === "journey";
  const hasLines = phoneLineRows(v, phoneHome).length > 0;
  // V14 (« le plan de métro en fond du bleu ») : Réglages › Apparence › Fond de l'accueil (src/homeBg.ts)
  const homeBg = useHomeBg();
  const planOn = (band || wide) && homeBg.mode === "plan";
  const planQ = useHomePlan(homeAddress(device), homeBg.net, planOn);
  const myCodes = homeBg.mine ? phoneLineRows(v, phoneHome).map((e: any) => String(e.line.code)).join(",") : "";
  const planDraw = useMemo(() => {
    if (!planOn) return null;
    const p = planPaths(planQ.data, bandBox.w, bandBox.h, new Set(myCodes ? myCodes.split(",") : []));
    return p ? { ...p, alpha: homeBg.intensity === "marquee" ? 0.24 : 0.14, strongAlpha: homeBg.intensity === "marquee" ? 0.55 : 0.4 } : null;
  }, [planOn, planQ.data, bandBox.w, bandBox.h, myCodes, homeBg.intensity]);
  const onBand = band ? colors.onBrandPrimary : null;
  const journeyBlock = (
        <Appear delay={60}>
          {/* l'itinéraire au centre de la page : « Où allez-vous ? », vos lieux et vos trajets favoris en un toucher */}
          {/* V10.5 (version C) : un bandeau à la couleur de l'appli, la recherche en pilule blanche */}
          <View
            style={[s.goCard, { backgroundColor: colors.brandPrimary, overflow: "hidden" }, band && [s.goBand, { paddingTop: insets.top, paddingBottom: 12 + arcOverlap(bandBox.w || winW), backgroundColor: "transparent" }]]}
            testID="phone-journey-card"
            onLayout={(e) => {
              bandH.current[1] = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
              const { width: bw, height: bh } = e.nativeEvent.layout;
              if (Math.round(bw) !== bandBox.w || Math.round(bh) !== bandBox.h) setBandBox({ w: Math.round(bw), h: Math.round(bh) });
            }}
          >
            {band ? (
              <>
                {/* V10.5 (maquette C3) : dégradé de la couleur de l'appli, du plus clair en haut au plus foncé en bas */}
                {/* V14 (point 2, maquette validée le 13/12) : le bas du bleu en arc de cercle (src/components/ArcBand.tsx) */}
                <ArcBand id="qh-band-phone" width={bandBox.w} height={bandBox.h} top={mixHex(colors.brandPrimary, ink.white, 0.2)} bottom={mixHex(colors.brandPrimary, ink.black, 0.1)} glow={{ cx: bandBox.w - 30, cy: 50, r: 150, color: "rgba(255,255,255,0.07)" }} plan={planDraw} />
                <View pointerEvents="none" style={[s.bandOver, { backgroundColor: mixHex(colors.brandPrimary, ink.white, 0.2) }]} />
                <View style={s.bandHeader}>{header(colors.onBrandPrimary, true, true, "Mes transports")}</View>
              </>
            ) : (
              <View pointerEvents="none" style={[s.goGlow, { backgroundColor: ink.white }]} />
            )}
            <Text style={[s.goTitle, { color: colors.onBrandPrimary }, band && s.goTitleBand]}>{t("Où allez-vous ?")}</Text>
            <View ref={tour ? tourRef("journey") : undefined} collapsable={false}>
            <PressableScale testID="phone-journey" onPress={() => router.push({ pathname: "/itineraire", params: { pick: "to", here: "1" } } as any)} scaleTo={0.98} style={[s.goField, { backgroundColor: ink.white }, band && s.goFieldBand]}>
              <Lucide name="search" size={20} color={colors.brandPrimary} />
              <Text style={s.goFieldText} numberOfLines={1}>{t(band ? "Une adresse, une station…" : "Une adresse, une station, un lieu…")}</Text>
            </PressableScale>
            </View>
            {myPlaces.length || favTrips.length ? (
              <HomeHScroll showsHorizontalScrollIndicator={false} contentContainerStyle={[s.goChips, band && { paddingHorizontal: 16 }]} style={{ marginHorizontal: band ? -16 : -18 }}>
                {myPlaces.slice(0, 4).map((p: any) => (
                  <PressableScale
                    key={p.id}
                    testID={`go-place-${p.id}`}
                    scaleTo={0.94}
                    onPress={() => router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${p.address.lon.toFixed(5)};${p.address.lat.toFixed(5)}`, name: p.name, icon: p.icon, sub: p.address.label }) } } as any)}
                    style={[s.goChip, { backgroundColor: "rgba(255,255,255,0.1)", borderColor: "rgba(255,255,255,0.32)" }]}
                  >
                    <Lucide name={lucideOf(p.icon) as any} size={17} color={colors.onBrandPrimary} />
                    <Text style={[s.goChipText, { color: colors.onBrandPrimary }]} numberOfLines={1}>{p.name}</Text>
                  </PressableScale>
                ))}
                {favTrips.map(([a, b]: any[], i: number) => (
                  <PressableScale
                    key={`${a.id}-${b.id}`}
                    testID={`fav-trip-${i}`}
                    scaleTo={0.94}
                    onPress={() => router.push({ pathname: "/itineraire", params: { from: JSON.stringify(a), to: JSON.stringify(b) } } as any)}
                    style={[s.goChip, { backgroundColor: "rgba(255,255,255,0.1)", borderColor: "rgba(255,255,255,0.32)" }]}
                  >
                    <Lucide name="star" size={17} color={colors.onBrandPrimary} />
                    <Text style={[s.goChipText, { color: colors.onBrandPrimary }]} numberOfLines={1}>{`${a.name} → ${b.name}`}</Text>
                  </PressableScale>
                ))}
              </HomeHScroll>
            ) : null}
          </View>
        </Appear>

  );
  // V14 (point 2) : la carte des raccourcis peut être la première sous le bandeau (elle remonte dessus, comme Mes lignes),
  // et accueillir « Autour de moi » en haut ou en bas
  const shortcutsBlock = (first: number, around: "top" | "bottom" | null) => (
        <Appear delay={185}>
          <View ref={tour ? tourRef("shortcuts") : undefined} collapsable={false} style={[s.shortCard, { backgroundColor: g.card }, first ? [s.overlap, { marginTop: -first }] : null]}>
          {around === "top" ? (
            <View style={[s.aroundInTop, { borderBottomColor: colors.divider }]}>
              <Around embedded />
            </View>
          ) : null}
          <PhoneShortcuts
            solid
            onToast={flash}
            ctx={{
              leave: { sub: remindAt ? `${t("à")} ${remindAt}` : here?.time ? `${t("départ")} ${here.time}` : t("quand partir"), on: !!remindAt, onPress: remindAt || leaveIn == null ? () => router.push("/reglages/notifications?from=home") : remind },
              alerts: { count: allAlerts.length, onOpen: () => setAlertsOpen(true), list: allAlerts },
              lastMetro: { at: hm(lastMetro.getTime()), on: !!lastRemind, onPress: () => (lastRemind ? undefined : remindLast().catch(quiet("dashboard:1048"))) },
              offline,
            }}
          />
          {around === "bottom" ? (
            <View style={[s.linesFoot, s.aroundInBottom, { borderTopColor: colors.divider }]}>
              <Around embedded />
            </View>
          ) : null}
          </View>
          {offline ? <Text style={s.offlineNote} testID="offline-note">{t("Trafic : indisponible hors ligne. Le reste marche avec les horaires prévus.")}</Text> : null}
        </Appear>

  );

  // ---------------------------------------------------------------- page « Téléphone » : ce que seul le téléphone fait
  // ce qui passe avant les blocs (conseil d'installation, alerte, carte du moment) ; avec le bandeau, juste après
  // la première carte, pour que le bandeau reste en haut de la page
  const phoneExtras = (
    <>
        {newAlert ? (
          <Appear key={`alert-${newAlert.id}`} delay={0}>
            <PhoneAlert a={newAlert} more={allAlerts.length - 1} v={v} onOpen={() => setAlertsOpen(true)} onDismiss={() => dismissAlert(newAlert.id)} onRoute={() => router.push("/itineraire" as any)} />
          </Appear>
        ) : null}
        {card ? (
          <Appear key={card.key} delay={0}>
            <Pressable
              onPress={card.full ? () => setInfo(card) : card.onPress}
              disabled={!card.onPress && !card.full}
              style={[s.card, { backgroundColor: card.tint }]}
              testID={`moment-${card.key}`}
            >
              <Lucide name={card.icon as any} size={21} color={ink.white} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.cardTitle} numberOfLines={1}>
                  {card.title}
                </Text>
                <Text style={s.cardSub} numberOfLines={2}>
                  {card.sub}
                </Text>
              </View>
              {card.action ? (
                <PressableScale testID={`moment-${card.key}-action`} onPress={card.action.done ? undefined : card.action.onPress} style={s.cardBtn} hitSlop={6}>
                  <Lucide name={card.action.done ? "bell-ring" : (card.action.icon as any)} size={15} color={card.tint} />
                  <Text style={[s.cardBtnText, { color: card.tint }]}>{card.action.done ?? card.action.label}</Text>
                </PressableScale>
              ) : null}
              {card.onClose ? (
                <Pressable testID="dismiss-traffic-alert-button" style={s.dismissBtn} onPress={card.onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("Masquer l’alerte")}>
                  <Lucide name="x" size={20} color={ink.white} />
                </Pressable>
              ) : null}
            </Pressable>
          </Appear>
        ) : null}

    </>
  );
  const phonePage = (
    <>
        {/* V10.5 : les blocs dans l'ordre choisi (« Personnaliser cette page ») ; la carte des lignes à cheval sur le bandeau */}
        {/* V14 (point 2, décidé le 13/12) : « Où allez-vous ? » toujours en haut, dans le bandeau ; dessous, toujours 2 cartes :
            « Autour de moi » se range dans la carte voisine — celle du dessus, ou celle du dessous s'il est en premier
            (en bas de la carte s'il la suit, en haut s'il la précède). Il n'est seul que s'il n'a pas de voisine. */}
        {(() => {
          const rest = visibleBlocks.filter((k) => k !== "journey");
          const ai = rest.indexOf("around");
          const usable = (k?: string) => k === "shortcuts" || (k === "lines" && hasLines);
          const above = ai > 0 ? rest[ai - 1] : undefined;
          const below = ai >= 0 ? rest[ai + 1] : undefined;
          const host = ai < 0 || offline ? null : usable(above) ? above : usable(below) ? below : null;
          const pos: "top" | "bottom" = host && host === below ? "top" : "bottom";
          const cards = rest.filter((k) => k !== "around" || (!host && !offline));
          const ov = arcOverlap(bandBox.w || winW); // la première carte remonte sur le bleu, qui la longe de 27 points
          const els = cards.map((k, i) => {
            const first = i === 0;
            const around = host === k ? pos : null;
            if (k === "lines")
              return (
                <View key={k}>
                  {/* la présentation montre la carte elle-même (elle remonte sur le bandeau : son cadre n'est pas celui de la vue autour) */}
                  <PhoneLines cardRef={tour ? tourRef("lines") : undefined} v={v} prefs={phoneHome} overlap={first ? ov : undefined} onOpen={() => setAlertsOpen(true)} header={around === "top" ? <Around embedded /> : null} footer={around === "bottom" ? <Around embedded /> : null} offlineAt={offline ? dash.dataUpdatedAt : null} />
                </View>
              );
            if (k === "around") return <View key={k} style={first ? [s.overlap, { marginTop: -ov }] : undefined}><Around /></View>;
            return <View key={k}>{shortcutsBlock(first ? ov : 0, around)}</View>;
          });
          return [<View key="journey">{journeyBlock}</View>, ...els.flatMap((el, i) => (i === 0 ? [el, <React.Fragment key="extras">{phoneExtras}</React.Fragment>] : [el]))];
        })()}
        {visibleBlocks.length < 2 ? phoneExtras : null}
        <Pressable testID="phone-customize" onPress={() => setHomeSheet(true)} style={s.customize} hitSlop={6}>
          <Lucide name="sliders-horizontal" size={16} color={colors.brandPrimary} />
          <Text style={[s.customizeText, { color: colors.brandPrimary }]}>{t("Personnaliser cette page")}</Text>
        </Pressable>
    </>
  );

  // ---------------------------------------------------------------- V14 (SITE-02, maquette 2A) : sur un ordinateur
  const wideHome = wide ? (
    <WideHome
      page={g.page}
      card={g.card}
      onMap={() => router.push("/carte?want=lines" as any)}
      band={
        <View
          style={{ height: 300, overflow: "hidden", borderBottomLeftRadius: radii.card, borderBottomRightRadius: radii.card, backgroundColor: colors.brandPrimary }}
          onLayout={(e) => {
            const { width: bw, height: bh } = e.nativeEvent.layout;
            if (Math.round(bw) !== bandBox.w || Math.round(bh) !== bandBox.h) setBandBox({ w: Math.round(bw), h: Math.round(bh) });
          }}
          testID="wide-band"
        >
          <ArcBand id="qh-band-wide" flat width={bandBox.w} height={bandBox.h} top={mixHex(colors.brandPrimary, ink.white, 0.2)} bottom={mixHex(colors.brandPrimary, ink.black, 0.1)} plan={planDraw} />
          <View style={{ width: "100%", maxWidth: 1280, alignSelf: "center", paddingHorizontal: 40, paddingTop: 12 }}>
            <View style={{ marginHorizontal: -18 }}>{header(colors.onBrandPrimary, false, true, "Mes transports")}</View>
            <Text style={[s.goTitle, { color: colors.onBrandPrimary, marginTop: 14 }]}>{t("Où allez-vous ?")}</Text>
            <PressableScale testID="phone-journey" onPress={() => router.push({ pathname: "/itineraire", params: { pick: "to", here: "1" } } as any)} scaleTo={0.99} style={[s.goField, { backgroundColor: ink.white, height: 56, maxWidth: 760 }]}>
              <Lucide name="search" size={22} color={colors.brandPrimary} />
              <Text style={s.goFieldText} numberOfLines={1}>{t("Une adresse, une station…")}</Text>
            </PressableScale>
          </View>
        </View>
      }
      lines={hasLines ? <PhoneLines v={v} prefs={phoneHome} onOpen={() => setAlertsOpen(true)} footer={<Around embedded />} offlineAt={offline ? dash.dataUpdatedAt : null} /> : <Around />}
      notes={phoneExtras}
      places={
        <View style={{ marginTop: -30 }}>
          <Group testID="wide-places">
            {myPlaces.slice(0, 5).map((p: any) => (
              <Row
                key={p.id}
                testID={`wide-place-${p.id}`}
                icon={lucideOf(p.icon)}
                tint={TINT.blue}
                label={p.name}
                sub={p.address?.label}
                onPress={() => router.push({ pathname: "/itineraire", params: { here: "1", to: JSON.stringify({ id: `${p.address.lon.toFixed(5)};${p.address.lat.toFixed(5)}`, name: p.name, icon: p.icon, sub: p.address.label }) } } as any)}
              />
            ))}
            <Row testID="wide-places-all" icon="map-pin" tint={TINT.teal} label="Mes lieux" onPress={() => router.push("/departs")} />
          </Group>
        </View>
      }
      shortcuts={shortcutsBlock(0, null)}
      customize={
        <Pressable testID="phone-customize" onPress={() => setHomeSheet(true)} style={s.customize} hitSlop={6}>
          <Lucide name="sliders-horizontal" size={16} color={colors.brandPrimary} />
          <Text style={[s.customizeText, { color: colors.brandPrimary }]}>{t("Personnaliser cette page")}</Text>
        </Pressable>
      }
      screen={
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <Pressable testID="screen-title" ref={titleRef} onPress={() => titleRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setTitleMenu({ x, y, w: 264, h }))} style={[s.titleBtn, { flex: 1 }]} hitSlop={6}>
              <Text style={[s.title, { fontSize: fs.title }]} numberOfLines={1}>{screenName}</Text>
              <Lucide name="chevron-down" size={18} color={colors.muted} />
            </Pressable>
            <Text style={{ fontSize: fs.small, color: v?.device.paired && v.device.online !== false ? ink.greenText : colors.muted }} testID="wide-screen-state">{`● ${objValue}`}</Text>
          </View>
          <Pressable testID={`frame-${m.mode}`} onPress={() => router.push(aff.route as any)} accessibilityRole="button" style={({ pressed }: { pressed: boolean }) => [s.walnut, { opacity: pressed ? 0.92 : 1 }]}>
            <EinkPreview
              showPicture
              view={views[m.mode]}
              fallback={{ station: profile?.station?.name, line: profile?.line, direction: profile?.both_directions ? null : profile?.direction }}
              unavailableStatus={m.mode === "transport" || offline ? previewStatus : undefined}
            />
          </Pressable>
          {/* au-dessus de la liste, dont la marge remontée couvrait les trois onglets */}
          <View style={{ zIndex: 2 }}>
            <Segmented
              testID="mode-switch"
              options={[{ value: "transport", label: "Transport" }, { value: "clock", label: "Horloge" }, { value: "home", label: "Maison" }] as { value: DisplayMode; label: string }[]}
              value={m.mode}
              onChange={(to) => m.setScreen(to, m.clockStyle)}
            />
          </View>
          {screenNotes}
          <View style={{ marginTop: -36, marginHorizontal: -16 }}>{screenList}</View>
          {screenTilesBlock}
        </View>
      }
    />
  ) : null;
  if (fresh === true) return <Redirect href="/welcome" />; // V14 (SITE-02) : un lien vers l'accueil sans écran réglé

  return (
    <View style={[s.screen, { backgroundColor: g.page }]} testID="dashboard-screen">
      {/* V14 (UI-01, 22/12) : l'heure et la batterie en blanc seulement quand l'accueil est vraiment à l'écran : une page ouverte
          par-dessus gardait le blanc, illisible sur fond clair */}
      {focused && (homePage === 0 || (band && homePage === 1)) ? <StatusBar style="light" /> : null}
      <PopMenu
        anchor={titleMenu}
        testID="screens-menu"
        value={device?.device_id}
        options={[...screens.map((x) => ({ value: x.id, label: x.name, sub: account?.last_device === x.id ? `Code ${x.id} · ${t("le dernier ouvert")}` : `Code ${x.id}` })), { value: "__add", label: "Mes écrans…", sub: "Ajouter, renommer", icon: "monitor-smartphone" }]}
        onClose={() => setTitleMenu(null)}
        onSelect={(id) => {
          setTitleMenu(null);
          if (id === "__add") router.push("/reglages/objets?from=home");
          else if (id !== device?.device_id) switchDevice(String(id));
        }}
      />

      {/* V11 suite n°2 (planche A, HyperOS 3) : pendant l'appui long sur un raccourci, l'accueil devient flou ; le raccourci
          soulevé, le menu et l'arc sont dessinés net par-dessus (TileFocusLayer) */}
      {/* collapsable={false} : la vue existe toujours sur le téléphone ; sinon, le flou qui arrive la créait et déplaçait
          les raccourcis dessous, ce qui coupait l'appui en cours (Android) */}
      <View collapsable={false} style={[{ flex: 1 }, tileEdit.focus && (tileEdit.focus.phase === "lift" || tileEdit.focus.phase === "menu") ? ({ filter: [{ blur: 9 }] } as any) : null]}>
      {wideHome ?? <HomeTabs
        tabs={[
          { key: "ecran", label: t("Mon écran"), icon: "monitor", tint: scheme === "dark" ? ink.white : ink.black, halo: scheme === "dark" ? GUIMARD.barTabDark : GUIMARD.barTab },
          { key: "telephone", label: t("Mes transports"), icon: "smartphone" },
        ]}
        index={homePage}
        locked={!!tileEdit.owner || !!tileEdit.focus || tileEdit.dragging}
        onChange={(i) => {
          stopTileEdit();
          closeTileFocus();
          setHomePage(i);
          storage.setItem("home_page", String(i));
        }}
        render={(i) => {
          const inBand = i === 0 || band; // Écran : bandeau vert ; Téléphone : bandeau bleu (s'il est en tête)
          return (
            <View style={{ flex: 1, paddingTop: inBand ? 0 : insets.top }}>
              {inBand ? null : header(null, tour && i === 1, false, i === 0 ? undefined : "Mes transports")}
              <PullScroll
                ref={(r: any) => {
                  pageScroll.current[i] = r;
                }}
                gate={i === 0 ? pullGate : undefined}
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={inBand ? ink.white : colors.muted}
                progressViewOffset={inBand ? insets.top : 0}
                style={{ flex: 1 }}
                contentContainerStyle={[s.content, { paddingBottom: insets.bottom + PILL_TOP + 16 + (i === 0 && tilePicker?.replace ? 700 : 0) }]}  // V12.1 (point 9) : la page s’arrête 16 points au-dessus de la pilule
                showsVerticalScrollIndicator={false}
                scrollEnabled={!tileEdit.dragging && !tileEdit.focus}
                testID={i === 0 ? "dashboard-scroll" : "phone-scroll"}
                scrollEventThrottle={32}
                onScrollBeginDrag={() => fps.start()}
                onScrollEndDrag={(e) => {
                  if (!e.nativeEvent.velocity || (Math.abs(e.nativeEvent.velocity.y ?? 0) < 0.05)) fps.stop(); // sans élan : fini
                }}
                onMomentumScrollEnd={() => fps.stop()}
                onScroll={(e) => {
                  const y = e.nativeEvent.contentOffset.y;
                  if (i === 0) screenY.current = y;
                  if (inBand) noteTop(i, y);
                }}
              >
                {i === 0 ? screenPage : phonePage}
                <GridReserve />
              </PullScroll>
              {inBand && underBar[i] ? <StatusFade top={insets.top} color={i === 0 ? bandPalette.bandTop : mixHex(colors.brandPrimary, ink.white, 0.2)} testID={`status-backdrop-${i}`} /> : null}
            </View>
          );
        }}
      />}
      </View>
      <TileFocusLayer />
      <OpenFromLayer />
      {toast ? (
        <View pointerEvents="box-none" style={[s.toastWrap, { bottom: insets.bottom + 96 }]}>
          <View style={[s.toastPill, { backgroundColor: scheme === "dark" ? ink.nightField : ink.night }]} testID="home-toast">
            <Text style={s.toastText} numberOfLines={1}>{t(toast.text)}</Text>
            {toast.undo ? (
              <Pressable
                testID="home-toast-undo"
                hitSlop={8}
                onPress={() => {
                  const u = toast.undo;
                  setToast(null);
                  u?.();
                }}
                style={s.toastBtn}
              >
                <Text style={s.toastBtnText}>{t("Annuler")}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      {/* V11 (D32, maquette « resume-maj-v11 ») : après une mise à jour, trois choses à savoir, une seule fois, jamais pendant
          un trajet en cours ni pendant la présentation */}
      <Sheet visible={newsCard && !tour && !activeTrip} title={t(`OptiGo ${NEWS_VERSION.replace(/\.0$/, "")} est là`)} onClose={dismissNews} testID="news-summary">
        <Text style={s.newsLead}>{t("Trois choses à savoir")}</Text>
        <View style={{ gap: 16, marginTop: 16 }}>
          {[
            // V14 : les trois premiers points forts de la page Nouveautés
            { icon: "search", tint: ink.blue, title: "Chercher, partout pareil", sub: "La même recherche dans Où allez-vous ?, Trajet et la carte" },
            { icon: "map", tint: ink.teal, title: "Le plan de métro en fond", sub: "Les lignes autour de chez vous, dans le bleu de l’accueil" },
            { icon: "clock", tint: ink.orange, title: "Chaque cadran se règle", sub: "Cinq réglages par cadran, et six nouveaux cadrans" },
          ].map((x) => (
            <View key={x.title} style={s.newsRow}>
              <View style={[s.newsIcon, { backgroundColor: x.tint }]}>
                <Lucide name={x.icon as any} size={22} color={ink.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.newsTitle}>{t(x.title)}</Text>
                <Text style={s.newsSub}>{t(x.sub)}</Text>
              </View>
            </View>
          ))}
        </View>
        <PressableScale testID="news-summary-detail" onPress={() => (dismissNews(), router.push("/reglages/nouveautes"))} scaleTo={0.98} style={[s.newsBtn, { backgroundColor: colors.brandPrimary }]}>
          <Text style={[s.newsBtnText, { color: colors.onBrandPrimary }]}>{t("Voir le détail")}</Text>
        </PressableScale>
        <Pressable testID="news-summary-close" onPress={dismissNews} hitSlop={8} style={{ alignSelf: "center", paddingVertical: 12 }}>
          <Text style={[s.newsBtnText, { color: colors.brandPrimary }]}>{t("Fermer")}</Text>
        </Pressable>
      </Sheet>
        <PhoneHomeSheet
          visible={homeSheet}
          onClose={() => setHomeSheet(false)}
          lines={(() => {
            const seen = new Set<string>();
            return ((v?.transit ?? []) as any[]).filter((e) => e.line && !seen.has(e.line.code) && !!seen.add(e.line.code)).map((e) => ({ code: e.line.code, line: e.line, station: e.station }));
          })()}
        />
      <HomeTour visible={tour && !wide} onDone={() => setTour(false)} onStep={onTourStep} />
      <Sheet visible={alertsOpen} title={t("Info trafic")} onClose={() => setAlertsOpen(false)} testID="alerts-sheet">
        <View style={{ gap: 18, paddingBottom: 8 }}>
          {allAlerts.map((a) => (
            <View key={a.id} style={{ gap: 8 }}>
              <View style={s.alertHead}>
                <View style={[s.levelPill, { backgroundColor: ALERT_COLORS[a.level ?? (a.kind === "travaux" ? 0 : 1)] }]}>
                  <Lucide name={((a.level ?? 1) >= 3 ? "octagon-x" : a.kind === "travaux" ? "construction" : "triangle-alert") as any} size={14} color={ink.white} />
                  <Text style={s.levelText}>{t(ALERT_LEVEL_LABEL[a.level ?? 1])}</Text>
                </View>
                <Text style={s.alertLines} numberOfLines={1}>{alertLabels(a)}</Text>
              </View>
              <Text style={s.infoText} selectable>
                {a.full || a.text}
              </Text>
            </View>
          ))}
          {/* Mission P1.6 (12/12) : « Tout roule » seulement quand on le sait ; en chargement ou hors ligne, on le dit */}
          {!allAlerts.length ? (
            <Text style={s.infoText} testID="alerts-empty">
              {t(offline ? "Hors ligne : l’info trafic reviendra avec le réseau." : !v ? "Lecture de l’info trafic…" : "Tout roule sur vos lignes.")}
            </Text>
          ) : null}
        </View>
      </Sheet>
      <Sheet visible={!!info} title={info?.title ?? ""} onClose={() => setInfo(null)} testID="moment-sheet">
        {info ? (
          <View style={{ gap: 14, paddingBottom: 8 }}>
            <Text style={s.infoText} selectable>
              {info.full}
            </Text>
          </View>
        ) : null}
      </Sheet>
      <ShakeTrain line={profile?.line} active={focused} />
    </View>
  );
}
