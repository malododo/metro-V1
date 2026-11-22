// Réglages › Horloge : les cadrans en grandes cartes qu'on fait défiler (comme les cadrans d'une montre), rangés en
// familles. La carte du milieu se met sur l'écran d'un toucher ; ses options juste dessous, l'aperçu tient compte de tout.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { CLOCK_FAMILIES, CLOCK_STYLES, ClockOptions, NOUVEAU_FACE, ClockStyle, DEFAULT_CLOCK_OPTIONS, FACE_SEP, FACE_WEIGHTS, FaceOptions, faceOptions, FaceSep, FaceWeight } from "@/src/api";
import { EinkClockScaled } from "@/src/components/EinkClockCanvas";
import { bandText } from "@/src/components/EinkGrid";
import { AfterTransition, Group, MenuRow, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { MiniCanvas } from "@/src/components/ModePanels";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { use1900 } from "@/src/secrets";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const HAS = (styles: ClockStyle[]) => (st: ClockStyle) => styles.includes(st);
const withDate = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "alarm"]);
const withWeather = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "calendar"]);
const withAlarm = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "poster", "calendar"]);
// 10.0 : réglages propres à chaque cadran (épaisseur, séparateur, date, blanc sur noir), dessinés par l'objet
const WEIGHT_LABEL: Record<FaceWeight, { label: string; sub: string }> = {
  fin: { label: "Fine", sub: "Un trait léger" },
  normal: { label: "Normale", sub: "Le dessin d’origine" },
  gras: { label: "Grasse", sub: "Lisible de loin" },
};
const SEP_OPTIONS: { value: FaceSep; label: string; sub: string }[] = [
  { value: "colon", label: "Deux points", sub: "8:05" },
  { value: "dot", label: "Un point", sub: "8·05" },
  { value: "none", label: "Aucun", sub: "8 05" },
];
const withSun = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "calendar", "alarm"]);
const withZero = HAS(["digital", "classic", "dots", "alarm"]);

export default function ClockSettings() {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const set = (patch: Partial<ClockOptions>) => {
    const next = { ...o, ...patch };
    m.patchDevice({ clock_options: next }, { clock_options: next });
  };
  // un réglage du cadran regardé seulement (les autres cadrans gardent le leur)
  const setFace = (st: ClockStyle, patch: FaceOptions) => set({ faces: { ...(o.faces ?? {}), [st]: { ...(o.faces?.[st] ?? {}), ...patch } } });
  const current = m.clockStyle;
  // 10.0 (easter egg) : « 1900 » écrit dans « Décrire » ajoute le cadran Art nouveau à la fin de la liste
  const has1900 = use1900() || current === "nouveau";
  const FACES = has1900 ? [...CLOCK_STYLES, NOUVEAU_FACE] : CLOCK_STYLES;
  const cardW = Math.round(Math.min(screenW - 72, 360));
  const GAP = 12;
  const step = cardW + GAP;
  const side = (screenW - cardW) / 2;
  const startIndex = Math.max(0, FACES.findIndex((c) => c.style === current));
  const [focus, setFocus] = useState(startIndex);
  const scroller = useRef<any>(null);
  const touched = useRef(false);
  // 7.0 : la galerie s'ouvre sur le cadran de l'écran. Elle ne s'affiche qu'après l'animation d'entrée de la page
  // (AfterTransition) : on la place donc à sa naissance (contentOffset + onLayout), et de nouveau si le cadran en
  // cours n'était pas encore connu — avant, on visait une galerie pas encore là et l'on restait sur le premier cadran.
  const place = (animated = false) => scroller.current?.scrollTo({ x: startIndex * step, animated });
  useEffect(() => {
    if (touched.current) return;
    setFocus(startIndex);
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIndex, step]);
  const goTo = (i: number) => {
    touched.current = true;
    scroller.current?.scrollTo({ x: i * step, animated: true });
    setFocus(i);
  };
  const face = FACES[focus] ?? FACES[0];
  const style = face.style;
  const fo = faceOptions(o, style);
  const onScreen = style === current && m.mode === "clock";

  return (
    <SubPage title="Horloge" testID="settings-clock" bleed lead="Le cadran de l’écran Horloge, et les réglages de chacun.">
      {/* familles : un toucher mène au premier cadran de la famille */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.families}>
        {CLOCK_FAMILIES.map((f) => {
          const on = face.family === f.key;
          return (
            <Pressable
              key={f.key}
              testID={`clock-family-${f.key}`}
              onPress={() => goTo(FACES.findIndex((c) => c.family === f.key))}
              style={[s.family, { backgroundColor: on ? colors.onSurface : g.card }]}
            >
              <Text style={[s.familyText, { color: on ? g.page : colors.onSurface }]}>{t(f.label)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <AfterTransition height={cardW * 0.6 + 70}>
        <ScrollView
          ref={scroller}
          contentOffset={{ x: startIndex * step, y: 0 }}
          onLayout={() => {
            if (!touched.current) place();
          }}
          onScrollBeginDrag={() => {
            touched.current = true;
          }}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          disableIntervalMomentum
          decelerationRate="fast"
          contentContainerStyle={{ paddingHorizontal: side, gap: GAP, paddingVertical: 6 }}
          onMomentumScrollEnd={(e: any) => {
            const i = Math.max(0, Math.min(FACES.length - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
            if (i !== focus) Haptics.selectionAsync().catch(() => undefined);
            setFocus(i);
          }}
          testID="clock-gallery"
        >
          {FACES.map((c, i) => {
            const mine = c.style === current;
            return (
              <Pressable key={c.style} testID={`clock-style-${c.style}`} onPress={() => goTo(i)} style={{ width: cardW }}>
                <View style={[s.card, i === focus && s.cardFocus, { borderColor: mine ? colors.brandPrimary : "transparent" }]}>
                  <MiniCanvas dark={faceOptions(o, c.style).dark} bare width={cardW - 6}>
                    <EinkClockScaled width={345} height={207} style={c.style} data={m.clockInfo} options={o} message={i === focus ? bandText(m.v) : null} />
                  </MiniCanvas>
                </View>
                <View style={s.cardLegend}>
                  <Text style={s.cardTitle}>{t(c.label)}</Text>
                  {c.isNew ? (
                    <View style={[s.newPill, { backgroundColor: colors.brandHalo }]}>
                      <Text style={[s.newText, { color: colors.brandPrimary }]}>{t("Nouveau")}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={s.cardDesc} numberOfLines={1}>{t(c.desc)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </AfterTransition>

      <View style={s.dots}>
        {FACES.map((c, i) => (
          <View key={c.style} style={[s.dot, { backgroundColor: i === focus ? colors.onSurface : colors.border, width: i === focus ? 16 : 6 }]} />
        ))}
      </View>

      <View style={s.actionWrap}>
        {onScreen ? (
          <View style={s.onScreen} testID="clock-on-screen">
            <Lucide name="check" size={17} color={colors.success} />
            <Text style={[s.onScreenText, { color: colors.success }]}>{t("Sur l’écran")}</Text>
          </View>
        ) : (
          <PressableScale
            testID="clock-apply"
            onPress={() => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
              m.setScreen("clock", style);
            }}
            scaleTo={0.96}
            style={[s.apply, { backgroundColor: colors.brandPrimary }]}
          >
            <Text style={[s.applyText, { color: colors.onBrandPrimary }]}>{t(style === current ? "Afficher l’horloge" : "Mettre ce cadran")}</Text>
          </PressableScale>
        )}
      </View>

      <View style={{ paddingHorizontal: 16 }}>
        {/* 10.0 : ce que ce cadran règle pour lui seul */}
        <Group title={`${t("Ce cadran")} · ${t(face.label)}`} footer={style === "grid" ? "La grille reste seule à l’écran, pour être lisible de loin : pas de message ni de bandeau." : style === "sun" ? "La courbe va du lever au coucher du soleil de votre lieu ; la nuit, la lune et l’heure du prochain lever." : "Ces réglages ne valent que pour ce cadran."}>
          {FACE_WEIGHTS[style] ? (
            <MenuRow
              icon="pen-line"
              tint={TINT.gray}
              testID="clock-face-weight"
              label="Épaisseur"
              value={fo.weight}
              options={FACE_WEIGHTS[style]!.map((w) => ({ value: w, ...WEIGHT_LABEL[w] }))}
              onChange={(v) => setFace(style, { weight: v })}
            />
          ) : null}
          {FACE_SEP.includes(style) ? (
            <MenuRow icon="ellipsis-vertical" tint={TINT.gray} testID="clock-face-sep" label="Séparateur" value={fo.sep} options={SEP_OPTIONS} onChange={(v) => setFace(style, { sep: v })} />
          ) : null}
          {withDate(style) ? <ToggleRow icon="calendar" tint={TINT.red} label="Date" value={fo.show_date} onChange={(x) => setFace(style, { show_date: x })} testID="clock-opt-date" /> : null}
          <ToggleRow icon="moon" tint={TINT.indigo} label="Blanc sur noir" value={fo.dark} onChange={(x) => setFace(style, { dark: x })} testID="clock-opt-dark" />
          {style === "calendar" ? <ToggleRow icon="moon-star" tint={TINT.indigo} label="Phase de la lune" value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID="clock-opt-moon" /> : null}
          {style === "analog" ? (
            <MenuRow
              icon="clock-3"
              tint={TINT.gray}
              testID="clock-opt-numerals"
              label="Chiffres du cadran"
              value={o.numerals}
              options={[
                { value: "none", label: "Aucun" },
                { value: "quarters", label: "12, 3, 6 et 9" },
                { value: "all", label: "Tous" },
              ]}
              onChange={(v) => set({ numerals: v })}
            />
          ) : null}
          {style === "analog" ? (
            <MenuRow
              icon="ruler"
              tint={TINT.gray}
              testID="clock-opt-ticks"
              label="Graduations"
              value={o.ticks}
              options={[
                { value: "all", label: "Toutes" },
                { value: "hours", label: "Heures seulement" },
                { value: "none", label: "Aucune" },
              ]}
              onChange={(v) => set({ ticks: v })}
            />
          ) : null}
        </Group>
        {withWeather(style) || withAlarm(style) || withSun(style) || withZero(style) ? (
          <Group title="Tous les cadrans" footer="Ces réglages valent pour tous les cadrans qui les montrent.">
            {withWeather(style) ? <ToggleRow icon="cloud-sun" tint={TINT.blue} label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="clock-opt-weather" /> : null}
            {withAlarm(style) ? <ToggleRow icon="alarm-clock" tint={TINT.red} label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="clock-opt-alarm" /> : null}
            {withSun(style) ? (
              <ToggleRow icon="sunrise" tint={TINT.yellow} label="Lever et coucher du soleil" sub={m.v?.sun ? `Soleil ${m.v.sun.rise} · ${m.v.sun.set}` : undefined} value={!!o.show_sun} onChange={(x) => set({ show_sun: x })} testID="clock-opt-sun" />
            ) : null}
            {withZero(style) ? <ToggleRow icon="hash" tint={TINT.gray} label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="clock-opt-zero" /> : null}
          </Group>
        ) : null}
      </View>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  families: { paddingHorizontal: 16, gap: 8, paddingTop: 14, paddingBottom: 10 },
  family: { height: 34, paddingHorizontal: 16, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  familyText: { fontFamily: fonts.semibold, fontSize: 14 },
  card: { borderRadius: 18, borderWidth: 3, overflow: "hidden", opacity: 0.55 },
  cardFocus: { opacity: 1 },
  cardLegend: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, textAlign: "center" },
  cardDesc: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted, textAlign: "center", marginTop: 2 },
  newPill: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: "center" },
  newText: { fontFamily: fonts.semibold, fontSize: 11.5 },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 5, marginTop: 12 },
  dot: { height: 6, borderRadius: 3 },
  actionWrap: { alignItems: "center", marginTop: 16, marginBottom: 4, minHeight: 48 },
  apply: { height: 48, paddingHorizontal: 28, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  applyText: { fontFamily: fonts.semibold, fontSize: 16.5 },
  onScreen: { flexDirection: "row", alignItems: "center", gap: 6, height: 48 },
  onScreenText: { fontFamily: fonts.semibold, fontSize: 16 },
}));
