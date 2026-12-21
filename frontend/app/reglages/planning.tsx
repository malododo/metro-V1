// Réglages › Programme (V10, point 11) : « Programme des écrans » et « Veille et nuit » réunis en une page. En haut,
// Semaine / Week-end ; la journée en une barre (Nuit, Transport, Horloge, Maison) ; dessous, les moments
// (« Transport 6:30 – 10:00 »), l'écran du reste du temps, la nuit (les heures calmes : l'écran se repose) et
// « Ajouter un moment ». Le bouton de l'objet reste libre : après un appui, le programme reprend au changement suivant.
// Ce qui était aussi dans « Veille et nuit » : le fond noir, le capteur de lumière, l'écran allumé et la pause sont
// dans Réglages de l'écran › Écran ; l'absence (voyage) en bas de Mes lieux.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { DisplayMode, ScreenSchedule, ScreenSlot } from "@/src/api";
import { GlassButton } from "@/src/components/GlassButton";
import { Group, MenuRow, PopMenu, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { minuteChoices, slotDuration } from "@/src/slotTime";

const SCREENS: { v: DisplayMode; label: string; icon: string; tint: string }[] = [
  { v: "transport", label: "Transport", icon: "train-front", tint: TINT.blue },
  { v: "clock", label: "Horloge", icon: "clock", tint: TINT.orange },
  { v: "home", label: "Maison", icon: "house", tint: TINT.green },
];
const NIGHT = { label: "Nuit", tint: "#3A3B45", icon: "moon", row: TINT.indigo };
const meta = (v: DisplayMode) => SCREENS.find((x) => x.v === v) ?? SCREENS[0];
const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return (h % 24) * 60 + (m || 0);
};
const short = (hm: string) => hm.replace(/^0(\d)/, "$1"); // « 06:30 » → « 6:30 »
const range = (a: string, b: string) => `${short(a)} – ${short(b)}`;
// même règle que le serveur (transit.in_window) : un moment qui passe minuit compte pour son jour de début
function inSlot(sl: ScreenSlot, wd: number, m: number) {
  const s = toMin(sl.start), e = toMin(sl.end);
  if (s === e) return false;
  if (s < e) return sl.days.includes(wd) && s <= m && m < e;
  return (sl.days.includes(wd) && m >= s) || (sl.days.includes((wd + 6) % 7) && m < e);
}
const inQuiet = (qs: number, qe: number, m: number) => (qs === qe ? false : qs < qe ? m >= qs && m < qe : m >= qs || m < qe);
const slotsOf = (sc: ScreenSchedule): ScreenSlot[] =>
  sc.enabled ? [{ start: sc.start, end: sc.end, days: sc.days, screen: sc.screen ?? "transport" }, ...(sc.slots ?? [])] : [];

type Tab = "week" | "weekend";
const TAB_DAYS: Record<Tab, number[]> = { week: [0, 1, 2, 3, 4], weekend: [5, 6] };
const MAX_MOMENTS = 6;

export default function PlanningSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const today = (new Date().getDay() + 6) % 7; // lundi = 0
  const [tab, setTab] = useState<Tab>(today >= 5 ? "weekend" : "week");
  const [editing, setEditing] = useState<{ i: number | null; slot: ScreenSlot } | null>(null);
  const [night, setNight] = useState(false);
  const sc = m.schedule;
  const all = slotsOf(sc);
  const p = m.profile;
  const qs = p?.quiet_start ?? "00:00";
  const qe = p?.quiet_end ?? "06:00";
  const nightClock = p?.night_mode ?? true;
  const homeOn = true; // V11 (D23)
  // sans moment, le reste du temps est l'écran choisi maintenant ; avec, l'écran « du reste du temps »
  const rest: DisplayMode = all.length ? sc.other ?? "clock" : m.mode;
  const choices = SCREENS.filter((x) => x.v !== "home" || homeOn || all.some((sl) => sl.screen === "home") || rest === "home");
  const days = TAB_DAYS[tab];
  const wd = days.includes(today) ? today : days[0];

  // le premier moment porte le programme côté serveur ; les autres vont dans « slots » ; plus de moment = programme arrêté
  const save = (list: ScreenSlot[]) => {
    if (!list.length) return m.setSchedule({ ...sc, enabled: false, slots: [] });
    const [first, ...others] = list;
    m.setSchedule({ ...sc, enabled: true, other: rest, start: first.start, end: first.end, days: first.days, screen: first.screen, slots: others });
  };
  // un moment qui vaut aussi pour l'autre onglet : on ne change que celui de cet onglet (il est séparé en deux)
  const apply = (i: number | null, next: ScreenSlot | null) => {
    if (i == null) return next && save([...all, { ...next, days }]);
    const cur = all[i];
    const others = all.filter((_, k) => k !== i);
    const outside = cur.days.filter((d) => !days.includes(d));
    const split = outside.length > 0 && cur.days.some((d) => days.includes(d)) && all.length < MAX_MOMENTS;
    if (!next) return save(split ? [...others, { ...cur, days: outside }] : others);
    save(split ? [...others, { ...cur, days: outside }, { ...next, days: cur.days.filter((d) => days.includes(d)) }] : [...others, { ...next, days: cur.days }]);
  };

  // la journée de l'onglet, par quarts d'heure : la nuit d'abord (l'écran se repose), puis les moments, puis le reste
  const qsm = toMin(qs), qem = toMin(qe);
  const at = (min: number): DisplayMode | "night" => (inQuiet(qsm, qem, min) ? "night" : all.find((sl) => inSlot(sl, wd, min))?.screen ?? rest);
  const runs: { from: number; to: number; k: DisplayMode | "night" }[] = [];
  for (let q = 0; q < 96; q++) {
    const k = at(q * 15);
    const last = runs[runs.length - 1];
    if (last && last.k === k) last.to = (q + 1) * 15;
    else runs.push({ from: q * 15, to: (q + 1) * 15, k });
  }
  // V10.5 : la ligne « Le reste du temps » montrait ses heures (« 10:00 – 23:00 ») comme un moment qu'on ne pouvait pas
  // régler ; elle dit maintenant seulement son écran. Ses heures se voient sur la barre, et changent avec les moments.
  const shown = all
    .map((sl, i) => ({ sl, i }))
    .filter(({ sl }) => sl.days.some((d) => days.includes(d)))
    .sort((a, b) => ((toMin(a.sl.start) - qem + 1440) % 1440) - ((toMin(b.sl.start) - qem + 1440) % 1440));
  const next = sc.next_switch ? new Date(sc.next_switch) : null;
  const [barW, setBarW] = useState(0);

  return (
    <SubPage
      title="Programme"
      testID="settings-planning"
      // V14 (maquette B7) : « Ajouter un moment » devient le « + » en haut à droite (caché quand il y en a assez)
      right={
        all.length < MAX_MOMENTS ? (
          <GlassButton
            testID="moment-add"
            icon="plus"
            size={24}
            tint={colors.brandPrimary}
            label={t("Ajouter un moment")}
            onPress={() => setEditing({ i: null, slot: { start: tab === "week" ? "18:00" : "09:00", end: tab === "week" ? "22:00" : "12:00", days, screen: choices.find((x) => x.v !== rest)?.v ?? "transport" } })}
          />
        ) : undefined
      }
    >
      <View style={{ marginTop: 16 }}>
        <Segmented
          testID="planning-tab"
          value={tab}
          onChange={setTab}
          options={[
            { value: "week", label: "Semaine" },
            { value: "weekend", label: "Week-end" },
          ]}
        />
      </View>

      {/* la journée d'un coup d'œil : la nuit, puis l'écran de chaque moment */}
      <View style={s.dayBox} testID="schedule-timeline">
        <View style={s.bar} onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setBarW(e.nativeEvent.layout.width)}>
          {runs.map((r, i) => {
            const c = r.k === "night" ? NIGHT : meta(r.k);
            const label = t(c.label);
            const w = ((r.to - r.from) / 1440) * barW;
            return (
              <View key={i} style={[s.seg, { flex: r.to - r.from, backgroundColor: c.tint }]}>
                {w > label.length * 8.5 + 14 ? <Text style={s.segText} numberOfLines={1}>{label}</Text> : null}
              </View>
            );
          })}
        </View>
        <View style={s.hours}>
          {["0 h", "6 h", "12 h", "18 h", "24 h"].map((h) => (
            <Text key={h} style={s.hour}>{h}</Text>
          ))}
        </View>
        {sc.override ? (
          <Text style={s.note}>{t("Vous avez changé d’écran à la main : le programme reprend au prochain changement.")}</Text>
        ) : next && all.length && days.includes(today) ? (
          <Text style={s.note}>{`${t("Prochain changement à")} ${next.getHours()}:${String(next.getMinutes()).padStart(2, "0")}`}</Text>
        ) : null}
      </View>

      <Group testID="moments">
        {[
          ...shown.map(({ sl, i }) => {
            const mt = meta(sl.screen);
            return <Row key={`m${i}`} testID={`moment-${i}`} icon={mt.icon} tint={mt.tint} label={mt.label} value={range(sl.start, sl.end)} onPress={() => setEditing({ i, slot: sl })} />;
          }),
          <MenuRow
            key="rest"
            testID="moment-rest"
            icon={meta(rest).icon}
            tint={meta(rest).tint}
            label="Le reste du temps"
            value={rest}
            valueLabel={t(meta(rest).label)}
            options={choices.map((x) => ({ value: x.v, label: x.label }))}
            onChange={(v) => (all.length ? m.setSchedule({ ...sc, other: v }) : m.setScreen(v, m.clockStyle))}
          />,
          <Row key="night" testID="moment-night" icon={NIGHT.icon} tint={NIGHT.row} label="Nuit" sub={nightClock ? "Horloge de nuit" : "Écran éteint"} value={range(qs, qe)} onPress={() => setNight(true)} />,
        ]}
      </Group>

      <Group footer="Pendant la nuit, l’écran se repose : il affiche « en veille », ou l’heure et la météo de demain si l’horloge de nuit est allumée.">
        <ToggleRow icon="clock" tint={TINT.indigo} label="Horloge la nuit" value={nightClock} onChange={(x) => m.patchProfile({ night_mode: x })} testID="toggle-night-mode" />
      </Group>

      <MomentSheet
        edit={editing}
        choices={choices}
        onClose={() => setEditing(null)}
        onSave={(sl) => {
          apply(editing!.i, sl);
          setEditing(null);
        }}
        onDelete={() => {
          apply(editing!.i, null);
          setEditing(null);
        }}
      />
      <QuietHoursSheet
        visible={night}
        start={qs}
        end={qe}
        title="Nuit"
        description="L’écran se repose pendant ces heures, chaque jour."
        onClose={() => setNight(false)}
        onSave={(a, b) => {
          setNight(false);
          m.patchProfile({ quiet_start: a, quiet_end: b });
        }}
      />
    </SubPage>
  );
}

// Un moment : son écran, ses heures (le cadran de 24 heures et quelques heures toutes faites), le retirer
function MomentSheet({ edit, choices, onClose, onSave, onDelete }: { edit: { i: number | null; slot: ScreenSlot } | null; choices: typeof SCREENS; onClose: () => void; onSave: (sl: ScreenSlot) => void; onDelete: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [a, setA] = useState(edit?.slot.start ?? "07:00");
  const [b, setB] = useState(edit?.slot.end ?? "09:00");
  const [screen, setScreen] = useState<DisplayMode>(edit?.slot.screen ?? "transport");
  useEffect(() => {
    if (edit) {
      setA(edit.slot.start);
      setB(edit.slot.end);
      setScreen(edit.slot.screen);
    }
  }, [edit]);
  const [open, setOpen] = useState<"a" | "b" | null>(null);
  useEffect(() => setOpen(null), [edit]);
  // le moment tout fait qui correspond aux heures (sinon « Sur mesure »), et son menu
  const preset = PRESETS.find((p) => p.start === a && p.end === b) ?? null;
  const momentRef = useRef<any>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const same = slotDuration(a, b) == null;
  return (
    <Sheet visible={!!edit} title={t(edit?.i == null ? "Nouveau moment" : "Moment")} onClose={onClose} grouped testID="slot-sheet">
      {/* V14 (inventaire 7) : la pilule de l'appli (fond gris, choix en blanc), chaque choix garde sa petite icône */}
      <Segmented testID="slot-screen" value={screen} onChange={setScreen} options={choices.map((x) => ({ value: x.v, label: x.label, icon: x.icon, tint: x.tint }))} />
      {/* V14 (20/12, maquette C1 validée) : plus de blocs « Quand » ; une ligne « Moment » en tête du bloc des heures
          ouvre un menu (Matin, Journée, Soirée, Nuit, avec leurs heures) qui remplit Début et Fin. */}
      <View style={[s.times, { backgroundColor: g.card }]} testID="slot-times">
        <View ref={momentRef} collapsable={false}>
          <Pressable
            testID="slot-moment"
            accessibilityRole="button"
            onPress={() => momentRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setMenu({ x, y, w, h }))}
            style={({ pressed }) => [s.timeRow, pressed && { backgroundColor: colors.surfaceTertiary }]}
          >
            <View style={[s.timeIcon, { backgroundColor: TINT.blue }]}>
              <Lucide name="sun" size={17} color={ink.white} />
            </View>
            <View style={s.timeLine}>
              <Text style={[s.timeLabel, { color: colors.onSurface }]}>{t("Moment")}</Text>
              <Text style={[s.durValue, { flex: 0 }]} numberOfLines={1}>{t(preset?.label ?? "Sur mesure")}</Text>
              <Lucide name="chevrons-up-down" size={15} color={colors.muted} />
            </View>
          </Pressable>
        </View>
        <PopMenu
          anchor={menu}
          testID="slot-moment-menu"
          value={preset?.label}
          options={PRESETS.map((p) => ({ value: p.label, label: p.label, detail: `${short(p.start)} – ${short(p.end)}` }))}
          onClose={() => setMenu(null)}
          onSelect={(v) => {
            const p = PRESETS.find((x) => x.label === v);
            setMenu(null);
            if (p) (setA(p.start), setB(p.end), setOpen(null));
          }}
        />
        {(["a", "b"] as const).map((k) => {
          const v = k === "a" ? a : b;
          const on = open === k;
          const [hh, mm] = v.split(":").map(Number);
          const set = (h: number, m: number) => (k === "a" ? setA : setB)(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
          return (
            <View key={k}>
              <Pressable onPress={() => setOpen(on ? null : k)} style={s.timeRow} testID={`slot-${k === "a" ? "start" : "end"}`} accessibilityRole="button">
                <View style={[s.timeIcon, { backgroundColor: k === "a" ? TINT.orange : TINT.red }]}>
                  <Lucide name="clock" size={17} color={ink.white} />
                </View>
                <View style={[s.timeLine, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                  <Text style={[s.timeLabel, { color: colors.onSurface }]}>{t(k === "a" ? "Début" : "Fin")}</Text>
                  <View style={[s.timePill, { backgroundColor: on ? colors.brandPrimary + "1F" : colors.surfaceTertiary }]}>
                    <Text style={[s.timeText, { color: on ? colors.brandPrimary : colors.onSurface }]}>{short(v)}</Text>
                  </View>
                </View>
              </Pressable>
              {on ? (
                <View style={{ paddingBottom: 8 }}>
                  <WheelGroup>
                    <Wheel testID={`slot-${k}-hour`} cyclic labels={HOURS} value={hh} onChange={(h) => set(h, mm)} />
                    <Text style={[s.colon, { color: colors.onSurface }]}>:</Text>
                    {/* Mission P1.4 : un ancien moment hors quart d'heure (08:53) garde sa minute, et la roue la montre */}
                    <Wheel testID={`slot-${k}-minute`} cyclic labels={minuteChoices(mm).map((x) => String(x).padStart(2, "0"))} value={Math.max(0, minuteChoices(mm).indexOf(mm))} onChange={(q) => set(hh, minuteChoices(mm)[q] ?? 0)} />
                  </WheelGroup>
                </View>
              ) : null}
            </View>
          );
        })}
        {/* Mission P1.4 (12/12) : début = fin affichait « 24 h », alors que l'objet n'allume jamais un tel moment ; on le
            dit, et Valider attend une fin différente */}
        <View style={s.timeRow}>
          <View style={[s.timeIcon, { backgroundColor: TINT.purple }]}>
            <Lucide name="clock" size={17} color={ink.white} />
          </View>
          <View style={[s.timeLine, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
            <Text style={[s.timeLabel, { color: colors.onSurface }]}>{t("Durée")}</Text>
            <Text style={[s.durValue, same ? { color: colors.error } : null]} testID="slot-duration" numberOfLines={2}>
              {same ? t("Choisissez une fin différente") : [slotDuration(a, b), daysText(edit?.slot.days ?? [])].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </View>
      </View>
      <PressableScale testID="slot-save" disabled={same} onPress={() => edit && !same && onSave({ ...edit.slot, start: a, end: b, screen })} scaleTo={0.97} style={[s.save, { backgroundColor: colors.brandPrimary, opacity: same ? 0.4 : 1 }]}>
        <Text style={[s.saveText, { color: colors.onBrandPrimary }]}>{t("Valider")}</Text>
      </PressableScale>
      {edit?.i != null ? (
        <Pressable testID="slot-remove" onPress={onDelete} style={s.remove} hitSlop={6}>
          <Text style={[s.removeText, { color: colors.error }]}>{t("Retirer ce moment")}</Text>
        </Pressable>
      ) : null}
    </Sheet>
  );
}

// Les heures d'une plage : le cadran de 24 heures, et quelques plages toutes faites
const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
const daysText = (days: number[]) => {
  const k = [...days].sort().join(",");
  return k === "0,1,2,3,4,5,6" ? t("tous les jours") : k === "0,1,2,3,4" ? t("en semaine") : k === "5,6" ? t("le week-end") : "";
};
const PRESETS: { label: string; start: string; end: string }[] = [
  { label: "Matin", start: "06:30", end: "09:00" },
  { label: "Journée", start: "09:00", end: "18:00" },
  { label: "Soirée", start: "18:30", end: "23:00" },
  { label: "Nuit", start: "23:00", end: "07:00" },
];
const useStyles = makeStyles((c) => ({
  dialHint: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted, textAlign: "center", paddingHorizontal: 12, marginTop: 14, marginBottom: 6 },
  presets: { flexDirection: "row", gap: 8, padding: 8, borderRadius: radii.card },
  sheetTitle: { paddingHorizontal: 16, paddingBottom: 7, marginTop: 22, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  times: { marginTop: 22, borderRadius: radii.card, overflow: "hidden" },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 14 },
  timeIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  timeLine: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 14, minHeight: 52, paddingVertical: 8 },
  timeLabel: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body },
  durValue: { flexShrink: 1, textAlign: "right", fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  timePill: { borderRadius: 8, paddingHorizontal: 11, paddingVertical: 5 },
  timeText: { fontFamily: fonts.semibold, fontSize: fs.body, fontVariant: ["tabular-nums"] },
  colon: { fontFamily: fonts.bold, fontSize: fs.title },
  preset: { flex: 1, borderRadius: radii.tile, paddingVertical: 9, alignItems: "center", gap: 1 },
  presetText: { fontFamily: fonts.semibold, fontSize: fs.text },
  presetSub: { fontFamily: fonts.regular, fontSize: fs.micro, fontVariant: ["tabular-nums"] },
  save: { height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginTop: 26 },
  saveText: { fontFamily: fonts.semibold, fontSize: fs.body },
  remove: { alignItems: "center", paddingVertical: 14 },
  removeText: { fontFamily: fonts.regular, fontSize: fs.body },
  dayBox: { marginTop: 14, gap: 8 },
  bar: { height: 44, borderRadius: radii.chip, overflow: "hidden", flexDirection: "row" },
  seg: { alignItems: "center", justifyContent: "center" },
  segText: { fontFamily: fonts.semibold, fontSize: fs.small, color: ink.white },
  hours: { flexDirection: "row", justifyContent: "space-between" },
  hour: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, fontVariant: ["tabular-nums"] },
  note: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
}));
