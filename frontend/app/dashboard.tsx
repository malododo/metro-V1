// Accueil : l'aperçu de l'écran, le mode, puis des réglages rangés comme dans Réglages d'iPhone (une page par sujet).
import Lucide from "@react-native-vector-icons/lucide";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { alertLabels, CLOCK_STYLES, DashboardView, DisplayMode } from "@/src/api";
import type { ScreenCorners } from "@/src/api";
import { hm } from "@/src/agenda";
import { daysUntil, sortByNext, whenLabel } from "@/src/birthdays";
import { EinkPreview } from "@/src/components/EinkPreview";
import { Group, Row, TINT, useGrouped } from "@/src/components/IosList";
import { DemoLabel, PrimaryButton, Segmented } from "@/src/components/ui";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { useAgenda } from "@/src/usePhone";

type UiState = "ok" | "no_metro" | "offline" | "nowifi" | "network";

const RECOVERY: Record<Exclude<UiState, "ok">, { icon: any; title: string; desc: string; status: string }> = {
  no_metro: {
    icon: "train-front",
    title: "Aucun départ trouvé",
    desc: "Aucun départ dans cette direction.\nRéessayez dans un moment.",
    status: "Aucune information de départ",
  },
  offline: {
    icon: "monitor-off",
    title: "Écran hors ligne",
    desc: "Impossible de joindre votre écran.\nVérifiez qu’il est allumé et à proximité.",
    status: "Aperçu en pause · Écran hors ligne",
  },
  nowifi: {
    icon: "wifi-off",
    title: "Pas de Wi‑Fi",
    desc: "Votre écran n’est pas connecté au Wi‑Fi.\nVérifiez votre réseau, puis réessayez.",
    status: "Aperçu en pause · Pas de Wi‑Fi",
  },
  network: {
    icon: "wifi-off",
    title: "Pas de connexion",
    desc: "Votre téléphone est hors ligne.\nVérifiez votre connexion, puis réessayez.",
    status: "Aperçu indisponible · Hors connexion",
  },
};

function ago(iso: string | null) {
  if (!iso) return "Jamais connecté";
  const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "Mis à jour à l’instant";
  if (m < 60) return `Mis à jour il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Mis à jour il y a ${h} h`;
  return `Mis à jour il y a ${Math.floor(h / 24)} j`;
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
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [seenAlerts, setSeenAlerts] = useState<string[] | null>(null);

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

  // Valeurs résumées à droite de chaque ligne
  const toggles = profile?.toggles;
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
        <Segmented
          testID="profile-switch"
          value={m.profileKey}
          onChange={m.switchProfile}
          options={[
            { value: "home", label: "Domicile" },
            { value: "work", label: "Travail" },
          ]}
        />
      </View>
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
        testID="dashboard-scroll"
      >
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

        {away ? (
          <Pressable style={[s.banner, { backgroundColor: TINT.teal }]} testID="away-banner" onPress={() => router.push("/reglages/veille")}>
            <Lucide name="plane" size={20} color="#FFFFFF" />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>Bon voyage</Text>
              <Text style={s.bannerSub}>{away.text}. L’écran se rallume tout seul.</Text>
            </View>
          </Pressable>
        ) : null}

        {battery?.low && battery.level != null ? (
          <View style={[s.trafficBanner, { alignItems: "center" }]} testID="low-battery-banner">
            <Lucide name="battery-low" size={20} color={colors.onWarning} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>Batterie à {battery.level} %</Text>
              <Text style={s.bannerSub}>Rechargez l’objet bientôt. Il espace déjà ses mises à jour pour tenir.</Text>
            </View>
          </View>
        ) : null}

        {state === "ok" && v && toggles?.walking && v.leave_in_minutes != null && v.leave_in_minutes <= 2 ? (
          <View style={s.banner} testID="leave-now-banner">
            <Lucide name="footprints" size={20} color={colors.onBrandPrimary} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bannerTitle}>{v.leave_in_minutes === 0 ? "Partez maintenant" : `Partir dans ${v.leave_in_minutes} min`}</Text>
              <Text style={s.bannerSub}>
                Départ à {v.next_time} · {v.walk.minutes} min à pied
              </Text>
            </View>
          </View>
        ) : null}

        <EinkPreview
          frameRef={previewRef}
          view={v}
          fallback={{ station: profile?.station?.name, line: profile?.line, direction: profile?.both_directions ? null : profile?.direction }}
          unavailableStatus={rec?.status}
        />

        <View style={s.tipRow}>
          <View style={s.tip}>
            <Text style={s.tipText} numberOfLines={1} testID="dashboard-tip">
              {v?.skipped && toggles?.walking && v.screen_on ? `${v.skipped} · trop tard, prochain à ${v.next_time}` : "Tirer pour actualiser"}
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
          <Row
            testID="row-screen-look"
            icon="rectangle-horizontal"
            tint={TINT.gray}
            label="Affichage"
            value={{ none: "Coins droits", soft: "Coins arrondis", round: "Très arrondis" }[(m.device?.screen_corners ?? "soft") as ScreenCorners]}
            onPress={() => router.push("/reglages/ecran")}
          />
        </Group>

        <Group>
          <Row
            testID="row-agenda"
            icon="calendar-days"
            tint={TINT.pink}
            label="Agenda"
            sub={agendaSub}
            value={agenda.data?.linked ? undefined : "Relier"}
            onPress={() => router.push("/reglages/agenda")}
          />
          <Row testID="row-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={bdayValue} onPress={() => router.push("/reglages/anniversaires")} />
        </Group>

        <Group>
          <Row testID="row-alarms" icon="alarm-clock" tint={TINT.red} label="Réveils" value={alarmValue} onPress={() => router.push("/reglages/reveils")} />
          <Row testID="row-message" icon="message-square" tint={TINT.green} label="Message" value={msg?.text ? msg.text : "Aucun"} onPress={() => router.push("/reglages/message")} />
        </Group>

        <Group>
          <Row testID="journey-settings-row" icon="map-pin" tint={TINT.teal} label="Trajet" value={profile?.station?.name ?? "À choisir"} onPress={m.editJourney} />
          <Row testID="row-sleep" icon="moon" tint={TINT.indigo} label="Veille" value={sleepValue} onPress={() => router.push("/reglages/veille")} />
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

        <Group>
          <Row
            testID="device-status-card"
            icon={!d?.paired ? "monitor" : d?.wifi_ok === false || state === "offline" ? "wifi-off" : "wifi"}
            tint={TINT.gray}
            label={!d?.paired ? "Objet non relié" : state === "offline" ? "Objet hors ligne" : d?.wifi_ok === false ? "Wi‑Fi déconnecté" : "Objet"}
            sub={!d?.paired ? `Code ${device?.device_id ?? "—"} · touchez pour le relier` : `${ago(d?.last_seen ?? null)}${d?.battery_level != null ? ` · ${batteryNote(v, state === "offline" || state === "nowifi")}` : ""}`}
            value={d?.paired && d.battery_level != null ? `${d.battery_level} %` : undefined}
            onPress={() => router.push("/settings")}
          />
        </Group>
      </ScrollView>
    </View>
  );
}

// « ≈ 9 jours d'autonomie », « En charge », « À recharger »…
function batteryNote(view: DashboardView | undefined, stale: boolean) {
  const level = view?.device.battery_level;
  const e = view?.battery?.estimate;
  if (stale) return "Dernier niveau connu";
  if (e?.charging) return "En charge";
  if (e?.days_left != null) return e.days_left >= 1 ? `≈ ${Math.round(e.days_left)} j d’autonomie` : `≈ ${e.hours_left} h d’autonomie`;
  if (level != null && level <= 20) return "À recharger";
  return "Autonomie : calcul en cours";
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  content: { paddingHorizontal: 16 },
  tipRow: { height: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tip: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  tipText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, flexShrink: 1 },
  share: { height: 32, minWidth: 32, alignItems: "flex-end", justifyContent: "center" },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, backgroundColor: c.brandPrimary, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  trafficBanner: { flexDirection: "row", alignItems: "flex-start", gap: 12, borderRadius: 14, backgroundColor: c.warning, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onBrandPrimary },
  bannerSub: { fontFamily: fonts.regular, fontSize: 13, color: c.onBrandPrimary },
  dismissBtn: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },
  recovery: { paddingTop: 24, gap: 12 },
  recTitle: { fontFamily: fonts.bold, fontSize: 24, color: c.onSurface, textAlign: "center" },
  recDesc: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center" },
}));
