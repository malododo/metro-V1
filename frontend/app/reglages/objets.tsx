// Réglages › Mes écrans : plusieurs objets (entrée, chambre, bureau…) réglés depuis le même téléphone.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { forgetMyDevice, MyDevice, newDevice, renameMyDevice, switchDevice, useDevice, useMyDevices } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function MyScreens() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: device } = useDevice();
  const { data: list = [], refetch } = useMyDevices();
  const [info, setInfo] = useState<MyDevice | null>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  useEffect(() => setName(info?.name ?? ""), [info]);
  const cur = device?.device_id;

  const go = async (id: string) => {
    if (id === cur) return;
    await switchDevice(id);
    router.replace("/");
  };

  return (
    <SubPage title="Mes écrans" back="Accueil" testID="settings-screens">
      <Group title="Sur ce téléphone" footer="Chaque écran garde son trajet, ses réveils et son affichage. Touchez-en un pour le régler.">
        {list.map((d) => (
          <Pressable key={d.id} testID={`screen-${d.id}`} onPress={() => go(d.id)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
            <View style={[s.icon, { backgroundColor: d.id === cur ? TINT.blue : TINT.gray }]}>
              <Lucide name="monitor" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>{d.name}</Text>
              <Text style={s.sub}>{d.id === cur ? `Réglé en ce moment · ${d.id}` : `Code ${d.id}`}</Text>
            </View>
            {d.id === cur ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            <Pressable testID={`screen-info-${d.id}`} hitSlop={10} onPress={() => setInfo(d)}>
              <Lucide name="info" size={22} color={colors.brandPrimary} />
            </Pressable>
          </Pressable>
        ))}
        <Row testID="screen-add" icon="plus" tint={TINT.blue} label="Ajouter un écran" chevron={false} onPress={() => setAdding(true)} />
      </Group>

      <Sheet visible={!!info} title="Écran" onClose={() => setInfo(null)} testID="screen-info-sheet">
        <View style={{ gap: 14 }}>
          <TextInput testID="screen-name" value={name} onChangeText={(t: string) => setName(t.slice(0, 30))} placeholder="Nom (Entrée, Chambre…)" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: g.page }]} />
          <Text style={s.code}>Code d’appairage : {info?.id}</Text>
          <PrimaryButton
            testID="screen-rename"
            label="Enregistrer"
            disabled={!name.trim()}
            onPress={async () => {
              if (info) await renameMyDevice(info.id, name);
              await refetch();
              setInfo(null);
            }}
          />
          {info && info.id !== cur ? (
            <Pressable
              testID="screen-forget"
              style={{ alignSelf: "center", padding: 8 }}
              onPress={async () => {
                await forgetMyDevice(info.id);
                await refetch();
                setInfo(null);
              }}
            >
              <Text style={{ fontFamily: fonts.regular, fontSize: 16, color: colors.error }}>Oublier sur ce téléphone</Text>
            </Pressable>
          ) : null}
        </View>
      </Sheet>

      <Sheet visible={adding} title="Ajouter un écran" onClose={() => setAdding(false)} testID="screen-add-sheet">
        <View style={{ gap: 14 }}>
          <View style={[s.card, { backgroundColor: g.page }]}>
            <Text style={s.cardTitle}>Un nouvel objet</Text>
            <Text style={s.cardText}>Un nouveau code d’appairage, puis le choix du trajet. Téléversez ensuite son programme (Réglages › Programme de l’objet).</Text>
            <TextInput testID="screen-new-name" value={newName} onChangeText={(t: string) => setNewName(t.slice(0, 30))} placeholder="Nom (Chambre, Bureau…)" placeholderTextColor={colors.muted} style={[s.input, { backgroundColor: g.card }]} />
            <PrimaryButton
              testID="screen-new"
              label="Créer"
              disabled={!newName.trim()}
              onPress={async () => {
                await newDevice(newName.trim());
                setAdding(false);
                router.replace("/");
              }}
            />
          </View>
          <Row testID="screen-join" icon="qr-code" tint={TINT.purple} label="Rejoindre l’écran d’un proche" sub="Avec son code ou son QR code" onPress={() => { setAdding(false); router.push("/reglages/partage"); }} />
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 58, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  input: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  code: { fontFamily: fonts.regular, fontSize: 14, color: c.muted, paddingHorizontal: 4 },
  card: { borderRadius: 14, padding: 16, gap: 10 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  cardText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.muted },
}));
