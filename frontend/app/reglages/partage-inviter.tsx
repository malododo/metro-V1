// Famille et partage › Inviter (V11, maquettes des réglages) : par e-mail (avec un compte OptiGo), en envoyant le code
// de l'objet, ou en affichant le QR code sur l'objet. Le code d'appairage n'est plus ailleurs (L'objet).
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, Share, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { addMember, updateDevice, useDevice } from "@/src/api";
import { shareByEmail, useAccount } from "@/src/account";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export default function FamilyInvite() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const { data: acc } = useAccount();
  const code = device?.device_id ?? "";
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qrSent, setQrSent] = useState(false);
  const ok = /\S+@\S+\.\S+/.test(email);

  const byEmail = async () => {
    // V14 (BUG-21) : l'ancien message reste jusqu'à la réponse (effacé puis réécrit, il faisait sauter la page)
    setBusy(true);
    try {
      await shareByEmail(email.trim());
      setMsg(`${t("Partagé avec")} ${email.trim()}`);
      setEmail("");
    } catch (e: any) {
      setMsg(e?.status ? String(e.message) : t("Pas de connexion : réessayez."));
    } finally {
      setBusy(false);
    }
  };
  const sendCode = async () => {
    const n = String((await storage.getItem("member_name", "").catch(() => "")) || "").trim() || "Moi";
    await addMember(n).catch(() => undefined);
    await Share.share({ message: `${t("Rejoins notre écran OptiGo : app OptiGo › Réglages › Famille et partage › Rejoindre, puis saisis le code")} ${code}.` }).catch(() => undefined);
  };

  return (
    <SubPage title="Inviter" back="Famille" testID="settings-family-invite">
      <Group title="Par e-mail" footer={msg ?? undefined}>
        {acc ? (
          <View style={s.inputRow}>
            <TextInput
              testID="share-email-input"
              value={email}
              onChangeText={setEmail}
              placeholder={t("E-mail de la personne")}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              style={s.input}
            />
            <Pressable testID="share-email-button" onPress={byEmail} disabled={!ok || busy} style={[s.go, (!ok || busy) && { opacity: 0.4 }]}>
              <Text style={s.goText}>{t("Partager")}</Text>
            </Pressable>
          </View>
        ) : (
          <Row testID="share-need-account" icon="mail" tint={TINT.orange} label="Se connecter pour inviter par e-mail" onPress={() => router.push("/reglages/compte")} />
        )}
      </Group>

      <Group title="Avec le code">
        <Row testID="family-share-button" icon="share" tint={TINT.green} label="Envoyer le code" value={code} chevron={false} onPress={sendCode} />
        <Row
          testID="family-show-qr"
          icon="qr-code"
          tint={TINT.purple}
          label="QR code sur l’objet"
          value={qrSent ? "Affiché" : undefined}
          chevron={false}
          onPress={() => {
            updateDevice({ show_qr: true }).catch(() => undefined);
            setQrSent(true);
            setTimeout(() => setQrSent(false), 180000);
          }}
        />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 40, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  go: { flexShrink: 0, height: 40, paddingHorizontal: 16, borderRadius: radii.chip, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onBrandPrimary },
}));
