// État et actions partagés par l'accueil et les pages de réglages (même cache react-query partout).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { setLineColor } from "@/src/theme";

import {
  Alarm,
  api,
  BatteryDisplay,
  cacheDashboard,
  ClockStyle,
  DashboardView,
  DEFAULT_SCHEDULE,
  Device,
  DisplayMode,
  MAX_EXTRAS,
  Profile,
  ProfileKey,
  queueDevice,
  ScreenSchedule,
  Toggles,
  useDevice,
} from "@/src/api";
import { clockData } from "@/src/components/EinkClock";
import { stopRows } from "@/src/components/StopsCard";
import { startDraft, startExtraDraft } from "@/src/draft";
import { recountView } from "@/src/recount";
import { refreshWidget } from "@/src/widget";
import { quiet } from "@/src/quiet";

export function useMetro() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: device } = useDevice();
  const profileKey: ProfileKey = device?.active_profile ?? "home";
  const profile: Profile | undefined = device?.profiles[profileKey];

  const dash = useQuery({
    queryKey: ["dashboard", device?.device_id, profileKey],
    enabled: !!device,
    queryFn: async () => {
      const d = await api<DashboardView>(`/dashboard/${device!.device_id}?profile=${profileKey}`);
      cacheDashboard(["dashboard", device!.device_id, profileKey], d); // pour le prochain démarrage
      refreshWidget(d).catch(() => undefined); // widget Android de l'écran d'accueil
      return d;
    },
    refetchInterval: (q) => {
      if (q.state.error) return 5000; // hors connexion : on réessaie tout seul, sans bouton
      // toutes les 30 s dans l'appli (15 s quand il faut bientôt partir) : le serveur garde les horaires réels en
      // mémoire, ces relectures ne coûtent rien en quota et les minutes restent justes à la seconde près
      const l = q.state.data?.leave_in_minutes;
      return l != null && l <= 5 ? 15000 : 30000;
    },
    retry: 2,
    retryDelay: (n) => Math.min(1500 * (n + 1), 5000),
  });
  // Connexion revenue : on relit aussi l'objet (ses réglages ont pu changer ailleurs)
  const wasDown = useRef(false);
  // 9.0 : couleur « Ma ligne » (Réglages › Apparence) : celle de la ligne principale
  useEffect(() => {
    setLineColor(profile?.line?.color ?? null);
  }, [profile?.line?.color]);
  useEffect(() => {
    if (dash.isError) wasDown.current = true;
    else if (wasDown.current && dash.isSuccess) {
      wasDown.current = false;
      qc.invalidateQueries({ queryKey: ["device"] });
    }
  }, [dash.isError, dash.isSuccess, qc]);
  // V10, point 7 : sans réseau (ou entre deux lectures), les minutes sont recomptées dans le téléphone à partir des heures
  // de passage envoyées par le serveur, comme le fait l'objet (src/recount.ts) ; les données de moins de 45 s restent
  // telles quelles
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const raw = dash.data;
  // V11 suite n°2, point 5 : l'horloge ne redessine l'accueil que si elle change quelque chose — quand les données ont
  // plus de 45 s ; avant, tout l'accueil (raccourcis, lignes, carte miniature) était redessiné toutes les 15 s pour rien
  const epochRef = useRef<number | null>(null);
  epochRef.current = typeof raw?.clock?.epoch === "number" ? raw.clock.epoch : null;
  useEffect(() => {
    const id = setInterval(() => {
      const n = Math.floor(Date.now() / 1000);
      const at = epochRef.current;
      if (at != null && n - at > 45) setNowSec(n);
    }, 15000);
    return () => clearInterval(id);
  }, []);
  const v = useMemo(() => {
    const at = raw?.clock?.epoch;
    return raw && typeof at === "number" && nowSec - at > 45 ? recountView(raw, nowSec) : raw;
  }, [raw, nowSec]);

  const patchProfile = async (patch: Partial<Profile>) => {
    if (!device) return;
    qc.setQueryData(["device"], { ...device, profiles: { ...device.profiles, [profileKey]: { ...device.profiles[profileKey], ...patch } } });
    try {
      await queueDevice({ profile_key: profileKey, profile: patch }); // V13 : sans réseau, gardé et envoyé au retour
    } catch {
      qc.invalidateQueries({ queryKey: ["device"] });
    } finally {
      dash.refetch();
    }
  };

  // Réglages de l'objet : mis à jour tout de suite à l'écran, puis enregistrés
  const patchDevice = async (local: Partial<Device>, body: Parameters<typeof queueDevice>[0]) => {
    if (!device) return;
    qc.setQueryData(["device"], { ...device, ...local });
    try {
      await queueDevice(body); // V13, point 7 : sans réseau, l'écran choisi reste et part au retour du réseau
    } catch {
      qc.invalidateQueries({ queryKey: ["device"] });
    } finally {
      dash.refetch();
    }
  };

  const setScreen = (mode: DisplayMode, style: ClockStyle) =>
    patchDevice({ display_mode: mode, clock_style: style }, { display_mode: mode, clock_style: style });

  const alarms: Alarm[] = device?.alarms?.length ? device.alarms : device?.alarm ? [device.alarm] : [];
  const saveAlarms = (list: Alarm[]) => patchDevice({ alarms: list, alarm: list[0] }, { alarms: list });

  const schedule: ScreenSchedule = {
    ...DEFAULT_SCHEDULE,
    ...(device?.screen_schedule ?? {}),
    next_switch: v?.screen_schedule?.next_switch,
    override: v?.screen_schedule?.override,
  };
  const setSchedule = (sc: ScreenSchedule) => {
    const clean = { enabled: sc.enabled, start: sc.start, end: sc.end, days: sc.days, screen: sc.screen ?? "transport", other: sc.other ?? "clock", slots: (sc.slots ?? []).slice(0, 5) };
    patchDevice({ screen_schedule: clean }, { screen_schedule: clean });
  };

  // minutes = 0 : sans fin (jusqu'à ce qu'on l'efface)
  const sendMessage = (text: string, minutes: number, sender = "") =>
    patchDevice(
      { message: { text, sender, until: new Date(Date.now() + (minutes || 525600) * 60000).toISOString(), minutes_left: minutes || 1440, forever: !minutes } },
      minutes ? { message_text: text, message_minutes: minutes, message_sender: sender } : { message_text: text, message_forever: true, message_sender: sender },
    );
  const clearMessage = () => patchDevice({ message: null }, { message_text: "" });
  const setBatteryDisplay = (b: BatteryDisplay) => patchDevice({ battery_display: b }, { battery_display: b });
  const pause = (minutes: number) =>
    patchDevice({ paused_until: minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null }, { pause_minutes: minutes });

  const setToggle = (k: keyof Toggles, val: boolean) => {
    if (profile) patchProfile({ toggles: { ...profile.toggles, [k]: val } });
  };

  const extras = profile?.extras ?? [];
  const addExtra = () => {
    if (!profile || extras.length >= MAX_EXTRAS) return;
    startExtraDraft(profileKey, profile);
    router.push("/setup/station");
  };
  const editJourney = () => {
    if (!device) return;
    startDraft(profileKey, profile);
    router.push(`/setup/address?profile=${profileKey}`);
  };
  const switchProfile = async (k: ProfileKey) => {
    if (!device || k === profileKey) return;
    if (!device.profiles[k]?.station) {
      startDraft(k, device.profiles[k]);
      router.push(`/setup/address?profile=${k}`);
      return;
    }
    qc.setQueryData(["device"], { ...device, active_profile: k });
    await queueDevice({ active_profile: k }).catch(quiet("useMetro:setProfile"));
  };
  const refresh = () => Promise.all([dash.refetch(), qc.invalidateQueries({ queryKey: ["device"] })]);

  const clockInfo = {
    ...clockData(
      v?.clock?.epoch,
      v?.clock?.utc_offset,
      device?.alarm ?? v?.alarm,
      v?.weather?.day ? { min: v.weather.day.min, max: v.weather.day.max, now: v.weather.temperature, icon: v.weather.day.icon } : null,
    ),
    sun: v?.sun ?? null,
    moon: v?.moon ?? null,
    station: (profile as any)?.station?.name ?? null,
    fete: (v as any)?.fete ?? null,
    rainHour: (v as any)?.weather?.rain_hour ?? null,
    // V14 : le prochain métro (la première ligne de Mes lignes) et les rendez-vous du jour, pour l'aperçu des cadrans
    metro: (() => {
      const e = ((v?.transit ?? []) as any[]).find((x) => x.state === "ok" && x.minutes != null && x.line);
      return e ? { code: String(e.line.code), minutes: e.minutes as number } : null;
    })(),
    events: (() => {
      const today = new Date().toDateString();
      return (((device as any)?.agenda ?? []) as any[])
        .filter((e) => !e.all_day && new Date(e.start * 1000).toDateString() === today)
        .sort((a, b) => a.start - b.start)
        .slice(0, 5)
        .map((e) => {
          const d = new Date(e.start * 1000);
          return { m: d.getHours() * 60 + d.getMinutes(), t: String(e.title ?? "").slice(0, 14) };
        });
    })(),
  };

  return {
    device,
    profile,
    profileKey,
    dash,
    v,
    fetching: dash.isFetching && (!dash.data || Date.now() - dash.dataUpdatedAt > 60000), // au démarrage (données d'hier à l'écran), pas le tic des 30 s
    mode: (device?.display_mode ?? "transport") as DisplayMode,
    clockStyle: (device?.clock_style ?? "digital") as ClockStyle,
    count: profile?.transport_count ?? v?.transport_count ?? 1,
    rowsCount: stopRows(profile).length,
    custom: !!profile?.widgets,
    alarms,
    schedule,
    clockInfo,
    patchProfile,
    patchDevice,
    setScreen,
    saveAlarms,
    setSchedule,
    sendMessage,
    clearMessage,
    setBatteryDisplay,
    pause,
    setToggle,
    addExtra,
    editJourney,
    switchProfile,
    refresh,
  };
}
