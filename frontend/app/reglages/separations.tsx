// Réglages de l'écran › Transport › Séparation (V11, D13, maquette « separation-v11 ») : les mêmes choix qu'avant,
// dans leur sous-page ; la page Transport n'en garde qu'une ligne « Séparation · Filets fins ». Le choix se lit tout de
// suite sur cette ligne et sur l'aperçu. (?screen=home : la séparation de Maison reste sous son aperçu.)
import { Redirect, useLocalSearchParams } from "expo-router";

import { SubPage } from "@/src/components/IosList";
import { SeparationPicker } from "@/src/components/SeparationPicker";
import { useMetro } from "@/src/useMetro";

export default function SeparationPage() {
  const { screen } = useLocalSearchParams<{ screen?: string }>();
  const m = useMetro();
  if (screen === "home") return <Redirect href={"/screen-editor?screen=home" as any} />;
  return (
    <SubPage title="Séparation" back="Transport" testID="settings-separation" lead="Les traits entre les cases de l’écran Transport.">
      <SeparationPicker testID="separations" value={m.device?.card_style ?? "discret"} onChange={(v) => m.patchDevice({ card_style: v }, { card_style: v })} />
    </SubPage>
  );
}
