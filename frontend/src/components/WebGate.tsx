// V14 (SITE-01 et SITE-02, 22/12, Malo : « c'est pour mes potes et moi, on peut se connecter uniquement ») : tant que la V14
// n'est pas pour tous, l'appli dans le navigateur s'ouvre avec son compte. Sur iPhone, on peut aussi en créer un avec le code
// d'invitation (AccountForm). Le site, lui, reste ouvert à tous.
// La version publiée pour tout le monde est construite sans ce verrou (EXPO_PUBLIC_WEB_BETA, web-publish.yml).
import React, { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { useAccount } from "@/src/account";
import { getToken } from "@/src/api";
import { ACCOUNT_OVERLAP, AccountForm } from "@/src/components/AccountForm";
import { BandView } from "@/src/components/BandPage";
import { useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { fonts, fs, makeStyles, useTheme } from "@/src/theme";
import { isWeb } from "@/src/web";

export const GATED = isWeb && process.env.EXPO_PUBLIC_WEB_BETA === "1";

export function WebGate({ children }: { children: React.ReactNode }) {
  return GATED ? <Gate>{children}</Gate> : <>{children}</>;
}

function Gate({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data: acc } = useAccount();
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  useEffect(() => {
    getToken().then((x) => setHasToken(!!x), () => setHasToken(false));
  }, []);
  // le compte pas encore lu (ou serveur injoignable) : on fait confiance au jeton gardé
  if (acc || (acc === undefined && hasToken)) return <>{children}</>;
  if (hasToken === null) return <View style={{ flex: 1, backgroundColor: g.page }} />;
  return (
    <BandView title="OptiGo" lead="Connectez-vous pour retrouver vos écrans et vos réglages." overlap={ACCOUNT_OVERLAP} testID="web-gate">
      <AccountForm />
      <Pressable testID="web-gate-site" accessibilityRole="link" onPress={() => Linking.openURL(window.location.origin + "/")} style={s.back}>
        <Text style={[s.backText, { color: colors.muted }]}>Retour au site</Text>
      </Pressable>
    </BandView>
  );
}

const useStyles = makeStyles(() => ({
  back: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 14 },
  backText: { fontFamily: fonts.regular, fontSize: fs.text },
}));
