// Réglages de l'écran › Aspect de l'écran › Veille (V11, maquettes des réglages) : l'écran allumé, la pause (30 min à
// 8 h) et, pendant une pause, « Reprendre maintenant » avec le temps qui reste.
import { Group, MenuRow, Row, SubPage, TINT } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { useMetro } from "@/src/useMetro";

export default function ScreenSleep() {
  const m = useMetro();
  const left = m.v?.pause_minutes_left ?? null;
  return (
    <SubPage title="Veille" back="Aspect" testID="settings-screen-sleep">
      <Group>
        <SwitchRow icon="power" tint={TINT.green} label="Écran allumé" value={!!m.profile?.toggles.screen} onChange={(x) => m.setToggle("screen", x)} testID="toggle-screen" />
        {left != null ? (
          <Row testID="pause-resume" icon="play" tint={TINT.orange} label="Reprendre maintenant" value={`encore ${left} min`} onPress={() => m.pause(0)} chevron={false} />
        ) : (
          <MenuRow
            testID="pause"
            icon="pause"
            tint={TINT.orange}
            label="Pause"
            value={0}
            valueLabel="Choisir"
            options={[
              { value: 30, label: "30 minutes" },
              { value: 60, label: "1 heure" },
              { value: 180, label: "3 heures" },
              { value: 480, label: "8 heures" },
            ]}
            onChange={(min) => m.pause(min)}
          />
        )}
      </Group>
    </SubPage>
  );
}
