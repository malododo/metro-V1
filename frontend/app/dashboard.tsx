// Accueil « calme » : une seule carte du moment (Partez, Rentrer, perturbation…), l'aperçu de l'écran (balayez pour
// passer d'un écran à l'autre), Transport / Horloge, 4 boutons ronds et la journée. Les réglages : roue crantée.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { hm } from "@/src/agenda";
import { alertLabels, api, DashboardView, DEFAULT_CLOCK_OPTIONS, DisplayMode, switchDevice, useMyDevices, weatherIcon } from "@/src/api";
import { ageAt, daysUntil, nextOccurrence, sortByNext, whenLabel } from "@/src/birthdays";
import { EinkPreview } from "@/src/components/EinkPreview";
import { PopMenu, TINT, useGrouped } from "@/src/components/IosList";
import { DemoLabel, PressableScale, PrimaryButton, Segmented } from "@/src/components/ui";
import { loadNotifPrefs, replaceScheduled } from "@/src/notify";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { usePlace } from "@/src/usePlace";
import { useAgenda } from "@/src/usePhone";

type UiState = "ok" | "no_metro" | "offline" | "nowifi" | "network";

const RECOVERY: Record<Exclude<UiState, "ok">, { title: string; desc: string; status: string }> = {
  no_metro: { title: "Aucun départ trouvé", desc: "Aucun départ dans cette direction.\nRéessayez dans un moment.", status: "Aucune information de départ" },
  offline: { title: "Écran hors ligne", desc: "Impossible de joindre votre écran.\nVérifiez qu’il est allumé et à proximité.", status: "Aperçu en pause · Écran hors ligne" },
  nowifi: { title: "Pas de Wi‑Fi", desc: "Votre écran n’est pas connecté au Wi‑Fi.\nVérifiez votre réseau, puis réessayez.", status: "Aperçu en pause · Pas de Wi‑Fi" },
  network: { title: "Pas de connexion", desc: "Votre téléphone est hors ligne.\nVérifiez votre connexion, puis réessayez.", status: "Aperçu indisponible · Hors connexion" },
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
  const newAlert = seenAlerts ? v?.alerts?.find((a) => !seenAlerts.includes(a.id)) : undefined;

  // Balayer l'aperçu : écran suivant / précédent (comme les pages de l'écran d'accueil d'iPhone)
  const slide = useRef(new Animated.Value(0)).current;
  const go = async (dir: number) => {
    if (screens.length < 2 || cur < 0) return;
    const next = screens[(cur + dir + screens.length) % screens.length];
    Animated.timing(slide, { toValue: -dir * 40, duration: 120, useNativeDriver: true }).start(async () => {
      slide.setValue(dir * 40);
      await switchDevice(next.id);
      Animated.spring(slide, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
    });
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, gs) => screens.length > 1 && Math.abs(gs.dx) > 18 && Math.abs(gs.dx) > Math.abs(gs.dy) * 1.6,
        onPanResponderRelease: (_e, gs) => {
          if (gs.dx < -50) go(1);
          else if (gs.dx > 50) go(-1);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screens.length, cur],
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
    refetchInterval: 60000,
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
  const dark = m.mode === "clock" ? !!device?.clock_options?.dark : !!device?.transport_dark;
  const toggleDark = () => {
    if (m.mode === "clock") {
      const o = { ...DEFAULT_CLOCK_OPTIONS, ...(device?.clock_options ?? {}), dark: !dark };
      m.patchDevice({ clock_options: o }, { clock_options: o });
    } else m.patchDevice({ transport_dark: !dark }, { transport_dark: !dark });
  };

  // « Aujourd'hui » : le prochain rendez-vous, l'anniversaire qui vient, la météo
  const agenda = useAgenda();
  const nextEvent = agenda.data?.events.find((e) => e.end > Date.now());
  const isToday = (t: number) => new Date(t).toDateString() === new Date().toDateString();
  const nextBday = sortByNext(device?.birthdays ?? [])[0];
  const bdayIn = nextBday ? daysUntil(nextBday) : null;
  const bdayAge = nextBday ? ageAt(nextBday, nextOccurrence(nextBday)) : null;
  const wx = v?.weather;
  const away = v?.away ?? null;
  const battery = v?.device.paired ? v.battery : undefined;

  // Une seule carte du moment, la plus utile
  type Card = { key: string; tint: string; icon: string; title: string; sub: string; action?: { label: string; icon: string; done?: string | null; onPress?: () => void }; onPress?: () => void; onClose?: () => void };
  const cards: Card[] = [];
  if (away) cards.push({ key: "away", tint: TINT.teal, icon: "plane", title: "Bon voyage", sub: `${away.text}. L’écran se rallume tout seul.`, onPress: () => router.push("/reglages/veille?from=home") });
  if (newAlert)
    cards.push({
      key: "alert",
      tint: TINT.orange,
      icon: "triangle-alert",
      title: `${newAlert.kind === "travaux" ? "Travaux" : "Perturbation"}${alertLabels(newAlert) ? ` · ${alertLabels(newAlert)}` : ""}${newAlert.upcoming ? " · à venir" : ""}`,
      sub: newAlert.text,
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
        <PressableScale testID="open-settings" onPress={() => router.push("/settings")} hitSlop={10} style={[s.gear, { backgroundColor: g.card }]}>
          <Lucide name="settings" size={21} color={colors.onSurface} />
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
            <Pressable onPress={card.onPress} disabled={!card.onPress} style={[s.card, { backgroundColor: card.tint }]} testID={`moment-${card.key}`}>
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

        <Appear delay={60}>
          <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: slide }] }}>
            <EinkPreview
              frameRef={previewRef}
              view={v}
              fallback={{ station: profile?.station?.name, line: profile?.line, direction: profile?.both_directions ? null : profile?.direction }}
              unavailableStatus={rec?.status}
            />
          </Animated.View>
          {screens.length > 1 ? (
            <View style={s.dots}>
              {screens.map((x, i) => (
                <View key={x.id} style={[s.dot, { backgroundColor: i === cur ? colors.onSurface : colors.border }]} />
              ))}
            </View>
          ) : null}
          <View style={s.tipRow}>
            <View style={s.tip}>
              <Text style={s.tipText} numberOfLines={1} testID="dashboard-tip">
                {screens.length > 1 ? "Balayez l’aperçu pour changer d’écran" : "Tirez pour actualiser"}
              </Text>
              {v?.demo ? <DemoLabel /> : null}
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
          <View style={s.recovery} testID={`dashboard-state-${state}`}>
            <Text style={s.recTitle}>{rec.title}</Text>
            <Text style={s.recDesc}>{rec.desc}</Text>
            <PrimaryButton testID="dashboard-retry-button" label="Réessayer" loading={refreshing} onPress={refresh} />
          </View>
        ) : null}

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

        <Appear delay={210}>
          <Text style={s.sectionTitle}>Aujourd’hui</Text>
          <View style={[s.list, { backgroundColor: g.card }]}>
            <TodayRow
              testID="today-agenda"
              icon="calendar-days"
              tint={TINT.pink}
              label={
                !agenda.data?.linked
                  ? "Relier mon agenda"
                  : nextEvent
                    ? `${nextEvent.allDay ? "" : `${hm(nextEvent.start)} · `}${nextEvent.title}`
                    : "Rien de prévu"
              }
              value={nextEvent && !isToday(nextEvent.start) ? "demain" : nextEvent && !nextEvent.allDay ? inMinutes(nextEvent.start) : undefined}
              onPress={() => router.push("/reglages/agenda?from=home")}
            />
            <TodayRow
              testID="today-birthday"
              icon="cake"
              tint={TINT.purple}
              label={nextBday ? (bdayIn === 0 ? `${nextBday.name}${bdayAge ? ` a ${bdayAge} ans` : " fête son anniversaire"}` : nextBday.name) : "Ajouter un anniversaire"}
              value={nextBday && bdayIn != null ? whenLabel(bdayIn).toLowerCase() : undefined}
              onPress={() => router.push("/reglages/anniversaires?from=home")}
            />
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
      </ScrollView>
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

function TodayRow({ icon, tint, label, value, onPress, last, testID }: { icon: string; tint: string; label: string; value?: string; onPress?: () => void; last?: boolean; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }: { pressed: boolean }) => [s.today, !last && s.todayLine, pressed && onPress ? { backgroundColor: colors.surfaceTertiary } : null]}>
      <Lucide name={icon as any} size={20} color={tint} />
      <Text style={s.todayLabel} numberOfLines={1}>
        {label}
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
  tipRow: { height: 30, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tip: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  tipText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, flexShrink: 1 },
  share: { height: 30, minWidth: 30, alignItems: "flex-end", justifyContent: "center" },
  recovery: { paddingTop: 10, gap: 12 },
  recTitle: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, textAlign: "center" },
  recDesc: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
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
