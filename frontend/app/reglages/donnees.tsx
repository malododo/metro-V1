// Réglages du téléphone › Données et carte (V10, version B) : d'où viennent les horaires, la carte préchargée pour le
// hors-ligne, et ce qui passe par le serveur. Autrefois trois pages : Horaires, Carte, Confidentialité.
import { Section, SubPage } from "@/src/components/IosList";
import ServerPart from "@/src/sections/serveur";
import MapPart from "@/src/sections/carte";
import PrivacyPart from "@/src/sections/confidentialite";

export default function Donnees() {
  return (
    <SubPage title="Données et carte" testID="settings-data">
      <Section title="Horaires">
        <ServerPart />
      </Section>
      <Section title="Carte hors ligne">
        <MapPart />
      </Section>
      <Section title="Confidentialité">
        <PrivacyPart />
      </Section>
    </SubPage>
  );
}
