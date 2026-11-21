// Cartes du tableau de bord : réveils, écran selon l'heure, message pour l'objet.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { Alarm, DAY_LETTERS, DeviceMessage, MAX_ALARMS, ScreenSchedule } from "@/src/api";
import { alarmSummary } from "@/src/components/AlarmSheet";
import { countdown } from "@/src/components/EinkClock";
import { useGrouped } from "@/src/components/IosList";
import { PressableScale, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";

// ------------------------------------------------------------------ réveils (jusqu'à 4)
export function AlarmsCard({
  alarms,
  live,
  onToggle,
  onOpen,
  onAdd,
}: {
  alarms: Alarm[];
  live?: Alarm[]; // vues calculées par le serveur (prochain passage, heure avancée)
  onToggle: (i: number, v: boolean) => void;
  onOpen: (i: number) => void;
  onAdd: () => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  return (
    <View style={[s.card, { backgroundColor: g.card }]} testID="alarms-card">
      {alarms.map((a, i) => {
        const v = live?.find((x) => x.id === a.id);
        const early = v?.adjusted;
        return (
          <View key={a.id ?? i} style={[s.row, s.divider]} testID={`alarm-row-${i}`}>
            <PressableScale testID={i === 0 ? "alarm-row" : `alarm-open-${i}`} style={s.body} onPress={() => onOpen(i)}>
              <Text style={[s.time, !a.enabled && { color: colors.muted }]}>{early ? early.time : a.time}</Text>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  {a.id === "telephone" ? <Lucide name="smartphone" size={14} color={colors.muted} /> : null}
                  <Text style={s.label} numberOfLines={1}>
                    {a.id === "telephone" ? t("Comme le téléphone") : a.label || t("Réveil")}
                  </Text>
                </View>
                <Text style={[s.sub, early ? { color: colors.warning } : null]} numberOfLines={1} testID={i === 0 ? "alarm-summary" : undefined}>
                  {a.held
                    ? "En attente · l’objet suit le téléphone"
                    : !a.enabled
                    ? "Désactivé"
                    : early
                      ? `Avancé de ${a.traffic_advance} min · ${early.reason}`
                      : `${alarmSummary(a).split(" · ")[1] ?? ""}${v?.next_in_minutes != null ? ` · ${countdown(v.next_in_minutes)}` : ""}`}
                </Text>
              </View>
            </PressableScale>
            <Toggle testID={`alarm-toggle-${i}`} value={a.enabled} onChange={(x) => onToggle(i, x)} />
          </View>
        );
      })}
      <PressableScale testID="alarm-add" style={[s.add, alarms.length >= MAX_ALARMS && { opacity: 0.4 }]} disabled={alarms.length >= MAX_ALARMS} onPress={onAdd}>
        <Lucide name="plus" size={18} color={colors.brandPrimary} />
        <Text style={s.addText}>Ajouter un réveil</Text>
        <Text style={s.sub}>
          {alarms.length}/{MAX_ALARMS}
        </Text>
      </PressableScale>
    </View>
  );
}

// ------------------------------------------------------------------ écran selon l'heure
export function ScheduleCard({
  schedule,
  clockLabel,
  onChange,
  onEditHours,
}: {
  schedule: ScreenSchedule;
  clockLabel: string; // nom de l'horloge affichée en dehors de la plage
  onChange: (s: ScreenSchedule) => void;
  onEditHours: () => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const toggleDay = (d: number) =>
    onChange({ ...schedule, days: schedule.days.includes(d) ? schedule.days.filter((x) => x !== d) : [...schedule.days, d].sort() });
  const next = schedule.next_switch ? new Date(schedule.next_switch) : null;
  return (
    <View style={[s.card, { backgroundColor: g.card }]} testID="schedule-card">
      <View style={[s.row, schedule.enabled && s.divider]}>
        <View style={{ flex: 1, gap: 2, paddingVertical: 10 }}>
          <Text style={s.label}>Écran selon l’heure</Text>
          <Text style={s.sub}>
            {schedule.enabled
              ? `Transports ${schedule.start}–${schedule.end}, ${clockLabel.toLowerCase()} le reste du temps`
              : "Transports le matin, horloge le reste du temps, sans toucher au bouton"}
          </Text>
        </View>
        <Toggle testID="schedule-toggle" value={schedule.enabled} onChange={(v) => onChange({ ...schedule, enabled: v })} />
      </View>
      {schedule.enabled ? (
        <>
          <PressableScale testID="schedule-hours-row" style={[s.row, s.divider, { justifyContent: "space-between" }]} onPress={onEditHours}>
            <Text style={s.label}>Plage Transports</Text>
            <Text style={s.value}>
              {schedule.start}–{schedule.end} ›
            </Text>
          </PressableScale>
          <View style={s.days}>
            {DAY_LETTERS.map((l, d) => {
              const on = schedule.days.includes(d);
              return (
                <Pressable key={d} testID={`schedule-day-${d}`} onPress={() => toggleDay(d)} style={[s.day, { backgroundColor: g.page }, on && { backgroundColor: colors.brandPrimary }]}>
                  <Text style={[s.dayText, on && { color: colors.onBrand }]}>{l}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={s.hint}>
            {schedule.override
              ? "Vous avez changé d’écran à la main : le planning reprend au prochain changement."
              : next
                ? `Prochain changement à ${next.getHours()}:${String(next.getMinutes()).padStart(2, "0")}.`
                : ""}
          </Text>
        </>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ message pour l'objet
const DURATIONS = [
  { m: 60, label: "1 h" },
  { m: 180, label: "3 h" },
  { m: 480, label: "8 h" },
];

export function MessageCard({
  message,
  onSend,
  onClear,
}: {
  message?: DeviceMessage | null;
  onSend: (text: string, minutes: number) => void;
  onClear: () => void;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [text, setText] = useState("");
  const [minutes, setMinutes] = useState(180);
  if (message?.text)
    return (
      <View style={[s.card, { backgroundColor: g.card }]} testID="message-card">
        <View style={[s.row, { paddingVertical: 12, alignItems: "flex-start" }]}>
          <View style={s.bubble}>
            <Lucide name="message-square" size={16} color={colors.onBrand} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.label} testID="message-active">
              {message.text}
            </Text>
            <Text style={s.sub}>
              Sur l’écran encore {message.minutes_left != null ? countdown(message.minutes_left).replace("dans ", "") : "un moment"}
              {message.sender ? ` · de ${message.sender}` : ""}
            </Text>
          </View>
          <PressableScale testID="message-clear" onPress={onClear} hitSlop={8} style={s.clear}>
            <Text style={[s.sub, { color: colors.error }]}>Effacer</Text>
          </PressableScale>
        </View>
      </View>
    );
  const send = () => {
    if (!text.trim()) return;
    onSend(text.trim(), minutes);
    setText("");
  };
  return (
    <View style={[s.card, { backgroundColor: g.card }]} testID="message-card">
      <View style={{ padding: 12, gap: 10 }}>
        <TextInput
          testID="message-input"
          value={text}
          onChangeText={(t: string) => setText(t.slice(0, 80))}
          placeholder="Un mot à afficher sur l’objet…"
          placeholderTextColor={colors.muted}
          style={[s.input, { backgroundColor: g.page }]}
          returnKeyType="send"
          onSubmitEditing={send}
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {DURATIONS.map((d) => (
            <Pressable key={d.m} testID={`message-duration-${d.m}`} onPress={() => setMinutes(d.m)} style={[s.chip, { backgroundColor: g.page }, minutes === d.m && { backgroundColor: colors.onSurface }]}>
              <Text style={[s.chipText, minutes === d.m && { color: colors.surface }]}>{d.label}</Text>
            </Pressable>
          ))}
          <Text style={[s.sub, { flex: 1, textAlign: "right" }]}>{text.length}/80</Text>
          <PressableScale testID="message-send" onPress={send} disabled={!text.trim()} style={[s.send, !text.trim() && { opacity: 0.4 }]}>
            <Lucide name="send" size={16} color={colors.onBrand} />
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { borderRadius: radii.card, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  row: { minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  time: { fontFamily: fonts.semibold, fontSize: 28, letterSpacing: -0.8, color: c.onSurface, minWidth: 76 },
  label: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  value: { fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  hint: { paddingHorizontal: 16, paddingBottom: 12, fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  add: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  addText: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  days: { flexDirection: "row", gap: 6, padding: 12 },
  day: { flex: 1, height: 36, borderRadius: 18, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
  bubble: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  clear: { height: 30, justifyContent: "center" },
  input: {
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: c.surface,
    paddingHorizontal: 14,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: c.onSurface,
  },
  chip: { height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  chipText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
}));
