// V13 (point 32, maquette A3 « Réveil de trajet ») : un réveil qui part de l'heure d'arrivée. « Pour être au Travail
// à 9:00, prêt en 45 min » : le serveur règle le réveil chaque matin d'après le trajet du jour et la marge relevée de
// la ligne (backend/tripplan.py) — jamais plus tard que l'heure d'un jour normal, plus tôt de N min au plus si la ligne
// est perturbée ; l'objet dit alors pourquoi, puis quand partir.
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Alarm, fetchTripPlan, TripAlarm } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { noteQuiet } from "@/src/quiet";

const pad = (n: number) => String(n).padStart(2, "0");
const PREPS = [15, 20, 30, 45, 60, 75, 90];
const ADVANCES = [0, 10, 20, 30];
const DAYS: { value: "once" | "week" | "all"; label: string }[] = [
  { value: "once", label: "Une fois" },
  { value: "week", label: "En semaine" },
  { value: "all", label: "Tous les jours" },
];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
const MINS = Array.from({ length: 12 }, (_, i) => pad(i * 5));

/** Le prochain jour où ce réveil sonne (AAAA-MM-JJ) */
function nextDay(a: Alarm): string {
  if (a.once) return a.once;
  const d = new Date();
  for (let k = 1; k <= 7; k++) {
    const x = new Date(d.getTime() + k * 86400000);
    if (a.days.includes((x.getDay() + 6) % 7)) return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate() + 1)}`;
}

export default function TripAlarmPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const m = useMetro();
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const alarm = m.alarms.find((a) => a.id === id) ?? null;
  const live = (m.v?.alarms ?? []).find((a) => a.id === id) ?? null;
  const [trip, setTrip] = useState<TripAlarm | null>(alarm?.trip ?? null);
  const [days, setDays] = useState<"once" | "week" | "all">(alarm?.once ? "once" : alarm && alarm.days.length === 7 ? "all" : "week");
  const [wheel, setWheel] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (alarm?.trip && !trip) setTrip(alarm.trip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarm?.id]);
  const ring = live?.plan?.ring_hm ?? (alarm ? alarm.time.replace(/^0/, "") : "—");
  const [ah, am] = useMemo(() => (trip?.arrive_by ?? "09:00").split(":").map(Number), [trip?.arrive_by]);

  if (!alarm || !trip) {
    return (
      <SubPage title="Réveil de trajet" back="Réveils" testID="trip-alarm">
        <Text style={s.lead}>{t("Ce réveil n’existe plus.")}</Text>
      </SubPage>
    );
  }

  // l'heure d'un jour normal : redemandée au serveur quand l'arrivée ou la préparation changent
  const save = async (next: TripAlarm, d = days) => {
    setTrip(next);
    setBusy(true);
    let time = alarm.time;
    const draft: Alarm = { ...alarm, trip: next, traffic_advance: next.max_advance };
    if (d === "once") draft.days = alarm.once ? alarm.days : [(new Date(Date.now() + 86400000).getDay() + 6) % 7];
    else {
      draft.once = null;
      draft.days = d === "all" ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4];
    }
    if (d === "once" && !draft.once) {
      const x = new Date(Date.now() + 86400000);
      draft.once = `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    }
    try {
      const r = await fetchTripPlan({ from: { id: next.from_id, name: next.from_name }, to: { id: next.to_id, name: next.to_name }, arriveBy: next.arrive_by, day: nextDay(draft), prep: next.prep, maxAdvance: next.max_advance });
      if (r.plan) {
        const [h, mm] = r.plan.ring_hm.split(":").map(Number);
        time = `${pad(h)}:${pad(mm)}`;
      }
    } catch (err) { noteQuiet("reveil-trajet:save", err); }
    m.saveAlarms(m.alarms.map((a) => (a.id === alarm.id ? { ...draft, time } : a)));
    setBusy(false);
  };
  const remove = () => {
    haptic("light");
    m.saveAlarms(m.alarms.filter((a) => a.id !== alarm.id));
    router.back();
  };

  return (
    <SubPage title="Réveil de trajet" back="Réveils" testID="trip-alarm">
      <Group>
        <Row icon="briefcase" tint={TINT.orange} label={t(`Pour être à ${trip.to_name} à`)} sub={trip.from_name ? t(`depuis ${trip.from_name}`) : undefined} value={trip.arrive_by.replace(/^0/, "")} onPress={() => setWheel(true)} testID="trip-alarm-arrive" />
        <MenuRow icon="house" tint={TINT.green} label="Prêt en" value={trip.prep} valueLabel={`${trip.prep} min`} options={PREPS.map((n) => ({ value: n, label: `${n} min` }))} onChange={(v) => save({ ...trip, prep: v })} testID="trip-alarm-prep" />
        <MenuRow icon="calendar" tint={TINT.red} label="Jours" value={days} options={DAYS.map((d) => ({ value: d.value, label: d.label }))} onChange={(v) => (setDays(v), save(trip, v))} testID="trip-alarm-days" />
      </Group>

      <View style={s.center} testID="trip-alarm-ring">
        <Text style={s.centerLabel}>{t("Le réveil sonnera vers")}</Text>
        {busy ? <ActivityIndicator color={colors.muted} style={{ height: 76 }} /> : <Text style={s.big}>{ring}</Text>}
        <Text style={s.centerSub}>{live?.plan?.advance ? t(`Avancé de ${live.plan.advance} min ce matin`) : t("recalculé chaque matin dès 4 h 30")}</Text>
      </View>

      <Group title="Si le trafic est perturbé" footer="Avec un simple réveil, un matin de grève tu le découvres trop tard. Ici, OptiGo regarde avant toi.">
        <MenuRow icon="bell" tint={TINT.red} label="Sonner plus tôt" sub={t("Si ta ligne est touchée")} value={trip.max_advance} valueLabel={trip.max_advance ? t(`${trip.max_advance} min max`) : t("Jamais")} options={ADVANCES.map((n) => ({ value: n, label: n ? t(`${n} min max`) : t("Jamais") }))} onChange={(v) => save({ ...trip, max_advance: v })} testID="trip-alarm-advance" />
        <ToggleRow icon="monitor" tint={TINT.indigo} label="Sur l’objet" sub="Pourquoi il a sonné, et l’heure de partir" value={trip.on_object} onChange={(v) => save({ ...trip, on_object: v })} testID="trip-alarm-object" />
      </Group>

      <Group>
        <Row label={t("Supprimer ce réveil")} danger chevron={false} onPress={remove} testID="trip-alarm-delete" />
      </Group>

      <Sheet visible={wheel} title={t("Arriver à")} onClose={() => setWheel(false)} testID="trip-alarm-wheel">
        <WheelPick h={ah} m={am} onDone={(h, mm) => (setWheel(false), save({ ...trip, arrive_by: `${pad(h)}:${pad(mm)}` }))} />
      </Sheet>
    </SubPage>
  );
}

function WheelPick({ h, m, onDone }: { h: number; m: number; onDone: (h: number, m: number) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [hh, setH] = useState(h);
  const [mi, setM] = useState(Math.round(m / 5) % 12);
  return (
    <View>
      <WheelGroup>
        <Wheel labels={HOURS} value={hh} onChange={setH} testID="trip-alarm-h" cyclic />
        <Wheel labels={MINS} value={mi} onChange={setM} testID="trip-alarm-m" cyclic />
      </WheelGroup>
      <PressableScale onPress={() => onDone(hh, mi * 5)} scaleTo={0.97} style={[s.ok, { backgroundColor: colors.brandPrimary }]} testID="trip-alarm-wheel-ok">
        <Text style={[s.okText, { color: colors.onBrandPrimary }]}>{t("OK")}</Text>
      </PressableScale>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: 20, textAlign: "center" },
  center: { alignItems: "center", marginTop: 22, marginBottom: 4 },
  centerLabel: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  big: { fontFamily: fonts.regular, fontSize: 64, color: c.onSurface, letterSpacing: -1, lineHeight: 76 },
  centerSub: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  ok: { height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center", marginTop: 14 },
  okText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
