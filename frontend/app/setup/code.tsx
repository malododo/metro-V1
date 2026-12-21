// Mise en route, dernière étape (V14, choix 1A du 21/12) : l'écran proposé avec un code PIN dès le départ. Sans code, qui
// connaît le code d'appairage de l'écran peut lire ses infos, dont l'adresse de la maison. Facultatif : « Plus tard » mène à
// l'accueil, et le code se choisit ensuite dans L'objet › Code PIN.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions } from "react-native";

import { PinPad } from "@/src/components/PinPad";
import { Text } from "@/src/components/TText";
import { SetupScaffold } from "@/src/components/ui";
import { savePin } from "@/src/pinSave";
import { fonts, useTheme, fs } from "@/src/theme";

export default function CodeStep() {
  const { colors } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const leave = () => {
    if (router.canDismiss()) router.dismissAll();
    router.replace("/dashboard");
  };
  const onCode = async (code: string) => {
    setErr(null);
    if (!first) {
      setFirst(code);
      return true;
    }
    if (code !== first) {
      setFirst(null);
      setErr("Les deux codes sont différents");
      return false;
    }
    if (!(await savePin(code))) {
      setErr("Enregistrement impossible");
      return false;
    }
    qc.invalidateQueries({ queryKey: ["device"] });
    leave();
    return true;
  };
  return (
    <SetupScaffold
      testID="code-screen"
      title="Protéger l’écran"
      description="Avec un code, personne d’autre ne voit votre adresse."
      footer={
        <Pressable testID="code-later" onPress={leave} style={s.later} hitSlop={8} accessibilityRole="button">
          <Text style={[s.laterText, { color: colors.brandPrimary }]}>Plus tard</Text>
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={{ paddingTop: 8, paddingBottom: 12 }} showsVerticalScrollIndicator={false} bounces={false}>
        <PinPad key={first ? "confirm" : "first"} testID="code-pad" compact={height < 820} title={first ? "Confirmez le code" : "Nouveau code"} sub="4 chiffres, faciles à retenir pour la famille." error={err} onDone={onCode} />
      </ScrollView>
    </SetupScaffold>
  );
}

const s = StyleSheet.create({
  later: { alignSelf: "center", paddingVertical: 14, paddingHorizontal: 24 },
  laterText: { fontFamily: fonts.regular, fontSize: fs.body },
});
