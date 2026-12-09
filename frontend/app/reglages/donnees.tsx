// Réglages du téléphone › Horaires et carte (V11, maquettes des réglages) : d'où viennent les horaires, puis la carte
// préchargée pour le hors-ligne (V13 : la carte est passée dans Réglages › Hors ligne). La confidentialité est dans Aide et infos.
import { Section, SubPage } from "@/src/components/IosList";
import ServerPart from "@/src/sections/serveur";

export default function Donnees() {
  return (
    <SubPage title="Horaires" testID="settings-data">
      <Section title="">
        <ServerPart />
      </Section>
    </SubPage>
  );
}
