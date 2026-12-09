// V11 (maquettes des réglages) : l'aperçu de l'objet en haut d'Aspect de l'écran et de ses sous-pages (Texte, Nuit)
import { View } from "react-native";

import { AfterTransition } from "@/src/components/IosList";
import { EinkPreview } from "@/src/components/EinkPreview";
import { EmptyScreen } from "@/src/components/LitPreview";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { useMetro } from "@/src/useMetro";

export function ScreenLookPreview({ testID = "preview-frame" }: { testID?: string }) {
  const m = useMetro();
  return (
    <View style={{ marginTop: 16, paddingBottom: 6 }}>
      <WalnutFrame testID={testID}>
        <AfterTransition height={0} placeholder={<EmptyScreen />}>
          <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </WalnutFrame>
    </View>
  );
}
