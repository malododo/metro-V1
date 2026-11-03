// Réglages › Horloge : le cadran et ses options, avec l'aperçu en direct.
import { View } from "react-native";

import { CLOCK_STYLES, ClockOptions, DEFAULT_CLOCK_OPTIONS } from "@/src/api";
import { EinkClockScreen } from "@/src/components/EinkClock";
import { CheckRow, Group, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { MiniCanvas } from "@/src/components/ModePanels";
import { useMetro } from "@/src/useMetro";

export default function ClockSettings() {
  const m = useMetro();
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const set = (patch: Partial<ClockOptions>) => {
    const next = { ...o, ...patch };
    m.patchDevice({ clock_options: next }, { clock_options: next });
  };
  const style = m.clockStyle;

  return (
    <SubPage title="Horloge" testID="settings-clock">
      <View style={{ marginTop: 16, borderRadius: 16, overflow: "hidden" }}>
        <MiniCanvas dark={o.dark}>
          <EinkClockScreen style={style} data={m.clockInfo} options={o} />
        </MiniCanvas>
      </View>

      <Group title="Cadran">
        {CLOCK_STYLES.map((c) => (
          <CheckRow key={c.style} testID={`clock-style-${c.style}`} label={c.label} sub={c.desc} selected={c.style === style} onPress={() => m.setScreen("clock", c.style)} />
        ))}
      </Group>

      <Group title="Affichage" footer={style === "grid" ? "La grille reste seule à l’écran, pour être lisible de loin." : undefined}>
        <ToggleRow icon="moon" tint={TINT.indigo} label="Fond noir" value={o.dark} onChange={(x) => set({ dark: x })} testID="clock-opt-dark" />
        {["digital", "classic", "analog", "words"].includes(style) ? <ToggleRow label="Date" value={o.show_date} onChange={(x) => set({ show_date: x })} testID="clock-opt-date" /> : null}
        {["digital", "classic", "analog", "words"].includes(style) ? <ToggleRow label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="clock-opt-weather" /> : null}
        {style !== "grid" && style !== "alarm" ? <ToggleRow label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="clock-opt-alarm" /> : null}
        {["digital", "classic", "words"].includes(style) ? (
          <ToggleRow label="Lever et coucher du soleil" sub={m.v?.sun ? `Soleil ${m.v.sun.rise} · ${m.v.sun.set}` : undefined} value={!!o.show_sun} onChange={(x) => set({ show_sun: x })} testID="clock-opt-sun" />
        ) : null}
        {style === "calendar" ? <ToggleRow label="Phase de la lune" value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID="clock-opt-moon" /> : null}
        {["digital", "classic", "alarm"].includes(style) ? <ToggleRow label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="clock-opt-zero" /> : null}
      </Group>

      {style === "digital" || style === "alarm" ? (
        <Group title="Chiffres">
          <CheckRow label="Épais" selected={o.digits === "segments"} onPress={() => set({ digits: "segments" })} />
          <CheckRow label="Fins" selected={o.digits === "thin"} onPress={() => set({ digits: "thin" })} />
        </Group>
      ) : null}
      {style === "analog" ? (
        <>
          <Group title="Chiffres du cadran">
            <CheckRow label="Aucun" selected={o.numerals === "none"} onPress={() => set({ numerals: "none" })} />
            <CheckRow label="12, 3, 6 et 9" selected={o.numerals === "quarters"} onPress={() => set({ numerals: "quarters" })} />
            <CheckRow label="Tous" selected={o.numerals === "all"} onPress={() => set({ numerals: "all" })} />
          </Group>
          <Group title="Graduations">
            <CheckRow label="Toutes" selected={o.ticks === "all"} onPress={() => set({ ticks: "all" })} />
            <CheckRow label="Heures seulement" selected={o.ticks === "hours"} onPress={() => set({ ticks: "hours" })} />
            <CheckRow label="Aucune" selected={o.ticks === "none"} onPress={() => set({ ticks: "none" })} />
          </Group>
        </>
      ) : null}
    </SubPage>
  );
}
