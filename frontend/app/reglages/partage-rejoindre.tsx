// Famille et partage › Rejoindre (V11, maquettes des réglages) : l'écran d'un proche, en scannant son QR code ou en
// tapant son code ; s'il est protégé, son code PIN est demandé. L'écran rejoint s'ajoute à « Mes écrans ».
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { isPinError, joinDevice } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { PinPad } from "@/src/components/PinPad";
import { QrScanner } from "@/src/components/QrScanner";
import { Sheet } from "@/src/components/Sheet";
import { t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

export default function FamilyJoin() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  const [needPin, setNeedPin] = useState<string | null>(null); // code de l'objet protégé par un PIN
  const [pinErr, setPinErr] = useState<string | null>(null);

  const join = async (code = joinCode, pin = "") => {
    // V14 (BUG-21) : l'ancien message reste jusqu'à la réponse (effacé puis réécrit, il faisait sauter la page)
    try {
      const n = String((await storage.getItem("member_name", "").catch(() => "")) || "").trim() || "Moi";
      await joinDevice(code, n, pin);
      setJoinCode("");
      setNeedPin(null);
      router.replace("/");
      return true;
    } catch (e) {
      if (isPinError(e)) {
        if ((e as any).locked) setPinErr(t("Trop d’essais. Réessayez dans 10 minutes."));
        else if (pin) setPinErr(t("Code incorrect"));
        setNeedPin(code);
        setMsg(null);
        return false;
      }
      setMsg(t("Code introuvable. Vérifiez les 6 caractères."));
      return false;
    }
  };

  return (
    <SubPage title="Rejoindre" back="Famille" testID="settings-family-join">
      <Group>
        <Row testID="family-scan" icon="scan-qr-code" tint={TINT.blue} label="Scanner son QR code" onPress={() => setScan(true)} />
      </Group>
      <Group title="Ou son code" footer={msg ?? undefined}>
        <View style={s.inputRow}>
          <TextInput
            testID="family-join-input"
            value={joinCode}
            onChangeText={(v: string) => setJoinCode(v.toUpperCase().slice(0, 6))}
            placeholder={t("6 caractères")}
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            style={s.input}
          />
          <Pressable testID="family-join-button" onPress={() => join()} disabled={joinCode.length !== 6} style={[s.go, joinCode.length !== 6 && { opacity: 0.4 }]}>
            <Text style={s.goText}>{t("Rejoindre")}</Text>
          </Pressable>
        </View>
      </Group>
      <QrScanner
        visible={scan}
        onClose={() => setScan(false)}
        onCode={(code) => {
          setScan(false);
          join(code);
        }}
      />
      <Sheet visible={!!needPin} title="" onClose={() => { setNeedPin(null); setPinErr(null); }} testID="family-pin-sheet">
        <View style={{ paddingBottom: 12 }}>
          <PinPad title="Code de l’écran" error={pinErr} onDone={(pin) => join(needPin ?? "", pin)} />
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 40, fontFamily: fonts.semibold, fontSize: fs.heading, letterSpacing: 3, color: c.onSurface },
  go: { flexShrink: 0, height: 40, paddingHorizontal: 16, borderRadius: radii.chip, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onBrandPrimary },
}));
