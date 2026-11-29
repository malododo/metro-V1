// Réglages du téléphone › Accessibilité (10.0) : le texte (gros texte dans l'appli, contraste renforcé), le mouvement
// (réduire les animations, vibrations) et le lecteur d'écran (les départs lus en phrases). Les réglages sont gardés
// sur ce téléphone (src/a11y.ts). Le gros texte SUR L'OBJET se règle dans Réglages de l'écran (un lien ici).
// En haut, un départ en exemple montre tout de suite la taille et le contraste choisis.
import { A11Y_WIRED, A11yPrefs, useA11y } from "@/src/a11y";
import { Group, SubPage, TINT } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";

function Option({ k, icon, tint, label }: { k: keyof A11yPrefs; icon: string; tint: string; label: string }) {
  const [a11y, set] = useA11y();
  return <SwitchRow testID={`a11y-${k}`} icon={icon} tint={tint} label={label} soon={!A11Y_WIRED[k]} value={a11y[k]} onChange={(v) => set({ [k]: v } as Partial<A11yPrefs>)} />;
}

export default function Accessibility() {
  // V11 (maquettes des réglages) : une page à part dans les Réglages ; cinq interrupteurs, sans exemple ni petites
  // phrases. Le gros texte de l'objet est la Taille, dans Aspect de l'écran › Texte (plus de doublon ici).
  return (
    <SubPage title="Accessibilité" back="Réglages" testID="settings-accessibility">
      <Group title="Texte">
        <Option k="bigText" icon="a-large-small" tint={TINT.blue} label="Gros texte" />
        <Option k="contrast" icon="contrast" tint={TINT.gray} label="Contraste renforcé" />
      </Group>

      <Group title="Mouvement">
        <Option k="reduceMotion" icon="move" tint={TINT.purple} label="Réduire les animations" />
        <Option k="haptics" icon="vibrate" tint={TINT.orange} label="Vibrations" />
      </Group>

      <Group title="Lecteur d’écran">
        <Option k="speak" icon="audio-lines" tint={TINT.green} label="Lire les départs en phrases" />
      </Group>
    </SubPage>
  );
}
