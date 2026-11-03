// Réglages › Partager avec la famille : inviter quelqu'un (il reçoit le code) ou rejoindre l'objet d'un proche.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Share, Text, TextInput, View } from "react-native";

import { addMember, joinDevice, Member, removeMember, useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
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
  useEffect(() => {
    storage.getItem("member_name", "").then((v: unknown) => typeof v === "string" && setName(v)).catch(() => undefined);
  }, []);

  const invite = async () => {
    const n = name.trim() || "Moi";
    await storage.setItem("member_name", n);
    await addMember(n).catch(() => undefined);
    await Share.share({ message: `Rejoins notre écran Quai d’heure : app Quai d’heure › Réglages › Partager avec la famille, puis saisis le code ${code}.` }).catch(() => undefined);
  };
  const join = async () => {
    setMsg(null);
    try {
      const n = name.trim() || "Moi";
      await storage.setItem("member_name", n);
      await joinDevice(joinCode, n);
      setJoinCode("");
      router.replace("/dashboard");
    } catch {
      setMsg("Code introuvable. Vérifiez les 6 caractères.");
    }
  };

  return (
    <SubPage title="Famille" back="Réglages" testID="settings-family">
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

      <Group title="Rejoindre l’objet d’un proche" footer={msg ?? "Rejoindre un objet remplace celui de ce téléphone."}>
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
          <Pressable testID="family-join-button" onPress={join} disabled={joinCode.length !== 6} style={[s.go, joinCode.length !== 6 && { opacity: 0.4 }]}>
            <Text style={s.goText}>Rejoindre</Text>
          </Pressable>
        </View>
      </Group>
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
