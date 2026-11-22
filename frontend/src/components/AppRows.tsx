// Lignes « Appli » et « À propos » des réglages : l'icône, l'apparence et la version
// (7 touchers : la ligne d'or).
import Lucide from "@react-native-vector-icons/lucide";
import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS } from "@/src/appFonts";
import { getIcon, ICON_COLORS, ICON_DESIGNS, iconImage, iconParts, subscribeIcon } from "@/src/appIcons";
import { t } from "@/src/i18n";
import { easterFlap } from "@/src/api";
import { unlockGold, useGold } from "@/src/secrets";
import { ACCENTS, fonts, makeStyles, useAppearance, useTheme } from "@/src/theme";

// « Icône » : l'icône choisie, son dessin et sa couleur
export function IconRow() {
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const { design, color } = iconParts(icon);
  const d = ICON_DESIGNS.find((x) => x.key === design);
  return (
    <Pressable testID="row-icon" onPress={() => router.push("/reglages/icone" as any)} style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <Image source={iconImage(icon)} style={s.icon} contentFit="contain" />
      <Text style={s.label}>{t("Icône")}</Text>
      <Text style={s.value} numberOfLines={1}>
        {d ? `${t(d.label)} · ${t(ICON_COLORS[color]?.label ?? "")}` : ""}
      </Text>
      <Lucide name="chevron-right" size={18} color={colors.border} />
    </Pressable>
  );
}

// « Apparence » : thème, couleur principale, police
export function AppearanceRow() {
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const { accent, appFont } = useAppearance();
  const fontLabel = APP_FONTS.find((f) => f.key === appFont)?.label ?? "Inter";
  return (
    <Pressable testID="row-appearance" onPress={() => router.push("/reglages/apparence")} style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[s.tile, { backgroundColor: colors.brandPrimary }]}>
        <Lucide name="palette" size={17} color={colors.onBrandPrimary} />
      </View>
      <Text style={s.label}>{t("Apparence")}</Text>
      <Text style={s.value} numberOfLines={1}>
        {t(ACCENTS[accent].label)} · {fontLabel}
      </Text>
      <Lucide name="chevron-right" size={18} color={colors.border} />
    </Pressable>
  );
}

export function VersionRow() {
  const s = useStyles();
  const gold = useGold();
  const [taps, setTaps] = useState(0);
  const [firstGold, setFirstGold] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const version = Constants.expoConfig?.version ?? "1.0";
  const tap = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTaps(0), 1500);
    const n = taps + 1;
    setTaps(n);
    if (n === 7) {
      // 10.0 : l'objet montre un tableau de gare à palettes pendant une minute (et, la première fois, la ligne d'or)
      if (!gold) setFirstGold(true);
      unlockGold();
      easterFlap().catch(() => undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } else if (n >= 3 && n < 7) Haptics.selectionAsync().catch(() => undefined);
  };
  const value =
    taps >= 3 && taps < 7 ? t(`Encore ${7 - taps} touchers…`) : taps >= 7 ? t(firstGold ? "Ligne d’or débloquée" : "Regardez l’objet") : version;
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
