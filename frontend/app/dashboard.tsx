// Accueil = l'objet : une seule carte du moment (Partez, Rentrer, perturbation…), l'aperçu de l'écran (balayez pour
// passer d'un écran à l'autre), Transport / Horloge (ce qui est affiché, et leurs réglages en grand), 4 boutons ronds,
// Aujourd'hui puis À venir. La roue crantée ouvre les réglages de l'appli (compte, apparence, notifications…).
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { hm } from "@/src/agenda";
import { ALERT_COLORS, ALERT_LEVEL_LABEL, alertLabels, api, CLOCK_STYLES, DashboardView, DEFAULT_CLOCK_OPTIONS, DisplayMode, SCREEN_PRESETS, switchDevice, useMyDevices, weatherIcon } from "@/src/api";
import { ageAt, daysUntil, nextOccurrence, sortByNext, whenLabel } from "@/src/birthdays";
import { EinkPreview } from "@/src/components/EinkPreview";
import { PopMenu, TINT, useGrouped } from "@/src/components/IosList";
import { nextPhoneAlarm } from "@/modules/app-icon";
import { iosAlert } from "@/src/components/Dialog";
import { followAvailable, followingPhone, phoneAlarmFor, setFollowingPhone } from "@/src/phoneAlarm";
import { Sheet } from "@/src/components/Sheet";
import { Tip } from "@/src/components/Tip";
import { t } from "@/src/i18n";
import { DemoLabel, PressableScale, Segmented } from "@/src/components/ui";
import { loadNotifPrefs, replaceScheduled } from "@/src/notify";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { usePlace } from "@/src/usePlace";
import { useAgenda } from "@/src/usePhone";

type UiState = "ok" | "no_metro" | "offline" | "nowifi" | "network";

// Rien à toucher : l'appli réessaie toute seule (toutes les 5 s) et tout revient dès que le serveur répond.
const RECOVERY: Record<Exclude<UiState, "ok">, { icon: string; title: string; desc: string; status: string }> = {
  no_metro: { icon: "train-front", title: "Aucun départ trouvé", desc: "Aucun départ dans cette direction pour le moment.", status: "Aucune information de départ" },
  offline: { icon: "monitor-off", title: "Écran hors ligne", desc: "Il ne s’est pas connecté depuis un moment : est-il allumé ?", status: "Aperçu en pause · Écran hors ligne" },
  nowifi: { icon: "wifi-off", title: "Pas de Wi‑Fi sur l’écran", desc: "Il réessaie tout seul. Vérifiez la box si ça dure.", status: "Aperçu en pause · Pas de Wi‑Fi" },
  network: { icon: "refresh-cw", title: "Reconnexion…", desc: "", status: "Dernier aperçu connu · reconnexion" },
};

function ago(iso: string | null) {
  if (!iso) return "Jamais connecté";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "à l’instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.floor(h / 24)} j`;
}

export default function Dashboard() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const m = useMetro();
  const { device, profile, v, dash } = m;
  const [refreshing, setRefreshing] = useState(false);
  const previewRef = useRef<any>(null);
  const titleRef = useRef<any>(null); // vue native (measureInWindow)
  const [titleMenu, setTitleMenu] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [seenAlerts, setSeenAlerts] = useState<string[] | null>(null);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  const { data: screens = [] } = useMyDevices();
  // La roue crantée tourne quand on l'ouvre, et revient en place au retour
  const spin = useRef(new Animated.Value(0)).current;
  useFocusEffect(
    useCallback(() => {
      Animated.spring(spin, { toValue: 0, useNativeDriver: true, speed: 8, bounciness: 6 }).start();
    }, [spin]),
  );
  const openSettings = () => {
    Animated.timing(spin, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    setTimeout(() => router.push("/settings"), 120);
  };
  // Hors connexion : depuis quand (le texte change si ça dure : serveur qui se réveille, puis réseau du téléphone)
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!dash.isError) return setLostAt(null);
    setLostAt((t) => t ?? Date.now());
    const i = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(i);
  }, [dash.isError]);
  const cur = screens.findIndex((x) => x.id === device?.device_id);
  const screenName = screens[cur]?.name ?? "Mon écran";

  useEffect(() => {
    storage.getItem("seen_alerts", "[]").then((x) => {
      try {
        setSeenAlerts(JSON.parse(String(x)));
      } catch {
        setSeenAlerts([]);
      }
    });
  }, []);
  const dismissAlert = (id: string) => {
    const next = [...(seenAlerts ?? []), id].slice(-50);
    setSeenAlerts(next);
    storage.setItem("seen_alerts", JSON.stringify(next));
  };
  const [phoneOffer, setPhoneOffer] = useState<{ at: number; label: string } | null>(null);
  useEffect(() => {
    if (!followAvailable()) return;
    storage.getItem("phone_alarm_offer", "").then(async (done) => {
      if (String(done) === "done" || (await followingPhone())) return;
      const at = nextPhoneAlarm();
      if (at) setPhoneOffer({ at, label: new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) });
    });
  }, []);
  const [info, setInfo] = useState<{ title: string; full?: string; tint: string; icon: string } | null>(null);
  const newAlert = seenAlerts ? v?.alerts?.find((a) => !seenAlerts.includes(a.id)) : undefined;

  // Balayer l'aperçu : écran suivant / précédent (comme les pages de l'écran d'accueil d'iPhone)
  const slide = useRef(new Animated.Value(0)).current;
  // Balayer l'aperçu : Transport ⇄ Horloge (l'écran affiché change aussitôt). Les objets se changent par le titre.
  const live = useRef({ mode: m.mode, clockStyle: m.clockStyle, setScreen: m.setScreen });
  live.current = { mode: m.mode, clockStyle: m.clockStyle, setScreen: m.setScreen };
  const swipe = (to: DisplayMode) => {
    const L = live.current;
    if (L.mode === to) return;
    const dir = to === "clock" ? 1 : -1;
    Haptics.selectionAsync().catch(() => undefined);
    Animated.timing(slide, { toValue: -dir * 50, duration: 120, useNativeDriver: true }).start(() => {
      slide.setValue(dir * 50);
      L.setScreen(to, L.clockStyle);
      Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
    });
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, gs) => Math.abs(gs.dx) > 18 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.6,
        onPanResponderRelease: (_e, gs) => {
          if (gs.dx < -50) swipe("clock");
          else if (gs.dx > 50) swipe("transport");
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const sharePreview = async () => {
    setShareMsg(null);
    try {
      if (Platform.OS === "web" || !(await Sharing.isAvailableAsync())) {
        setShareMsg("Sur téléphone");
        setTimeout(() => setShareMsg(null), 3000);
        return;
      }
      const uri = await captureRef(previewRef, { format: "png", quality: 1, result: "tmpfile" });
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "Mon écran Quai d’heure" });
    } catch {
      setShareMsg("Impossible");
      setTimeout(() => setShareMsg(null), 3000);
    }
  };

  let state: UiState = "ok";
  if (dash.isError) state = "network";
  else if (v?.device.paired && v.device.online === false) state = "offline";
  else if (v?.device.paired && v.device.wifi_ok === false) state = "nowifi";
  else if (v?.state === "no_metro") state = "no_metro";
  const rec = state !== "ok" ? RECOVERY[state] : null;
  const lostFor = lostAt ? (Date.now() - lostAt) / 1000 : 0;
  const netDesc = lostFor < 15 ? "Le serveur ne répond pas encore, l’appli réessaie toute seule." : lostFor < 90 ? "Le serveur se réveille : ça peut prendre une minute." : "Toujours rien : vérifiez le Wi‑Fi ou les données du téléphone.";

  const refresh = async () => {
    setRefreshing(true);
    await m.refresh();
    setRefreshing(false);
  };

  // « Partez » seulement à la maison ; « Rentrer » seulement au travail (trajet retour réglé dans Réglages › Trajets)
  const work = device?.profiles.work;
  const place = usePlace(profile?.address ?? profile?.station, work?.address ?? work?.station);
  const hour = new Date().getHours();
  const toggles = profile?.toggles;
  const leaveIn = v?.leave_in_minutes;
  const showLeave =
    state === "ok" && !!v && !!toggles?.walking && leaveIn != null && leaveIn <= 10 && v.screen_on && (place === "home" || (place === "unknown" && hour >= 5 && hour < 10));
  const workDash = useQuery({
    queryKey: ["dashboard", device?.device_id, "work"],
    enabled: !!device && place === "work" && !!work?.station,
    queryFn: () => api<DashboardView>(`/dashboard/${device!.device_id}?profile=work`),
    refetchInterval: 30000,
  });
  const back = place === "work" ? workDash.data : undefined;
  const remind = async () => {
    if (!v || leaveIn == null) return;
    const at = new Date(Date.now() + Math.max(0, leaveIn - 0.25) * 60000);
    await replaceScheduled("leave-", [
      { id: "leave-now", title: "C’est l’heure de partir", body: `${v.line?.code ? `${v.line.code} · ` : ""}${v.station ?? ""} · départ à ${v.next_time}`, date: at, channel: "traffic" },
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
    await replaceScheduled("lastmetro-", [{ id: "lastmetro-tonight", title: "Dernier métro dans 30 min", body: `Vers ${hm(lastMetro.getTime())} : pensez à rentrer.`, date: at, channel: "traffic" }]);
    setLastRemind(hm(at.getTime()));
  };

  // Rappel automatique (Réglages › Notifications › Dernier métro) : programmé dès que l'appli voit que vous êtes sorti
  useEffect(() => {
    if (!showLastMetro || lastRemind) return;
    loadNotifPrefs().then((p) => {
      if (p.last_metro) remindLast().catch(() => undefined);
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
  const pausedLeft = v?.pause_minutes_left ?? null;
  // Fond noir : celui choisi, ou celui de la nuit (du coucher au lever du soleil) — le bouton montre ce que l'écran affiche
  const darkSet = m.mode === "clock" ? !!device?.clock_options?.dark : !!device?.transport_dark;
  const nightDark = !!v?.sun?.night && device?.auto_dark === "sun";
  const dark = darkSet || nightDark;
  const setDark = (on: boolean) => {
    if (m.mode === "clock") {
      const o = { ...DEFAULT_CLOCK_OPTIONS, ...(device?.clock_options ?? {}), dark: on };
      m.patchDevice({ clock_options: o }, { clock_options: o });
    } else m.patchDevice({ transport_dark: on }, { transport_dark: on });
  };
  const toggleDark = () => {
    if (darkSet) return setDark(false);
    if (nightDark)
      return iosAlert("Fond noir de la nuit", "L’écran passe en fond noir du coucher au lever du soleil. Le garder blanc la nuit ?", [
        { text: "Annuler", style: "cancel" },
        { text: "Garder blanc", onPress: () => m.patchDevice({ auto_dark: "off" }, { auto_dark: "off" }) },
      ]);
    setDark(true);
  };

  // « Aujourd'hui » : les rendez-vous du jour, les anniversaires du jour, la météo ; « À venir » : la suite
  const agenda = useAgenda();
  const isToday = (t: number) => new Date(t).toDateString() === new Date().toDateString();
  const upcoming = (agenda.data?.events ?? []).filter((e) => e.end > Date.now());
  const todayEvents = upcoming.filter((e) => isToday(e.start) || (e.allDay && e.start <= Date.now())).slice(0, 4);
  const soonEvents = upcoming.filter((e) => !todayEvents.includes(e)).slice(0, 3);
  const sortedB = sortByNext(device?.birthdays ?? []);
  const bdayToday = sortedB.filter((b) => daysUntil(b) === 0);
  const nextBday = sortedB.find((b) => daysUntil(b) > 0);
  const bdayIn = nextBday ? daysUntil(nextBday) : null;
  const bdayAge = nextBday ? ageAt(nextBday, nextOccurrence(nextBday)) : null;
  const preset = m.custom ? SCREEN_PRESETS.find((x) => {
    const want = x.widgets().map((w) => `${w.type}${w.x}${w.y}${w.w}${w.h}`).sort().join("|");
    return want === (profile?.widgets ?? []).map((w) => `${w.type}${w.x}${w.y}${w.w}${w.h}`).sort().join("|");
  }) : undefined;
  const transportSub = m.custom ? (preset?.label ?? "Sur mesure") : `${m.count} transport${m.count > 1 ? "s" : ""}${profile?.station ? ` · ${profile.station.name}` : ""}`;
  const wx = v?.weather;
  const away = v?.away ?? null;
  const battery = v?.device.paired ? v.battery : undefined;

  // Une seule carte du moment, la plus utile
  type Card = { key: string; tint: string; icon: string; title: string; sub: string; full?: string; action?: { label: string; icon: string; done?: string | null; onPress?: () => void }; onPress?: () => void; onClose?: () => void };
  const cards: Card[] = [];
  if (away) cards.push({ key: "away", tint: TINT.teal, icon: "plane", title: "Bon voyage", sub: `${away.text}. L’écran se rallume tout seul.`, onPress: () => router.push("/reglages/veille?from=home") });
  if (newAlert)
    cards.push({
      key: "alert",
      tint: ALERT_COLORS[newAlert.level ?? (newAlert.kind === "travaux" ? 0 : 1)],
      icon: (newAlert.level ?? 1) >= 3 ? "octagon-x" : newAlert.kind === "travaux" ? "construction" : "triangle-alert",
      full: newAlert.full || newAlert.text,
      title: `${newAlert.kind === "travaux" ? "Travaux" : "Perturbation"}${alertLabels(newAlert) ? ` · ${alertLabels(newAlert)}` : ""}${newAlert.upcoming ? " · à venir" : ""}`,
      sub: newAlert.short || newAlert.text,
      onClose: () => dismissAlert(newAlert.id),
    });
  if (showLeave && v)
    cards.push({
      key: "leave",
      tint: colors.brandPrimary,
      icon: "footprints",
      title: leaveIn! <= 0 ? "Partez maintenant" : `Partez dans ${leaveIn} min`,
      sub: `${v.line?.code ? `${v.line.code} · ` : ""}départ à ${v.next_time} · ${v.walk.minutes} min à pied`,
      action: leaveIn! > 0 ? { label: "Me prévenir", icon: "bell", done: remindAt, onPress: remind } : undefined,
    });
  if (back && back.next_minutes != null)
    cards.push({
      key: "back",
      tint: TINT.indigo,
      icon: "house",
      title: `Rentrer · ${back.line?.code ? `${back.line.code} ` : ""}dans ${back.next_minutes} min`,
      sub: `${back.station} · départ à ${back.next_time}${back.leave_in_minutes != null ? ` · ${back.leave_in_minutes <= 0 ? "partez maintenant" : `partir dans ${back.leave_in_minutes} min`}` : ""}`,
    });
  if (showLastMetro)
    cards.push({
      key: "last",
      tint: "#1C1C1E",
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
          const next = phoneAlarmFor(m.alarms, phoneOffer.at);
          if (next) m.saveAlarms(next);
          setFollowingPhone(true);
          storage.setItem("phone_alarm_offer", "done");
          setPhoneOffer(null);
        },
      },
      onClose: () => (storage.setItem("phone_alarm_offer", "done"), setPhoneOffer(null)),
    });
  const card = cards[0];

  return (
    <View style={[s.screen, { backgroundColor: g.page, paddingTop: insets.top }]} testID="dashboard-screen">
      <View style={s.header}>
        <Pressable
          testID="screen-title"
          ref={titleRef}
          collapsable={false}
          onPress={() => titleRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setTitleMenu({ x, y, w: 264, h }))}
          style={s.titleBtn}
          hitSlop={6}
        >
          <Text style={s.title} numberOfLines={1}>
            {screenName}
          </Text>
          <Lucide name="chevron-down" size={22} color={colors.muted} />
        </Pressable>
        <PressableScale testID="open-settings" onPress={openSettings} hitSlop={10} style={[s.gear, { backgroundColor: g.card }]}>
          <Animated.View style={{ transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] }}>
            <Lucide name="settings" size={21} color={colors.onSurface} />
          </Animated.View>
        </PressableScale>
      </View>
      <PopMenu
        anchor={titleMenu}
        testID="screens-menu"
        value={device?.device_id}
        options={[...screens.map((x) => ({ value: x.id, label: x.name, sub: `Code ${x.id}` })), { value: "__add", label: "Mes écrans…", sub: "Ajouter, renommer", icon: "monitor-smartphone" }]}
        onClose={() => setTitleMenu(null)}
        onSelect={(id) => {
          setTitleMenu(null);
          if (id === "__add") router.push("/reglages/objets?from=home");
          else if (id !== device?.device_id) switchDevice(String(id));
        }}
      />

      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
        testID="dashboard-scroll"
      >
        {card ? (
          <Appear key={card.key} delay={0}>
            <Pressable
              onPress={card.full ? () => setInfo(card) : card.onPress}
              disabled={!card.onPress && !card.full}
              style={[s.card, { backgroundColor: card.tint }]}
              testID={`moment-${card.key}`}
            >
              <Lucide name={card.icon as any} size={21} color="#FFFFFF" />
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
                <Pressable testID="dismiss-traffic-alert-button" style={s.dismissBtn} onPress={card.onClose} hitSlop={8}>
                  <Lucide name="x" size={20} color="#FFFFFF" />
                </Pressable>
              ) : null}
            </Pressable>
          </Appear>
        ) : null}

        <Tip
          id="dashboard-roles"
          icon="monitor-smartphone"
          text="En haut, ce qu’affiche votre écran au mur, à l’identique. Transport et Horloge règlent l’écran ; la roue crantée règle l’appli (compte, apparence, alertes)."
        />
        <View style={s.sectionHead}>
          <Lucide name="monitor" size={15} color={colors.muted} />
          <Text style={s.sectionHeadText}>{t("Sur votre écran")}</Text>
        </View>
        <Appear delay={60}>
          <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: slide }] }}>
            <EinkPreview
              showPicture
              frameRef={previewRef}
              view={v}
              fallback={{ station: profile?.station?.name, line: profile?.line, direction: profile?.both_directions ? null : profile?.direction }}
              unavailableStatus={rec?.status}
            />
          </Animated.View>
          <View style={s.dots}>
            {(["transport", "clock"] as DisplayMode[]).map((x) => (
              <View key={x} style={[s.dot, { backgroundColor: x === m.mode ? colors.onSurface : colors.border }]} />
            ))}
          </View>
          <View style={s.tipRow}>
            <View style={s.tip}>
              <Text style={s.tipText} numberOfLines={1} testID="dashboard-tip">
                {t(m.mode === "transport" ? "Balayez vers la gauche pour l’horloge" : "Balayez vers la droite pour les départs")}
              </Text>
              {v?.demo ? (
                <Pressable testID="demo-why" onPress={() => router.push("/reglages/serveur?from=home")} hitSlop={8}>
                  <DemoLabel />
                </Pressable>
              ) : null}
            </View>
            <Pressable testID="share-preview-row" onPress={sharePreview} hitSlop={10} style={s.share}>
              {shareMsg ? <Text style={s.tipText}>{shareMsg}</Text> : <Lucide name="share" size={16} color={colors.brandPrimary} />}
            </Pressable>
          </View>
        </Appear>

        <Appear delay={110}>
          <Segmented<DisplayMode>
            testID="mode-switch"
            value={m.mode}
            onChange={(x) => m.setScreen(x, m.clockStyle)}
            options={[
              { value: "transport", label: "Transport" },
              { value: "clock", label: "Horloge" },
            ]}
          />
        </Appear>

        {rec ? (
          <View style={[s.status, { backgroundColor: g.card }]} testID={`dashboard-state-${state}`}>
            {state === "network" ? <ActivityIndicator color={colors.muted} /> : <Lucide name={rec.icon as any} size={20} color={colors.muted} />}
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={s.statusTitle}>{rec.title}</Text>
              <Text style={s.statusDesc}>{state === "network" ? netDesc : rec.desc}</Text>
            </View>
          </View>
        ) : null}

        <Appear delay={135}>
          <View style={s.tiles}>
            <ScreenTile
              testID="tile-transport"
              icon="train-front"
              tint={TINT.blue}
              title="Transport"
              sub={transportSub}
              live={m.mode === "transport"}
              onPress={() => router.push("/reglages/transport?from=home")}
            />
            <ScreenTile
              testID="tile-clock"
              icon="clock"
              tint={TINT.orange}
              title="Horloge"
              sub={CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? ""}
              live={m.mode === "clock"}
              onPress={() => router.push("/reglages/horloge?from=home")}
            />
          </View>
          <PressableScale testID="open-departures" onPress={() => router.push("/departs")} scaleTo={0.98} style={[s.allRow, { backgroundColor: g.card }]}>
            <View style={[s.allIcon, { backgroundColor: TINT.teal }]}>
              <Lucide name="map-pin" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.allTitle}>{t("Gérer mes départs")}</Text>
              <Text style={s.allSub} numberOfLines={1}>
                {profile?.station?.name ? `${profile.station.name}${(profile.extras ?? []).length ? ` + ${(profile.extras ?? []).length} ${t((profile.extras ?? []).length > 1 ? "autres lignes" : "autre ligne")}` : ""}` : t("Domicile, travail, lignes")}
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.muted} />
          </PressableScale>
          <PressableScale testID="open-screen-settings" onPress={() => router.push("/mon-ecran")} scaleTo={0.98} style={[s.allRow, { backgroundColor: g.card }]}>
            <View style={[s.allIcon, { backgroundColor: TINT.gray }]}>
              <Lucide name="sliders-horizontal" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.allTitle}>{t("Tous les réglages de l’écran")}</Text>
              <Text style={s.allSub} numberOfLines={1}>
                {t("Affichage, réveils, son, photo, batterie…")}
              </Text>
            </View>
            <Lucide name="chevron-right" size={18} color={colors.muted} />
          </PressableScale>
        </Appear>

        <Appear delay={160}>
          <View style={s.quick}>
            <QuickButton testID="quick-message" icon="message-square" label={v?.message?.text ? "Message ✓" : "Message"} on={!!v?.message?.text} onPress={() => router.push("/reglages/message?from=home")} />
            <QuickButton
              testID="quick-pause"
              icon={pausedLeft != null ? "play" : "pause"}
              label={pausedLeft != null ? `Reprendre` : "Pause 1 h"}
              on={pausedLeft != null}
              onPress={() => m.pause(pausedLeft != null ? 0 : 60)}
            />
            <QuickButton testID="quick-alarm" icon="alarm-clock" label={firstAlarm ? `Réveil ${firstAlarm.time}` : "Réveil"} on={alarmOn} onPress={toggleAlarm} onLongPress={() => router.push("/reglages/reveils?from=home")} />
            <QuickButton testID="quick-dark" icon="moon" label="Fond noir" on={dark} onPress={toggleDark} />
          </View>
        </Appear>

        <View style={[s.sectionHead, { marginTop: 22 }]}>
          <Lucide name="smartphone" size={15} color={colors.muted} />
          <Text style={s.sectionHeadText}>{t("Sur votre téléphone")}</Text>
        </View>
        <Appear delay={185}>
          <View style={s.phoneGrid}>
            <PhoneCard
              testID="phone-leave"
              icon="bell-ring"
              tint={colors.brandPrimary}
              title={t("Me prévenir")}
              sub={remindAt ? `${t("à")} ${remindAt}` : v?.next_time ? `${t("départ")} ${v.next_time}` : t("quand partir")}
              on={!!remindAt}
              onPress={remindAt || leaveIn == null ? () => router.push("/reglages/notifications?from=home") : remind}
            />
            <PhoneCard testID="phone-alerts" icon="triangle-alert" tint={TINT.red} title={t("Alertes trafic")} sub={t("matin et veille")} onPress={() => router.push("/reglages/notifications?from=home")} />
            <PhoneCard testID="phone-widgets" icon="layout-dashboard" tint={TINT.indigo} title={t("Widgets")} sub={t("écran d’accueil")} onPress={() => router.push("/widgets")} />
            <PhoneCard testID="phone-alarms" icon="alarm-clock" tint={TINT.orange} title={t("Réveils")} sub={t("liés au téléphone")} onPress={() => router.push("/reglages/reveils?from=home")} />
          </View>
        </Appear>

        <Appear delay={210}>
          <Text style={s.sectionTitle}>{t("Aujourd’hui")}</Text>
          <View style={[s.list, { backgroundColor: g.card }]}>
            {!agenda.data?.linked ? (
              <TodayRow testID="today-agenda" icon="calendar-days" tint={TINT.pink} label="Relier mon agenda" onPress={() => router.push("/reglages/agenda?from=home")} />
            ) : todayEvents.length ? (
              todayEvents.map((e, i) => (
                <TodayRow
                  key={`${e.title}-${e.start}`}
                  testID={i === 0 ? "today-agenda" : `today-agenda-${i}`}
                  icon="calendar-days"
                  tint={TINT.pink}
                  bar={e.color}
                  label={`${e.allDay ? "" : `${hm(e.start)} · `}${e.title}`}
                  value={e.allDay ? "journée" : e.start <= Date.now() ? "en cours" : inMinutes(e.start)}
                  onPress={() => router.push("/reglages/agenda?from=home")}
                />
              ))
            ) : (
              <TodayRow testID="today-agenda" icon="calendar-days" tint={TINT.pink} label="Rien de prévu aujourd’hui" onPress={() => router.push("/reglages/agenda?from=home")} />
            )}
            {bdayToday.map((b) => (
              <TodayRow
                key={b.name}
                testID="today-birthday"
                icon="cake"
                tint={TINT.purple}
                label={`${b.name}${ageAt(b, nextOccurrence(b)) ? ` a ${ageAt(b, nextOccurrence(b))} ans` : " fête son anniversaire"}`}
                value="aujourd’hui"
                onPress={() => router.push("/reglages/anniversaires?from=home")}
              />
            ))}
            {wx ? (
              <TodayRow
                testID="today-weather"
                icon={weatherIcon(wx.weather_code)}
                tint={TINT.orange}
                label={`${Math.round(wx.temperature)}°${wx.precip ? ` · ${wx.precip.toLowerCase()}` : ""}`}
                value={wx.day ? `${wx.day.min}° / ${wx.day.max}°` : undefined}
                last
              />
            ) : null}
          </View>
        </Appear>

        {soonEvents.length || nextBday ? (
          <Appear delay={250}>
            <Text style={s.sectionTitle}>{t("À venir")}</Text>
            <View style={[s.list, { backgroundColor: g.card }]}>
              {soonEvents.map((e, i) => (
                <TodayRow
                  key={`${e.title}-${e.start}`}
                  testID={`soon-agenda-${i}`}
                  icon="calendar"
                  tint={TINT.pink}
                  bar={e.color}
                  label={e.title}
                  value={dayLabel(e.start, e.allDay)}
                  onPress={() => router.push("/reglages/agenda?from=home")}
                  last={!nextBday && i === soonEvents.length - 1}
                />
              ))}
              {nextBday ? (
                <TodayRow
                  testID="soon-birthday"
                  icon="cake"
                  tint={TINT.purple}
                  label={`${nextBday.name}${bdayAge ? ` · ${bdayAge} ans` : ""}`}
                  value={bdayIn != null ? whenLabel(bdayIn).toLowerCase() : undefined}
                  onPress={() => router.push("/reglages/anniversaires?from=home")}
                  last
                />
              ) : null}
            </View>
          </Appear>
        ) : null}
      </ScrollView>
      <Sheet visible={!!info} title={info?.title ?? ""} onClose={() => setInfo(null)} testID="moment-sheet">
        {info ? (
          <View style={{ gap: 14, paddingBottom: 8 }}>
            {newAlert && info.title.startsWith(newAlert.kind === "travaux" ? "Travaux" : "Perturbation") ? (
              <View style={[s.levelPill, { backgroundColor: info.tint }]}>
                <Lucide name={info.icon as any} size={15} color="#FFFFFF" />
                <Text style={s.levelText}>{t(ALERT_LEVEL_LABEL[newAlert.level ?? 1])}</Text>
              </View>
            ) : null}
            <Text style={s.infoText} selectable>
              {info.full}
            </Text>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

// Heure habituelle du dernier métro parisien : vers 0 h 40 en semaine, 1 h 40 les nuits de vendredi et samedi
function lastMetroTime(now: Date) {
  const base = new Date(now);
  if (base.getHours() < 5) base.setDate(base.getDate() - 1); // après minuit : la nuit d'hier
  const weekendNight = base.getDay() === 5 || base.getDay() === 6;
  const t = new Date(base);
  t.setDate(t.getDate() + 1);
  t.setHours(weekendNight ? 1 : 0, 40, 0, 0);
  return t;
}

const WD = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
function dayLabel(t: number, allDay: boolean) {
  const d = new Date(t);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = d.toDateString() === tomorrow.toDateString() ? "demain" : `${WD[d.getDay()]} ${d.getDate()}`;
  return allDay ? day : `${day} ${hm(t)}`;
}

// Grande tuile de réglage de l'écran (Transport, Horloge) : la teinte de l'icône, ce qui est réglé, « À l'écran »
function ScreenTile({ icon, tint, title, sub, live, onPress, testID }: { icon: string; tint: string; title: string; sub: string; live: boolean; onPress: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <PressableScale testID={testID} onPress={onPress} scaleTo={0.96} style={[s.tile, { backgroundColor: g.card }]}>
      <View style={s.tileTop}>
        <View style={[s.tileIcon, { backgroundColor: tint }]}>
          <Lucide name={icon as any} size={19} color="#FFFFFF" />
        </View>
        {live ? (
          <View style={[s.live, { backgroundColor: tint }]}>
            <Text style={s.liveText}>{t("À l’écran")}</Text>
          </View>
        ) : (
          <Lucide name="chevron-right" size={18} color={colors.muted} />
        )}
      </View>
      <Text style={s.tileTitle}>{t(title)}</Text>
      <Text style={s.tileSub} numberOfLines={1}>
        {sub}
      </Text>
    </PressableScale>
  );
}

function inMinutes(t: number) {
  const m = Math.round((t - Date.now()) / 60000);
  if (m <= 0) return "maintenant";
  if (m < 60) return `dans ${m} min`;
  const h = Math.floor(m / 60);
  return `dans ${h} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}` : ""}`;
}

// Entrée douce : chaque bloc arrive en fondu, légèrement de bas en haut, l'un après l'autre
function Appear({ children, delay }: { children: React.ReactNode; delay: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [a, delay]);
  return <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>{children}</Animated.View>;
}

// Bouton rond, comme le centre de contrôle d'iPhone : plein (couleur de l'appli) quand c'est activé
function QuickButton({ icon, label, on, onPress, onLongPress, testID }: { icon: string; label: string; on: boolean; onPress: () => void; onLongPress?: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const a = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: on ? 1 : 0, duration: 200, useNativeDriver: false }).start();
  }, [on, a]);
  const bg = a.interpolate({ inputRange: [0, 1], outputRange: [g.card, colors.brandPrimary] });
  return (
    <PressableScale testID={testID} onPress={onPress} onLongPress={onLongPress} style={s.quickCell} scaleTo={0.9}>
      <Animated.View style={[s.quickCircle, { backgroundColor: bg }]}>
        <Lucide name={icon as any} size={24} color={on ? colors.onBrandPrimary : colors.onSurface} />
      </Animated.View>
      <Text style={s.quickLabel} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

function PhoneCard({ icon, tint, title, sub, on, onPress, testID }: { icon: string; tint: string; title: string; sub: string; on?: boolean; onPress: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <PressableScale testID={testID} onPress={onPress} scaleTo={0.96} style={[s.phoneCard, { backgroundColor: on ? tint : g.card }]}>
      <View style={[s.phoneIcon, { backgroundColor: on ? "rgba(255,255,255,0.25)" : tint }]}>
        <Lucide name={icon as any} size={17} color="#FFFFFF" />
      </View>
      <Text style={[s.phoneTitle, on && { color: "#FFFFFF" }]} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[s.phoneSub, on && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={1}>
        {sub}
      </Text>
    </PressableScale>
  );
}

function TodayRow({ icon, tint, label, value, onPress, last, testID, bar }: { icon: string; tint: string; label: string; value?: string; onPress?: () => void; last?: boolean; testID: string; bar?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }: { pressed: boolean }) => [s.today, !last && s.todayLine, pressed && onPress ? { backgroundColor: colors.surfaceTertiary } : null]}>
      {bar ? <View style={[s.todayBar, { backgroundColor: bar }]} /> : null}
      <Lucide name={icon as any} size={20} color={bar || tint} />
      <Text style={s.todayLabel} numberOfLines={1}>
        {t(label)}
      </Text>
      {value ? <Text style={s.todayValue}>{value}</Text> : null}
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1 },
  header: { minHeight: 58, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  titleBtn: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  title: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -0.8, color: c.onSurface, flexShrink: 1 },
  gear: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: 16, gap: 14 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 17, color: "#FFFFFF" },
  cardSub: { fontFamily: fonts.regular, fontSize: 13, color: "#FFFFFF" },
  cardBtn: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 11, height: 32 },
  cardBtnText: { fontFamily: fonts.semibold, fontSize: 13 },
  dismissBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, paddingTop: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4, marginTop: 10, marginBottom: -4 },
  sectionHeadText: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.6 },
  phoneGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  phoneCard: { width: "48%", flexGrow: 1, borderRadius: 18, padding: 14, gap: 4 },
  phoneIcon: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  phoneTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  phoneSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  todayBar: { position: "absolute", left: 0, top: 10, bottom: 10, width: 4, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  levelPill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5 },
  levelText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFFFFF" },
  infoText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23, color: c.onSurface },
  tipRow: { height: 30, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tip: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  tipText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, flexShrink: 1 },
  share: { height: 30, minWidth: 30, alignItems: "flex-end", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
  statusTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  statusDesc: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  tiles: { flexDirection: "row", gap: 12 },
  tile: { flex: 1, borderRadius: 18, padding: 14, gap: 2, minHeight: 108 },
  tileTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  tileIcon: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  live: { borderRadius: 10, paddingHorizontal: 8, height: 20, alignItems: "center", justifyContent: "center" },
  liveText: { fontFamily: fonts.semibold, fontSize: 11, color: "#FFFFFF" },
  tileTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  tileSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  allRow: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, paddingHorizontal: 14, minHeight: 58 },
  allIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  allTitle: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  allSub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  quick: { flexDirection: "row", justifyContent: "space-between", paddingTop: 4 },
  quickCell: { width: "24%", alignItems: "center", gap: 7 },
  quickCircle: { width: 62, height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center" },
  quickLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  sectionTitle: { paddingHorizontal: 16, paddingBottom: 6, paddingTop: 4, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  list: { borderRadius: 12, overflow: "hidden" },
  today: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  todayLine: { borderBottomWidth: 1, borderBottomColor: c.divider },
  todayLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  todayValue: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
}));
