// Réglages › Veille : écran allumé ou non, pause rapide, absence (voyage), heures calmes et horloge de nuit.
import { useState } from "react";
import { View } from "react-native";

import { CheckRow, Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { useMetro } from "@/src/useMetro";

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const longDate = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00`);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export default function SleepSettings() {
  const m = useMetro();
  const [open, setOpen] = useState(false);
  const [trip, setTrip] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const p = m.profile;
  const left = m.v?.pause_minutes_left ?? null;
  const awayUntil = m.device?.away_until ?? null;
  const away = !!awayUntil && new Date(`${awayUntil}T06:00:00`).getTime() > Date.now();
  const tomorrow = new Date(Date.now() + 86400000);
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

      <Group
        title="Absence"
        footer={away ? "L’écran affiche « Bon voyage » et la date du retour. Il se rallume tout seul ce matin-là." : "Pendant un voyage, l’écran s’éteint et affiche la date de votre retour. Il se rallume seul ce matin-là."}
      >
        {away ? (
          <>
            <Row testID="away-active" icon="plane" tint={TINT.teal} label="En voyage" sub={`De retour le ${longDate(awayUntil!)}`} onPress={() => { setBack(awayUntil); setTrip(true); }} />
            <Row testID="away-end" label="Je suis rentré" chevron={false} onPress={() => m.patchDevice({ away_until: null }, { away_until: "" })} />
          </>
        ) : (
          <Row testID="away-start" icon="plane" tint={TINT.teal} label="Je pars en voyage" onPress={() => { setBack(null); setTrip(true); }} />
        )}
        <ToggleRow label="Garder les réveils" sub="Sinon, ils se taisent pendant l’absence" value={!!m.device?.away_alarms} onChange={(x) => m.patchDevice({ away_alarms: x }, { away_alarms: x })} testID="away-alarms" />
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

      <Sheet visible={trip} title="Retour le…" onClose={() => setTrip(false)} testID="away-sheet">
        <View style={{ gap: 16 }}>
          <MonthGrid value={back} onChange={setBack} min={tomorrow} testID="away-date" />
          <PrimaryButton
            testID="away-save"
            label={back ? `Jusqu’au ${longDate(back)}` : "Choisissez le jour du retour"}
            disabled={!back}
            onPress={() => {
              if (!back) return;
              m.patchDevice({ away_until: back }, { away_until: back });
              setTrip(false);
            }}
          />
        </View>
      </Sheet>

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
