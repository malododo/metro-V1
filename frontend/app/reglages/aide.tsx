// Réglages du téléphone › Aide (10.0) : « Signaler un souci » (la feuille commune src/components/ReportSheet.tsx, avec
// le journal de l'appli et le diagnostic du réveil cochés), puis appeler ou écrire à l'équipe. Ouverte avec ?report=1
// (la recherche des réglages, « Signaler un souci »), la feuille s'ouvre tout de suite.
import Constants from "expo-constants";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";

import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { ReportSheet, SUPPORT_MAIL, SUPPORT_PHONE } from "@/src/components/ReportSheet";
import { useLang } from "@/src/i18n";

export default function Help() {
  useLang();
  const params = useLocalSearchParams<{ report?: string }>();
  const [report, setReport] = useState(params?.report === "1");
  const version = Constants.expoConfig?.version ?? "";
  const mail = () => Linking.openURL(`mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(`Quai d’heure ${version}`)}`).catch(() => undefined);

  return (
    <SubPage title="Aide" testID="settings-help" lead="Une question, un souci ? Écrivez-nous ou signalez-le d’ici.">
      <Group footer="Le message part avec le journal de l’appli et le diagnostic du réveil, si vous le voulez. Vous voyez tout avant l’envoi.">
        <Row testID="help-report" icon="message-square-warning" tint={TINT.orange} label="Signaler un souci" sub="Un bug, un réveil manqué, un écran qui ne suit pas" onPress={() => setReport(true)} />
      </Group>

      <Group title="Nous joindre" footer="Une question, une idée ? Écrivez-nous ou appelez-nous.">
        <Row testID="help-call" icon="phone" tint={TINT.green} label="Appeler" value="06 34 08 16 84" onPress={() => Linking.openURL(`tel:${SUPPORT_PHONE}`).catch(() => undefined)} />
        <Row testID="help-mail" icon="mail" tint={TINT.blue} label="Écrire un e-mail" onPress={mail} />
      </Group>

      <ReportSheet visible={report} onClose={() => setReport(false)} from="Aide" journal diagnostic />
    </SubPage>
  );
}
