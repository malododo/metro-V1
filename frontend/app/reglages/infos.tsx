// Réglages du téléphone › Aide et infos : la mise à jour de l'appli, l'aide, la confidentialité (V11) et À propos (qui
// garde la version, le temps réel et la couverture).
import Constants from "expo-constants";
import { useRouter } from "expo-router";

import { useAppUpdate } from "@/src/appUpdates";
import { restartTour } from "@/src/components/HomeTour";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { resetTips } from "@/src/components/Tip";

export default function Infos() {
  const router = useRouter();
  const up = useAppUpdate();
  const waiting = up.state === "available" || up.state === "ready";
  const version = Constants.expoConfig?.version ?? "";
  return (
    <SubPage title="Aide et infos" testID="settings-infos">
      {/* V11 (maquettes des réglages) : trois blocs, sans en-tête ni petite phrase ; la confidentialité est ici */}
      <Group>
        <Row testID="row-app-update" icon="download" tint={TINT.gray} label="Mise à jour de l’appli" badge={waiting ? 1 : undefined} onPress={() => router.push("/reglages/mise-a-jour")} />
      </Group>
      <Group>
        <Row testID="row-help" icon="life-buoy" tint={TINT.green} label="Aide" onPress={() => router.push("/reglages/aide")} />
        <Row testID="row-report" icon="message-square-warning" tint={TINT.orange} label="Signaler un souci" onPress={() => router.push("/reglages/aide?report=1" as any)} />
        <Row testID="row-tutorial" icon="graduation-cap" tint={TINT.green} label="Revoir la présentation" onPress={() => resetTips().then(restartTour).then(() => router.dismissTo("/dashboard"))} />
      </Group>
      <Group>
        <Row testID="row-privacy" icon="shield" tint={TINT.blue} label="Confidentialité" onPress={() => router.push("/reglages/confidentialite")} />
        <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={version} onPress={() => router.push("/reglages/apropos")} />
      </Group>
    </SubPage>
  );
}
