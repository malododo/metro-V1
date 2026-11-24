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
import { Group, MenuRow, Row, Section, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import BoardPart from "@/src/sections/tableau";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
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
// V10.5 (version B) : rangés selon ce qu'on veut savoir
const GROUPS: { title: string; names: string[] }[] = [
  { title: "Pour partir à l’heure", names: ["QuaiDheure", "QuaiDepart", "QuaiPartir", "expo.modules.appicon.CountdownWidget"] },
  { title: "Pour ma journée", names: ["QuaiJournee", "QuaiLignes", "QuaiTrafic", "QuaiReveil"] },
];
// guillemets et deux-points de la langue de l'appli (« … » : en français, “…”: en anglais, 「…」 en japonais…)
const quote = (x: string) => (getLang() === "fr" ? `«\u00a0${x}\u00a0»` : getLang() === "ja" ? `「${x}」` : `“${x}”`);
const colon = () => (getLang() === "fr" ? " : " : getLang() === "ja" || getLang() === "zh" ? "：" : ": ");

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
  const [openKind, setOpenKind] = useState<string | null>(null); // l'aperçu montré en grand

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

  const isPlaced = (name: string) => Array.isArray(placed) && placed.some((p) => p.name === name);
  const waiting = store.list.filter((r) => !Object.values(store.byWidget).includes(r.id));

  const half = (W - 12) / 2;
  const sizeFor = (k: Kind, avail: number) => {
    const z = widgetSize(avail, k.cols, k.rows);
    return { w: z.w, h: k.rows === 3 ? Math.round(z.w * 0.8) : z.h };
  };

  return (
    <View style={{ flex: 1 }}>
      <SubPage title="Widgets et tableau" back="Réglages" testID="widgets-page" lead="OptiGo sur l’écran d’accueil du téléphone, sans ouvrir l’appli.">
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

        {/* V10.5 (version B) : les widgets rangés selon ce qu'on veut savoir ; un aperçu, « Ajouter » ou « Posé ✓ » ;
            un toucher sur la ligne montre l'aperçu en grand */}
        {GROUPS.map((gr) => (
          <View key={gr.title}>
            <Text style={s.head}>{t(gr.title)}</Text>
            <View style={[s.card, { backgroundColor: g.card }]}>
              {gr.names.map((name, i) => {
                const k = kindOf(name)!;
                const z = sizeFor(k, k.cols === 4 ? W - 32 : half - 24);
                const scale = Math.min(92 / z.w, 64 / z.h);
                const on = isPlaced(name);
                const open = openKind === name;
                return (
                  <View key={name} testID={`widget-card-${name}`} style={i ? s.sepTop : undefined}>
                    <Pressable onPress={() => setOpenKind(open ? null : name)} style={({ pressed }) => [s.wrow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
                      <View style={[s.thumbBox, { backgroundColor: well }]}>
                        <View style={{ position: "absolute", left: (92 - z.w) / 2, top: (64 - z.h) / 2, width: z.w, height: z.h, transform: [{ scale }] }}>{draw(name, z.w, z.h)}</View>
                      </View>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={s.name} numberOfLines={1}>{t(k.label)}</Text>
                        <Text style={s.sub} numberOfLines={1}>{t(k.cols === 4 ? (k.rows >= 3 ? "Grand" : k.rows === 1 ? "Large" : "Moyen") : k.rows === 1 ? "Petit, en largeur" : "Petit")}</Text>
                      </View>
                      {on ? (
                        <Text style={[s.posed, { color: colors.success }]}>{t("Posé ✓")}</Text>
                      ) : (
                        <PressableScale testID={`widget-add-${name}`} onPress={() => add(k)} scaleTo={0.94} style={[s.add, { backgroundColor: colors.brandHalo }]}>
                          <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter")}</Text>
                        </PressableScale>
                      )}
                    </Pressable>
                    {open ? (
                      <View style={[s.well, { backgroundColor: well, marginHorizontal: 12, marginBottom: 12, borderRadius: 16 }]} testID={`widget-big-${name}`}>
                        {draw(name, z.w, z.h)}
                        <Text style={[s.sub, { marginTop: 10, textAlign: "center", paddingHorizontal: 12 }]}>{t(k.sub)}</Text>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ))}

        <Text style={s.head}>{t("À ma façon")}</Text>
        <Group>
          <Row testID="widgets-creer" icon="sparkles" tint={TINT.indigo} label="Créer un widget avec vos mots" value={isPlaced("QuaiCompose") ? t("Posé ✓") : undefined} onPress={() => router.push("/widget-creer")} />
        </Group>

        {/* pour tous les widgets */}
        <Group title="Tous les widgets" testID="widgets-communs">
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
  wrow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 14, paddingVertical: 10 },
  thumbBox: { width: 92, height: 64, borderRadius: 14, overflow: "hidden" },
  sepTop: { borderTopWidth: 0.5, borderTopColor: c.border },
  posed: { fontFamily: fonts.semibold, fontSize: 14 },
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
