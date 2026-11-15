// Diagnostic du réveil (10.0) : lit tout ce que src/alarmHealth.ts juge — le journal du réveil (appli + récepteur
// Android), le dernier état connu, ce que sait le serveur (alarm_sync, phone_alarm) et ce que dit le téléphone
// (démarrage automatique, batterie) — et le relit en revenant d'un réglage d'Android. Utilisé par la page Réveils
// (la ligne « Diagnostic · Tout va bien ») et par la page « Diagnostic du réveil ».
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import { autostartState, batteryUnrestricted, phoneMaker } from "@/modules/app-icon";
import { AlarmEvent, alarmEvents, AlarmStatus, alarmStatus } from "@/src/alarmLog";
import { alarmHealth, Health, HealthInput } from "@/src/alarmHealth";
import { alarmSync, followingPhone, phoneState } from "@/src/phoneAlarm";
import { useMetro } from "@/src/useMetro";

export const STRICT_MAKERS = /xiaomi|redmi|poco|oppo|realme|oneplus|vivo|huawei|honor/;

export type AlarmProbe = { events: AlarmEvent[]; status: AlarmStatus; following: boolean; battery: boolean; autostart: "on" | "off" | "unknown" };
const EMPTY: AlarmProbe = { events: [], status: {}, following: false, battery: true, autostart: "unknown" };

export function useAlarmHealth(): { health: Health; input: HealthInput; reload: () => Promise<void> } {
  const m = useMetro();
  const [probe, setProbe] = useState<AlarmProbe>(EMPTY);
  const reload = useCallback(async () => {
    const [events, status, following] = await Promise.all([alarmEvents().catch(() => []), alarmStatus().catch(() => ({})), followingPhone().catch(() => false)]);
    setProbe({ events, status, following, battery: batteryUnrestricted(), autostart: autostartState() });
  }, []);
  useEffect(() => {
    reload();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") reload(); // retour d'un réglage d'Android (démarrage automatique, batterie)
    });
    return () => sub.remove();
  }, [reload]);
  const input: HealthInput = {
    now: Date.now(),
    events: probe.events,
    status: probe.status,
    sync: alarmSync(m.device),
    phone: phoneState(m.device),
    following: probe.following || !!m.device?.follow_phone_alarm,
    android: Platform.OS === "android",
    strict: STRICT_MAKERS.test(phoneMaker()),
    autostart: probe.autostart,
    battery: probe.battery,
    anyOn: m.alarms.some((a) => a.enabled),
  };
  return { health: alarmHealth(input), input, reload };
}
