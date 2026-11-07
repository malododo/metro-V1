// Réglages › Apparence : thème, couleur de l'appli, icône (4 dessins × couleurs) et police. Tout s'applique tout de suite.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";

import { APP_FONTS, chooseAppFont, loadAllAppFonts } from "@/src/appFonts";
import { chooseIcon, colorsFor, getIcon, ICON_COLORS, ICON_DESIGNS, iconImage, iconParts, iconSwitchSupported, subscribeIcon } from "@/src/appIcons";
import { Group, MenuRow, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { getLangPref, LANG_LABEL, LangPref, setLangPref, useLang } from "@/src/i18n";
import { useGold } from "@/src/secrets";
import { Accent, ACCENTS, fonts, makeStyles, setAccent, setThemePreference, ThemePreference, useAppearance, useTheme } from "@/src/theme";

const THEMES: { value: ThemePreference; label: string; sub: string }[] = [
  { value: "auto", label: "Automatique", sub: "Comme le téléphone" },
  { value: "light", label: "Clair", sub: "Toujours clair" },
  { value: "dark", label: "Sombre", sub: "Toujours sombre" },
];

export default function Appearance() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const { accent, appFont, preference } = useAppearance();
  useLang();
  const langPref = getLangPref();
  const gold = useGold();
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const { design, color } = iconParts(icon);
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    loadAllAppFonts().finally(() => setFontsReady(true));
  }, []);
  const accents = (Object.keys(ACCENTS) as Accent[]).filter((a) => !ACCENTS[a].secret || gold);
  const fontLabel = APP_FONTS.find((f) => f.key === appFont)?.label ?? "Inter";

  return (
    <SubPage title="Apparence" testID="settings-appearance">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <Image source={iconImage(icon)} style={s.heroIcon} contentFit="contain" />
        <Text style={s.heroName}>Quai d’heure</Text>
        <Text style={s.heroSub}>
          {ACCENTS[accent].label} · {fontLabel}
        </Text>
      </View>

      <Group title="Thème">
        <MenuRow testID="theme-menu" icon={scheme === "dark" ? "moon" : "sun"} tint={TINT.indigo} label="Apparence" value={preference} options={THEMES} onChange={(v) => setThemePreference(v)} />
        <MenuRow
          testID="lang-menu"
          icon="languages"
          tint={TINT.blue}
          label="Langue"
          value={langPref}
          options={(Object.keys(LANG_LABEL) as LangPref[]).map((k) => ({ value: k, label: LANG_LABEL[k] }))}
          onChange={(v: LangPref) => setLangPref(v)}
        />
      </Group>

      <Group title="Couleur de l’appli" footer={gold ? "Vous avez trouvé la ligne d’or." : "Boutons, liens et réglages actifs prennent cette couleur."}>
        <View style={s.swatches}>
          {accents.map((a) => {
            const on = a === accent;
            const hex = ACCENTS[a][scheme];
            return (
              <Pressable key={a} testID={`accent-${a}`} onPress={() => setAccent(a)} style={s.swatchCell} hitSlop={4}>
                <View style={[s.swatchRing, { borderColor: on ? hex : "transparent" }]}>
                  <View style={[s.swatch, { backgroundColor: hex }]}>{on ? <Lucide name="check" size={16} color={a === "graphite" && scheme === "dark" ? "#111111" : "#FFFFFF"} /> : null}</View>
                </View>
                <Text style={[s.swatchLabel, on && { color: colors.onSurface }]} numberOfLines={1}>
                  {ACCENTS[a].label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      <Group
        title="Icône de l’appli"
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
                <Text style={[s.iconLabel, on && { color: colors.onSurface, fontFamily: fonts.semibold }]}>{d.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={s.dotsRow}>
          <View style={s.dots}>
            {colorsFor(design, gold).map((c) => {
              const on = c === color;
              return (
                <Pressable key={c} testID={`icon-color-${c}`} onPress={() => chooseIcon(`${design}_${c}`)} hitSlop={6}>
                  <View style={[s.dotRing, { borderColor: on ? colors.onSurface : "transparent" }]}>
                    <View style={[s.dot, { backgroundColor: ICON_COLORS[c].bg }, c === "nuit" && { borderWidth: 1, borderColor: colors.border }]} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </Group>

      <Group title="Police de l’appli" footer="Les grands chiffres de l’écran gardent leur police d’affichage. La police de l’écran se règle dans Écran › Police.">
        {APP_FONTS.map((f) => {
          const on = f.key === appFont;
          return (
            <Pressable key={f.key} testID={`font-${f.key}`} onPress={() => chooseAppFont(f.key)} style={({ pressed }: { pressed: boolean }) => [s.fontRow, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.fontName, fontsReady && { fontFamily: f.family }]}>{f.label}</Text>
                <Text style={[s.fontSub, fontsReady && { fontFamily: f.family.replace("-Medium", "-Regular").replace("sans-serif-medium", "sans-serif") }]} numberOfLines={1}>
                  {f.sub}
                </Text>
              </View>
              {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            </Pressable>
          );
        })}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: 16, paddingVertical: 22, alignItems: "center", gap: 4 },
  heroIcon: { width: 76, height: 76, marginBottom: 8 },
  heroName: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  heroSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  swatches: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingVertical: 12, rowGap: 10 },
  swatchCell: { width: "20%", alignItems: "center", gap: 5 },
  swatchRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  swatchLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  icons: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingTop: 16, paddingBottom: 6, rowGap: 14 },
  iconCell: { alignItems: "center", gap: 6, width: "33.33%" },
  iconRing: { padding: 3, borderRadius: 20, borderWidth: 2.5 },
  iconImg: { width: 64, height: 64 },
  iconLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  dotsRow: { paddingHorizontal: 12, paddingVertical: 12 },
  dots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 },
  dotRing: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  dot: { width: 22, height: 22, borderRadius: 11 },
  fontRow: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 12 },
  fontName: { fontFamily: fonts.medium, fontSize: 17, color: c.onSurface },
  fontSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
}));
