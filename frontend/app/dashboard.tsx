import Lucide from "@react-native-vector-icons/lucide";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Sharing from "expo-sharing";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import {
  Alarm,
  api,
  BatteryDisplay,
  ClockStyle,
  DashboardView,
  alertLabels,
  DEFAULT_ALARM,
  DEFAULT_SCHEDULE,
  newAlarm,
  ScreenSchedule,
  CLOCK_STYLES,
  Device,
  DisplayMode,
  MAX_EXTRAS,
  PACE_LABEL,
  Profile,
  ProfileKey,
  Toggles,
  updateDevice,
  useDevice,
} from "@/src/api";
import { AlarmSheet } from "@/src/components/AlarmSheet";
import { AlarmsCard, MessageCard, ScheduleCard } from "@/src/components/DashboardCards";
import { clockData } from "@/src/components/EinkClock";
import { ClockPanel, ModeSwitch, TransportCount } from "@/src/components/ModePanels";
import { StopsCard, stopRows } from "@/src/components/StopsCard";
import { EinkPreview } from "@/src/components/EinkPreview";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { BatteryBars, DemoLabel, PressableScale, PrimaryButton, Segmented, Toggle } from "@/src/components/ui";
import { startDraft, startExtraDraft } from "@/src/draft";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";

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
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { data: device } = useDevice();
  const [quietOpen, setQuietOpen] = useState(false);
  const [alarmEdit, setAlarmEdit] = useState<number | null>(null); // indice du réveil ouvert (= longueur : nouveau)
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const previewRef = useRef<any>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [seenAlerts, setSeenAlerts] = useState<string[] | null>(null);

  useEffect(() => {
    storage.getItem("seen_alerts", "[]").then((v) => {
      try {
        setSeenAlerts(JSON.parse(String(v)));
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

  const profileKey: ProfileKey = device?.active_profile ?? "home";
  const profile: Profile | undefined = device?.profiles[profileKey];

  const dash = useQuery({
    queryKey: ["dashboard", device?.device_id, profileKey],
    enabled: !!device,
    queryFn: () => api<DashboardView>(`/dashboard/${device!.device_id}?profile=${profileKey}`),
    refetchInterval: (q) => {
      const l = q.state.data?.leave_in_minutes;
      return l != null && l <= 3 ? 20000 : 60000;
    },
    retry: 1,
  });
  const v = dash.data;
  const newAlert = seenAlerts ? v?.alerts?.find((a) => !seenAlerts.includes(a.id)) : undefined;

  let state: UiState = "ok";
  if (dash.isError && !v) state = "network";
  else if (dash.isError) state = "network";
  else if (v?.device.paired && v.device.online === false) state = "offline";
  else if (v?.device.paired && v.device.wifi_ok === false) state = "nowifi";
  else if (v?.state === "no_metro") state = "no_metro";

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([dash.refetch(), qc.invalidateQueries({ queryKey: ["device"] })]);
    setRefreshing(false);
  };

  const patchProfile = async (patch: Partial<Profile>) => {
    if (!device) return;
    // optimistic local update
    qc.setQueryData(["device"], {
      ...device,
      profiles: { ...device.profiles, [profileKey]: { ...device.profiles[profileKey], ...patch } },
    });
    try {
      await updateDevice({ profile_key: profileKey, profile: patch });
    } catch {
      // revert optimistic change
      qc.invalidateQueries({ queryKey: ["device"] });
    } finally {
      dash.refetch();
    }
  };

  // Réglages de l'objet (écran, réveil, batterie, pause) : mise à jour immédiate à l'écran, puis enregistrement
  const patchDevice = async (local: Partial<Device>, body: Parameters<typeof updateDevice>[0]) => {
    if (!device) return;
    qc.setQueryData(["device"], { ...device, ...local });
    try {
      await updateDevice(body);
    } catch {
      qc.invalidateQueries({ queryKey: ["device"] });
    } finally {
      dash.refetch();
    }
  };
  // Mode de l'objet (Transport / Horloge) et cadran de l'horloge ; le bouton de l'objet fait la même chose
  const setScreen = (mode: DisplayMode, style: ClockStyle) =>
    patchDevice({ display_mode: mode, clock_style: style }, { display_mode: mode, clock_style: style });
  // Réveils (jusqu'à 4) : la liste complète est renvoyée au serveur à chaque modification
  const alarms: Alarm[] = device?.alarms?.length ? device.alarms : device?.alarm ? [device.alarm] : [];
  const saveAlarms = (list: Alarm[]) => patchDevice({ alarms: list, alarm: list[0] }, { alarms: list });
  const saveAlarm = (a: Alarm) => {
    const i = alarmEdit ?? 0;
    setAlarmEdit(null);
    const list = [...alarms];
    list[i] = a;
    saveAlarms(list);
  };
  const deleteAlarm = () => {
    const i = alarmEdit ?? 0;
    setAlarmEdit(null);
    saveAlarms(alarms.filter((_, k) => k !== i));
  };
  const editedAlarm = alarmEdit == null ? DEFAULT_ALARM : (alarms[alarmEdit] ?? newAlarm(alarms));
  // réglages : ceux de l'objet (mis à jour tout de suite) ; prochain changement et priorité manuelle : calculés par le serveur
  const schedule: ScreenSchedule = {
    ...DEFAULT_SCHEDULE,
    ...(device?.screen_schedule ?? {}),
    next_switch: v?.screen_schedule?.next_switch,
    override: v?.screen_schedule?.override,
  };
  const setSchedule = (sc: ScreenSchedule) => {
    const clean = { enabled: sc.enabled, start: sc.start, end: sc.end, days: sc.days };
    patchDevice({ screen_schedule: clean }, { screen_schedule: clean });
  };
  const sendMessage = (text: string, minutes: number) =>
    patchDevice(
      { message: { text, until: new Date(Date.now() + minutes * 60000).toISOString(), minutes_left: minutes } },
      { message_text: text, message_minutes: minutes },
    );
  const clearMessage = () => patchDevice({ message: null }, { message_text: "" });
  const setBatteryDisplay = (b: BatteryDisplay) => patchDevice({ battery_display: b }, { battery_display: b });
  const pause = (minutes: number) =>
    patchDevice({ paused_until: minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null }, { pause_minutes: minutes });

  const extras = profile?.extras ?? [];
  const addExtra = () => {
    if (!profile || extras.length >= MAX_EXTRAS) return;
    startExtraDraft(profileKey, profile);
    router.push("/setup/station");
  };
  // Disposition personnalisée sans le widget « Transports » : les arrêts ajoutés n'apparaîtraient pas sur l'écran
  const layoutMissesTransit = extras.length > 0 && !!profile?.widgets && !profile.widgets.some((w) => w.type === "transit");
  const pausedLeft = v?.pause_minutes_left ?? null;
  const battery = v?.device.paired ? v.battery : undefined;

  const setToggle = (k: keyof Toggles, val: boolean) => {
    if (!profile) return;
    patchProfile({ toggles: { ...profile.toggles, [k]: val } });
  };

  const switchProfile = async (k: ProfileKey) => {
    if (!device || k === profileKey) return;
    if (!device.profiles[k]?.station) {
      startDraft(k, device.profiles[k]);
      router.push(`/setup/address?profile=${k}`);
      return;
    }
    qc.setQueryData(["device"], { ...device, active_profile: k });
    await updateDevice({ active_profile: k }).catch(() => {});
  };

  const editJourney = () => {
    if (!device) return;
    startDraft(profileKey, profile);
    router.push(`/setup/address?profile=${profileKey}`);
  };

  const toggles = profile?.toggles;
  const mode: DisplayMode = device?.display_mode ?? "transport";
  const rowsCount = stopRows(profile).length;
  const count = profile?.transport_count ?? v?.transport_count ?? 1;
  const clockInfo = clockData(
    v?.clock?.epoch,
    v?.clock?.utc_offset,
    device?.alarm ?? v?.alarm,
    v?.weather?.day ? { min: v.weather.day.min, max: v.weather.day.max, now: v.weather.temperature, icon: v.weather.day.icon } : null,
  );
  const walkMin = profile ? Math.max(1, profile.walk_auto + profile.walk_adjust) : 0;
  const rec = state !== "ok" ? RECOVERY[state] : null;

  return (
    <View style={[s.screen, { paddingTop: insets.top }]} testID="dashboard-screen">
      <View style={s.header}>
        <Segmented
          testID="profile-switch"
          value={profileKey}
          onChange={switchProfile}
          options={[
            { value: "home", label: "Domicile" },
            { value: "work", label: "Travail" },
          ]}
        />
      </View>
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}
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
            <PressableScale testID="dismiss-traffic-alert-button" style={s.dismissBtn} onPress={() => dismissAlert(newAlert.id)}>
              <Lucide name="x" size={20} color={colors.onWarning} />
            </PressableScale>
          </View>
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
              <Text style={s.bannerTitle} testID="leave-now-banner-title">
                {v.leave_in_minutes === 0 ? "Partez maintenant" : `Partir dans ${v.leave_in_minutes} min`}
              </Text>
              <Text style={s.bannerSub}>
                Métro de {v.next_time} · {v.walk.minutes} min à pied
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

        {rec ? (
          <View style={s.recovery} testID={`dashboard-state-${state}`}>
            <View style={s.stateIcon}>
              <Lucide name={rec.icon} size={26} color={colors.muted} />
            </View>
            <Text style={s.recTitle}>{rec.title}</Text>
            <Text style={s.recDesc}>{rec.desc}</Text>
            <PrimaryButton testID="dashboard-retry-button" label="Réessayer" loading={refreshing} onPress={refresh} />
            <Pressable testID="dashboard-edit-journey-link" onPress={editJourney} style={s.recLink}>
              <Text style={s.recLinkText}>Modifier le trajet</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={s.tipRow}>
              <View style={s.tip}>
                {v?.skipped && toggles?.walking && v.screen_on ? (
                  <Text style={s.tipText} numberOfLines={1} testID="dashboard-tip">
                    {v.skipped} · Trop tard, prochain à {v.next_time}
                  </Text>
                ) : (
                  <Text style={s.tipText} testID="dashboard-tip">
                    Tirer pour actualiser
                  </Text>
                )}
                {v?.demo ? <DemoLabel /> : null}
              </View>
              <Lucide name="chevron-down" size={12} color={colors.muted} />
            </View>

            <ModeSwitch mode={mode} onChange={(m) => setScreen(m, device?.clock_style ?? "digital")} />

            {mode === "transport" ? (
              <>
                <Text style={s.section}>Que montrer à l’écran ?</Text>
                <TransportCount
                  count={count}
                  available={rowsCount}
                  dark={!!device?.transport_dark}
                  custom={!!profile?.widgets}
                  onChange={(n) => patchProfile({ transport_count: n, widgets: null })}
                  onCustom={() => router.push("/screen-editor")}
                />
                <View style={{ marginTop: 8 }}>
                  {profile ? (
                    <StopsCard profile={profile} transit={v?.transit} count={count} onPatch={patchProfile} onAdd={addExtra} onEditMain={editJourney} />
                  ) : null}
                </View>
                <View style={[s.card, { marginTop: 8 }]}>
                  <SettingRow
                    label="Fond noir"
                    value={!!device?.transport_dark}
                    onChange={(x) => patchDevice({ transport_dark: x }, { transport_dark: x })}
                    testID="toggle-transport-dark"
                  />
                  <SettingRow
                    label="Temps de marche"
                    sub={profile ? `« Partez dans… » · ${walkMin} min + ${profile.margin} min de marge · ${PACE_LABEL[profile.pace]}` : undefined}
                    value={!!toggles?.walking}
                    onChange={(x) => setToggle("walking", x)}
                    testID="toggle-walking"
                  />
                  <SettingRow label="Passages suivants" value={!!toggles?.departures} onChange={(x) => setToggle("departures", x)} testID="toggle-departures" />
                  <SettingRow label="Heure et météo en bas" value={!!toggles?.time && !!toggles?.weather} onChange={(x) => patchProfile({ toggles: { ...profile!.toggles, time: x, weather: x } })} testID="toggle-footer" />
                  <PressableScale testID="customize-widgets-row" style={[s.row, s.between, { minHeight: 56 }]} onPress={() => router.push("/screen-editor")}>
                    <View style={s.rowRight}>
                      <Lucide name="layout-grid" size={18} color={colors.brandPrimary} />
                      <View>
                        <Text style={s.rowLabel}>{profile?.widgets ? "Modifier mes widgets" : "Composer avec des widgets"}</Text>
                        <Text style={s.rowSub}>{profile?.widgets ? "Disposition sur mesure active" : "Placez où vous voulez : RER, bus, Vélib’, météo, heure…"}</Text>
                      </View>
                    </View>
                    <Lucide name="chevron-right" size={16} color={colors.muted} />
                  </PressableScale>
                </View>
                {layoutMissesTransit ? (
                  <Pressable testID="restore-default-layout" onPress={() => patchProfile({ widgets: null })} style={{ paddingTop: 8, paddingHorizontal: 4 }}>
                    <Text style={[s.hint, { color: colors.warning }]}>Votre disposition n’affiche pas les transports. Revenir à la disposition simple ›</Text>
                  </Pressable>
                ) : null}
              </>
            ) : (
              <>
                <Text style={s.section}>Cadran</Text>
                <ClockPanel
                  style={device?.clock_style ?? "digital"}
                  options={device?.clock_options}
                  clock={clockInfo}
                  onStyle={(st) => setScreen("clock", st)}
                  onOptions={(o) => patchDevice({ clock_options: o }, { clock_options: o })}
                />
              </>
            )}
            <Text style={s.hint}>Sur l’objet : appui court = Transport ⇄ Horloge · appui long = cadran suivant.</Text>

            <Text style={s.section}>Automatique</Text>
            <ScheduleCard
              schedule={schedule}
              clockLabel={CLOCK_STYLES.find((x) => x.style === (device?.clock_style ?? "digital"))?.label ?? "Horloge"}
              onChange={setSchedule}
              onEditHours={() => setScheduleOpen(true)}
            />

            <Text style={s.section}>Réveils</Text>
            <AlarmsCard
              alarms={alarms}
              live={v?.alarms}
              onToggle={(i, on) => saveAlarms(alarms.map((a, k) => (k === i ? { ...a, enabled: on } : a)))}
              onOpen={(i) => setAlarmEdit(i)}
              onAdd={() => setAlarmEdit(alarms.length)}
            />

            <Text style={s.section}>Message sur l’objet</Text>
            <MessageCard message={v?.message ?? device?.message} onSend={sendMessage} onClear={clearMessage} />

            {v?.alerts?.length ? (
              <>
                <Text style={s.section}>Info trafic</Text>
                <View style={s.card} testID="traffic-alerts-card">
                  {v.alerts.slice(0, 3).map((a, i, arr) => (
                    <View key={a.id ?? i} style={[s.alertRow, i < arr.length - 1 && s.rowDivider]} testID={`traffic-alert-${i}`}>
                      <Lucide name="triangle-alert" size={18} color={colors.warning} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={s.alertTitle}>
                          {a.kind === "travaux" ? "Travaux" : "Perturbation"}
                          {alertLabels(a) ? ` · ${alertLabels(a)}` : ""}
                          {a.upcoming ? " · à venir" : ""}
                        </Text>
                        <Text style={s.alertText} numberOfLines={4}>
                          {a.text}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            <Text style={s.section}>Plus</Text>
            <View style={[s.card, { marginBottom: 8 }]}>
              <SettingRow
                label="Écran"
                sub={pausedLeft != null ? `En pause encore ${pausedLeft} min · le réveil reste actif` : undefined}
                value={!!toggles?.screen}
                onChange={(x) => setToggle("screen", x)}
                testID="toggle-screen"
              />
              <View style={[s.row, s.between]} testID="pause-row">
                <Text style={s.rowLabel}>Pause</Text>
                <View style={s.chips}>
                  {pausedLeft != null ? (
                    <PressableScale testID="pause-resume" style={[s.chip, s.chipActive]} onPress={() => pause(0)}>
                      <Lucide name="play" size={14} color={colors.onBrandPrimary} />
                      <Text style={[s.chipText, { color: colors.onBrandPrimary }]}>Reprendre</Text>
                    </PressableScale>
                  ) : (
                    [30, 60, 180].map((m) => (
                      <PressableScale key={m} testID={`pause-${m}`} style={s.chip} onPress={() => pause(m)}>
                        <Text style={s.chipText}>{m < 60 ? `${m} min` : `${m / 60} h`}</Text>
                      </PressableScale>
                    ))
                  )}
                </View>
              </View>
            </View>


            <View style={s.card}>
              <PressableScale testID="share-preview-row" style={[s.row, s.between]} onPress={sharePreview}>
                <View style={s.rowRight}>
                  <Lucide name="share" size={18} color={colors.brandPrimary} />
                  <Text style={s.rowLabel} numberOfLines={1}>Partager l’aperçu</Text>
                </View>
                {shareMsg ? (
                  <Text style={s.rowSub} testID="share-message">
                    {shareMsg}
                  </Text>
                ) : null}
              </PressableScale>
            </View>

            <View style={[s.card, { marginTop: 8 }]}>
              <PressableScale testID="quiet-hours-row" style={[s.row, s.between]} onPress={() => setQuietOpen(true)}>
                <Text style={s.rowLabel}>Heures calmes</Text>
                <Text style={s.rowValue} testID="quiet-hours-value">
                  {profile?.quiet_start ?? "00:00"}–{profile?.quiet_end ?? "06:00"}
                </Text>
              </PressableScale>
              <View style={s.rowTop}>
                <SettingRow
                  label="Horloge la nuit"
                  sub="Heure et météo de demain pendant les heures calmes"
                  value={profile?.night_mode ?? true}
                  onChange={(x) => patchProfile({ night_mode: x })}
                  testID="toggle-night-mode"
                  last
                />
              </View>
            </View>
          </>
        )}

        <DeviceCard view={v} state={state} deviceId={device?.device_id} onPress={() => router.push("/settings")} />
        {v?.device.paired && v.device.battery_level != null ? (
          <View style={[s.card, { marginTop: 8 }]} testID="battery-card">
            <View style={[s.row, s.between]}>
              <Text style={s.rowLabel}>Batterie sur l’écran</Text>
            </View>
            <View style={s.segWrap}>
              <Segmented<BatteryDisplay>
                testID="battery-display"
                value={device?.battery_display ?? "always"}
                onChange={setBatteryDisplay}
                options={[
                  { value: "always", label: "Toujours" },
                  { value: "low", label: "Si faible" },
                  { value: "never", label: "Jamais" },
                ]}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>

      <AlarmSheet
        visible={alarmEdit != null}
        alarm={editedAlarm}
        onClose={() => setAlarmEdit(null)}
        onSave={saveAlarm}
        onDelete={alarmEdit != null && alarmEdit < alarms.length && alarms.length > 1 ? deleteAlarm : undefined}
      />
      <QuietHoursSheet
        visible={scheduleOpen}
        title="Plage Transports"
        description="Pendant cette plage, l’objet affiche les transports. Le reste du temps, il affiche votre horloge."
        start={schedule.start}
        end={schedule.end}
        onClose={() => setScheduleOpen(false)}
        onSave={(a, b) => {
          setScheduleOpen(false);
          setSchedule({ ...schedule, start: a, end: b });
        }}
      />
      <QuietHoursSheet
        visible={quietOpen}
        start={profile?.quiet_start ?? "00:00"}
        end={profile?.quiet_end ?? "06:00"}
        onClose={() => setQuietOpen(false)}
        onSave={(a, b) => {
          setQuietOpen(false);
          patchProfile({ quiet_start: a, quiet_end: b });
        }}
      />
    </View>
  );
}

function SettingRow({
  label,
  sub,
  value,
  onChange,
  testID,
  last,
}: {
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID: string;
  last?: boolean;
}) {
  const s = useStyles();
  return (
    <View style={[s.row, !last && s.rowDivider]}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={s.rowLabel}>{label}</Text>
        {sub ? (
          <Text style={s.rowSub} testID={`${testID}-sub`}>
            {sub}
          </Text>
        ) : null}
      </View>
      <Toggle testID={testID} value={value} onChange={onChange} />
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

function DeviceCard({
  view,
  state,
  deviceId,
  onPress,
}: {
  view?: DashboardView;
  state: UiState;
  deviceId?: string;
  onPress: () => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const d = view?.device;
  const paired = !!d?.paired;
  let icon: any = "wifi";
  let title = "Wi‑Fi connecté";
  let sub = ago(d?.last_seen ?? null);
  if (!paired) {
    icon = "monitor";
    title = "Écran non appairé";
    sub = `Code ${deviceId ?? "—"} · touchez pour l’appairer`;
  } else if (state === "offline") {
    icon = "wifi-off";
    title = "État du Wi‑Fi inconnu";
  } else if (d?.wifi_ok === false) {
    icon = "wifi-off";
    title = "Wi‑Fi déconnecté";
  }
  const stale = state === "offline" || state === "nowifi";
  return (
    <PressableScale testID="device-status-card" style={[s.device, { marginTop: state === "ok" ? 8 : 60 }]} onPress={onPress}>
      <Lucide name={icon} size={20} color={colors.muted} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.deviceTitle} testID="device-wifi-status">
          {title}
        </Text>
        <Text style={s.deviceSub} testID="device-last-update">
          {sub}
        </Text>
      </View>
      {paired && d?.battery_level != null ? (
        <View style={{ alignItems: "flex-end", gap: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={[s.batteryPct, d.battery_level <= 20 && { color: colors.warning }]} testID="device-battery-percent">
              {d.battery_level} %
            </Text>
            <BatteryBars level={d.battery_level} testID="device-battery" />
          </View>
          <Text style={s.fresh} testID="device-battery-estimate">{batteryNote(view, stale)}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  header: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 12, backgroundColor: c.surface },
  content: { paddingHorizontal: 24 },
  tipRow: { height: 28, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tip: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  tipText: { fontFamily: fonts.regular, fontSize: 12, color: c.muted, flexShrink: 1 },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  segWrap: { padding: 12 },
  hint: { paddingHorizontal: 16, paddingBottom: 14, fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  chips: { flexDirection: "row", gap: 6 },
  chip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    backgroundColor: c.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipActive: { backgroundColor: c.brandPrimary },
  chipText: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface },
  section: { height: 28, paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  rowTop: { borderTopWidth: 1, borderTopColor: c.divider, justifyContent: "space-between" },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  alertRow: { flexDirection: "row", gap: 12, padding: 16, alignItems: "flex-start" },
  alertTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  alertText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  rowValue: { fontFamily: fonts.regular, fontSize: 17, color: c.muted, flexShrink: 1 },
  between: { justifyContent: "space-between" },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, marginLeft: 12 },
  pills: { flexDirection: "row", gap: 6 },
  pill: { width: 48, height: 40, borderRadius: 14, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  pillActive: { backgroundColor: c.brandPrimary },
  pillText: { fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  pillTextActive: { fontFamily: fonts.semibold, color: c.onBrandPrimary },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 20,
    backgroundColor: c.brandPrimary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
  },
  bannerTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onBrandPrimary },
  dismissBtn: { width: 44, height: 44, marginTop: -10, marginRight: -10, alignItems: "center", justifyContent: "center" },
  trafficBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 20,
    backgroundColor: c.warning,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 12,
  },
  bannerSub: { fontFamily: fonts.regular, fontSize: 13, color: c.onBrandPrimary },
  recovery: { paddingVertical: 32, gap: 16, alignItems: "stretch" },
  stateIcon: {
    alignSelf: "center",
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  recTitle: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 41, letterSpacing: -1.1, color: c.onSurface, textAlign: "center" },
  recDesc: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center", marginBottom: 8 },
  recLink: { height: 44, alignItems: "center", justifyContent: "center" },
  recLinkText: { fontFamily: fonts.medium, fontSize: 15, color: c.brandPrimary },
  device: {
    minHeight: 64,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  deviceTitle: { fontFamily: fonts.regular, fontSize: 15, color: c.onSurface },
  deviceSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  fresh: { fontFamily: fonts.regular, fontSize: 10, color: c.muted },
  batteryPct: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
}));
