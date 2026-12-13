// Réglages › Horloge › « Réglages de la famille » (V14, point 3, maquette « Famille Chiffres » validée le 13/12) :
// l'aperçu en haut (les cadrans de la famille, on glisse de l'un à l'autre), puis ce qui marche sur tous ses cadrans :
// L'heure (zéro devant l'heure), Sur l'écran (date, météo, prochain réveil, soleil, lune), Couleurs.
// La date et les couleurs s'appliquent à tous les cadrans de la famille ; la météo, le réveil, le soleil et le zéro
// valaient déjà pour tous les cadrans qui les montrent (ce sont les réglages de l'objet, inchangés).
import { pagerDecel } from "@/src/motion";
import { useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { CLOCK_FAMILIES, clockFace, ClockFamily, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, FaceOptions, faceOptions, mineOrDefault } from "@/src/api";
import { FaceThumb } from "@/src/components/ClockFaces";
import { Group, MenuRow, SubPage, ToggleRow } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { familyStyles, SET_TINT, withAlarm, withDate, withSun, withWeather, withZero } from "@/src/clockSettings";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

export default function FamilySettings() {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const params = useLocalSearchParams<{ family?: string; style?: string }>();
  const fam = (CLOCK_FAMILIES.some((f) => f.key === params.family) ? params.family : clockFace(m.clockStyle).family) as ClockFamily;
  const label = CLOCK_FAMILIES.find((f) => f.key === fam)?.label ?? "";
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const set = (patch: Partial<ClockOptions>) => {
    const next = { ...o, ...patch };
    m.patchDevice({ clock_options: next }, { clock_options: next });
  };
  // les cadrans de la famille : les miens d'abord (dans l'ordre de Mes cadrans), puis les autres
  const mine = mineOrDefault(o.mine, m.clockStyle);
  const all = familyStyles(fam);
  const styles: ClockStyle[] = [...mine.filter((x) => all.includes(x)), ...all.filter((x) => !mine.includes(x))];
  const start = Math.max(0, styles.indexOf(params.style as ClockStyle));
  const [at, setAt] = useState(start);
  const w = Math.round(Math.min(screenW - 72, 360));
  const GAP = 12;
  const step = w + GAP;
  const side = (screenW - w) / 2;
  // un réglage de cadran posé sur tous les cadrans de la famille
  const setAll = (patch: FaceOptions, only: (st: ClockStyle) => boolean = () => true) => {
    const faces = { ...(o.faces ?? {}) };
    for (const st of all) if (only(st)) faces[st] = { ...(faces[st] ?? {}), ...patch };
    set({ faces });
  };
  const ref = styles[at] ?? styles[0];
  const dateStyles = all.filter(withDate);
  const dateOn = dateStyles.length ? faceOptions(o, dateStyles.includes(ref) ? ref : dateStyles[0]).show_date : false;
  const dark = faceOptions(o, ref).dark;
  const has = (f: (st: ClockStyle) => boolean) => all.some(f);
  const globals = has(withWeather) || has(withAlarm) || has(withSun);

  return (
    <SubPage title={`${t("Famille")} ${t(label)}`} back="Horloge" testID="settings-family" bleed>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        disableIntervalMomentum
        decelerationRate={pagerDecel()}
        contentOffset={{ x: start * step, y: 0 }}
        contentContainerStyle={{ paddingHorizontal: side, gap: GAP, paddingTop: 12, paddingBottom: 12 }}
        scrollEventThrottle={32}
        onScroll={(e: any) => {
          const i = Math.max(0, Math.min(styles.length - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
          if (i !== at) (haptic("select"), setAt(i));
        }}
        testID="family-preview"
      >
        {styles.map((st) => (
          <View key={st} style={{ width: w }}>
            <FaceThumb style={st} width={w} />
          </View>
        ))}
      </ScrollView>
      <Text style={s.name}>{t(clockFace(ref).label)}</Text>
      <View style={s.dots}>
        {styles.map((st, i) => (
          <View key={st} style={[s.dot, { backgroundColor: i === at ? colors.onSurface : colors.muted, opacity: i === at ? 1 : 0.35 }]} />
        ))}
      </View>

      <View style={{ paddingHorizontal: 16, marginTop: 8 }}>
        {has(withZero) ? (
          <Group title="L’heure">
            <ToggleRow icon="hash" tint={SET_TINT.zero} label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="family-zero" />
          </Group>
        ) : null}
        {dateStyles.length || globals ? (
          <Group title="Sur l’écran" footer={globals ? "La météo, le réveil et le soleil valent pour tous tes cadrans qui les montrent." : undefined}>
            {dateStyles.length ? <ToggleRow icon="calendar" tint={SET_TINT.date} label="Date" value={dateOn} onChange={(x) => setAll({ show_date: x }, withDate)} testID="family-date" /> : null}
            {has(withWeather) ? <ToggleRow icon="cloud" tint={SET_TINT.weather} label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="family-weather" /> : null}
            {has(withAlarm) ? <ToggleRow icon="alarm-clock" tint={SET_TINT.alarm} label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="family-alarm" /> : null}
            {has(withSun) ? <ToggleRow icon="sunrise" tint={SET_TINT.sun} label="Lever et coucher du soleil" sub={m.v?.sun ? `Soleil ${m.v.sun.rise} · ${m.v.sun.set}` : undefined} value={!!o.show_sun} onChange={(x) => set({ show_sun: x })} testID="family-sun" /> : null}
          </Group>
        ) : null}
        <Group title="Couleurs">
          <MenuRow
            icon="contrast"
            tint={SET_TINT.colors}
            testID="family-colors"
            label="Couleurs"
            value={dark ? "dark" : "light"}
            options={[
              { value: "light", label: "Noir sur blanc" },
              { value: "dark", label: "Blanc sur noir" },
            ]}
            onChange={(v) => setAll({ dark: v === "dark" })}
          />
        </Group>
      </View>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  name: { fontFamily: fonts.bold, fontSize: 18, color: c.onSurface, textAlign: "center", marginTop: 2 },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 7, marginTop: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
}));
