// Réglages › Réveils et son (V10) : les réveils, puis les sons de l'objet (sonnerie, volume, clic, carillon).
// Autrefois deux pages ; /reglages/son mène ici.
import { Section, SubPage } from "@/src/components/IosList";
import AlarmsPart from "@/src/sections/reveils";
import SoundPart from "@/src/sections/son";

export default function AlarmsAndSound() {
  return (
    <SubPage title="Réveils et son" testID="settings-alarms-sound" lead="L’objet sonne même sans Wi‑Fi : tout est gardé dedans.">
      <Section title="Réveils">
        <AlarmsPart />
      </Section>
      <Section title="Son">
        <SoundPart />
      </Section>
    </SubPage>
  );
}
