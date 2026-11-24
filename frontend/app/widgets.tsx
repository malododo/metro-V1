// Téléphone › Widgets (10.0, maquette QH10-09) : les widgets posés sur l'écran d'accueil, « Créer un widget » (le
// widget décrit avec vos mots), ce qui vaut pour tous les widgets (apparence, minutes ou heures, ce que fait un
// toucher), l'aide pour Xiaomi / HyperOS (démarrage automatique, batterie sans restriction : sinon les widgets
// prennent du retard), puis tous les widgets à ajouter, chacun dessiné à sa taille avec vos départs (le même dessin
// que sur Android, src/widget/Preview.tsx). Pas de couleurs en plus : celles des lignes et de l'appli.
import Lucide from "@react-native-vector-icons/lucide";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, useWindowDimensions, View } from "react-native";

import { askBatteryUnrestricted, autostartState, batteryUnrestricted, openAutostart, phoneMaker } from "@/modules/app-icon";
import { Group, MenuRow, Section, SubPage, ToggleRow, useGrouped } from "@/src/components/IosList";
import BoardPart from "@/src/sections/tableau";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale, PrimaryButton } from "@/src/components/ui";
import { CountdownPreview, widgetSize } from "@/src/components/WidgetPreviews";
import { getLang, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { STRICT_MAKERS } from "@/src/useAlarmHealth";
import { useMetro } from "@/src/useMetro";
import { drawAll, pinPhoneWidget, placedWidgets, sampleWidgetData, spotsFor, widgetData, withMeeting, type PlacedWidget } from "@/src/widget";
import { WidgetPreview } from "@/src/widget/Preview";
import { DEFAULT_PREFS, loadPrefs, loadRecipes, savePrefs, type RecipeStore, type WidgetPrefs } from "@/src/widget/prefs";
import { WIDGETS, type WidgetData, type WidgetLine } from "@/src/widget/QuaiWidget";
import type { SpotWeather } from "@/src/widget/weather";
import { haptic } from "@/src/a11y";
import { spring } from "@/src/motion";

// les widgets à ajouter, dans l'ordre de la page (nom Android, nom, phrase, taille en cases)
type Kind = { name: string; label: string; sub: string; cols: number; rows: number; icon: string };
const KINDS: Kind[] = [
  { name: "QuaiDheure", label: "Départ", sub: "Votre prochain départ, les suivants et l’heure à laquelle partir", cols: 4, rows: 2, icon: "train-front" },
  { name: "QuaiJournee", label: "Ma journée", sub: "La météo, l’alerte de vos lignes, trois départs et votre prochain rendez-vous", cols: 4, rows: 3, icon: "sun" },
  { name: "QuaiCompose", label: "Composé", sub: "Le widget que vous avez décrit avec vos mots", cols: 4, rows: 2, icon: "sparkles" },
  { name: "QuaiTrafic", label: "Info trafic", sub: "L’état de vos lignes", cols: 4, rows: 1, icon: "triangle-alert" },
  { name: "QuaiDepart", label: "Prochain départ", sub: "Votre prochain départ, en très grand", cols: 2, rows: 2, icon: "train-front" },
  { name: "QuaiLignes", label: "Mes lignes", sub: "Trois lignes, en sombre", cols: 2, rows: 2, icon: "rows-3" },
  { name: "QuaiPartir", label: "Quand partir", sub: "L’heure à laquelle sortir, marche comprise", cols: 2, rows: 2, icon: "footprints" },
  { name: "expo.modules.appicon.CountdownWidget", label: "Compte à rebours", sub: "Les minutes avant votre métro défilent jusqu’à zéro", cols: 2, rows: 2, icon: "timer" },
  { name: "QuaiReveil", label: "Réveil de l’écran", sub: "Le prochain réveil de votre objet", cols: 2, rows: 1, icon: "alarm-clock" },
];
const kindOf = (name: string) => KINDS.find((k) => k.name === name);
// guillemets et deux-points de la langue de l'appli (« … » : en français, “…”: en anglais, 「…」 en japonais…)
const quote = (x: string) => (getLang() === "fr" ? `«\u00a0${x}\u00a0»` : getLang() === "ja" ? `「${x}」` : `“${x}”`);
const colon = () => (getLang() === "fr" ? " : " : getLang() === "ja" || getLang() === "zh" ? "：" : ": ");
const sizeLabel = (w: number, h: number) => (w < 200 ? "petit" : h >= 230 ? "grand" : "moyen");

export default function Widgets() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [placed, setPlaced] = useState<PlacedWidget[] | null>(null); // null : on ne sait pas (pas Android, ou pas encore lu)
  const [store, setStore] = useState<RecipeStore>({ list: [], byWidget: {}, pending: null });
  const [prefs, setPrefs] = useState<WidgetPrefs>(DEFAULT_PREFS);
  const [phone, setPhone] = useState<{ autostart: "on" | "off" | "unknown"; battery: boolean }>({ autostart: "unknown", battery: true });
  const [data, setData] = useState<WidgetData | null>(null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const toastV = useRef(new Animated.Value(0)).current;
  const [spots, setSpots] = useState<Record<string, SpotWeather | null>>({}); // la météo des lieux des widgets « Composé »

  // relu à chaque retour sur la page (un widget posé, une phrase créée, un réglage de Xiaomi changé)
  useFocusEffect(
    useCallback(() => {
      placedWidgets()
        .then((p) => setPlaced(Platform.OS === "android" ? p : null))
        .catch(() => undefined);
      loadRecipes()
        .then((st) => {
          setStore(st);
          spotsFor(st.list).then(setSpots).catch(() => undefined);
        })
        .catch(() => undefined);
      loadPrefs().then(setPrefs).catch(() => undefined);
      setPhone({ autostart: autostartState(), battery: batteryUnrestricted() });
    }, []),
  );
  useEffect(() => {
    if (!m.v) return;
    let live = true;
    withMeeting(widgetData(m.v))
      .then((d) => live && setData(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [m.v]);

  // vos départs si l'appli les a, sinon un exemple
  const d = useMemo(() => {
    const real = data ?? (m.v ? widgetData(m.v) : null);
    return real && !real.empty && (real.stops?.length || real.times.length) ? real : sampleWidgetData();
  }, [data, m.v]);
  const strict = STRICT_MAKERS.test(phoneMaker());
  const maker = phoneMaker();
  const allOk = phone.autostart === "on" && phone.battery;
  const W = Math.min(width, 520) - 32;
  const well = scheme === "dark" ? "#2C2C2E" : "#E9E9EE"; // le « fond d'écran » sous les aperçus
  const dark = prefs.theme === "dark" || (prefs.theme === "auto" && scheme === "dark");

  const setPref = (p: Partial<WidgetPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next)
      .then(() => drawAll())
      .catch(() => undefined);
  };

  const showToast = (text: string, ok: boolean) => {
    setToast({ ok, text });
    toastV.setValue(0);
    Animated.sequence([
      spring(toastV, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 6 }),
      Animated.delay(2600),
      Animated.timing(toastV, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => setToast(null));
  };
  const add = async (k: Kind) => {
    if (k.name === "QuaiCompose") return router.push("/widget-creer");
    const ok = await pinPhoneWidget(k.name);
    haptic("success");
    showToast(ok ? `${t(k.label)} · ${t("confirmez sur l’écran d’accueil")}` : t("Appui long sur l’écran d’accueil › Widgets › OptiGo"), ok);
  };

  // le dessin d'un widget, à la taille donnée, dans l'apparence choisie (« Mes lignes » sombre si demandé)
  const draw = (name: string, w: number, h: number) => {
    if (name.includes(".")) return <CountdownPreview d={{ ...d, times: d.times.length ? d.times : ["8:31", "8:34"] }} w={w} h={h} />;
    const Wd = WIDGETS[name];
    const recipe = name === "QuaiCompose" ? (store.list.find((r) => r.id === store.pending) ?? store.list[store.list.length - 1] ?? EXAMPLE_RECIPE) : null;
    const el = Wd({ d, w, h, dark: name === "QuaiLignes" && prefs.linesDark ? true : dark, prefs, recipe, spots });
    return <WidgetPreview el={el} w={w} h={h} />;
  };

  // ---- les widgets posés : ce qu'ils montrent, et où le changer
  const main = d.stops?.[0] ?? null;
  const placedRows = (Array.isArray(placed) ? placed : []).map((p) => {
    const k = kindOf(p.name);
    const rid = store.byWidget[String(p.id)];
    const r = store.list.find((x) => x.id === rid) ?? null;
    let sub = "";
    let to: string | null = "/departs";
    if (p.name === "QuaiLignes") sub = `${prefs.linesDark ? `${t("Sombre")} · ` : ""}${t(`${Math.min(3, d.stops?.filter((x) => !x.hidden).length ?? 0)} lignes`)}`;
    else if (p.name === "QuaiCompose") {
      sub = r ? quote(r.text) : t("Pas encore décrit");
      to = r ? `/widget-creer?id=${r.id}` : "/widget-creer";
    } else if (p.name === "QuaiReveil") {
      sub = d.alarm ? `${d.alarm.time} · ${t(d.alarm.when)}` : t("Aucun réveil");
      to = "/reglages/reveils";
    } else if (p.name === "QuaiTrafic") sub = (d.lines ?? []).map((l) => l.code).join(" · ");
    else if (p.name === "QuaiJournee") sub = t("Météo, alerte, trois lignes");
    else sub = main?.station ?? "";
    return { p, k, sub, to, line: ["QuaiDheure", "QuaiDepart", "QuaiPartir"].includes(p.name) ? (main?.line ?? null) : null, count: p.name === "QuaiLignes" ? Math.min(3, d.stops?.filter((x) => !x.hidden).length ?? 0) : 0 };
  });
  const waiting = store.list.filter((r) => !Object.values(store.byWidget).includes(r.id));

  const big = KINDS.filter((k) => k.cols === 4);
  const small = KINDS.filter((k) => k.cols < 4);
  const half = (W - 12) / 2;
  const sizeFor = (k: Kind, avail: number) => {
    const z = widgetSize(avail, k.cols, k.rows);
    return { w: z.w, h: k.rows === 3 ? Math.round(z.w * 0.8) : z.h };
  };

  return (
    <View style={{ flex: 1 }}>
      <SubPage title="Widgets et tableau" back="Réglages" testID="widgets-page" lead="OptiGo sur l’écran d’accueil du téléphone, sans ouvrir l’appli.">
        {/* posés sur votre téléphone */}
        {placed ? (
          <Group title="Posés sur votre téléphone" footer={placedRows.length ? undefined : "Touchez « Ajouter » sous un widget plus bas, ou appui long sur l’écran d’accueil › Widgets › OptiGo."} testID="widgets-poses">
            {placedRows.length ? (
              placedRows.map((x) => (
                <Pressable
                  key={`${x.p.name}-${x.p.id}`}
                  testID={`widget-pose-${x.p.id}`}
                  onPress={x.to ? () => router.push(x.to as any) : undefined}
                  style={({ pressed }) => [s.prow, pressed && { backgroundColor: colors.surfaceTertiary }]}
                >
                  <Thumb line={x.line} count={x.count} icon={x.k?.icon ?? "layout-dashboard"} compose={x.p.name === "QuaiCompose"} />
                  <View style={{ flex: 1, gap: 1, paddingVertical: 10 }}>
                    <Text style={s.plabel} numberOfLines={1}>
                      {`${t(x.k?.label ?? "Widget")} · ${t(sizeLabel(x.p.w, x.p.h))}`}
                    </Text>
                    {x.sub ? (
                      <Text style={s.psub} numberOfLines={1}>
                        {x.sub}
                      </Text>
                    ) : null}
                  </View>
                  {x.to ? <Lucide name="chevron-right" size={18} color={colors.border} /> : null}
                </Pressable>
              ))
            ) : (
              <View style={s.prow}>
                <Text style={[s.psub, { fontSize: 16 }]}>{t("Aucun widget posé pour l’instant")}</Text>
              </View>
            )}
          </Group>
        ) : null}

        {/* l'action principale de la page */}
        <View style={{ marginTop: placed ? 18 : 8 }}>
          <PrimaryButton testID="widgets-creer" label={`✦  ${t("Créer un widget")}`} onPress={() => router.push("/widget-creer")} />
        </View>

        {waiting.length ? (
          <Group title="Décrits, à poser" footer="Appui long sur l’écran d’accueil › Widgets › OptiGo › « Composé » : il prend la dernière phrase créée." testID="widgets-a-poser">
            {waiting.map((r) => (
              <Pressable key={r.id} testID={`widget-phrase-${r.id}`} onPress={() => router.push(`/widget-creer?id=${r.id}` as any)} style={({ pressed }) => [s.prow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                <Thumb line={null} count={0} icon="sparkles" compose />
                <Text style={[s.plabel, { flex: 1, paddingVertical: 14 }]} numberOfLines={2}>
                  {quote(r.text)}
                </Text>
                <Lucide name="chevron-right" size={18} color={colors.border} />
              </Pressable>
            ))}
          </Group>
        ) : null}

        {/* pour tous les widgets */}
        <Group title="Pour tous les widgets" testID="widgets-communs">
          <MenuRow
            testID="widgets-apparence"
            label="Apparence"
            value={prefs.theme}
            options={[
              { value: "auto", label: "Automatique", sub: "Comme le téléphone" },
              { value: "light", label: "Clair" },
              { value: "dark", label: "Sombre" },
            ]}
            onChange={(v) => setPref({ theme: v })}
          />
          <ToggleRow testID="widgets-lignes-sombre" label="Mes lignes en sombre" value={prefs.linesDark} onChange={(v) => setPref({ linesDark: v })} />
          <MenuRow
            testID="widgets-passages"
            label="Les passages"
            value={prefs.units}
            options={[
              { value: "min", label: "En minutes", sub: "« 4 min », juste à chaque mise à jour" },
              { value: "time", label: "À l’heure", sub: "« 8:42 », toujours juste" },
            ]}
            onChange={(v) => setPref({ units: v })}
          />
          <MenuRow
            testID="widgets-toucher"
            label="Toucher un widget"
            value={prefs.tap}
            options={[
              { value: "app", label: "Ouvre l’appli" },
              { value: "refresh", label: "Le met à jour" },
              { value: "route", label: "Ouvre l’itinéraire" },
            ]}
            onChange={(v) => setPref({ tap: v })}
          />
        </Group>

        {/* Xiaomi / HyperOS : sans démarrage automatique, les widgets prennent du retard */}
        {strict ? (
          <View style={[s.tip, { backgroundColor: allOk ? g.card : scheme === "dark" ? "#2B2416" : "#FFF6E6" }]} testID="widgets-aide-xiaomi">
            <Text style={s.tipText}>
              <Text style={s.tipStrong}>{`${/xiaomi|redmi|poco/.test(maker) ? "Xiaomi" : t("Ce téléphone")}${colon()}`}</Text>
              {t(allOk ? "tout est réglé, les widgets restent à l’heure." : "autorisez le démarrage automatique et la batterie sans restriction, pour que les widgets restent à l’heure.")}
            </Text>
            <Pressable testID="widgets-autostart" onPress={() => openAutostart()} style={s.tipRow} hitSlop={4}>
              <Lucide name={phone.autostart === "on" ? "circle-check" : "rocket"} size={18} color={phone.autostart === "on" ? colors.muted : colors.brandPrimary} />
              <Text style={[s.tipLink, { color: phone.autostart === "on" ? colors.muted : colors.brandPrimary }]}>
                {t(phone.autostart === "on" ? "Démarrage automatique autorisé" : "Ouvrir le démarrage automatique")}
              </Text>
            </Pressable>
            <Pressable testID="widgets-batterie" onPress={() => askBatteryUnrestricted()} style={s.tipRow} hitSlop={4}>
              <Lucide name={phone.battery ? "circle-check" : "battery"} size={18} color={phone.battery ? colors.muted : colors.brandPrimary} />
              <Text style={[s.tipLink, { color: phone.battery ? colors.muted : colors.brandPrimary }]}>{t(phone.battery ? "Batterie sans restriction" : "Régler la batterie")}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* tous les widgets à ajouter */}
        <Text style={s.head}>{t("Ajouter un widget")}</Text>
        <View style={{ gap: 12 }}>
          {big.map((k) => {
            const z = sizeFor(k, W - 48);
            return (
              <View key={k.name} style={[s.card, { backgroundColor: g.card }]} testID={`widget-card-${k.name}`}>
                <View style={[s.well, { backgroundColor: well }]}>{draw(k.name, z.w, z.h)}</View>
                <View style={s.info}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{t(k.label)}</Text>
                    <Text style={s.sub} numberOfLines={2}>{t(k.sub)}</Text>
                  </View>
                  <PressableScale testID={`widget-add-${k.name}`} onPress={() => add(k)} scaleTo={0.94} style={[s.add, { backgroundColor: colors.brandHalo }]}>
                    <Text style={[s.addText, { color: colors.brandPrimary }]}>{t(k.name === "QuaiCompose" ? "Créer" : "Ajouter")}</Text>
                  </PressableScale>
                </View>
              </View>
            );
          })}
        </View>
        <View style={[s.grid, { marginTop: 12 }]}>
          {small.map((k) => {
            const z = { w: half - 40, h: k.rows === 1 ? 64 : Math.min(140, half - 40) };
            return (
              <View key={k.name} style={[s.card, { backgroundColor: g.card, width: half }]} testID={`widget-card-${k.name}`}>
                <View style={[s.well, { backgroundColor: well, height: 168, paddingVertical: 0 }]}>
                  {draw(k.name, z.w, z.h)}
                  <PressableScale testID={`widget-add-${k.name}`} onPress={() => add(k)} scaleTo={0.9} style={[s.plus, { backgroundColor: colors.brandPrimary }]}>
                    <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
                  </PressableScale>
                </View>
                <View style={[s.info, { flexDirection: "column", alignItems: "flex-start", gap: 1 }]}>
                  <Text style={s.name} numberOfLines={1}>{t(k.label)}</Text>
                  <Text style={s.sub} numberOfLines={2}>{t(k.sub)}</Text>
                </View>
              </View>
            );
          })}
        </View>
        <Text style={s.foot}>{t("Les widgets suivent l’appli : vos lignes et leur ordre viennent de « Mes lieux ».")}</Text>
        <Section title="Mode tableau">
          <BoardPart />
        </Section>
        <View style={{ height: 70 }} />
      </SubPage>
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[s.toast, { backgroundColor: colors.onSurface, opacity: toastV, transform: [{ translateY: toastV.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }] }]}
          testID="widgets-toast"
        >
          <Lucide name={toast.ok ? "circle-check" : "info"} size={18} color={colors.surface} />
          <Text style={[s.toastText, { color: colors.surface }]} numberOfLines={2}>{toast.text}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

// l'exemple du widget « Composé » tant qu'aucune phrase n'a été créée
const EXAMPLE_RECIPE = {
  id: "exemple",
  text: "mon métro et la météo",
  created: 0,
  parts: [
    { kind: "transit" as const, stop: "main", station: "", line: null, hours: null, days: null, back: null, leave: false },
    { kind: "weather" as const, lat: null, lon: null, place: null, mode: "now" as const },
  ],
};

/** La vignette d'un widget posé : la pastille de sa ligne, le nombre de lignes sur fond sombre, ou un pictogramme. */
function Thumb({ line, count, icon, compose }: { line: WidgetLine | null; count: number; icon: string; compose?: boolean }) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  if (line)
    return (
      <View style={[s.thumb, { backgroundColor: scheme === "dark" ? "#2C2C2E" : "#F2F2F5" }]}>
        <View style={{ transform: [{ scale: 0.82 }] }}>
          <LineBadge line={{ id: line.code, code: line.code, color: line.color, text_color: line.text_color, mode: line.mode as any }} />
        </View>
      </View>
    );
  if (count)
    return (
      <View style={[s.thumb, { backgroundColor: scheme === "dark" ? "#000000" : "#1C1C1E", borderWidth: scheme === "dark" ? 1 : 0, borderColor: "#3A3A3C" }]}>
        <Text style={s.thumbNum}>{count}</Text>
      </View>
    );
  return (
    <View style={[s.thumb, { backgroundColor: compose ? colors.brandHalo : scheme === "dark" ? "#2C2C2E" : "#F2F2F5" }]}>
      <Lucide name={icon as any} size={17} color={compose ? colors.brandPrimary : colors.muted} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 28, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  prow: { minHeight: 56, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  plabel: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  psub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  thumb: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  thumbNum: { fontFamily: fonts.bold, fontSize: 16, color: "#FFFFFF" },
  tip: { marginTop: 22, borderRadius: 22, padding: 16, gap: 10 },
  tipText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.onSurface },
  tipStrong: { fontFamily: fonts.semibold },
  tipRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tipLink: { fontFamily: fonts.semibold, fontSize: 16 },
  card: { borderRadius: 22, padding: 8, paddingBottom: 12 },
  well: { borderRadius: 16, alignItems: "center", justifyContent: "center", paddingVertical: 18, overflow: "hidden" },
  info: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, paddingTop: 10 },
  name: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  add: { height: 34, paddingHorizontal: 14, borderRadius: 14, justifyContent: "center" },
  addText: { fontFamily: fonts.semibold, fontSize: 16 },
  plus: { position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  foot: { marginTop: 20, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  toast: { position: "absolute", left: 24, right: 24, bottom: 34, minHeight: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 12 },
  toastText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
}));
