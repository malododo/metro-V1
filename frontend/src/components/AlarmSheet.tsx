// Feuille « Nouveau réveil » / « Modifier le réveil » (10.0, maquette QH10-07) : Annuler · titre · Enregistrer en haut,
// la roue des heures, les jours L M M J V S D (aucun jour : une seule fois, à la prochaine heure venue), puis Nom,
// « Sur l'objet » (l'écran que l'objet montre quand il sonne : départs, horloge, maison), « Aussi dans l'Horloge du
// téléphone » (posé sans ouvrir l'Horloge, addClockAlarm du module natif, au moment d'enregistrer) et « Si la ligne
// est perturbée » (sonner 10, 15, 20 ou 30 min plus tôt : champ traffic_advance, l'heure effective vient du serveur).
// Gardés de la 9.0 : réveil progressif, durée de la répétition (snooze), suppression.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View, useWindowDimensions, StyleSheet } from "react-native";
import { SHEET_APRON, useKeyboardLift, SheetDim, useSheetDrag, SheetBody, SheetModal, SheetScroll, SheetHead } from "@/src/components/Sheet";
import { Text, TextInput } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { clockAlarmsAvailable } from "@/modules/app-icon";
import { Alarm, DAY_LETTERS, DAY_NAMES, TRAFFIC_ADVANCE_OPTIONS } from "@/src/api";
import { tomorrow } from "@/src/dates";
import { MenuRow, TINT } from "@/src/components/IosList";
import { PressableScale, Toggle } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { locale, t } from "@/src/i18n";
import { Alarm10, AlarmScreen, nextRingOf } from "@/src/phoneAlarm";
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
    const isTomorrow = tomorrow().toDateString() === d.toDateString();
    return isTomorrow ? t("demain seulement") : `${t("le")} ${d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" })}`;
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

// ------------------------------------------------------------------ 10.0 : la ligne sous l'heure, page Réveils
// « Lun », « Mar »… dans la langue de l'appli (1er janvier 2024 : un lundi)
function shortDay(d: number) {
  const s = new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: "short" }).replace(/\.$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function dayWhen(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  const today = new Date();
  const n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
  return n <= 0 ? t("aujourd’hui") : n === 1 ? t("demain") : d.toLocaleDateString(locale(), { weekday: "long", day: "numeric" });
}
/** « Lun → Ven », « Sam, Dim », « Tous les jours », « Une fois · demain » */
export function daysText(a: Alarm): string {
  if (a.once) return `${t("Une fois")} · ${dayWhen(a.once)}`;
  const d = [...new Set(a.days)].sort();
  if (!d.length) return t("Une fois");
  if (d.length === 7) return t("Tous les jours");
  // jours qui se suivent (3 ou plus) : « Lun → Ven »
  if (d.length >= 3 && d[d.length - 1] - d[0] === d.length - 1) return `${shortDay(d[0])} → ${shortDay(d[d.length - 1])}`;
  return d.map(shortDay).join(", ");
}
// L M M J V S D dans la langue de l'appli (M T W T F S S, 一 二 三…)
function dayLetter(d: number) {
  const s = new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: "narrow" });
  return s ? s.toUpperCase() : DAY_LETTERS[d];
}
export const SCREEN_NAME: Record<AlarmScreen, string> = { transport: "Départs", clock: "Horloge", home: "Maison" };

function Stepper({ value, onMinus, onPlus, testID, width = 56 }: { value: string; onMinus: () => void; onPlus: () => void; testID: string; width?: number }) {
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

// Aucun jour choisi : une seule fois, le prochain jour où l'heure arrive (« once » : l'objet le coupe ensuite)
function onceFor(time: string): { once: string; days: number[] } {
  const at = nextRingOf({ enabled: true, time, days: [0, 1, 2, 3, 4, 5, 6], snooze_minutes: 9 }) ?? Date.now() + 86400000;
  const d = new Date(at);
  return { once: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, days: [(d.getDay() + 6) % 7] };
}

// La date d'un réveil « une fois » : la sienne si elle est encore à venir, sinon la prochaine fois que l'heure arrive
function onceDate(a: Alarm): string {
  return a.once && nextRingOf({ ...a, enabled: true }) ? a.once : onceFor(a.time).once;
}

export function AlarmSheet({
  visible,
  alarm,
  isNew,
  home,
  onClose,
  onSave,
  onDelete,
}: {
  visible: boolean;
  alarm: Alarm10;
  isNew?: boolean;
  home?: boolean; // l'écran « Maison » est allumé sur l'objet
  onClose: () => void;
  onSave: (a: Alarm10) => void;
  onDelete?: () => void; // absent : nouveau réveil, ou dernier réveil
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const lift = useKeyboardLift(visible);
  const drag = useSheetDrag(onClose, visible);
  const [a, setA] = useState<Alarm10>(alarm);
  useEffect(() => {
    if (visible) setA(alarm);
  }, [visible, alarm]);

  const [h, m] = a.time.split(":").map(Number);
  const setTime = (hh: number, mm: number) => setA({ ...a, time: `${pad(wrap(hh, 24))}:${pad(wrap(mm, 60))}` });
  // un réveil « une fois » n'a pas de jour choisi : toucher un jour en fait un réveil qui se répète
  const days = a.once ? [] : a.days;
  const toggleDay = (d: number) => setA({ ...a, once: null, days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort() });
  const screen: AlarmScreen | "none" = a.screen ?? "none";
  const screens: AlarmScreen[] = home || a.screen === "home" ? ["transport", "clock", "home"] : ["transport", "clock"];
  const advance = a.traffic_advance ?? 0;
  const once = !days.length;

  const save = () => {
    const out: Alarm10 = { ...a, enabled: true, label: (a.label ?? "").trim() };
    if (!days.length) {
      const once = onceDate(a);
      out.once = once;
      out.days = [(new Date(`${once}T12:00:00`).getDay() + 6) % 7];
    }
    else out.once = null;
    onSave(out);
  };

  return (
    <SheetModal drag={drag} onRequestClose={onClose} statusBarTranslucent>
      <SheetDim fade={drag.fade} />
      <View style={{ flex: 1 }} onLayout={lift.onLayout}>
        {/* 16/12 (Malo : « Nouveau réveil » ne descendait plus au doigt) : le fond qu'on touche est DERRIÈRE la feuille,
            comme dans Sheet ; deux « Pressable » imbriqués prenaient le doigt avant le geste de la feuille */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID="alarm-backdrop" />
        <View style={s.backdrop} pointerEvents="box-none">
          <SheetBody drag={drag}>
            {/* 16/12 (photo de Malo, clavier ouvert : la feuille ne montrait plus que « Nom », coupé) : la place du clavier était
                comptée deux fois, ôtée de la hauteur ET ajoutée sous le contenu, il ne restait presque rien. Elle n'est plus
                comptée qu'une fois, sous le contenu ; la hauteur totale reste 94 % de l'écran */}
            <View style={[s.sheet, { maxHeight: winH * 0.94 + SHEET_APRON, marginBottom: -SHEET_APRON, paddingBottom: SHEET_APRON + (lift.kb ? lift.kb + 12 : insets.bottom + 24) }]} testID="alarm-sheet">
              <SheetHead drag={drag}>
              <View style={s.grabber} />
              <View style={s.head}>
                <PressableScale testID="alarm-cancel" onPress={onClose} hitSlop={10} style={s.headBtn}>
                  <Text style={s.headLink}>Annuler</Text>
                </PressableScale>
                <Text style={s.headTitle} numberOfLines={1}>
                  {isNew ? "Nouveau réveil" : "Modifier le réveil"}
                </Text>
                <PressableScale testID="alarm-save-button" onPress={save} hitSlop={10} style={[s.headBtn, { alignItems: "flex-end" }]}>
                  <Text style={[s.headLink, { fontFamily: fonts.semibold }]}>Enregistrer</Text>
                </PressableScale>
              </View>
              </SheetHead>
              <SheetScroll drag={drag} contentContainerStyle={{ gap: 18, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
                <View style={s.card}>
                  <WheelGroup>
                    <Wheel cyclic testID="alarm-hour" labels={HOURS} value={h} onChange={(v) => setTime(v, m)} />
                    <Text style={s.colon}>:</Text>
                    <Wheel cyclic testID="alarm-minute" labels={MINUTES} value={m} onChange={(v) => setTime(h, v)} />
                  </WheelGroup>
                </View>

                <View>
                  <View style={s.days}>
                    {DAY_LETTERS.map((_, d) => {
                      const on = days.includes(d);
                      return (
                        <Pressable
                          key={d}
                          testID={`alarm-day-${d}`}
                          accessibilityLabel={t(DAY_NAMES[d])}
                          accessibilityState={{ selected: on }}
                          onPress={() => toggleDay(d)}
                          style={[s.day, { backgroundColor: on ? colors.brandPrimary : colors.surfaceSecondary }]}
                        >
                          <Text style={[s.dayText, { color: on ? colors.onBrandPrimary : colors.onSurface }]}>{dayLetter(d)}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text style={s.daysHint} testID="alarm-days-hint">
                    {once ? `${t("Une fois")} · ${dayWhen(onceDate(a))}` : daysText({ ...a, once: null })}
                  </Text>
                </View>

                <View>
                  <View style={s.card}>
                    <View style={s.row}>
                      <Text style={s.rowLabel}>Nom</Text>
                      <TextInput
                        testID="alarm-label-input"
                        value={a.label ?? ""}
                        onChangeText={(v: string) => setA({ ...a, label: v.slice(0, 30) })}
                        placeholder="Travail, week-end…"
                        placeholderTextColor={colors.muted}
                        style={s.input}
                      />
                    </View>
                    <View style={s.divider} />
                    <MenuRow<AlarmScreen | "none">
                      testID="alarm-screen"
                      label="Sur l’objet"
                      value={screen}
                      valueLabel={screen === "none" ? t("Ne rien changer") : t(SCREEN_NAME[screen])}
                      options={[{ value: "none", label: "Ne rien changer", sub: "L’objet garde son écran" }, ...screens.map((x) => ({ value: x, label: SCREEN_NAME[x] }))]}
                      onChange={(v) => setA({ ...a, screen: v === "none" ? null : v })}
                    />
                    {clockAlarmsAvailable() ? (
                      <>
                        <View style={s.divider} />
                        <View style={s.row}>
                          <Text style={[s.rowLabel, { flex: 1 }]} numberOfLines={1}>
                            Aussi dans l’Horloge
                          </Text>
                          <Toggle testID="alarm-phone-toggle" value={!!a.phone_clock} onChange={(v) => setA({ ...a, phone_clock: v })} />
                        </View>
                      </>
                    ) : null}
                    <View style={s.divider} />
                    <MenuRow
                      testID="alarm-traffic-advance"
                      label="Si la ligne est perturbée"
                      value={advance}
                      valueLabel={advance ? `−${advance} min` : t("Non")}
                      options={TRAFFIC_ADVANCE_OPTIONS.map((x) => ({ value: x, label: x === 0 ? "Ne rien changer" : `${x} min plus tôt` }))}
                      onChange={(x) => setA({ ...a, traffic_advance: x })}
                    />
                  </View>
                  <Text style={s.foot}>
                    {advance ? t(`Si votre ligne est perturbée, vous êtes réveillé ${advance} min plus tôt et l’objet dit pourquoi.`) : t("L’objet reçoit ce réveil et sonne même sans Wi‑Fi.")}
                  </Text>
                </View>

                <View>
                  <View style={s.card}>
                    <View style={s.row}>
                      <RowIcon name="volume-1" tint={TINT.green} />
                      <View style={{ flex: 1, gap: 2, paddingVertical: 10 }}>
                        <Text style={s.rowLabel}>Réveil progressif</Text>
                        <Text style={s.hint}>Commence tout doux, puis plus fort toutes les 15 s</Text>
                      </View>
                      <Toggle testID="alarm-gentle-toggle" value={a.gentle ?? true} onChange={(v) => setA({ ...a, gentle: v })} />
                    </View>
                    <View style={s.divider} />
                    <View style={s.row}>
                      <RowIcon name="repeat" tint={TINT.orange} />
                      <Text style={[s.rowLabel, { flex: 1 }]} numberOfLines={1}>
                        Répétition
                      </Text>
                      <Stepper
                        testID="alarm-snooze"
                        value={`${a.snooze_minutes} min`}
                        onMinus={() => setA({ ...a, snooze_minutes: Math.max(1, a.snooze_minutes - 1) })}
                        onPlus={() => setA({ ...a, snooze_minutes: Math.min(30, a.snooze_minutes + 1) })}
                        width={64}
                      />
                    </View>
                  </View>
                  <Text style={s.foot}>Sur l’objet : appui court = répéter, appui long = arrêter.</Text>
                </View>

                {onDelete ? (
                  <PressableScale testID="alarm-delete-button" onPress={onDelete} style={[s.card, s.delete]}>
                    <Text style={[s.rowLabel, { color: colors.error }]}>Supprimer le réveil</Text>
                  </PressableScale>
                ) : null}
              </SheetScroll>
            </View>
          </SheetBody>
        </View>
      </View>
    </SheetModal>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 8 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 100, backgroundColor: c.border },
  head: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headBtn: { minWidth: 90, height: 44, justifyContent: "center" },
  headLink: { fontFamily: fonts.regular, fontSize: 17, color: c.brandPrimary },
  headTitle: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  colon: { fontFamily: fonts.semibold, fontSize: 30, color: c.onSurface, marginTop: -4 },
  days: { flexDirection: "row", justifyContent: "space-between", gap: 6 },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.semibold, fontSize: 15 },
  daysHint: { marginTop: 10, textAlign: "center", fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  card: { borderRadius: 22, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  divider: { height: 1, backgroundColor: c.divider, marginLeft: 16 },
  row: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  rowIcon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  input: { flex: 1, marginLeft: 16, textAlign: "right", fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  hint: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  foot: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepBtn: { width: 40, height: 40, borderRadius: 14, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  value: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, textAlign: "center" },
  delete: { minHeight: 52, alignItems: "center", justifyContent: "center" },
}));
