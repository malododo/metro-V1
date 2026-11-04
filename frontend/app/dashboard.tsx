// Accueil : le nom de l'écran (balayez l'aperçu pour passer d'un écran à l'autre), l'aperçu, le mode,
// puis les réglages rangés par thème, comme dans Réglages d'iPhone.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { hm } from "@/src/agenda";
import { alertLabels, api, CLOCK_STYLES, DashboardView, DisplayMode, switchDevice, useMyDevices } from "@/src/api";
import { daysUntil, sortByNext, whenLabel } from "@/src/birthdays";
import { AppearanceRow, VersionRow } from "@/src/components/AppRows";
import { EinkPreview } from "@/src/components/EinkPreview";
import { Group, PopMenu, Row, TINT, useGrouped } from "@/src/components/IosList";
import { DemoLabel, PrimaryButton, Segmented } from "@/src/components/ui";
import { replaceScheduled } from "@/src/notify";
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

  // Valeurs résumées à droite de chaque ligne
  const transportValue = m.custom ? "Sur mesure" : `${m.count} transport${m.count > 1 ? "s" : ""}`;
  const clockValue = CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? "";
  const scheduleValue = m.schedule.enabled ? `${m.schedule.start}–${m.schedule.end}` : "Non";
  const on = m.alarms.filter((a) => a.enabled);
  const alarmValue = on.length === 0 ? "Aucun" : on.length === 1 ? on[0].time : `${on.length} actifs`;
  const msg = v?.message ?? device?.message;
  const pausedLeft = v?.pause_minutes_left ?? null;
  const sleepValue = v?.away ? "En voyage" : pausedLeft != null ? `Pause ${pausedLeft} min` : toggles?.screen === false ? "Écran éteint" : "Non";
  const d = v?.device;
  const battery = v?.device.paired ? v.battery : undefined;
  const FONT_LABEL: Record<string, string> = { helvetica: "Helvetica", moderne: "Moderne", classique: "Classique", machine: "Tableau", lucida: "Lucida" };
  const SHAPE_LABEL: Record<string, string> = { barres: "Barres", jauge: "Jauge", chiffres: "Chiffres", anneau: "Anneau" };
  const RING: Record<string, string> = { bips: "Bips", carillon: "Carillon", oiseaux: "Oiseaux", montee: "Montée", quai: "Quai", pulsation: "Pulsation" };

  // Agenda et anniversaires : le prochain, en une ligne
  const agenda = useAgenda();
  const nextEvent = agenda.data?.events.find((e) => e.end > Date.now());
  const isToday = (t: number) => new Date(t).toDateString() === new Date().toDateString();
  const agendaSub = !agenda.data?.linked
    ? undefined
    : nextEvent
      ? `${isToday(nextEvent.start) ? "" : new Date(nextEvent.start).toDateString() === new Date(Date.now() + 86400000).toDateString() ? "Demain " : ""}${nextEvent.allDay ? "" : `${hm(nextEvent.start)} · `}${nextEvent.title}`
      : "Rien de prévu";
  const nextBday = sortByNext(device?.birthdays ?? [])[0];
  const bdayValue = nextBday ? `${nextBday.name} · ${whenLabel(daysUntil(nextBday)).toLowerCase()}` : "Ajouter";
  const away = v?.away ?? null;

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
      </View>
      <PopMenu
        anchor={titleMenu}
        testID="screens-menu"
        value={device?.device_id}
        options={[...screens.map((x) => ({ value: x.id, label: x.name, sub: `Code ${x.id}` })), { value: "__add", label: "Mes écrans…", sub: "Ajouter, renommer", icon: "monitor-smartphone" }]}
        onClose={() => setTitleMenu(null)}
        onSelect={(id) => {
          setTitleMenu(null);
          if (id === "__add") router.push("/reglages/objets");
          else if (id !== device?.device_id) switchDevice(String(id));
        }}
      />

      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
        testID="dashboard-scroll"
      >
        {away ? (
          <Pressable style={[s.banner, { backgroundColor: TINT.teal }]} testID="away-banner" onPress={() => router.push("/reglages/veille")}>
            <Lucide name="plane" size={20} color="#FFFFFF" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>Bon voyage</Text>
              <Text style={s.bannerSub}>{away.text}. L’écran se rallume tout seul.</Text>
            </View>
          </Pressable>
        ) : null}

        {newAlert ? (
          <View style={s.trafficBanner} testID="new-traffic-alert-banner">
            <Lucide name="triangle-alert" size={20} color={colors.onWarning} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>
                {newAlert.kind === "travaux" ? "Travaux" : "Perturbation"}
                {alertLabels(newAlert) ? ` · ${alertLabels(newAlert)}` : ""}
                {newAlert.upcoming ? " · à venir" : ""}
              </Text>
              <Text style={s.bannerSub} numberOfLines={3}>
                {newAlert.text}
              </Text>
            </View>
            <Pressable testID="dismiss-traffic-alert-button" style={s.dismissBtn} onPress={() => dismissAlert(newAlert.id)}>
              <Lucide name="x" size={20} color={colors.onWarning} />
            </Pressable>
          </View>
        ) : null}

        {battery?.low && battery.level != null ? (
          <Pressable style={[s.trafficBanner, { alignItems: "center" }]} testID="low-battery-banner" onPress={() => router.push("/reglages/batterie")}>
            <Lucide name="battery-low" size={20} color={colors.onWarning} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>Batterie à {battery.level} %</Text>
              <Text style={s.bannerSub}>Rechargez l’objet bientôt. Il espace déjà ses mises à jour pour tenir.</Text>
            </View>
          </Pressable>
        ) : null}

        {showLeave && v ? (
          <View style={[s.banner, { backgroundColor: colors.brandPrimary }]} testID="leave-now-banner">
            <Lucide name="footprints" size={20} color={colors.onBrandPrimary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>{leaveIn! <= 0 ? "Partez maintenant" : `Partir dans ${leaveIn} min`}</Text>
              <Text style={s.bannerSub}>
                {v.line?.code ? `${v.line.code} · ` : ""}départ à {v.next_time} · {v.walk.minutes} min à pied
              </Text>
            </View>
            {leaveIn! > 0 ? (
              <Pressable testID="leave-remind" onPress={remindAt ? undefined : remind} style={s.bannerBtn} hitSlop={6}>
                <Lucide name={remindAt ? "bell-ring" : "bell"} size={15} color={colors.brandPrimary} />
                <Text style={[s.bannerBtnText, { color: colors.brandPrimary }]}>{remindAt ? remindAt : "Me prévenir"}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {back && back.next_minutes != null ? (
          <View style={[s.banner, { backgroundColor: TINT.indigo }]} testID="go-home-card">
            <Lucide name="house" size={20} color="#FFFFFF" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>
                Rentrer · {back.line?.code ? `${back.line.code} ` : ""}dans {back.next_minutes} min
              </Text>
              <Text style={s.bannerSub}>
                {back.station} · départ à {back.next_time}
                {back.leave_in_minutes != null ? ` · ${back.leave_in_minutes <= 0 ? "partez maintenant" : `partir dans ${back.leave_in_minutes} min`}` : ""}
              </Text>
            </View>
          </View>
        ) : null}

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
              {screens.length > 1 ? "Balayez l’aperçu pour changer d’écran" : "Tirer pour actualiser"}
            </Text>
            {v?.demo ? <DemoLabel /> : null}
          </View>
          <Pressable testID="share-preview-row" onPress={sharePreview} hitSlop={10} style={s.share}>
            {shareMsg ? <Text style={s.tipText}>{shareMsg}</Text> : <Lucide name="share" size={16} color={colors.brandPrimary} />}
          </Pressable>
        </View>

        <Segmented<DisplayMode>
          testID="mode-switch"
          value={m.mode}
          onChange={(x) => m.setScreen(x, m.clockStyle)}
          options={[
            { value: "transport", label: "Transport" },
            { value: "clock", label: "Horloge" },
          ]}
        />

        {rec ? (
          <View style={s.recovery} testID={`dashboard-state-${state}`}>
            <Text style={s.recTitle}>{rec.title}</Text>
            <Text style={s.recDesc}>{rec.desc}</Text>
            <PrimaryButton testID="dashboard-retry-button" label="Réessayer" loading={refreshing} onPress={refresh} />
          </View>
        ) : null}

        <Group title="Écran">
          <Row testID="row-transport" icon="train-front" tint={TINT.blue} label="Transport" value={transportValue} onPress={() => router.push("/reglages/transport")} />
          <Row testID="row-clock" icon="clock" tint={TINT.orange} label="Horloge" value={clockValue} onPress={() => router.push("/reglages/horloge")} />
          <Row testID="row-schedule" icon="calendar-clock" tint={TINT.purple} label="Selon l’heure" value={scheduleValue} onPress={() => router.push("/reglages/planning")} />
          <Row testID="row-screen-look" icon="rectangle-horizontal" tint={TINT.gray} label="Affichage" value={FONT_LABEL[device?.screen_font ?? "helvetica"]} onPress={() => router.push("/reglages/ecran")} />
          <Row testID="row-sleep" icon="moon" tint={TINT.indigo} label="Veille" value={sleepValue} onPress={() => router.push("/reglages/veille")} />
        </Group>

        <Group title="Au quotidien">
          <Row testID="journey-settings-row" icon="map-pin" tint={TINT.teal} label="Trajets" value={profile?.station?.name ?? "À choisir"} onPress={() => router.push("/reglages/trajets")} />
          <Row testID="row-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" sub={agendaSub} value={agenda.data?.linked ? undefined : "Relier"} onPress={() => router.push("/reglages/agenda")} />
          <Row testID="row-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={bdayValue} onPress={() => router.push("/reglages/anniversaires")} />
          <Row testID="row-message" icon="message-square" tint={TINT.green} label="Messages" value={msg?.text ? msg.text : "Aucun"} onPress={() => router.push("/reglages/message")} />
        </Group>

        <Group title="Réveil et son">
          <Row testID="row-alarms" icon="alarm-clock" tint={TINT.red} label="Réveils" value={alarmValue} onPress={() => router.push("/reglages/reveils")} />
          <Row testID="row-sound" icon="volume-2" tint={TINT.orange} label="Son" value={RING[device?.sound?.ringtone ?? "bips"]} onPress={() => router.push("/reglages/son")} />
        </Group>

        {v?.alerts?.length ? (
          <Group title="Info trafic" testID="traffic-alerts-card">
            {v.alerts.slice(0, 3).map((a, i) => (
              <Row
                key={a.id ?? i}
                testID={`traffic-alert-${i}`}
                icon="triangle-alert"
                tint={TINT.orange}
                label={`${a.kind === "travaux" ? "Travaux" : "Perturbation"}${alertLabels(a) ? ` · ${alertLabels(a)}` : ""}${a.upcoming ? " · à venir" : ""}`}
                sub={a.text}
              />
            ))}
          </Group>
        ) : null}

        <Group title="Objet">
          <Row
            testID="device-status-card"
            icon={!d?.paired ? "monitor" : d?.wifi_ok === false || state === "offline" ? "wifi-off" : "monitor-check"}
            tint={d?.paired && state !== "offline" ? TINT.green : TINT.gray}
            label={!d?.paired ? "Pas encore relié" : state === "offline" ? "Hors ligne" : d?.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté"}
            sub={!d?.paired ? `Code ${device?.device_id ?? "—"} · programme, QR code, mise à jour` : `Mis à jour ${ago(d?.last_seen ?? null)} · code, mise à jour, bouton`}
            badge={device?.firmware_latest != null && (device.firmware_version ?? 0) < device.firmware_latest && !device.firmware_update ? 1 : undefined}
            onPress={() => router.push("/reglages/objet")}
          />
          <Row
            testID="row-battery"
            icon={(d?.battery_level ?? 100) < 20 ? "battery-low" : "battery-medium"}
            tint={(d?.battery_level ?? 100) < 20 ? TINT.red : TINT.green}
            label="Batterie"
            value={d?.paired && d.battery_level != null ? `${d.battery_level} %` : SHAPE_LABEL[device?.battery_style ?? "barres"]}
            onPress={() => router.push("/reglages/batterie")}
          />
          <Row testID="row-family" icon="users" tint={TINT.purple} label="Famille" value={device?.members?.length ? `${device.members.length}` : "Partager"} onPress={() => router.push("/reglages/partage")} />
          <Row testID="row-pin" icon="lock" tint={TINT.gray} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => router.push("/reglages/code")} />
        </Group>

        <Group title="Appli">
          <AppearanceRow />
          <Row testID="row-notifications" icon="bell" tint={TINT.red} label="Notifications" onPress={() => router.push("/reglages/notifications")} />
        </Group>

        <Group title="À propos" footer="Fait avec soin, d’un quai à l’autre.">
          <VersionRow />
        </Group>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1 },
  header: { minHeight: 58, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  titleBtn: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  title: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -0.8, color: c.onSurface, flexShrink: 1 },
  content: { paddingHorizontal: 16 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, paddingTop: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tipRow: { height: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tip: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  tipText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, flexShrink: 1 },
  share: { height: 32, minWidth: 32, alignItems: "flex-end", justifyContent: "center" },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  bannerBtn: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#FFFFFF", borderRadius: 16, paddingHorizontal: 11, height: 32 },
  bannerBtnText: { fontFamily: fonts.semibold, fontSize: 13 },
  trafficBanner: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 14, backgroundColor: c.warning, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 17, color: "#FFFFFF" },
  bannerSub: { fontFamily: fonts.regular, fontSize: 13, color: "#FFFFFF" },
  dismissBtn: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },
  recovery: { paddingTop: 24, gap: 12 },
  recTitle: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, textAlign: "center" },
  recDesc: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
}));
