// Réglages › Veille : écran allumé ou non, pause rapide, heures calmes et horloge de nuit.
import { useState } from "react";

import { CheckRow, Group, Row, SubPage, ToggleRow } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { useMetro } from "@/src/useMetro";

export default function SleepSettings() {
  const m = useMetro();
  const [open, setOpen] = useState(false);
  const p = m.profile;
  const left = m.v?.pause_minutes_left ?? null;
  return (
    <SubPage title="Veille" testID="settings-sleep">
      <Group>
        <ToggleRow label="Écran allumé" value={!!p?.toggles.screen} onChange={(x) => m.setToggle("screen", x)} testID="toggle-screen" />
      </Group>

      <Group title="Pause" footer="L’écran se met en veille puis reprend tout seul. Le réveil reste actif.">
        {left != null ? (
          <Row testID="pause-resume" label="Reprendre maintenant" sub={`En pause encore ${left} min`} onPress={() => m.pause(0)} chevron={false} />
        ) : (
          [30, 60, 180].map((min) => (
            <CheckRow key={min} testID={`pause-${min}`} label={min < 60 ? `${min} minutes` : `${min / 60} heure${min > 60 ? "s" : ""}`} selected={false} onPress={() => m.pause(min)} />
          ))
        )}
      </Group>

      <Group title="La nuit">
        <Row testID="quiet-hours-row" label="Heures calmes" value={`${p?.quiet_start ?? "00:00"} – ${p?.quiet_end ?? "06:00"}`} onPress={() => setOpen(true)} />
        <ToggleRow
          label="Horloge la nuit"
          sub="L’heure et la météo de demain pendant les heures calmes"
          value={p?.night_mode ?? true}
          onChange={(x) => m.patchProfile({ night_mode: x })}
          testID="toggle-night-mode"
        />
      </Group>

      <QuietHoursSheet
        visible={open}
        start={p?.quiet_start ?? "00:00"}
        end={p?.quiet_end ?? "06:00"}
        onClose={() => setOpen(false)}
        onSave={(a, b) => {
          setOpen(false);
          m.patchProfile({ quiet_start: a, quiet_end: b });
        }}
      />
    </SubPage>
  );
}
