// Réglages › Apparence › Icône : l'icône de l'appli sur le téléphone, vue comme sur un écran d'accueil.
// V12 (point 7, maquettes du PDF V12 pages 8 et 9) : deux styles dans une bande arrondie (Classique : le dessin blanc sur
// une couleur ; Signature : fond noir, un détail en couleur), les 6 dessins dans le style choisi, puis la couleur — « du
// fond » en Classique, « du détail » en Signature. Tout change en direct ; l'icône du téléphone change quand on quitte
// l'appli, et suit aussi dans les applis récentes et la petite icône des notifications.
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import {
  chooseIcon,
  colorsFor,
  getIcon,
  ICON_COLORS,
  ICON_DESIGNS,
  iconImage,
  iconName,
  iconParts,
  iconSwitchSupported,
  IconStyle,
  keepColor,
  SIG_COLORS,
  subscribeIcon,
} from "@/src/appIcons";
import { Group, SubPage } from "@/src/components/IosList";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { useGold } from "@/src/secrets";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

const STYLES: { value: IconStyle; label: string }[] = [
  { value: "classique", label: "Classique" },
  { value: "signature", label: "Signature" },
];

export default function IconSettings() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const gold = useGold();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const { design, color, style } = iconParts(icon);
  const label = ICON_DESIGNS.find((d) => d.key === design);
  const ghost = scheme === "dark" ? "rgba(255,255,255,0.10)" : "rgba(120,120,128,0.16)";
  const sel = colors.brandPrimary;

  return (
    <SubPage title="Icône" back="Apparence" testID="settings-icon">
      {/* l'icône posée sur un faux écran d'accueil */}
      <View style={[s.stage, { backgroundColor: scheme === "dark" ? ink.night : "#E9E9EE" }]} testID="icon-stage">
        {[0, 1, 2, 3, 4].map((i) =>
          i === 2 ? (
            <View key={i} style={s.app}>
              <View style={s.appShadow}>
                <Image source={iconImage(icon)} style={s.appIcon} contentFit="contain" />
              </View>
              <Text style={[s.appName, { color: colors.onSurface }]} numberOfLines={1}>OptiGo</Text>
            </View>
          ) : (
            <View key={i} style={[s.side, { opacity: i === 0 || i === 4 ? 0.5 : 1 }]}>
              <View style={[s.ghost, { backgroundColor: ghost }]} />
              <View style={[s.ghostName, { backgroundColor: ghost }]} />
            </View>
          ),
        )}
      </View>
      <Text style={s.caption} testID="icon-caption">{label ? `${t(label.label)} · ${t(ICON_COLORS[color]?.label ?? "")}` : ""}</Text>
      <Text style={s.captionSub}>{t(style === "signature" ? "Fond noir, un détail en couleur" : "Dessin blanc sur une couleur")}</Text>

      <View style={s.seg}>
        <Segmented
          testID="icon-style"
          options={STYLES.map((o) => ({ value: o.value, label: t(o.label) }))}
          value={style}
          onChange={(st) => chooseIcon(iconName(design, keepColor(design, color, st, gold), st))}
        />
      </View>

      <Group title="Dessin">
        <View style={s.icons}>
          {ICON_DESIGNS.map((d) => {
            const on = d.key === design;
            const name = iconName(d.key, keepColor(d.key, color, style, gold), style);
            return (
              <Pressable key={d.key} testID={`icon-${d.key}`} onPress={() => chooseIcon(name)} style={s.iconCell} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <View style={[s.iconRing, { borderColor: on ? sel : "transparent" }]}>
                  <Image source={iconImage(name)} style={s.iconImg} contentFit="contain" />
                </View>
                <Text style={[s.iconLabel, on && { color: colors.onSurface, fontFamily: fonts.semibold }]}>{t(d.label)}</Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      <Group
        title={style === "signature" ? "Couleur du détail" : "Couleur du fond"}
        footer={iconSwitchSupported ? "L’icône change aussi dans les applis récentes et les notifications." : "Le changement d’icône est disponible dans l’appli Android."}
      >
        <View style={s.dots}>
          {colorsFor(design, gold, style).map((c) => {
            const on = c === color;
            return (
              <Pressable key={c} testID={`icon-color-${c}`} onPress={() => chooseIcon(iconName(design, c, style))} style={s.dotCell} hitSlop={4} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <View style={[s.dotRing, { borderColor: on ? colors.onSurface : "transparent" }]}>
                  {style === "signature" ? (
                    <View style={[s.dot, s.sigDot, scheme === "dark" && { borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" }]}>
                      <View style={[s.sigInner, { backgroundColor: SIG_COLORS[c] }]} />
                    </View>
                  ) : (
                    <LinearGradient colors={[ICON_COLORS[c].bg, ICON_COLORS[c].bg2]} style={[s.dot, c === "nuit" && scheme === "dark" && { borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" }]} />
                  )}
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
  stage: { marginTop: 18, borderRadius: radii.card, paddingTop: 20, paddingBottom: 16, flexDirection: "row", justifyContent: "center", alignItems: "flex-start", gap: 14, overflow: "hidden" },
  app: { alignItems: "center", gap: 7 },
  appShadow: { borderRadius: radii.tile, shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 6 },
  appIcon: { width: 74, height: 74 },
  appName: { fontFamily: fonts.semibold, fontSize: fs.small },
  side: { alignItems: "center", marginTop: 10 },
  ghost: { width: 52, height: 52, borderRadius: radii.chip },
  ghostName: { width: 34, height: 6, borderRadius: radii.round, marginTop: 8 },
  caption: { marginTop: 12, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  captionSub: { textAlign: "center", fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: 2 },
  seg: { marginTop: 18 },
  icons: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 6, paddingTop: 16, paddingBottom: 14, rowGap: 12 },
  iconCell: { alignItems: "center", width: "33.33%" },
  // l'anneau suit la forme de l'icône : ses coins (≈ 22 % de 57 = 12,7) + l'espace (3) + le trait (2,5) ≈ 18 ; à 21, il était
  // plus rond que l'icône
  iconRing: { width: 68, height: 68, padding: 3, borderRadius: radii.tile, borderWidth: 2.5, marginBottom: 6 },
  iconImg: { width: 57, height: 57 },
  iconLabel: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  dots: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 6, paddingVertical: 14, rowGap: 10 },
  dotCell: { width: "25%", alignItems: "center" },
  dotRing: { width: 40, height: 40, borderRadius: radii.round, borderWidth: 2.5, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  dot: { width: 30, height: 30, borderRadius: radii.round },
  sigDot: { backgroundColor: "#111111", alignItems: "center", justifyContent: "center" },
  sigInner: { width: 13, height: 13, borderRadius: radii.round },
  dotLabel: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
}));
