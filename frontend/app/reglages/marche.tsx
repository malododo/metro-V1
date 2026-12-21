// Temps de marche (10.0, Mes trajets) : pour chaque départ suivi, le temps à pied depuis son lieu, réglé au curseur, avec
// d'où il vient — « Mesuré » (le chrono, sur un vrai trajet), « Réglé à la main » ou « Estimé d'après la carte ». Puis la
// marge de sécurité (ajoutée pour « Partir dans … ») et l'allure, qui se règle dans Compte (un lien, pas une copie).
// Le chrono reste : « Je pars » à la porte, « Je suis sur le quai » en arrivant ; il continue même si l'appli est fermée
// en route (l'heure de départ est gardée sur le téléphone), et mesure la ligne choisie (« Mesurer » sur sa carte).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { MAIN_STOP_ID, patchLine } from "@/src/api";
import { Group, MenuRow, Row, ScrollLock, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ScreenLine, screenLines } from "@/src/components/LineSheet";
import { LineBadge, PrimaryButton } from "@/src/components/ui";
import { locale, t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";
import { noteQuiet } from "@/src/quiet";

const KEY = "walk_measure_start";
const TARGET = "walk_measure_target";
const MEASURED = "walk_measured_v1"; // { [ligne]: { minutes, at } } : les temps mesurés au chrono
const MIN = 1;
const MAX = 25;
const PACE_LABEL: Record<string, string> = { relaxed: "Tranquille", normal: "Normal", fast: "Pressé" };
type Measured = Record<string, { minutes: number; at: number }>;

export default function WalkTimes() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const p = m.profile;
  const lines = screenLines(m.device);
  const places = m.device?.places ?? [];
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const margin = p?.margin ?? 0;
  const [measured, setMeasured] = useState<Measured>({});
  const [sliding, setSliding] = useState<Record<string, number>>({}); // la valeur sous le doigt, avant d'être enregistrée
  const [target, setTarget] = useState<string | null>(null); // la ligne que mesure le chrono
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<number | null>(null); // secondes
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    storage.getItem(KEY, 0).then((v) => Number(v) > 0 && setStart(Number(v)));
    storage.getItem(TARGET, "").then((v) => v && setTarget(String(v)));
    storage.getItem(MEASURED, "{}").then((v) => {
      try {
        setMeasured(JSON.parse(String(v)) || {});
      } catch (err) { noteQuiet("marche:useEffect", err); }
    });
  }, []);
  useEffect(() => {
    if (!start) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [start]);

  // le temps d'une ligne : réglé (ou mesuré), sinon celui que le serveur calcule depuis la distance (marge ôtée)
  const valueOf = (l: ScreenLine): number | null => {
    if (l.id === MAIN_STOP_ID) return p ? Math.max(1, p.walk_auto + p.walk_adjust) : null;
    if (l.walk) return l.walk;
    const e = live.get(l.id);
    return e?.walk_total != null && !e.too_far ? Math.max(1, e.walk_total - margin) : null;
  };
  const manual = (l: ScreenLine) => (l.id === MAIN_STOP_ID ? !!p && p.walk_adjust !== 0 : l.walk > 0);
  const setWalk = (l: ScreenLine, v: number) => {
    if (l.id === MAIN_STOP_ID) {
      if (p) m.patchProfile({ walk_adjust: v - p.walk_auto });
    } else patchLine(l.id, { walk_minutes: v }).catch(() => undefined);
  };
  const reset = (l: ScreenLine) => {
    if (l.id === MAIN_STOP_ID) m.patchProfile({ walk_adjust: 0 });
    else patchLine(l.id, { walk_minutes: 0 }).catch(() => undefined);
    const next = { ...measured };
    delete next[l.id];
    setMeasured(next);
    storage.setItem(MEASURED, JSON.stringify(next));
  };

  // le chrono
  const tLine = lines.find((l) => l.id === target) ?? lines[0] ?? null;
  const estimated = tLine ? valueOf(tLine) : null;
  const go = async () => {
    const x = Date.now();
    await storage.setItem(KEY, x);
    if (tLine) await storage.setItem(TARGET, tLine.id);
    setResult(null);
    setSaved(false);
    setNow(x);
    setStart(x);
  };
  const arrive = async () => {
    if (!start) return;
    setResult(Math.round((Date.now() - start) / 1000));
    setStart(null);
    await storage.removeItem(KEY);
  };
  const cancel = async () => {
    setStart(null);
    await storage.removeItem(KEY);
  };
  const minutes = result != null ? Math.max(1, Math.ceil(result / 60)) : 0;
  const save = () => {
    if (!tLine) return;
    setWalk(tLine, minutes);
    const next = { ...measured, [tLine.id]: { minutes, at: Date.now() } };
    setMeasured(next);
    storage.setItem(MEASURED, JSON.stringify(next));
    setSaved(true);
  };
  const elapsed = start ? Math.max(0, Math.floor((now - start) / 1000)) : result ?? 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  // les départs rangés par lieu (« Depuis Domicile »), ceux sans lieu à la fin
  const groups = useMemo(() => {
    const out: { key: string; title: string; lines: ScreenLine[] }[] = [];
    for (const pl of places) {
      const ls = lines.filter((l) => l.placeId === pl.id);
      if (ls.length) out.push({ key: pl.id, title: t(`Depuis ${pl.name}`), lines: ls });
    }
    const rest = lines.filter((l) => !places.some((pl) => pl.id === l.placeId));
    if (rest.length) out.push({ key: "rest", title: t("Autres départs"), lines: rest });
    return out;
  }, [lines, places]);

  return (
    <SubPage title="Temps de marche" back="Mes lieux" testID="settings-walk" lead="Le temps à pied jusqu’au quai, pour chaque départ. Mesuré sur vos vrais trajets quand c’est possible.">
      {!lines.length ? <Text style={s.lead}>{t("Aucune ligne pour l’instant. Ajoutez celle que vous prenez le plus souvent.")}</Text> : null}

      {groups.map((gr) => (
        <View key={gr.key}>
          <Text style={s.head}>{gr.title}</Text>
          <View style={{ gap: 10 }}>
            {gr.lines.map((l) => {
              const v = sliding[l.id] ?? valueOf(l);
              const mes = measured[l.id];
              const kind = mes && v === mes.minutes ? "measured" : manual(l) ? "hand" : "auto";
              const color = /^#(0{3}|0{6}|F{3}|F{6})$/i.test(l.line.color) ? colors.brandPrimary : l.line.color;
              return (
                <View key={l.id} style={[s.card, { backgroundColor: g.card }]} testID={`walk-line-${l.id}`}>
                  <View style={s.top}>
                    <LineBadge line={l.line} />
                    <Text style={s.station} numberOfLines={1}>{l.station.name}</Text>
                    <Text style={s.value}>{v != null ? `${v} min` : "–"}</Text>
                  </View>
                  <WalkSlider
                    value={v ?? MIN}
                    color={color}
                    label={t(`Temps de marche jusqu’à ${l.station.name}`)}
                    onSlide={(x) => setSliding((cur) => ({ ...cur, [l.id]: x }))}
                    onDone={(x) => {
                      setSliding((cur) => {
                        const n = { ...cur };
                        delete n[l.id];
                        return n;
                      });
                      if (x !== valueOf(l)) setWalk(l, x);
                    }}
                    testID={`walk-slider-${l.id}`}
                  />
                  <View style={s.bottom}>
                    {kind === "measured" ? <Lucide name="circle-check" size={14} color={colors.success} /> : null}
                    <Text style={[s.kind, kind === "measured" && { color: colors.success }]} numberOfLines={1}>
                      {kind === "measured"
                        ? `${t("Mesuré")} · ${new Date(mes!.at).toLocaleDateString(locale(), { day: "numeric", month: "short" })}`
                        : kind === "hand"
                          ? t("Réglé à la main")
                          : t("Estimé d’après la carte")}
                    </Text>
                    {kind !== "auto" ? (
                      <Pressable testID={`walk-reset-${l.id}`} onPress={() => reset(l)} hitSlop={8}>
                        <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Remettre l’estimation")}</Text>
                      </Pressable>
                    ) : null}
                    {tLine?.id !== l.id && !start ? (
                      <Pressable testID={`walk-measure-${l.id}`} onPress={() => setTarget(l.id)} hitSlop={8}>
                        <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Mesurer")}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ))}

      <Group title="Pour « Partir dans »" footer="« Partir dans » compte la marche, plus la marge : vous partez à l’heure, sans courir.">
        <MenuRow
          testID="walk-margin"
          icon="shield-check"
          tint={TINT.green}
          label="Marge de sécurité"
          value={margin}
          valueLabel={margin ? `+${margin} min` : t("Aucune")}
          options={[0, 1, 2, 3, 5, 10].map((x) => ({ value: x, label: x ? `+${x} min` : t("Aucune") }))}
          onChange={(x) => m.patchProfile({ margin: x })}
        />
        <Row testID="elsewhere-pace" icon="footprints" tint={TINT.purple} label="Mon allure" sub={t("Se règle dans Compte")} value={t(PACE_LABEL[p?.pace ?? "normal"] ?? "Normal")} onPress={() => router.push("/reglages/compte" as any)} />
      </Group>

      {/* le chrono : mesurer pour de vrai, de la porte au quai */}
      {tLine ? (
        <>
          <Text style={s.head}>{t("Mesurer pour de vrai")}</Text>
          <View style={[s.card, s.chrono, { backgroundColor: g.card }]}>
            <View style={s.chronoFor}>
              <LineBadge line={tLine.line} />
              <Text style={s.chronoStation} numberOfLines={1}>{tLine.station.name}</Text>
            </View>
            <Text style={[s.clock, !start && result == null && { color: colors.border }]} testID="walk-clock">{clock}</Text>
            <Text style={s.hint}>
              {start
                ? t("Marchez comme d’habitude. Touchez le bouton une fois sur le quai.")
                : result != null
                  ? estimated != null && minutes !== estimated
                    ? t(`${minutes} min jusqu’au quai (estimé : ${estimated} min)`)
                    : t(`${minutes} min jusqu’au quai, comme estimé`)
                  : t("Touchez « Je pars » en fermant la porte de chez vous.")}
            </Text>
            {start ? (
              <>
                <PrimaryButton testID="walk-arrive" label="Je suis sur le quai" onPress={arrive} />
                <Text style={s.cancel} onPress={cancel} testID="walk-cancel">{t("Annuler")}</Text>
              </>
            ) : result != null ? (
              saved ? (
                <View style={s.done}>
                  <Lucide name="circle-check" size={20} color={TINT.green} />
                  <Text style={s.doneText}>{t(`Enregistré : l’écran compte ${minutes} min de marche`)}</Text>
                </View>
              ) : (
                <>
                  <PrimaryButton testID="walk-save" label={t(`Utiliser ${minutes} min`)} onPress={save} />
                  <Text style={s.cancel} onPress={go}>{t("Recommencer")}</Text>
                </>
              )
            ) : (
              <PrimaryButton testID="walk-go" label="Je pars" onPress={go} />
            )}
          </View>
        </>
      ) : null}
    </SubPage>
  );
}

// Le curseur d'un arrêt (1 à 25 min) : on le fait glisser, ou on touche la piste ; enregistré quand on lâche.
// Un geste vertical laisse la page défiler ; un geste horizontal la bloque le temps du réglage.
function WalkSlider({ value, color, label, onSlide, onDone, testID }: { value: number; color: string; label: string; onSlide: (v: number) => void; onDone: (v: number) => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const lock = useContext(ScrollLock);
  const [measuredW, setW] = useState(0);
  const w = measuredW || 326; // avant la première mesure : la largeur habituelle d'une carte
  const live = useRef({ w: 0, x0: 0, v: value, moved: false, onSlide, onDone, lock });
  Object.assign(live.current, { w, onSlide, onDone, lock });
  const THUMB = 26;
  const at = (x: number) => {
    const W = Math.max(1, live.current.w - THUMB);
    return Math.round(MIN + Math.max(0, Math.min(1, (x - THUMB / 2) / W)) * (MAX - MIN));
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => !live.current.moved,
        onPanResponderGrant: (e) => {
          live.current.x0 = e.nativeEvent.locationX;
          live.current.moved = false;
        },
        onPanResponderMove: (_e, gs) => {
          const L = live.current;
          if (!L.moved && Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy)) {
            L.moved = true;
            L.lock(true);
          }
          if (!L.moved) return;
          const v = at(L.x0 + gs.dx);
          if (v !== L.v) {
            L.v = v;
            L.onSlide(v);
            haptic("select");
          }
        },
        onPanResponderRelease: (_e, gs) => {
          const L = live.current;
          if (!L.moved && Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) {
            L.v = at(L.x0); // un simple toucher sur la piste
            L.onSlide(L.v);
          }
          if (L.moved) L.lock(false);
          L.moved = false;
          L.onDone(L.v);
        },
        onPanResponderTerminate: () => {
          const L = live.current;
          if (L.moved) {
            L.lock(false);
            L.onDone(L.v);
          }
          L.moved = false;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  if (!live.current.moved) live.current.v = value;
  const k = (Math.min(MAX, Math.max(MIN, value)) - MIN) / (MAX - MIN);
  const x = k * Math.max(0, w - THUMB);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: MIN, max: MAX, now: value, text: `${value} min` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => onDone(Math.max(MIN, Math.min(MAX, value + (e.nativeEvent.actionName === "increment" ? 1 : -1))))}
      onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
      style={s.slider}
      {...pan.panHandlers}
    >
      <View pointerEvents="none" style={[s.track, { backgroundColor: colors.surfaceTertiary }]} />
      <View pointerEvents="none" style={[s.fill, { width: x + THUMB / 2, backgroundColor: color }]} />
      <View pointerEvents="none" style={[s.thumb, { left: x, borderColor: colors.border }]} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.card, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 6 },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  station: { flex: 1, fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  value: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface, fontVariant: ["tabular-nums"] },
  slider: { height: 36, justifyContent: "center" },
  track: { position: "absolute", left: 0, right: 0, top: 16, height: 4, borderRadius: radii.round },
  fill: { position: "absolute", left: 0, top: 16, height: 4, borderRadius: radii.round },
  thumb: { position: "absolute", top: 5, width: 26, height: 26, borderRadius: radii.round, backgroundColor: ink.white, borderWidth: 0.5, shadowColor: ink.black, shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  bottom: { flexDirection: "row", alignItems: "center", gap: 6 },
  kind: { flex: 1, fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  link: { fontFamily: fonts.medium, fontSize: fs.small, marginLeft: 10 },
  chrono: { paddingTop: 18, paddingBottom: 18, gap: 10 },
  chronoFor: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  chronoStation: { fontFamily: fonts.medium, fontSize: fs.body, color: c.muted, flexShrink: 1 },
  clock: { fontFamily: fonts.bold, fontSize: 64, letterSpacing: -2, color: c.onSurface, textAlign: "center", fontVariant: ["tabular-nums"] },
  hint: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted, textAlign: "center", marginBottom: 4 },
  cancel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.brandPrimary, textAlign: "center", paddingVertical: 6 },
  done: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 8 },
  doneText: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
}));
