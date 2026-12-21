// Réglages › Famille et partage (V11, maquettes des réglages, version B) : deux grands boutons, Inviter et Rejoindre,
// puis les personnes qui règlent l'objet (un glissement vers la gauche pour en retirer une) et votre prénom.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { Member, removeMember, useDevice } from "@/src/api";
import { stopSharing } from "@/src/account";
import { Group, useGrouped, SubPage, TINT } from "@/src/components/IosList";
import { SwipeRow } from "@/src/components/SwipeRow";
import { t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

const AVATAR = [TINT.orange, TINT.purple, TINT.green, TINT.pink, TINT.teal, TINT.indigo];

export default function FamilySettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const members: Member[] = device?.members ?? [];
  const shares = device?.shares ?? [];
  const [name, setName] = useState("");
  useEffect(() => {
    storage.getItem("member_name", "").then((v: unknown) => typeof v === "string" && setName(v)).catch(() => undefined);
  }, []);
  const people = [
    ...members.map((x) => ({ key: `m-${x.name}`, id: `family-member-${x.name}`, label: x.name, value: "Code", remove: () => removeMember(x.name).catch(() => undefined) })),
    ...shares.map((x) => ({ key: `s-${x.email}`, id: `share-${x.email}`, label: x.email, value: "E-mail", remove: () => stopSharing(x.email).catch(() => undefined) })),
  ];

  return (
    <SubPage title="Famille et partage" testID="settings-family">
      <View style={s.actions}>
        <Pressable testID="family-invite" onPress={() => router.push("/reglages/partage-inviter" as any)} style={({ pressed }) => [s.action, { backgroundColor: g.card }, pressed && { opacity: 0.7 }]}>
          <View style={[s.actionIcon, { backgroundColor: TINT.blue }]}>
            <Lucide name="user-plus" size={22} color={ink.white} />
          </View>
          <Text style={s.actionText}>{t("Inviter")}</Text>
        </Pressable>
        <Pressable testID="family-join" onPress={() => router.push("/reglages/partage-rejoindre" as any)} style={({ pressed }) => [s.action, { backgroundColor: g.card }, pressed && { opacity: 0.7 }]}>
          <View style={[s.actionIcon, { backgroundColor: TINT.green }]}>
            <Lucide name="scan-line" size={22} color={ink.white} />
          </View>
          <Text style={s.actionText}>{t("Rejoindre")}</Text>
        </Pressable>
      </View>

      {people.length ? (
        <Group title="Ils règlent l’objet">
          {people.map((p, i) => (
            <SwipeRow key={p.key} testID={p.id} onRemove={p.remove}>
              <View style={[s.person, { backgroundColor: g.card }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                <View style={[s.avatar, { backgroundColor: AVATAR[i % AVATAR.length] }]}>
                  <Text style={s.avatarText}>{p.label.slice(0, 1).toUpperCase()}</Text>
                </View>
                <Text style={s.personName} numberOfLines={1}>{p.label}</Text>
                <Text style={s.personValue}>{t(p.value)}</Text>
              </View>
            </SwipeRow>
          ))}
        </Group>
      ) : null}

      <Group title="Votre prénom">
        <View style={s.inputRow}>
          <TextInput
            testID="family-name-input"
            value={name}
            onChangeText={(v: string) => setName(v.slice(0, 30))}
            onEndEditing={() => storage.setItem("member_name", name.trim()).catch(() => undefined)}
            onBlur={() => storage.setItem("member_name", name.trim()).catch(() => undefined)}
            placeholder={t("Votre prénom")}
            placeholderTextColor={colors.muted}
            style={s.input}
          />
        </View>
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  actions: { flexDirection: "row", gap: 12, marginTop: 16 },
  action: { flex: 1, height: 104, borderRadius: radii.card, alignItems: "center", justifyContent: "center", gap: 10 },
  actionIcon: { width: 44, height: 44, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  actionText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  person: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  avatar: { width: 34, height: 34, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white },
  personName: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  personValue: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  inputRow: { paddingHorizontal: 16, paddingVertical: 6 },
  input: { minHeight: 40, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
}));
