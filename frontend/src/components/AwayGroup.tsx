// L'absence (voyage) : en bas de Mes lieux depuis la V10 (point 11 ; avant, dans « Veille et nuit »). Pendant un
// voyage, l'écran s'éteint et affiche la date du retour ; il se rallume seul ce matin-là. Les réveils se taisent, sauf
// si on les garde.
import { useState } from "react";
import { View } from "react-native";

import { Group, Row, TINT } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { tomorrow as nextDay } from "@/src/dates";
import { useMetro } from "@/src/useMetro";

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const longDate = (ymd: string) => {
  const d = new Date(`${ymd}T12:00:00`);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export function AwayGroup() {
  const m = useMetro();
  const d = m.device;
  const [trip, setTrip] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const awayUntil = d?.away_until ?? null;
  const away = !!awayUntil && new Date(`${awayUntil}T06:00:00`).getTime() > Date.now();
  return (
    <>
      <Group
        title="Absence"
        footer={away ? "L’écran affiche « Bon voyage » et la date du retour. Il se rallume tout seul ce matin-là." : "Pendant un voyage, l’écran s’éteint et affiche la date de votre retour. Il se rallume seul ce matin-là."}
        testID="away-group"
      >
        {away ? (
          <>
            <Row testID="away-active" icon="plane" tint={TINT.teal} label="En voyage" sub={`De retour le ${longDate(awayUntil!)}`} onPress={() => { setBack(awayUntil); setTrip(true); }} />
            <Row icon="house" tint={TINT.green} testID="away-end" label="Je suis rentré" chevron={false} onPress={() => m.patchDevice({ away_until: null }, { away_until: "" })} />
          </>
        ) : (
          <Row testID="away-start" icon="plane" tint={TINT.teal} label="Je pars en voyage" onPress={() => { setBack(null); setTrip(true); }} />
        )}
        <SwitchRow icon="alarm-clock" tint={TINT.red} label="Garder les réveils" sub="Sinon, ils se taisent pendant l’absence" value={!!d?.away_alarms} onChange={(x) => m.patchDevice({ away_alarms: x }, { away_alarms: x })} testID="away-alarms" />
      </Group>
      <Sheet visible={trip} title="Retour le…" onClose={() => setTrip(false)} testID="away-sheet">
        <View style={{ gap: 16 }}>
          <MonthGrid value={back} onChange={setBack} min={nextDay()} testID="away-date" />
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
    </>
  );
}
