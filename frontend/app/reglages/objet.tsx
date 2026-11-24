// Réglages › L'objet (V10) : le boîtier — son état, son Wi‑Fi et ses mises à jour, sa batterie, son code PIN.
// Autrefois trois pages (Wi‑Fi et mise à jour, Batterie, Code PIN) ; /reglages/batterie et /code mènent ici.
import { Section, SubPage } from "@/src/components/IosList";
import BatteryPart from "@/src/sections/batterie";
import PinPart from "@/src/sections/code";
import DevicePart from "@/src/sections/objet";

export default function Device() {
  return (
    <SubPage title="L’objet" testID="settings-device-page" lead="L’état du boîtier, sa batterie et qui peut le régler.">
      <Section title="">
        <DevicePart />
      </Section>
      <Section title="Batterie">
        <BatteryPart />
      </Section>
      <Section title="Code PIN">
        <PinPart />
      </Section>
    </SubPage>
  );
}
