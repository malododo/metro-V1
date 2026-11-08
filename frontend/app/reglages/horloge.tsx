// Réglages › Horloge : la galerie des cadrans (comme les cadrans d'une montre), leurs options en petits menus, l'aperçu en direct.
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { CLOCK_STYLES, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS } from "@/src/api";
import { EinkClockScaled } from "@/src/components/EinkClockCanvas";
import { bandText } from "@/src/components/EinkGrid";
import { AfterTransition, Group, MenuRow, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { MiniCanvas } from "@/src/components/ModePanels";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const WITH_INFO: ClockStyle[] = ["digital", "classic", "flip", "analog", "station", "words", "alarm"];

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
  const style = m.clockStyle;
  const cur = CLOCK_STYLES.find((c) => c.style === style);

  return (
    <SubPage title="Horloge" testID="settings-clock">
      <View style={{ marginTop: 16, borderRadius: 16, overflow: "hidden" }}>
        <MiniCanvas dark={o.dark} bare width={screenW - 32}>
          <EinkClockScaled width={345} height={207} style={style} data={m.clockInfo} options={o} message={bandText(m.v)} />
        </MiniCanvas>
      </View>

      <Group title="Cadran" footer={cur ? `${cur.label} : ${cur.desc}` : undefined}>
        <AfterTransition height={128}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.gallery} testID="clock-gallery">
            {CLOCK_STYLES.map((c) => {
              const on = c.style === style;
              return (
                <Pressable key={c.style} testID={`clock-style-${c.style}`} onPress={() => m.setScreen("clock", c.style)} style={s.thumbCell}>
                  <View style={[s.thumb, { borderColor: on ? colors.brandPrimary : g.page }]}>
                    <MiniCanvas dark={o.dark} bare width={127}>
                      <EinkClockScaled width={345} height={207} style={c.style} data={m.clockInfo} options={{ ...o, show_weather: false, show_sun: false }} />
                    </MiniCanvas>
                  </View>
                  <Text style={[s.thumbLabel, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]}>{c.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </AfterTransition>
      </Group>

      <Group title="Sur le cadran" footer={style === "grid" ? "La grille reste seule à l’écran, pour être lisible de loin." : undefined}>
        <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={o.dark} onChange={(x) => set({ dark: x })} testID="clock-opt-dark" />
        {WITH_INFO.includes(style) ? <ToggleRow icon="calendar" tint={TINT.red} label="Date" value={o.show_date} onChange={(x) => set({ show_date: x })} testID="clock-opt-date" /> : null}
        {["digital", "classic", "analog", "station", "words", "flip", "calendar"].includes(style) ? <ToggleRow icon="cloud-sun" tint={TINT.blue} label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="clock-opt-weather" /> : null}
        {style !== "grid" && style !== "alarm" ? <ToggleRow icon="alarm-clock" tint={TINT.orange} label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="clock-opt-alarm" /> : null}
        {["digital", "classic", "words", "flip", "analog", "station", "calendar", "alarm"].includes(style) ? (
          <ToggleRow icon="sunrise" tint={TINT.yellow} label="Lever et coucher du soleil" sub={m.v?.sun ? `Soleil ${m.v.sun.rise} · ${m.v.sun.set}` : undefined} value={!!o.show_sun} onChange={(x) => set({ show_sun: x })} testID="clock-opt-sun" />
        ) : null}
        {style === "calendar" ? <ToggleRow icon="moon-star" tint={TINT.indigo} label="Phase de la lune" value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID="clock-opt-moon" /> : null}
        {["digital", "classic", "alarm"].includes(style) ? <ToggleRow icon="hash" tint={TINT.gray} label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="clock-opt-zero" /> : null}
        {style === "digital" || style === "alarm" ? (
          <MenuRow icon="type" tint={TINT.gray}
            testID="clock-opt-digits"
            label="Chiffres"
            value={o.digits}
            options={[
              { value: "segments", label: "Épais", sub: "Segments de réveil" },
              { value: "thin", label: "Fins", sub: "Trait léger" },
            ]}
            onChange={(v) => set({ digits: v })}
          />
        ) : null}
        {style === "analog" ? (
          <MenuRow icon="clock-3" tint={TINT.gray}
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
          <MenuRow icon="ruler" tint={TINT.gray}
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
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  gallery: { paddingHorizontal: 12, paddingVertical: 14, gap: 10 },
  thumbCell: { alignItems: "center", gap: 6 },
  thumb: { width: 132, borderRadius: 12, borderWidth: 2.5, overflow: "hidden" },
  thumbLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
}));
