// Réglages › Icône : l'icône de l'appli sur l'écran d'accueil (6 dessins, 8 couleurs), vue comme sur le téléphone.
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { chooseIcon, colorsFor, getIcon, ICON_COLORS, ICON_DESIGNS, iconImage, iconParts, iconSwitchSupported, subscribeIcon } from "@/src/appIcons";
import { Group, SubPage } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { useGold } from "@/src/secrets";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function IconSettings() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const gold = useGold();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const { design, color } = iconParts(icon);
  const wall = scheme === "dark" ? ["#1F2B47", "#2F2746", "#45302F"] : ["#A9C3F0", "#D3C2EE", "#F6D2C8"];
  const label = ICON_DESIGNS.find((d) => d.key === design);

  return (
    <SubPage title="Icône" testID="settings-icon">
      {/* l'écran d'accueil du téléphone, avec l'icône choisie au milieu de ses voisines */}
      <LinearGradient colors={wall as [string, string, string]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.wall}>
        <View style={s.homeRow}>
          {[0, 1, 2, 3].map((i) =>
            i === 1 ? (
              <View key={i} style={s.app}>
                <Image source={iconImage(icon)} style={s.appIcon} contentFit="contain" />
                <Text style={s.appName} numberOfLines={1}>Quai d’heure</Text>
              </View>
            ) : (
              <View key={i} style={s.app}>
                <View style={[s.ghost, { backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.55)" }]} />
                <View style={[s.ghostName, { backgroundColor: scheme === "dark" ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.6)" }]} />
              </View>
            ),
          )}
        </View>
      </LinearGradient>
      <Text style={s.caption}>{label ? `${t(label.label)} · ${t(ICON_COLORS[color]?.label ?? "")}` : ""}</Text>
      <Text style={s.captionSub}>{label ? t(label.sub) : ""}</Text>

      <Group
        title="Dessin"
        footer={
          iconSwitchSupported
            ? "L’icône change sur l’écran d’accueil quand vous quittez l’appli. Une icône en couleur colore aussi l’appli."
            : "Le changement d’icône est disponible dans l’appli Android."
        }
      >
        <View style={s.icons}>
          {ICON_DESIGNS.map((d) => {
            const on = d.key === design;
            const c = colorsFor(d.key, gold).includes(color) ? color : "nuit";
            return (
              <Pressable key={d.key} testID={`icon-${d.key}`} onPress={() => chooseIcon(`${d.key}_${c}`)} style={s.iconCell}>
                <View style={[s.iconRing, { borderColor: on ? colors.brandPrimary : "transparent" }]}>
                  <Image source={iconImage(`${d.key}_${c}`)} style={s.iconImg} contentFit="contain" />
                </View>
                <Text style={[s.iconLabel, on && { color: colors.onSurface, fontFamily: fonts.semibold }]}>{t(d.label)}</Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      <Group title="Couleur">
        <View style={s.dots}>
          {colorsFor(design, gold).map((c) => {
            const on = c === color;
            return (
              <Pressable key={c} testID={`icon-color-${c}`} onPress={() => chooseIcon(`${design}_${c}`)} style={s.dotCell} hitSlop={4}>
                <View style={[s.dotRing, { borderColor: on ? colors.onSurface : "transparent" }]}>
                  <View style={[s.dot, { backgroundColor: ICON_COLORS[c].bg }, c === "nuit" && { borderWidth: 1, borderColor: colors.border }]} />
                </View>
                <Text style={[s.dotLabel, on && { color: colors.onSurface }]} numberOfLines={1}>{t(ICON_COLORS[c].label)}</Text>
              </Pressable>
            );
          })}
        </View>
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  wall: { marginTop: 18, borderRadius: 26, paddingVertical: 26, paddingHorizontal: 12 },
  homeRow: { flexDirection: "row", justifyContent: "space-around" },
  app: { width: 72, alignItems: "center", gap: 7 },
  appIcon: { width: 60, height: 60 },
  appName: { fontFamily: fonts.medium, fontSize: 12, color: "#FFFFFF", textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 3 },
  ghost: { width: 60, height: 60, borderRadius: 16 },
  ghostName: { width: 44, height: 8, borderRadius: 4, marginTop: 3 },
  caption: { marginTop: 12, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  captionSub: { textAlign: "center", fontFamily: fonts.regular, fontSize: 14, color: c.muted, marginTop: 2 },
  icons: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingTop: 16, paddingBottom: 10, rowGap: 14 },
  iconCell: { alignItems: "center", gap: 6, width: "33.33%" },
  iconRing: { padding: 3, borderRadius: 20, borderWidth: 2.5 },
  iconImg: { width: 64, height: 64 },
  iconLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  dots: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingVertical: 12, rowGap: 10 },
  dotCell: { width: "25%", alignItems: "center", gap: 5 },
  dotRing: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  dot: { width: 30, height: 30, borderRadius: 15 },
  dotLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
}));
