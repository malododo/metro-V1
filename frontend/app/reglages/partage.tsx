// Réglages › Partager avec la famille : inviter quelqu'un (il reçoit le code) ou rejoindre l'objet d'un proche.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Share, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { addMember, isPinError, joinDevice, Member, removeMember, updateDevice, useDevice } from "@/src/api";
import { shareByEmail, stopSharing, useAccount } from "@/src/account";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PinPad } from "@/src/components/PinPad";
import { QrScanner } from "@/src/components/QrScanner";
import { Sheet } from "@/src/components/Sheet";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function FamilySettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const code = device?.device_id ?? "";
  const members: Member[] = device?.members ?? [];
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [scan, setScan] = useState(false);
  const [needPin, setNeedPin] = useState<string | null>(null); // code de l'objet protégé par un PIN
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [qrSent, setQrSent] = useState(false);
  const { data: acc } = useAccount();
  const shares = device?.shares ?? [];
  const [email, setEmail] = useState("");
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const share = async () => {
    setShareMsg(null);
    try {
      await shareByEmail(email.trim());
      setShareMsg(`Partagé : ${email.trim()} le verra dans son appli une fois connecté.`);
      setEmail("");
    } catch (e: any) {
      setShareMsg(e?.status ? String(e.message) : "Pas de connexion : réessayez.");
    }
  };
  useEffect(() => {
    storage.getItem("member_name", "").then((v: unknown) => typeof v === "string" && setName(v)).catch(() => undefined);
  }, []);

  const invite = async () => {
    const n = name.trim() || "Moi";
    await storage.setItem("member_name", n);
    await addMember(n).catch(() => undefined);
    await Share.share({ message: `Rejoins notre écran Quai d’heure : app Quai d’heure › Réglages › Partager avec la famille, puis saisis le code ${code}.` }).catch(() => undefined);
  };
  const join = async (code = joinCode, pin = "") => {
    setMsg(null);
    try {
      const n = name.trim() || "Moi";
      await storage.setItem("member_name", n);
      await joinDevice(code, n, pin);
      setJoinCode("");
      setNeedPin(null);
      router.replace("/");
      return true;
    } catch (e) {
      if (isPinError(e)) {
        if ((e as any).locked) setPinErr("Trop d’essais. Réessayez dans 10 minutes.");
        else if (pin) setPinErr("Code incorrect");
        setNeedPin(code);
        return false;
      }
      setMsg("Code introuvable. Vérifiez les 6 caractères.");
      return false;
    }
  };

  return (
    <SubPage title="Famille et partage" testID="settings-family" lead="Invitez vos proches à régler l’objet, ou rejoignez l’écran de quelqu’un.">
      <Group
        title="Partager par e-mail"
        footer={acc ? (shareMsg ?? "La personne retrouve cet écran dans son appli (avec un compte Quai d’heure), sans code PIN.") : "Avec un compte, partagez cet écran avec quelqu’un en écrivant simplement son e-mail."}
      >
        {acc ? (
          <>
            {shares.map((sh) => (
              <Row key={sh.email} testID={`share-${sh.email}`} icon="user-round" tint={TINT.purple} label={sh.email} right={
                <Pressable testID={`share-remove-${sh.email}`} onPress={() => stopSharing(sh.email).catch(() => undefined)} hitSlop={8}>
                  <Text style={[s.action, { color: colors.error }]}>Retirer</Text>
                </Pressable>
              } />
            ))}
            <View style={s.inputRow}>
              <TextInput
                testID="share-email-input"
                value={email}
                onChangeText={setEmail}
                placeholder="E-mail de la personne"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                style={[s.input, { backgroundColor: g.page }]}
              />
              <Pressable testID="share-email-button" onPress={share} disabled={!/\S+@\S+\.\S+/.test(email)} style={[s.go, !/\S+@\S+\.\S+/.test(email) && { opacity: 0.4 }]}>
                <Text style={s.goText}>Partager</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <Row testID="share-need-account" icon="user-round" tint={TINT.orange} label="Créer un compte ou se connecter" onPress={() => router.push("/reglages/compte")} />
        )}
      </Group>

      <Group title="Votre prénom">
        <View style={s.inputRow}>
          <TextInput
            testID="family-name-input"
            value={name}
            onChangeText={(t: string) => setName(t.slice(0, 30))}
            placeholder="Pour que les autres vous reconnaissent"
            placeholderTextColor={colors.muted}
            style={s.input}
          />
        </View>
      </Group>

      <Group title="Ils règlent l’objet" footer="Toute personne qui a le code peut régler l’écran, les réveils et le message.">
        {members.map((m) => (
          <Row key={m.name} testID={`family-member-${m.name}`} icon="smartphone" tint={TINT.gray} label={m.name} right={
            <Pressable testID={`family-remove-${m.name}`} onPress={() => removeMember(m.name).catch(() => undefined)} hitSlop={8}>
              <Text style={[s.action, { color: colors.error }]}>Retirer</Text>
            </Pressable>
          } />
        ))}
        <Row testID="family-share-button" icon="share" tint={TINT.blue} label="Inviter quelqu’un" value={code} onPress={invite} />
      </Group>

      <Group footer="Le QR code reste 3 minutes sur l’écran de l’objet. Trois appuis sur son bouton l’affichent aussi.">
        <Row
          testID="family-show-qr"
          icon="qr-code"
          tint={TINT.purple}
          label="Afficher le QR code sur l’objet"
          value={qrSent ? "Affiché" : undefined}
          chevron={false}
          onPress={() => {
            updateDevice({ show_qr: true }).catch(() => undefined);
            setQrSent(true);
            setTimeout(() => setQrSent(false), 180000);
          }}
        />
      </Group>

      <Group title="Rejoindre l’écran d’un proche" footer={msg ?? "L’écran rejoint s’ajoute à « Mes écrans » : vous passez de l’un à l’autre dans Réglages."}>
        <Row testID="family-scan" icon="scan-qr-code" tint={TINT.blue} label="Scanner son QR code" onPress={() => setScan(true)} />
        <View style={s.inputRow}>
          <TextInput
            testID="family-join-input"
            value={joinCode}
            onChangeText={(t: string) => setJoinCode(t.toUpperCase().slice(0, 6))}
            placeholder="Code reçu (6 caractères)"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            style={[s.input, { backgroundColor: g.page }]}
          />
          <Pressable testID="family-join-button" onPress={() => join()} disabled={joinCode.length !== 6} style={[s.go, joinCode.length !== 6 && { opacity: 0.4 }]}>
            <Text style={s.goText}>Rejoindre</Text>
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
          <PinPad title="Code de l’écran" sub="Cet écran est protégé par un code à 4 chiffres." error={pinErr} onDone={(pin) => join(needPin ?? "", pin)} />
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  input: { flex: 1, minHeight: 40, borderRadius: 10, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  action: { fontFamily: fonts.regular, fontSize: 17 },
  go: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onBrandPrimary },
}));
