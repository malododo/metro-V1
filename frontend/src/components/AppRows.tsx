// Lignes « Appli » et « À propos » de l'accueil : l'apparence (avec l'icône choisie) et la version
// (7 touchers : la ligne d'or).
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";

import { APP_FONTS } from "@/src/appFonts";
import { getIcon, iconImage, subscribeIcon } from "@/src/appIcons";
import { unlockGold, useGold } from "@/src/secrets";
import { ACCENTS, fonts, makeStyles, useAppearance, useTheme } from "@/src/theme";

export function AppearanceRow() {
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const { accent, appFont } = useAppearance();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const fontLabel = APP_FONTS.find((f) => f.key === appFont)?.label ?? "Inter";
  return (
    <Pressable testID="row-appearance" onPress={() => router.push("/reglages/apparence")} style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <Image source={iconImage(icon)} style={s.icon} contentFit="contain" />
      <Text style={s.label}>Apparence</Text>
      <Text style={s.value} numberOfLines={1}>
        {ACCENTS[accent].label} · {fontLabel}
      </Text>
      <Lucide name="chevron-right" size={18} color={colors.border} />
    </Pressable>
  );
}

export function VersionRow() {
  const s = useStyles();
  const gold = useGold();
  const [taps, setTaps] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const version = Constants.expoConfig?.version ?? "1.0";
  const tap = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTaps(0), 1500);
    const n = taps + 1;
    setTaps(n);
    if (n >= 7 && !gold) {
      unlockGold();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } else if (n >= 3 && !gold) Haptics.selectionAsync().catch(() => undefined);
  };
  const value = !gold && taps >= 3 && taps < 7 ? `Encore ${7 - taps}…` : gold && taps >= 7 ? "Ligne d’or débloquée" : version;
  return (
    <Pressable testID="row-version" onPress={tap} style={s.row}>
      <View style={[s.tile, { backgroundColor: gold ? "#B8860B" : "#8E8E93" }]}>
        <Lucide name={gold ? "sparkles" : "info"} size={17} color="#FFFFFF" />
      </View>
      <Text style={s.label}>Version</Text>
      <Text style={s.value}>{value}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  value: { flex: 1, textAlign: "right", fontFamily: fonts.regular, fontSize: 17, color: c.muted },
}));
