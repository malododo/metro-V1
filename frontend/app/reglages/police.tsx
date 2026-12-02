// Réglages de l'écran › Aspect de l'écran › Texte (V11, maquettes des réglages) : l'aperçu, les neuf polices, la taille
// et les chiffres plus gras. (Autrefois /reglages/police menait à la page Aspect, où tout était réuni.)
import { FontPicker } from "@/src/components/FontPicker";
import { SubPage } from "@/src/components/IosList";
import { LitPreview, useLit } from "@/src/components/LitPreview";

export default function ScreenText() {
  const { lit, light } = useLit();
  return (
    <SubPage title="Texte" back="Aspect" testID="settings-screen-text">
      {/* V12.1 (point 5) : ce que change la police, la taille ou les chiffres gras s'allume en orange sur l'aperçu */}
      <LitPreview lit={lit} />
      <FontPicker onLight={light} />
    </SubPage>
  );
}
