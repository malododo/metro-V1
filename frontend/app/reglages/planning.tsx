// Réglages › Programme des écrans (ancien « Écran selon l'heure ») : l'objet change d'écran tout seul. Une à trois
// plages (un écran, des heures, des jours) et l'écran du reste du temps ; une frise montre la journée d'aujourd'hui.
// Le bouton de l'objet reste libre : un appui change d'écran, le programme reprend au changement suivant.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { DAY_LETTERS, DisplayMode, ScreenSchedule, ScreenSlot } from "@/src/api";
import { Group, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { durationLabel, MiniDial, TimeRangeDial } from "@/src/components/TimeRangeDial";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const SCREENS: { v: DisplayMode; label: string; icon: string; tint: string }[] = [
  { v: "transport", label: "Transports", icon: "train-front", tint: TINT.blue },
  { v: "clock", label: "Horloge", icon: "clock", tint: TINT.orange },
  { v: "home", label: "Maison", icon: "house", tint: TINT.green },
];
const meta = (v: DisplayMode) => SCREENS.find((x) => x.v === v) ?? SCREENS[0];
const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
};
// même règle que le serveur (transit.in_window) : une plage qui passe minuit compte pour son jour de début
function inSlot(sl: ScreenSlot, wd: number, m: number) {
  const s = toMin(sl.start), e = toMin(sl.end);
  if (s === e) return false;
  if (s < e) return sl.days.includes(wd) && s <= m && m < e;
  return (sl.days.includes(wd) && m >= s) || (sl.days.includes((wd + 6) % 7) && m < e);
}
const slotsOf = (sc: ScreenSchedule): ScreenSlot[] => [{ start: sc.start, end: sc.end, days: sc.days, screen: sc.screen ?? "transport" }, ...(sc.slots ?? [])];

export default function PlanningSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [editing, setEditing] = useState<number | null>(null);
  const sc = m.schedule;
  const slots = slotsOf(sc);
  const other: DisplayMode = sc.other ?? "clock";
  const homeOn = !!m.device?.home_enabled;
  const choices = SCREENS.filter((x) => x.v !== "home" || homeOn || slots.some((sl) => sl.screen === "home") || other === "home");
  const save = (list: ScreenSlot[], patch: Partial<ScreenSchedule> = {}) => {
    const [first, ...rest] = list;
    m.setSchedule({ ...sc, ...patch, start: first.start, end: first.end, days: first.days, screen: first.screen, slots: rest });
  };
  const setSlot = (i: number, p: Partial<ScreenSlot>) => save(slots.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const next = sc.next_switch ? new Date(sc.next_switch) : null;

  // la frise d'aujourd'hui : l'écran de chaque quart d'heure
  const now = new Date();
  const wd = (now.getDay() + 6) % 7;
  const screenAt = (min: number) => slots.find((sl) => inSlot(sl, wd, min))?.screen ?? other;
  const runs: { from: number; to: number; screen: DisplayMode }[] = [];
  for (let q = 0; q < 96; q++) {
    const sc2 = screenAt(q * 15);
    const last = runs[runs.length - 1];
    if (last && last.screen === sc2) last.to = (q + 1) * 15;
    else runs.push({ from: q * 15, to: (q + 1) * 15, screen: sc2 });
  }
  const nowMin = now.getHours() * 60 + now.getMinutes();

  return (
    <SubPage title="Programme des écrans" testID="settings-planning">
      <Text style={s.lead}>{t("L’objet change d’écran tout seul selon l’heure. Le bouton reste libre : après un appui, le programme reprend au changement suivant.")}</Text>
      <Group>
        <ToggleRow icon="calendar-clock" tint={TINT.purple} label="Changer d’écran tout seul" value={sc.enabled} onChange={(v) => m.setSchedule({ ...sc, enabled: v })} testID="schedule-toggle" />
      </Group>

      {sc.enabled ? (
        <>
          {/* aujourd'hui, d'un coup d'œil */}
          <View style={[s.dayCard, { backgroundColor: g.card }]} testID="schedule-timeline">
            <Text style={s.cap}>{t("Aujourd’hui")}</Text>
            <View style={s.bar}>
              {runs.map((r, i) => (
                <View key={i} style={{ flex: r.to - r.from, backgroundColor: meta(r.screen).tint, marginLeft: i ? 2 : 0 }} />
              ))}
              <View style={[s.nowMark, { left: `${(nowMin / 1440) * 100}%`, borderColor: g.card, backgroundColor: colors.onSurface }]} />
            </View>
            <View style={s.hours}>
              {["0 h", "6 h", "12 h", "18 h", "24 h"].map((h) => (
                <Text key={h} style={s.hour}>{h}</Text>
              ))}
            </View>
            <View style={s.legend}>
              {SCREENS.filter((x) => runs.some((r) => r.screen === x.v)).map((x) => (
                <View key={x.v} style={s.legendItem}>
                  <View style={[s.legendDot, { backgroundColor: x.tint }]} />
                  <Text style={s.legendText}>{t(x.label)}</Text>
                </View>
              ))}
            </View>
            {sc.override ? (
              <Text style={s.note}>{t("Vous avez changé d’écran à la main : le programme reprend au prochain changement.")}</Text>
            ) : next ? (
              <Text style={s.note}>{`${t("Prochain changement à")} ${next.getHours()}:${String(next.getMinutes()).padStart(2, "0")}`}</Text>
            ) : null}
          </View>

          <Text style={s.head}>{t("Plages")}</Text>
          {slots.map((sl, i) => {
            const mt = meta(sl.screen);
            return (
              <View key={i} style={[s.slot, { backgroundColor: g.card }]} testID={`slot-card-${i}`}>
                <View style={s.slotTop}>
                  <PressableScale testID={`slot-hours-${i}`} onPress={() => setEditing(i)} scaleTo={0.97} style={s.slotHours}>
                    <MiniDial start={sl.start} end={sl.end} tint={mt.tint} track={g.page} />
                    <View style={{ gap: 1 }}>
                      <Text style={s.slotTime}>{`${sl.start} – ${sl.end}`}</Text>
                      <Text style={s.slotDur}>{`${durationLabel(toMin(sl.start), toMin(sl.end))} · ${t("toucher pour changer")}`}</Text>
                    </View>
                  </PressableScale>
                  {slots.length > 1 ? (
                    <Pressable hitSlop={10} onPress={() => save(slots.filter((_, k) => k !== i))} testID={`slot-remove-${i}`}>
                      <Lucide name="x" size={18} color={colors.muted} />
                    </Pressable>
                  ) : null}
                </View>
                <View style={s.chips}>
                  {choices.map((x) => {
                    const on = sl.screen === x.v;
                    return (
                      <Pressable key={x.v} testID={`slot-screen-${i}-${x.v}`} onPress={() => setSlot(i, { screen: x.v })} style={[s.chip, { backgroundColor: on ? x.tint : g.page }]}>
                        <Lucide name={x.icon as any} size={14} color={on ? "#FFFFFF" : colors.muted} />
                        <Text style={[s.chipText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(x.label)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={s.days}>
                  {DAY_LETTERS.map((l, d) => {
                    const on = sl.days.includes(d);
                    return (
                      <Pressable
                        key={d}
                        testID={`slot-day-${i}-${d}`}
                        onPress={() => setSlot(i, { days: on ? sl.days.filter((x) => x !== d) : [...sl.days, d].sort() })}
                        style={[s.day, { backgroundColor: on ? mt.tint : g.page }]}
                      >
                        <Text style={[s.dayText, on && { color: "#FFFFFF" }]}>{l}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
          {slots.length < 3 ? (
            <PressableScale
              testID="slot-add"
              onPress={() => save([...slots, { start: "18:00", end: "22:00", days: [0, 1, 2, 3, 4, 5, 6], screen: homeOn ? "home" : other === "clock" ? "transport" : "clock" }])}
              scaleTo={0.98}
              style={[s.add, { backgroundColor: g.card }]}
            >
              <Lucide name="plus" size={18} color={colors.brandPrimary} />
              <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter une plage")}</Text>
            </PressableScale>
          ) : null}

          <Text style={s.head}>{t("Le reste du temps")}</Text>
          <View style={[s.slot, { backgroundColor: g.card }]}>
            <View style={s.chips}>
              {choices.map((x) => {
                const on = other === x.v;
                return (
                  <Pressable key={x.v} testID={`schedule-other-${x.v}`} onPress={() => m.setSchedule({ ...sc, other: x.v })} style={[s.chip, { backgroundColor: on ? x.tint : g.page }]}>
                    <Lucide name={x.icon as any} size={14} color={on ? "#FFFFFF" : colors.muted} />
                    <Text style={[s.chipText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(x.label)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          {!homeOn ? <Text style={s.foot}>{t("L’écran Maison s’active depuis l’accueil (tuile Maison).")}</Text> : null}
        </>
      ) : null}

      <SlotSheet
        slot={editing != null ? slots[editing] ?? null : null}
        tint={editing != null ? meta(slots[editing]?.screen ?? "transport").tint : TINT.blue}
        title={editing != null ? `${t("Plage")} · ${t(meta(slots[editing]?.screen ?? "transport").label)}` : ""}
        onClose={() => setEditing(null)}
        onSave={(a, b) => {
          if (editing != null) setSlot(editing, { start: a, end: b });
          setEditing(null);
        }}
      />
    </SubPage>
  );
}

// Les heures d'une plage : le cadran de 24 heures, et quelques plages toutes faites
const PRESETS: { label: string; start: string; end: string }[] = [
  { label: "Matin", start: "06:30", end: "09:00" },
  { label: "Journée", start: "09:00", end: "18:00" },
  { label: "Soirée", start: "18:30", end: "23:00" },
  { label: "Nuit", start: "23:00", end: "07:00" },
];
function SlotSheet({ slot, tint, title, onClose, onSave }: { slot: ScreenSlot | null; tint: string; title: string; onClose: () => void; onSave: (a: string, b: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [a, setA] = useState(slot?.start ?? "07:00");
  const [b, setB] = useState(slot?.end ?? "09:00");
  useEffect(() => {
    if (slot) {
      setA(slot.start);
      setB(slot.end);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!slot, slot?.start, slot?.end]);
  return (
    <Sheet visible={!!slot} title={title} onClose={onClose} testID="slot-sheet">
      <Text style={s.dialHint}>{t("Tirez le début ou la fin. Tirez l’arc pour décaler toute la plage.")}</Text>
      <TimeRangeDial start={a} end={b} tint={tint} onChange={(x, y) => (setA(x), setB(y))} testID="slot-dial" />
      <View style={s.presets}>
        {PRESETS.map((p) => {
          const on = p.start === a && p.end === b;
          return (
            <Pressable key={p.label} testID={`slot-preset-${p.label}`} onPress={() => (setA(p.start), setB(p.end))} style={[s.preset, { backgroundColor: on ? tint : colors.surfaceTertiary }]}>
              <Text style={[s.presetText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(p.label)}</Text>
              <Text style={[s.presetSub, { color: on ? "rgba(255,255,255,0.85)" : colors.muted }]}>{`${p.start.replace(/^0/, "")}–${p.end.replace(/^0/, "")}`}</Text>
            </Pressable>
          );
        })}
      </View>
      <PressableScale testID="slot-save" onPress={() => onSave(a, b)} scaleTo={0.97} style={[s.save, { backgroundColor: colors.brandPrimary }]}>
        <Text style={[s.saveText, { color: colors.onBrandPrimary }]}>{t("Valider")}</Text>
      </PressableScale>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  dialHint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center", paddingHorizontal: 12, marginBottom: 6 },
  presets: { flexDirection: "row", gap: 8, marginTop: 10 },
  preset: { flex: 1, borderRadius: 14, paddingVertical: 9, alignItems: "center", gap: 1 },
  presetText: { fontFamily: fonts.semibold, fontSize: 14 },
  presetSub: { fontFamily: fonts.regular, fontSize: 11.5, fontVariant: ["tabular-nums"] },
  save: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 14 },
  saveText: { fontFamily: fonts.semibold, fontSize: 17 },
  lead: { paddingHorizontal: 4, paddingTop: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted },
  dayCard: { marginTop: 18, borderRadius: 16, padding: 16, gap: 8 },
  cap: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  bar: { height: 22, borderRadius: 7, overflow: "visible", flexDirection: "row" },
  nowMark: { position: "absolute", top: -5, width: 4, height: 32, marginLeft: -2, borderRadius: 2, borderWidth: 1 },
  hours: { flexDirection: "row", justifyContent: "space-between" },
  hour: { fontFamily: fonts.regular, fontSize: 11.5, color: c.muted, fontVariant: ["tabular-nums"] },
  legend: { flexDirection: "row", gap: 14, flexWrap: "wrap", marginTop: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendText: { fontFamily: fonts.medium, fontSize: 13, color: c.onSurface },
  note: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  slot: { borderRadius: 16, padding: 14, gap: 12, marginBottom: 10 },
  slotTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  slotHours: { flexDirection: "row", alignItems: "center", gap: 12 },
  slotDur: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  slotTime: { fontFamily: fonts.semibold, fontSize: 24, color: c.onSurface, letterSpacing: -0.4, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14 },
  days: { flexDirection: "row", gap: 6 },
  day: { flex: 1, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: 14, color: c.onSurface },
  add: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 50, borderRadius: 16 },
  addText: { fontFamily: fonts.semibold, fontSize: 16 },
  foot: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
