// Lignes « Appli » et « À propos » des réglages : l'icône, l'apparence et la version
// (7 touchers : la ligne d'or).
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { getIcon, ICON_COLORS, ICON_DESIGNS, iconImage, iconParts, subscribeIcon } from "@/src/appIcons";
import { t } from "@/src/i18n";
import { easterFlap } from "@/src/api";
import { unlockGold, useGold } from "@/src/secrets";
import { fonts, makeStyles, useAppearance, useTheme, fs, ink } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { VERSION } from "@/src/version";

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
      <Text style={s.label}>{t("Icône de l’appli")}</Text>
      <Text style={s.value} numberOfLines={1}>
        {d ? t(d.label) : ""}
      </Text>
      <Lucide name="chevron-right" size={18} color={colors.chevron} />
    </Pressable>
  );
}

// « Apparence » : thème, police, couleur principale, icône (V11 : la langue et l'accessibilité ont leur propre ligne)
const THEME_SHORT = { auto: "Auto", light: "Clair", dark: "Sombre" } as const;
export function AppearanceRow() {
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const { preference } = useAppearance();
  return (
    <Pressable testID="row-appearance" onPress={() => router.push("/reglages/apparence")} style={({ pressed }: { pressed: boolean }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
      <View style={[s.tile, { backgroundColor: colors.brandPrimary }]}>
        <Lucide name="palette" size={17} color={colors.onBrandPrimary} />
      </View>
      <Text style={s.label}>{t("Apparence")}</Text>
      <Text style={s.value} numberOfLines={1}>
        {t(THEME_SHORT[preference] ?? "Auto")}
      </Text>
      <Lucide name="chevron-right" size={18} color={colors.chevron} />
    </Pressable>
  );
}

export function VersionRow({ plain = false }: { plain?: boolean } = {}) {
  const s = useStyles();
  const gold = useGold();
  const [taps, setTaps] = useState(0);
  const [firstGold, setFirstGold] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const version = VERSION;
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
      haptic("success");
    } else if (n >= 3 && n < 7) haptic("select");
  };
  const value =
    taps >= 3 && taps < 7 ? t(`Encore ${7 - taps} touchers…`) : taps >= 7 ? t(firstGold ? "Ligne d’or débloquée" : "Regardez l’objet") : version;
  return (
    <Pressable testID="row-version" onPress={tap} style={s.row}>
      {/* V12 : sans icône dans À propos (une sous-page, comme sur iOS) */}
      {plain ? null : (
        <View style={[s.tile, { backgroundColor: gold ? "#B8860B" : ink.gray }]}>
          <Lucide name={gold ? "sparkles" : "info"} size={17} color={ink.white} />
        </View>
      )}
      <Text style={s.label}>Version</Text>
      <Text style={s.value}>{value}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  value: { flex: 1, textAlign: "right", fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
}));
