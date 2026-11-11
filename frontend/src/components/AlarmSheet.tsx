import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, View, Animated, useWindowDimensions } from "react-native";
import { useKeyboardLift, useSheetDrag } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { setPhoneAlarm } from "@/modules/app-icon";
import { Alarm, DAY_LETTERS, DAY_NAMES, TRAFFIC_ADVANCE_OPTIONS } from "@/src/api";
import { followAvailable } from "@/src/phoneAlarm";
import { MenuRow, TINT } from "@/src/components/IosList";
import { PressableScale, PrimaryButton, Toggle } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const pad = (n: number) => String(n).padStart(2, "0");
const wrap = (n: number, mod: number) => ((n % mod) + mod) % mod;
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i));
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));

// « 07:00 · lun–ven » — résumé affiché dans le tableau de bord
export function alarmSummary(a?: Alarm | null) {
  if (!a?.enabled) return "Désactivé";
  if (a.adjusted) return `${a.adjusted.time} (avancé) · ${daysLabel(a)}`;
  return `${a.time} · ${daysLabel(a)}`;
}

function daysLabel(a: Alarm) {
  if (a.once) {
    // réveil d'un trajet : une seule fois, ce jour-là
    const d = new Date(`${a.once}T12:00:00`);
    const tomorrow = new Date(Date.now() + 86400000).toDateString() === d.toDateString();
    return tomorrow ? t("demain seulement") : `${t("le")} ${d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" })}`;
  }
  const days = JSON.stringify(a.days);
  const label =
    a.days.length === 7
      ? "tous les jours"
      : days === "[0,1,2,3,4]"
        ? "lun–ven"
        : a.days.length
          ? a.days.map((d) => DAY_NAMES[d].slice(0, 3).toLowerCase()).join(" ")
          : "aucun jour";
  return label;
}

function Stepper({
  value,
  onMinus,
  onPlus,
  testID,
  width = 56,
}: {
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  testID: string;
  width?: number;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.stepper}>
      <PressableScale testID={`${testID}-minus`} style={s.stepBtn} onPress={onMinus}>
        <Lucide name="minus" size={18} color={colors.onSurface} />
      </PressableScale>
      <Text style={[s.value, { minWidth: width }]} testID={`${testID}-value`}>
        {value}
      </Text>
      <PressableScale testID={`${testID}-plus`} style={s.stepBtn} onPress={onPlus}>
        <Lucide name="plus" size={18} color={colors.onSurface} />
      </PressableScale>
    </View>
  );
}

function RowIcon({ name, tint }: { name: string; tint: string }) {
  const s = useStyles();
  return (
    <View style={[s.rowIcon, { backgroundColor: tint }]}>
      <Lucide name={name as any} size={17} color="#FFFFFF" />
    </View>
  );
}

export function AlarmSheet({
  visible,
  alarm,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  alarm: Alarm;
  onClose: () => void;
  onSave: (a: Alarm) => void;
  onDelete?: () => void; // absent : réveil unique, on ne peut pas le supprimer
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const lift = useKeyboardLift(visible);
  const drag = useSheetDrag(onClose, visible);
  const [a, setA] = useState<Alarm>(alarm);
  const [alsoPhone, setAlsoPhone] = useState(false);
  useEffect(() => {
    if (visible) setA(alarm);
  }, [visible, alarm]);

  const [h, m] = a.time.split(":").map(Number);
  const setTime = (hh: number, mm: number) => setA({ ...a, time: `${pad(wrap(hh, 24))}:${pad(wrap(mm, 60))}` });
  const toggleDay = (d: number) =>
    setA({ ...a, days: a.days.includes(d) ? a.days.filter((x) => x !== d) : [...a.days, d].sort() });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1 }} onLayout={lift.onLayout}>
      <Pressable style={s.backdrop} onPress={onClose} testID="alarm-backdrop">
        <Animated.View style={drag.style} {...drag.panHandlers}>
        <Pressable style={[s.sheet, { maxHeight: winH * 0.92 - lift.kb, paddingBottom: insets.bottom + 24 + lift.kb }]} testID="alarm-sheet">
          <ScrollView contentContainerStyle={{ gap: 16 }} showsVerticalScrollIndicator={false} onScroll={drag.onScroll} scrollEventThrottle={drag.scrollEventThrottle}>
          <View style={s.grabber} />
          <View style={s.titleRow}>
            <Text style={s.title}>Réveil</Text>
            {onDelete ? (
              <PressableScale testID="alarm-delete-button" onPress={onDelete} hitSlop={8} style={s.delete}>
                <Lucide name="trash-2" size={18} color={colors.error} />
                <Text style={[s.hint, { color: colors.error }]}>Supprimer</Text>
              </PressableScale>
            ) : null}
          </View>
          <Text style={s.desc}>
            Sonne même quand l’écran est en pause ou éteint, et même sans Wi-Fi. Il faut un buzzer branché sur l’objet.
          </Text>

          <View style={s.card}>
            <View style={s.row}>
              <RowIcon name="tag" tint={TINT.gray} />
              <Text style={s.rowLabel}>Nom</Text>
              <TextInput
                testID="alarm-label-input"
                value={a.label ?? ""}
                onChangeText={(t: string) => setA({ ...a, label: t.slice(0, 30) })}
                placeholder="Semaine, week-end…"
                placeholderTextColor={colors.muted}
                style={s.input}
              />
            </View>
            <View style={s.divider} />
            <View style={s.row}>
              <RowIcon name="alarm-clock" tint={TINT.red} />
              <Text style={[s.rowLabel, { flex: 1 }]}>Activer le réveil</Text>
              <Toggle testID="alarm-enabled-toggle" value={a.enabled} onChange={(v) => setA({ ...a, enabled: v })} />
            </View>
            <View style={s.divider} />
            <WheelGroup>
              <Wheel cyclic testID="alarm-hour" labels={HOURS} value={h} onChange={(v) => setTime(v, m)} />
              <Text style={s.colon}>:</Text>
              <Wheel cyclic testID="alarm-minute" labels={MINUTES} value={m} onChange={(v) => setTime(h, v)} />
            </WheelGroup>
            <View style={s.divider} />
            <View style={[s.row, { gap: 6 }]}>
              {DAY_LETTERS.map((letter, d) => {
                const on = a.days.includes(d);
                return (
                  <Pressable
                    key={d}
                    testID={`alarm-day-${d}`}
                    accessibilityLabel={DAY_NAMES[d]}
                    onPress={() => toggleDay(d)}
                    style={[s.day, on ? { backgroundColor: colors.brandPrimary } : { backgroundColor: colors.surface }]}
                  >
                    <Text style={[s.dayText, { color: on ? colors.onBrand : colors.onSurface }]}>{letter}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={s.divider} />
            <View style={s.row}>
              <RowIcon name="repeat" tint={TINT.orange} />
              <Text style={[s.rowLabel, { flex: 1 }]} numberOfLines={1}>Rappel</Text>
              <Stepper
                testID="alarm-snooze"
                value={`${a.snooze_minutes} min`}
                onMinus={() => setA({ ...a, snooze_minutes: Math.max(1, a.snooze_minutes - 1) })}
                onPlus={() => setA({ ...a, snooze_minutes: Math.min(30, a.snooze_minutes + 1) })}
                width={64}
              />
            </View>
          </View>
          <View style={s.card}>
            <View style={s.row}>
              <RowIcon name="volume-1" tint={TINT.green} />
              <View style={{ flex: 1, gap: 2, paddingVertical: 10 }}>
                <Text style={s.rowLabel}>Réveil progressif</Text>
                <Text style={s.hint}>Commence tout doux, puis plus fort toutes les 15 s</Text>
              </View>
              <Toggle testID="alarm-gentle-toggle" value={a.gentle ?? true} onChange={(v) => setA({ ...a, gentle: v })} />
            </View>
          </View>
          <View style={s.card}>
            <MenuRow icon="triangle-alert" tint={TINT.orange}
              testID="alarm-traffic-advance"
              label="Si le trafic est perturbé"
              sub="Le réveil sonne plus tôt et l’objet dit pourquoi"
              value={a.traffic_advance ?? 0}
              valueLabel={(a.traffic_advance ?? 0) ? `${a.traffic_advance} min plus tôt` : "Non"}
              options={TRAFFIC_ADVANCE_OPTIONS.map((m) => ({ value: m, label: m === 0 ? "Ne rien changer" : `${m} min plus tôt` }))}
              onChange={(m) => setA({ ...a, traffic_advance: m })}
            />
          </View>
          {followAvailable() ? (
            <View style={s.card}>
              <View style={s.row}>
                <RowIcon name="smartphone" tint={TINT.blue} />
                <View style={{ flex: 1, gap: 2, paddingVertical: 10 }}>
                  <Text style={s.rowLabel}>Aussi sur le téléphone</Text>
                  <Text style={s.hint}>Crée ce réveil dans l’appli Horloge en enregistrant</Text>
                </View>
                <Toggle testID="alarm-phone-toggle" value={alsoPhone} onChange={setAlsoPhone} />
              </View>
            </View>
          ) : null}
          <Text style={s.hint}>Sur l’objet : appui court = répéter, appui long = arrêter.</Text>

          <PrimaryButton
            testID="alarm-save-button"
            label="Enregistrer"
            onPress={() => {
              if (alsoPhone && a.enabled) setPhoneAlarm(h, m, a.days, a.label || "Quai d’heure");
              onSave(a);
            }}
          />
          </ScrollView>
        </Pressable>
        </Animated.View>
      </Pressable>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  delete: { flexDirection: "row", alignItems: "center", gap: 6, height: 36 },
  input: { flex: 1, marginLeft: 16, textAlign: "right", fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 100, backgroundColor: c.border },
  title: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.6, color: c.onSurface },
  desc: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  hint: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary },
  divider: { height: 1, backgroundColor: c.divider, marginLeft: 16 },
  row: { minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  rowIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  colon: { fontFamily: fonts.semibold, fontSize: 30, color: c.onSurface, marginTop: -4 },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  value: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, textAlign: "center" },
  day: { flex: 1, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", marginVertical: 12 },
  dayText: { fontFamily: fonts.semibold, fontSize: 15 },
}));
