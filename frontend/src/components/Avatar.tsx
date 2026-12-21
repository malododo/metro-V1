// Rond de profil : la photo si elle existe, sinon les initiales sur la couleur choisie
import { Image } from "expo-image";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { Account, initials } from "@/src/account";
import { fonts, useTheme, ink } from "@/src/theme";

export function Avatar({ acc, size }: { acc: Pick<Account, "name" | "email" | "avatar" | "color">; size: number }) {
  const { colors } = useTheme();
  if (acc.avatar) return <Image source={{ uri: acc.avatar }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: acc.color || colors.brandPrimary, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontFamily: fonts.semibold, fontSize: size * 0.37, color: ink.white }}>{initials(acc.name, acc.email)}</Text>
    </View>
  );
}
