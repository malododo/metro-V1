// Réglages de l'écran › Aspect de l'écran › Texte (V11, maquettes des réglages) : l'aperçu, les neuf polices, la taille
// et les chiffres plus gras. (Autrefois /reglages/police menait à la page Aspect, où tout était réuni.)
import { FontPicker } from "@/src/components/FontPicker";
import { SubPage } from "@/src/components/IosList";
import { ScreenLookPreview } from "@/src/components/ScreenLookPreview";

export default function ScreenText() {
  return (
    <SubPage title="Texte" back="Aspect" testID="settings-screen-text">
      <ScreenLookPreview />
      <FontPicker />
    </SubPage>
  );
}
