// V14 (ARCH-02) : les feuilles de Trajet : l'heure, le réveil de trajet, Me prévenir.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Journey } from "@/src/api";
import { Group, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { locale, t } from "@/src/i18n";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { wakeFor } from "@/src/calm";
import { tomorrow } from "@/src/dates";
import { fonts, useTheme, radii, ink } from "@/src/theme";
import { ridesOf, scheduleLeave, scheduleWake } from "@/src/trip";
import { useMetro } from "@/src/useMetro";
import { storage } from "@/src/utils/storage";
import { haptic } from "@/src/a11y";
import { quiet, noteQuiet } from "@/src/quiet";
import { useStyles } from "@/src/journey/styles";
import { hhmm, pad, sameDay, type End, type When } from "@/src/journey/common";

/** « Partir à » / « Arriver à » : le jour en pastilles, l'heure à la roue, dans la page ; la réponse se recalcule dessous */
export function InlineTime({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const dayOf = (d: Date) => Math.max(0, Math.min(6, Math.round((new Date(d.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000)));
  const [day, setDay] = useState(dayOf(value));
  const [h, setH] = useState(value.getHours());
  const [mi, setMi] = useState(Math.round(value.getMinutes() / 5) % 12);
  const apply = (dd: number, hh: number, mm: number) => {
    const d = new Date();
    d.setDate(d.getDate() + dd);
    d.setHours(hh, mm * 5, 0, 0);
    onChange(d);
  };
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return i === 0 ? t("Aujourd’hui") : i === 1 ? t("Demain") : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  });
  return (
    <View style={[s.qTime, { backgroundColor: g.card }]} testID="journey-time-inline">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map((d, i) => (
          <Pressable key={i} onPress={() => (haptic("select"), setDay(i), apply(i, h, mi))} style={[s.tDay, { backgroundColor: day === i ? colors.onSurface : colors.surfaceTertiary }]} testID={`journey-day-${i}`}>
            <Text style={[s.tDayText, { color: day === i ? colors.surface : colors.onSurface }]}>{d}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ marginTop: 6 }}>
        <WheelGroup>
          <Wheel testID="journey-hour" labels={Array.from({ length: 24 }, (_, i) => pad(i))} value={h} onChange={(x) => (setH(x), apply(day, x, mi))} />
          <Text style={s.colon}>:</Text>
          <Wheel testID="journey-minute" labels={Array.from({ length: 12 }, (_, i) => pad(i * 5))} value={mi} onChange={(x) => (setMi(x), apply(day, h, x))} />
        </WheelGroup>
      </View>
    </View>
  );
}

// Réveil pour ce trajet : on part de l'heure du trajet et on remonte (la marge, le temps de se préparer) jusqu'à l'heure
// du réveil, qui se règle sur l'objet pour ce jour-là seulement. Rien de tel dans une appli de cartes : elle n'a pas de
// réveil sur la table de nuit.
export const PREPS = [20, 30, 45, 60];
const MARGINS = [0, 5, 10, 15];
export const PLAN_KEY = "wake_plan_v1";
export function WakePlan({ j, dest, onClose, onDone }: { j: Journey | null; dest: string; onClose: () => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const m = useMetro();
  const [prep, setPrep] = useState(45);
  const [margin, setMargin] = useState(5);
  const [remind, setRemind] = useState(true);
  useEffect(() => {
    storage.getItem(PLAN_KEY, "{}").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (PREPS.includes(v.prep)) setPrep(v.prep);
        if (MARGINS.includes(v.margin)) setMargin(v.margin);
      } catch (err) { noteQuiet("sheets:useEffect", err); }
    });
  }, []);
  if (!j) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const wake = wakeFor(j.dep_ts, prep, margin);
  const leave = new Date((j.dep_ts - margin * 60) * 1000);
  const dayWord = sameDay(wake, new Date()) ? t("aujourd’hui") : sameDay(wake, tomorrow()) ? t("demain") : wake.toLocaleDateString(locale(), { weekday: "long", day: "numeric" });
  const tooLate = wake.getTime() < Date.now() + 2 * 60000;
  const save = async () => {
    storage.setItem(PLAN_KEY, JSON.stringify({ prep, margin }));
    const today = new Date();
    const keep = m.alarms.filter((a) => a.id !== "trip" && !(a.once && a.once < `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`));
    if (keep.length >= 4) return onDone("Quatre réveils au plus : libérez-en un dans Réveils");
    const once = `${wake.getFullYear()}-${pad(wake.getMonth() + 1)}-${pad(wake.getDate())}`;
    m.saveAlarms([...keep, { id: "trip", label: "Trajet", enabled: true, time: `${pad(wake.getHours())}:${pad(wake.getMinutes())}`, days: [(wake.getDay() + 6) % 7], once, snooze_minutes: 9, gentle: true, traffic_advance: 10 }]);
    if (remind && (await askNotifications()))
      await replaceScheduled("trip-leave-", [{ id: "trip-leave-1", title: t("C’est l’heure de partir"), body: `${j.dep} → ${j.arr} · ${dest}`, date: new Date(leave.getTime() - 60000), channel: "traffic" }]);
    haptic("success");
    onDone(`${t("Réveil à")} ${hhmm(wake)} · ${dayWord}`);
  };
  const Step = ({ icon, label, value, big }: { icon: string; label: string; value: string; big?: boolean }) => (
    <View style={s.planStep}>
      <View style={[s.planIcon, { backgroundColor: big ? colors.brandPrimary : colors.surfaceTertiary }]}>
        <Lucide name={icon as any} size={16} color={big ? colors.onBrandPrimary : colors.onSurface} />
      </View>
      <Text style={[s.planLabel, big && { fontFamily: fonts.semibold }]}>{t(label)}</Text>
      <Text style={[s.planValue, big && s.planValueBig]}>{value}</Text>
    </View>
  );
  const Chips = ({ list, value, onPick, unit, testID }: { list: number[]; value: number; onPick: (n: number) => void; unit: string; testID: string }) => (
    <View style={s.chips}>
      {list.map((n) => (
        <Pressable key={n} testID={`${testID}-${n}`} onPress={() => (haptic("select"), onPick(n))} style={[s.chip, { backgroundColor: value === n ? colors.brandPrimary : colors.surfaceTertiary }]}>
          <Text style={[s.chipText, { color: value === n ? colors.onBrandPrimary : colors.onSurface }]}>{n ? `${n} ${unit}` : t("Aucune")}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <Sheet visible={!!j} title={t("Réveil pour ce trajet")} onClose={onClose} testID="journey-plan-sheet">
      <View style={s.planTimeline}>
        <Step icon="alarm-clock" label="Réveil" value={`${hhmm(wake)}`} big />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="coffee" label="Se préparer" value={`${prep} min`} />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="door-open" label={margin ? "Partir (avec la marge)" : "Partir"} value={hhmm(leave)} />
        <View style={[s.planRail, { backgroundColor: colors.border }]} />
        <Step icon="map-pin" label={dest || "Arrivée"} value={j.arr} />
      </View>
      <Text style={s.sheetHead}>{t("Pour me préparer")}</Text>
      <Chips list={PREPS} value={prep} onPick={setPrep} unit="min" testID="plan-prep" />
      <Text style={[s.sheetHead, { marginTop: 8 }]}>{t("Marge en plus")}</Text>
      <Chips list={MARGINS} value={margin} onPick={setMargin} unit="min" testID="plan-margin" />
      <View style={{ marginTop: 6, marginHorizontal: -16 }}>
        <ToggleRow icon="bell" tint={colors.brandPrimary} label="Me prévenir pour partir" value={remind} onChange={setRemind} testID="plan-remind" />
      </View>
      <Text style={s.sheetNote}>{t("Le réveil sonne sur l’objet ce jour-là seulement, puis s’efface. Si le trafic est perturbé, il sonne 10 min plus tôt.")}</Text>
      <PressableScale testID="plan-save" onPress={save} disabled={tooLate} scaleTo={0.97} style={[s.planSave, { backgroundColor: tooLate ? colors.border : colors.brandPrimary }]}>
        <Text style={[s.planSaveText, { color: colors.onBrandPrimary }]}>{tooLate ? t("Trop tard pour ce réveil") : `${t("Réveil à")} ${hhmm(wake)} · ${dayWord}`}</Text>
      </PressableScale>
    </Sheet>
  );
}


// V13 (point 32) · « Prévenir » : pour partir, pour descendre, si le trajet change ; son ou vibreur ; et le compte à
// rebours sur l'objet (maquette « Me prévenir »). « Si le trajet change » : la vérification de fond (src/background.ts)
// regarde le trajet toutes les 15 min environ et prévient si le départ change de 3 min ou plus, ou si une ligne est perturbée.
const WATCH_KEY = "trip_watch_v1";
export function WarnSheet({ j, dest, ends, onClose, onObject, onDone }: { j: Journey | null; dest: string; ends: { from: End; to: End } | null; onClose: () => void; onObject: (j: Journey) => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [leave, setLeave] = useState(true);
  const [alight, setAlight] = useState(true);
  const [change, setChange] = useState(true);
  const [how, setHow] = useState<"son" | "vibrer" | "deux">("deux");
  const [obj, setObj] = useState(true);
  useEffect(() => {
    storage.getItem("trip_warn_prefs_v1", "{}").then((x) => {
      try {
        const v = JSON.parse(String(x));
        if (typeof v.leave === "boolean") setLeave(v.leave);
        if (typeof v.alight === "boolean") setAlight(v.alight);
        if (typeof v.change === "boolean") setChange(v.change);
        if (v.how) setHow(v.how);
        if (typeof v.obj === "boolean") setObj(v.obj);
      } catch (err) { noteQuiet("sheets:useEffect", err); }
    });
  }, []);
  if (!j) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;
  const rides = ridesOf(j);
  const last = rides[rides.length - 1];
  const leaveAt = new Date(j.dep_ts * 1000 - 3 * 60000);
  const save = async () => {
    storage.setItem("trip_warn_prefs_v1", JSON.stringify({ leave, alight, change, how, obj })).catch(quiet("itineraire:2024"));
    const ok = await askNotifications();
    if (ok) {
      if (leave) await scheduleLeave(j, dest);
      else await replaceScheduled("trip-leave-", []);
      if (alight) await scheduleWake(j);
      else await replaceScheduled("trip-wake-", []);
    }
    if (change && ends)
      storage.setItem(WATCH_KEY, JSON.stringify({ from: { id: ends.from.id, name: ends.from.name }, to: { id: ends.to.id, name: ends.to.name }, dep_ts: j.dep_ts, arr_ts: j.arr_ts ?? null, dest, lines: rides.map((l) => l.line.code), how })).catch(quiet("itineraire:2033"));
    else storage.removeItem(WATCH_KEY).catch(quiet("itineraire:2034"));
    if (obj) onObject(j);
    haptic("success");
    onDone(ok ? t(`C’est noté : prévenu à ${hhmm(leaveAt)} pour partir.`) : t("Autorisez les notifications pour être prévenu."));
  };
  const Row = ({ icon, tint, label, sub, value, onChange, testID }: { icon: string; tint: string; label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; testID: string }) => (
    <ToggleRow icon={icon} tint={tint} label={label} sub={sub} value={value} onChange={onChange} testID={testID} />
  );
  return (
    // V14 (inventaire 8) : la feuille passe en fond gris avec des blocs blancs, comme Personnaliser ; les petites phrases
    // se raccourcissent ; « Comment » est un petit titre gris au-dessus de la pilule, « Aussi sur mon écran » a son bloc
    <Sheet visible={!!j} title={t("Me prévenir")} onClose={onClose} grouped testID="journey-warn-sheet">
      <Text style={s.warnSub} numberOfLines={1}>{`${dest} · ${j.dep} → ${j.arr}`}</Text>
      <View style={{ marginTop: -18 }}>
        <Group>
          <Row icon="clock" tint={ink.orange} label="Pour partir" sub={hhmm(leaveAt)} value={leave} onChange={setLeave} testID="warn-leave" />
          <Row icon="arrow-down" tint={ink.green} label="Pour descendre" value={alight} onChange={setAlight} testID="warn-alight" />
          <Row icon="triangle-alert" tint={ink.red} label="Si le trajet change" value={change} onChange={setChange} testID="warn-change" />
        </Group>
      </View>
      <Text style={s.warnHead}>{t("Comment")}</Text>
      <Segmented
        options={[
          { value: "son", label: t("Son") },
          { value: "vibrer", label: t("Vibrer") },
          { value: "deux", label: t("Les deux") },
        ]}
        value={how}
        onChange={(v) => setHow(v as typeof how)}
        testID="warn-how"
      />
      <View style={{ marginTop: -6 }}>
        <Group>
          <Row icon="monitor" tint={ink.purple} label="Aussi sur mon écran" value={obj} onChange={setObj} testID="warn-object" />
        </Group>
      </View>
      <PressableScale testID="warn-ok" onPress={save} scaleTo={0.97} style={[s.planSave, { backgroundColor: colors.brandPrimary }]}>
        <Text style={[s.planSaveText, { color: colors.onBrandPrimary }]}>{t("OK")}</Text>
      </PressableScale>
    </Sheet>
  );
}

// Heure du trajet : maintenant, partir à, arriver à — un jour (aujourd'hui, demain…) et une heure à la roue
export function TimeSheet({ visible, value, onClose, onSave }: { visible: boolean; value: When; onClose: () => void; onSave: (w: When) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [mode, setMode] = useState<When["mode"]>(value.mode);
  const [day, setDay] = useState(0);
  const [h, setH] = useState(value.at.getHours());
  const [mi, setMi] = useState(Math.round(value.at.getMinutes() / 5) % 12);
  useEffect(() => {
    if (!visible) return;
    setMode(value.mode);
    const base = value.mode === "now" ? new Date(Date.now() + 15 * 60000) : value.at;
    setH(base.getHours());
    setMi(Math.round(base.getMinutes() / 5) % 12);
    setDay(Math.max(0, Math.min(6, Math.round((new Date(base.toDateString()).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000))));
  }, [visible]);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return i === 0 ? t("Aujourd’hui") : i === 1 ? t("Demain") : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  });
  const save = () => {
    if (mode === "now") return onSave({ mode, at: new Date() });
    const d = new Date();
    d.setDate(d.getDate() + day);
    d.setHours(h, mi * 5, 0, 0);
    onSave({ mode, at: d });
  };
  return (
    <Sheet visible={visible} title={t("Quand ?")} onClose={onClose} testID="journey-time-sheet">
      <Segmented
        testID="journey-when-mode"
        value={mode}
        onChange={(v: When["mode"]) => setMode(v)}
        options={[
          { value: "now", label: t("Maintenant") },
          { value: "depart", label: t("Partir à") },
          { value: "arrive", label: t("Arriver à") },
        ]}
      />
      {mode !== "now" ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 12 }}>
            {days.map((d, i) => (
              <Pressable key={i} onPress={() => setDay(i)} style={[s.chip, { backgroundColor: day === i ? colors.brandPrimary : colors.surfaceTertiary }]}>
                <Text style={[s.chipText, { color: day === i ? colors.onBrandPrimary : colors.onSurface }]}>{d}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ backgroundColor: g.page, borderRadius: radii.tile, paddingVertical: 6 }}>
            <WheelGroup>
              <Wheel testID="journey-hour" labels={Array.from({ length: 24 }, (_, i) => pad(i))} value={h} onChange={setH} />
              <Text style={s.colon}>:</Text>
              <Wheel testID="journey-minute" labels={Array.from({ length: 12 }, (_, i) => pad(i * 5))} value={mi} onChange={setMi} />
            </WheelGroup>
          </View>
        </>
      ) : (
        <Text style={s.sheetNote}>{t("Les trajets se mettent à jour chaque minute, avec le temps réel.")}</Text>
      )}
      <PressableScale testID="journey-time-ok" onPress={save} scaleTo={0.97} style={[s.okBtn, { backgroundColor: colors.brandPrimary }]}>
        <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("Valider")}</Text>
      </PressableScale>
    </Sheet>
  );
}
