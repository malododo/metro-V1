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
import { familyStyles, SET_TINT, withAlarm, withDate, withMetro, withWeather } from "@/src/clockSettings";

const LANGS = [
  { value: "fr" as const, label: "Français" },
  { value: "en" as const, label: "English" },
];
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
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
  const dateLong = dateStyles.length ? faceOptions(o, dateStyles.includes(ref) ? ref : dateStyles[0]).date_long : true;
  const has = (f: (st: ClockStyle) => boolean) => all.some(f);
  const stationName: string = (m.profile as any)?.station?.name ?? "";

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

      {/* V14 (maquettes des familles, 13/12) : les groupes de chaque famille — Les mots (Langue) pour Mots, La journée
          (Langue des jours, Températures) pour Journée, L'heure (zéro devant l'heure) pour Chiffres ; puis Sur l'écran
          (date aucune / courte / longue, météo, prochain réveil, prochain métro) et Couleurs */}
      <View style={{ paddingHorizontal: 16, marginTop: 8 }}>
        {fam === "words" ? (
          <Group title="Les mots">
            <MenuRow icon="languages" tint={SET_TINT.lang} testID="family-words-lang" label="Langue" value={o.words_lang ?? "fr"} options={LANGS} onChange={(v) => set({ words_lang: v })} />
          </Group>
        ) : null}
        {fam === "info" ? (
          <Group title="La journée">
            <MenuRow icon="languages" tint={SET_TINT.lang} testID="family-days-lang" label="Langue des jours" value={o.days_lang ?? "fr"} options={LANGS} onChange={(v) => set({ days_lang: v })} />
            <MenuRow icon="thermometer" tint={SET_TINT.temp} testID="family-temp" label="Températures" value={o.temp_unit ?? "c"} options={[{ value: "c", label: "°C" }, { value: "f", label: "°F" }]} onChange={(v) => set({ temp_unit: v })} />
          </Group>
        ) : null}
        {fam === "1900" ? (
          // V14 (maquette « famille 1900 ») : les textes sous l'heure — ta station, la date, le message du téléphone
          <Group title="Les textes">
            <MenuRow
              icon="map-pin"
              tint={SET_TINT.station}
              testID="family-station"
              label="Ta station"
              value={o.station_1900 ? "on" : "off"}
              options={[
                { value: "off", label: "Aucune" },
                { value: "on", label: stationName || "Ta station" },
              ]}
              onChange={(v) => set({ station_1900: v === "on" })}
            />
            <MenuRow
              icon="calendar"
              tint={SET_TINT.date}
              testID="family-date"
              label="Date"
              value={!dateOn ? "none" : dateLong ? "long" : "short"}
              options={[
                { value: "none", label: "Aucune" },
                { value: "short", label: "Courte", detail: "mer. 9 déc." },
                { value: "long", label: "Longue", detail: "mercredi 9 déc." },
              ]}
              onChange={(v) => setAll(v === "none" ? { show_date: false } : { show_date: true, date_long: v === "long" }, withDate)}
            />
            <ToggleRow icon="message-square" tint={SET_TINT.message} label="Message du téléphone" value={o.msg_1900 !== false} onChange={(x) => set({ msg_1900: x })} testID="family-message" />
          </Group>
        ) : null}
        {fam === "digits" ? (
          <Group title="L’heure">
            <ToggleRow icon="hash" tint={SET_TINT.zero} label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="family-zero" />
          </Group>
        ) : null}
        <Group title="Sur l’écran" footer="La météo, le réveil et le prochain métro valent pour tous tes cadrans qui les montrent.">
          {dateStyles.length && fam !== "info" && fam !== "1900" ? (
            <MenuRow
              icon="calendar"
              tint={SET_TINT.date}
              testID="family-date"
              label="Date"
              value={!dateOn ? "none" : dateLong ? "long" : "short"}
              options={[
                { value: "none", label: "Aucune" },
                { value: "short", label: "Courte", detail: "mer. 9 déc." },
                { value: "long", label: "Longue", detail: "mercredi 9 déc." },
              ]}
              onChange={(v) => setAll(v === "none" ? { show_date: false } : { show_date: true, date_long: v === "long" }, withDate)}
            />
          ) : null}
          {has(withWeather) && fam !== "info" && fam !== "1900" ? <ToggleRow icon="cloud" tint={SET_TINT.weather} label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="family-weather" /> : null}
          {has(withAlarm) && fam !== "words" && fam !== "1900" ? <ToggleRow icon="alarm-clock" tint={SET_TINT.alarm} label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="family-alarm" /> : null}
          {/* (1900 : le prochain métro s'écrit sur la ligne de la date, sous l'heure) */}
          {has(withMetro) || fam === "1900" ? <ToggleRow icon="train-front" tint={SET_TINT.metro} label="Prochain métro" value={!!o.show_metro} onChange={(x) => set({ show_metro: x })} testID="family-metro" /> : null}
        </Group>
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
  name: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface, textAlign: "center", marginTop: 2 },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 7, marginTop: 10 },
  dot: { width: 7, height: 7, borderRadius: radii.round },
}));
