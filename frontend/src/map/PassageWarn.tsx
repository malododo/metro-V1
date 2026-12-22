// V14 (ALERTE-01, maquettes A, A3 et « Plus tard » validées le 22/12) : prévenir avant un passage. Une ligne et son menu
// pour choisir le métro (les cinq prochains qu'on peut attraper, puis « Plus tard… » pour n'importe quelle heure
// d'aujourd'hui ou de demain, d'après la fiche horaire) ; trois façons d'être prévenu, chacune avec son heure ; le bouton
// dit l'heure exacte ; puis la feuille confirme, avec « Changer » et « Ne plus me prévenir ».
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { api, Line } from "@/src/api";
import { PopMenu } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { Wheel, WheelGroup } from "@/src/components/Wheel";
import { t } from "@/src/i18n";
import { MiniBadge } from "@/src/map/carteParts";
import { bestWhen, catchable, LEADS, ringAt, tooLate, until, type WarnWhen, wheelStart, wheelTime } from "@/src/map/warnRules";
import { askNotifications } from "@/src/notify";
import { cancelPassageAlert, hm, setPassageAlert } from "@/src/passageAlert";
import { isWeb } from "@/src/web";
import { pushSupport } from "@/src/webPush";
import { fonts, fs, ink, makeStyles, radii, useTheme } from "@/src/theme";

export type WarnRow = { line: Line; destination: string; minutes: number[]; station: { id: string; name: string; lat: number; lon: number }; walk: number };
const WHICH: Record<string, string> = { metro: "Quel métro ?", rer: "Quel RER ?", train: "Quel train ?", tram: "Quel tram ?", bus: "Quel bus ?" };
const AROUND: Record<string, string> = { metro: "Métros autour de", rer: "RER autour de", train: "Trains autour de", tram: "Trams autour de", bus: "Bus autour de" };
const LABEL: Record<WarnWhen, string> = { leave: "Quand je dois partir", five: "5 min avant", pass: "Au passage" };
const ICON: Record<WarnWhen, string> = { leave: "footprints", five: "bell", pass: "tram-front" };
const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
const MINS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
const LATER = -1;

export function PassageWarn({ row, defWhen, onClose, onDone }: { row: WarnRow | null; defWhen: WarnWhen; onClose: () => void; onDone: (msg: string) => void }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const box = scheme === "dark" ? ink.nightCard : ink.paleGray;
  const [view, setView] = useState<"main" | "later" | "done">("main");
  const [base, setBase] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [pick, setPick] = useState<{ ts: number; planned: boolean } | null>(null);
  const [want, setWant] = useState<WarnWhen>(defWhen);
  const [wheel, setWheel] = useState(() => wheelStart(Date.now()));
  const [later, setLater] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const lineRef = useRef<any>(null);
  const goRef = useRef<any>(null);
  // la dernière station montrée reste là pendant que la feuille redescend
  const last = useRef<WarnRow | null>(null);
  if (row) last.current = row;
  const r = row ?? last.current;

  useEffect(() => {
    if (!row) return;
    const n = Date.now();
    setView("main");
    setBase(n);
    setNow(n);
    setWant(defWhen);
    setWheel(wheelStart(n));
    setLater(null);
    const first = catchable(row.minutes, row.walk, n, n)[0];
    setPick(first ? { ts: first, planned: false } : null);
    const h = setInterval(() => setNow(Date.now()), 5000); // l'heure tourne pendant qu'on choisit
    return () => clearInterval(h);
  }, [row, defWhen]);

  const next = useMemo(() => (r ? catchable(r.minutes, r.walk, base, now) : []), [r, base, now]);
  const target = wheelTime(now, wheel.day, wheel.h, wheel.min);
  const askAt = Math.round(target / 1000);
  const around = useQuery({
    queryKey: ["line-times", r?.station.id ?? "", r?.line.id ?? "", r?.destination ?? "", askAt],
    enabled: !!row && view === "later" && target > now - 60000,
    queryFn: () => api<{ times: number[]; unsupported?: boolean; loading?: boolean }>(`/lines/times?station_id=${encodeURIComponent(r!.station.id)}&line_id=${encodeURIComponent(r!.line.id)}&direction=${encodeURIComponent(r!.destination)}&at=${askAt}`, { timeout: 30000 }),
    staleTime: 600000,
    placeholderData: (old: any) => old,
    refetchInterval: (q: any) => (q.state.data?.loading ? 2000 : false),
  });
  const times = (around.data?.times ?? []).map((x) => x * 1000).filter((x) => x > now + 60000);
  const near = later != null && times.includes(later) ? later : times.find((x) => x >= target) ?? times[times.length - 1] ?? null;
  if (!r) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;

  const mode = r.line.mode ?? "metro";
  const inText = (ts: number) => {
    const u = until(ts, now);
    return u.h ? t(`dans ${u.h} h ${String(u.m).padStart(2, "0")}`) : t(`dans ${u.m} min`);
  };
  const short = (ts: number) => {
    const u = until(ts, now);
    return u.h ? `${u.h} h ${String(u.m).padStart(2, "0")}` : `${u.m} min`;
  };
  const when = pick ? bestWhen(want, pick.ts, r.walk, now) : null;
  const ring = pick && when ? ringAt(pick.ts, when, r.walk) : null;
  const go = async () => {
    if (!pick || !when || ring == null) return;
    if (!(await askNotifications())) return isWeb && pushSupport() === "install" ? onClose() : onDone(t("Notifications coupées : autorisez-les dans les réglages du téléphone."));
    if (tooLate(ring, Date.now())) return setNow(Date.now()); // l'heure vient de passer : la feuille se remet à jour
    const set = await setPassageAlert({ station: r.station, line: r.line, destination: r.destination, pass: pick.ts, when, walk: r.walk }, pick.planned);
    if (!set) return onDone(t("L’alerte n’a pas pu être posée. Réessayez."));
    haptic("success");
    setView("done");
  };
  const open = () => {
    haptic("select");
    goRef.current?.measureInWindow?.((_x: number, y: number) => setLimit(y > 0 ? y : null));
    lineRef.current?.measureInWindow((x: number, y: number, w: number, h: number) => setAnchor({ x, y, w, h }));
  };
  const title = (text: string, back?: () => void) => (
    <View style={s.head}>
      {back ? (
        <Pressable onPress={back} hitSlop={10} style={[s.round, { backgroundColor: box }]} testID="map-warn-back" accessibilityRole="button" accessibilityLabel={t("Retour")}>
          <Lucide name="chevron-left" size={19} color={colors.brandPrimary} />
        </Pressable>
      ) : null}
      <Text style={s.title} numberOfLines={1}>{text}</Text>
      {back ? null : (
        <Pressable onPress={onClose} hitSlop={10} style={[s.round, { backgroundColor: box }]} testID="map-warn-close" accessibilityRole="button" accessibilityLabel={t("Fermer")}>
          <Lucide name="x" size={16} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
  const cta = (label: string, on: () => void, id: string, off = false) => (
    <View ref={goRef} collapsable={false}>
      <PressableScale onPress={off ? undefined : on} scaleTo={0.97} style={[s.cta, { backgroundColor: colors.brandPrimary, opacity: off ? 0.4 : 1 }]} testID={id}>
        {id === "map-warn-go" ? <Lucide name="bell" size={18} color={colors.onBrandPrimary} /> : null}
        <Text style={[s.ctaText, { color: colors.onBrandPrimary }]}>{label}</Text>
      </PressableScale>
    </View>
  );

  if (view === "done" && pick && ring != null)
    return (
      <Sheet visible={!!row} title="" header={<View />} onClose={onClose} testID="map-warn-sheet">
        <View style={{ alignItems: "center", gap: 4, paddingTop: 4 }} testID="map-warn-done">
          <View style={[s.big, { backgroundColor: scheme === "dark" ? "rgba(48,209,88,0.18)" : ink.greenPale }]}>
            <Lucide name="bell-ring" size={28} color={scheme === "dark" ? ink.greenNight : ink.greenText} />
          </View>
          <Text style={[s.title, { flex: 0, marginTop: 8, textAlign: "center" }]}>{t(`C’est noté, ${hm(ring)}`)}</Text>
          <View style={s.sub}>
            <MiniBadge line={r.line} />
            <Text style={s.subText} numberOfLines={1}>{`${hm(pick.ts)} · ${r.station.name}`}</Text>
          </View>
          {pick.planned ? <Text style={[s.note, { textAlign: "center" }]}>{t(isWeb ? "Horaire prévu, sans le temps réel." : "Horaire prévu, revérifié avant de sonner.")}</Text> : null}
        </View>
        <View style={[s.box, { backgroundColor: box, marginTop: 16 }]}>
          <Pressable onPress={() => (haptic("select"), setNow(Date.now()), setView("main"))} style={({ pressed }) => [s.center, pressed && { opacity: 0.6 }]} testID="map-warn-change" accessibilityRole="button">
            <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              haptic("select");
              cancelPassageAlert();
              onDone(t("Alerte annulée."));
            }}
            style={({ pressed }) => [s.center, { borderTopWidth: 1, borderTopColor: colors.divider }, pressed && { opacity: 0.6 }]}
            testID="map-warn-cancel"
            accessibilityRole="button"
          >
            <Text style={[s.link, { color: colors.error }]}>{t("Ne plus me prévenir")}</Text>
          </Pressable>
        </View>
      </Sheet>
    );

  if (view === "later")
    return (
      <Sheet visible={!!row} title={t("Plus tard")} header={title(t("Plus tard"), () => setView("main"))} onClose={onClose} testID="map-warn-sheet">
        <Segmented
          options={[
            { value: "0", label: t("Aujourd’hui") },
            { value: "1", label: t("Demain") },
          ]}
          value={String(wheel.day)}
          onChange={(v) => (setLater(null), setWheel((w) => ({ ...w, day: v === "1" ? 1 : 0 })))}
          testID="map-warn-day"
        />
        <WheelGroup>
          <Wheel cyclic testID="map-warn-hour" labels={HOURS} value={wheel.h} onChange={(h) => (setLater(null), setWheel((w) => ({ ...w, h })))} />
          <Wheel cyclic testID="map-warn-minute" labels={MINS} value={wheel.min / 5} onChange={(i) => (setLater(null), setWheel((w) => ({ ...w, min: i * 5 })))} />
        </WheelGroup>
        <Text style={s.lab}>{`${t(AROUND[mode] ?? AROUND.metro)} ${hm(target)}`}</Text>
        <View style={[s.box, { backgroundColor: box, minHeight: 150, justifyContent: times.length ? "flex-start" : "center" }]} testID="map-warn-around">
          {target <= now ? (
            <Text style={[s.note, s.centerNote]}>{t("Cette heure est déjà passée.")}</Text>
          ) : around.isError ? (
            <Text style={[s.note, s.centerNote]}>{t("La fiche horaire ne répond pas pour l’instant.")}</Text>
          ) : around.data?.unsupported ? (
            <Text style={[s.note, s.centerNote]}>{t("Ce réseau ne donne pas ses horaires à l’avance.")}</Text>
          ) : times.length ? (
            pickThree(times, near).map((x, i) => (
              <Pressable key={x} onPress={() => (haptic("select"), setLater(x))} style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }, pressed && { opacity: 0.6 }]} testID={`map-warn-around-${i}`} accessibilityRole="radio" accessibilityState={{ checked: x === near }}>
                <MiniBadge line={r.line} />
                <Text style={[s.time, x !== near && { fontFamily: fonts.medium }]}>{hm(x)}</Text>
                <Text style={s.detail}>{inText(x)}</Text>
                <View style={{ width: 20 }}>{x === near ? <Lucide name="check" size={19} color={colors.brandPrimary} /> : null}</View>
              </Pressable>
            ))
          ) : around.isLoading || around.data?.loading ? (
            <ActivityIndicator color={colors.muted} />
          ) : (
            <Text style={[s.note, s.centerNote]}>{t("Aucun passage prévu autour de cette heure.")}</Text>
          )}
        </View>
        {cta(near != null && target > now ? t(`Choisir ${hm(near)}`) : t("Choisir"), () => {
          if (near == null) return;
          haptic("select");
          setPick({ ts: near, planned: true });
          setNow(Date.now());
          setView("main");
        }, "map-warn-choose", near == null || target <= now)}
      </Sheet>
    );

  const canLater = !r.station.id.startsWith("ch:");
  return (
    <Sheet visible={!!row} title={t("Prévenir")} header={title(t("Prévenir"))} onClose={onClose} testID="map-warn-sheet">
      <View style={[s.sub, { marginTop: 0 }]}>
        <MiniBadge line={r.line} />
        <Text style={s.subText} numberOfLines={1}>{`${r.station.name} → ${r.destination}`}</Text>
      </View>
      <Text style={s.lab}>{t(WHICH[mode] ?? WHICH.metro)}</Text>
      <View ref={lineRef} collapsable={false}>
        <Pressable onPress={open} style={({ pressed }) => [s.box, s.row, { backgroundColor: box, minHeight: 54 }, pressed && { opacity: 0.6 }]} testID="map-warn-which" accessibilityRole="button" accessibilityLabel={pick ? `${hm(pick.ts)}, ${inText(pick.ts)}` : t("Choisir")}>
          <MiniBadge line={r.line} />
          <Text style={s.time}>{pick ? hm(pick.ts) : t("Choisir")}</Text>
          <Text style={s.detail}>{pick ? inText(pick.ts) : ""}</Text>
          <Lucide name="chevrons-up-down" size={17} color={colors.muted} />
        </Pressable>
      </View>
      <PopMenu
        anchor={anchor}
        over={limit}
        options={[...next.map((x) => ({ value: x, label: hm(x), detail: short(x) })), ...(canLater ? [{ value: LATER, label: t("Plus tard…"), icon: "clock", accent: true }] : [])]}
        value={pick?.planned ? undefined : pick?.ts}
        testID="map-warn-menu"
        onClose={() => setAnchor(null)}
        onSelect={(v) => {
          setAnchor(null);
          haptic("select");
          if (v === LATER) return setView("later");
          setPick({ ts: v, planned: false });
        }}
      />
      <Text style={s.lab}>{t("Me prévenir")}</Text>
      <View style={[s.box, { backgroundColor: box }]} testID="map-warn-when">
        {LEADS.filter((w) => w !== "leave" || r.walk > 0).map((w, i) => {
          const at = pick ? ringAt(pick.ts, w, r.walk) : 0;
          const off = !pick || tooLate(at, now);
          const on = when === w;
          return (
            <Pressable key={w} onPress={off ? undefined : () => (haptic("select"), setWant(w))} style={({ pressed }) => [s.opt, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }, off && { opacity: 0.4 }, pressed && !off && { opacity: 0.6 }]} testID={`map-warn-when-${w}`} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: off }}>
              <Lucide name={ICON[w] as any} size={20} color={on ? colors.brandPrimary : colors.muted} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.optText}>{t(LABEL[w])}</Text>
                <Text style={s.optSub} numberOfLines={1}>{off ? t("trop tard pour celui-ci") : w === "leave" ? t(`à ${hm(at)}, ${r.walk} min à pied`) : `${t("à")} ${hm(at)}`}</Text>
              </View>
              {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            </Pressable>
          );
        })}
      </View>
      {cta(ring != null ? t(`Me prévenir à ${hm(ring)}`) : t("Trop tard : choisissez-en un autre"), go, "map-warn-go", ring == null)}
      {pick?.planned ? <Text style={[s.note, { textAlign: "center", marginTop: 8 }]}>{t(isWeb ? "Horaire prévu, sans le temps réel." : "Horaire prévu, revérifié avant de sonner.")}</Text> : null}
    </Sheet>
  );
}
/** Trois passages : celui choisi au milieu quand c'est possible. */
function pickThree(ts: number[], near: number | null): number[] {
  const i = near == null ? 0 : ts.indexOf(near);
  const a = Math.max(0, Math.min(i - 1, ts.length - 3));
  return ts.slice(a, a + 3);
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 6 },
  title: { flex: 1, fontFamily: fonts.bold, fontSize: fs.large, letterSpacing: -0.4, color: c.onSurface },
  round: { width: 31, height: 31, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  sub: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  subText: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  lab: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, marginTop: 18, marginBottom: 8 },
  box: { borderRadius: radii.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, paddingHorizontal: 14 },
  time: { flex: 1, fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface, fontVariant: ["tabular-nums"] },
  detail: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  opt: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 58, paddingHorizontal: 14, paddingVertical: 8 },
  optText: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  optSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  note: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  centerNote: { textAlign: "center", paddingHorizontal: 20 },
  cta: { height: 52, borderRadius: radii.round, flexDirection: "row", gap: 9, alignItems: "center", justifyContent: "center", marginTop: 16 },
  ctaText: { fontFamily: fonts.semibold, fontSize: fs.body },
  big: { width: 62, height: 62, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  center: { minHeight: 50, alignItems: "center", justifyContent: "center" },
  link: { fontFamily: fonts.medium, fontSize: fs.body },
}));
