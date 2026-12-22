// V14 (SITE-01, 22/12, Malo : « tout le monde a accès à la bêta ») : tant que la V14 n'est pas pour tous, l'appli dans le
// navigateur demande le code des testeurs (le même que dans Programme bêta). Le site, lui, reste ouvert à tous.
// La version publiée pour tout le monde est construite sans ce verrou (EXPO_PUBLIC_WEB_BETA, web-publish.yml).
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { fetchBeta, joinBeta, loadBeta, useBetaToken } from "@/src/beta";
import { useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { quiet } from "@/src/quiet";
import { fonts, fs, makeStyles, radii, useTheme } from "@/src/theme";
import { isWeb } from "@/src/web";

export const GATED = isWeb && process.env.EXPO_PUBLIC_WEB_BETA === "1";

export function WebGate({ children }: { children: React.ReactNode }) {
  return GATED ? <Gate>{children}</Gate> : <>{children}</>;
}

function Gate({ children }: { children: React.ReactNode }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const token = useBetaToken();
  const [read, setRead] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    // le jeton gardé, puis le serveur : un testeur retiré par Malo n'entre plus, l'organisateur connecté entre sans code
    loadBeta()
      .catch(quiet("webgate:load"))
      .finally(() => {
        setRead(true);
        fetchBeta().catch(quiet("webgate:state"));
      });
  }, []);
  if (token) return <>{children}</>;
  if (!read) return <View style={[s.page, { backgroundColor: g.page }]} />;
  const enter = async () => {
    if (busy || code.trim().length < 4) return;
    setBusy(true);
    setErr(null);
    try {
      await joinBeta(code, t("Navigateur"));
      haptic("success");
      qc.invalidateQueries();
    } catch (e) {
      setErr(t(e instanceof Error && e.message !== "Failed to fetch" && e.message !== "Load failed" ? e.message : "Pas de connexion au serveur."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[s.page, { backgroundColor: g.page }]} testID="web-gate">
      <View style={s.box}>
        <Text style={s.title}>OptiGo est en bêta</Text>
        <Text style={s.lead}>Dans le navigateur, l’appli est réservée aux testeurs pour l’instant.</Text>
        <TextInput
          testID="web-gate-code"
          accessibilityLabel={t("Code d’invitation")}
          value={code}
          onChangeText={(v) => setCode(v.toUpperCase())}
          onSubmitEditing={enter}
          placeholder="QUAI-XXXX"
          placeholderTextColor={colors.muted}
          autoCapitalize="characters"
          autoCorrect={false}
          style={[s.code, { backgroundColor: g.card }]}
        />
        {err ? <Text testID="web-gate-error" style={[s.err, { color: colors.error }]}>{err}</Text> : null}
        <PrimaryButton testID="web-gate-enter" label="Entrer" onPress={enter} loading={busy} disabled={code.trim().length < 4} />
        <Pressable testID="web-gate-site" accessibilityRole="link" onPress={() => Linking.openURL(window.location.origin + "/")} style={s.back}>
          <Text style={[s.backText, { color: colors.brandPrimary }]}>Retour au site</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  box: { width: "100%", maxWidth: 380, gap: 14 },
  title: { fontFamily: fonts.bold, fontSize: fs.large, color: c.onSurface },
  lead: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 23, color: c.muted, marginBottom: 8 },
  code: { minHeight: 58, borderRadius: radii.card, fontFamily: fonts.semibold, fontSize: fs.title, letterSpacing: 3, textAlign: "center", color: c.onSurface },
  err: { fontFamily: fonts.regular, fontSize: fs.text, textAlign: "center" },
  back: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  backText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
