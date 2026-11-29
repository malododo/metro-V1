// Réglages du téléphone › Horaires et carte (V11, maquettes des réglages) : d'où viennent les horaires, puis la carte
// préchargée pour le hors-ligne. La confidentialité est dans Aide et infos.
import { Section, SubPage } from "@/src/components/IosList";
import ServerPart from "@/src/sections/serveur";
import MapPart from "@/src/sections/carte";

export default function Donnees() {
  return (
    <SubPage title="Horaires et carte" testID="settings-data">
      <Section title="">
        <ServerPart />
      </Section>
      <Section title="">
        <MapPart />
      </Section>
    </SubPage>
  );
}
