// Réglages › Apparence : thème, couleur principale (boutons, liens, interrupteurs, cartes, et si l'on veut les pastilles
// des réglages) et police de l'appli. Un petit aperçu montre le résultat tout de suite. L'icône a sa propre page.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS, chooseAppFont, loadAllAppFonts } from "@/src/appFonts";
import { Group, MenuRow, Row, Section, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { IconRow } from "@/src/components/AppRows";
import A11yPart from "@/src/sections/accessibilite";
import { getLangPref, LANG_LABEL, t, useLang } from "@/src/i18n";
import { useRouter } from "expo-router";
import { useGold } from "@/src/secrets";
import { Accent, accentHex, ACCENTS, fonts, makeStyles, setAccent, setAccentIcons, setThemePreference, ThemePreference, useAppearance, useTheme } from "@/src/theme";

const THEMES: { value: ThemePreference; label: string; sub: string }[] = [
  { value: "auto", label: "Automatique", sub: "Comme le téléphone" },
  { value: "light", label: "Clair", sub: "Toujours clair" },
  { value: "dark", label: "Sombre", sub: "Toujours sombre" },
];

export default function Appearance() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const { accent, appFont, preference, accentIcons } = useAppearance();
  useLang();
  const router = useRouter();
  const gold = useGold();
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    loadAllAppFonts().finally(() => setFontsReady(true));
  }, []);
  const accents = (Object.keys(ACCENTS) as Accent[]).filter((a) => !ACCENTS[a].secret || gold);
  const font = APP_FONTS.find((f) => f.key === appFont) ?? APP_FONTS[0];

  return (
    <SubPage title="Apparence et langue" testID="settings-appearance">
      {/* aperçu : une carte de l'accueil, dans la couleur et la police choisies */}
      <View style={[s.preview, { backgroundColor: g.card }]} testID="appearance-preview">
        <View style={[s.leave, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="footprints" size={20} color={colors.onBrandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={[s.leaveTitle, { color: colors.onBrandPrimary }]}>{t("Partez dans 4 min")}</Text>
            <Text style={[s.leaveSub, { color: colors.onBrandPrimary }]}>{t("Ligne 12 · Abbesses")}</Text>
          </View>
          <View style={[s.leaveBtn, { backgroundColor: colors.onBrandPrimary }]}>
            <Text style={[s.leaveBtnText, { color: colors.brandPrimary }]}>{t("Me prévenir")}</Text>
          </View>
        </View>
        <View style={s.previewRow}>
          <View style={[s.chip, { backgroundColor: colors.brandHalo }]}>
            <Lucide name="map-pin" size={14} color={colors.brandPrimary} />
            <Text style={[s.chipText, { color: colors.brandPrimary }]}>{t("Domicile")}</Text>
          </View>
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Mes lieux")} ›</Text>
          <View style={[s.toggle, { backgroundColor: colors.brandPrimary }]}>
            <View style={s.knob} />
          </View>
        </View>
        <Text style={s.previewFont}>{`${font.label} · ${t(ACCENTS[accent].label)}`}</Text>
      </View>

      <Group>
        <MenuRow testID="theme-menu" icon={scheme === "dark" ? "moon" : "sun"} tint={TINT.indigo} label="Thème" value={preference} options={THEMES} onChange={(v) => setThemePreference(v)} />
        <MenuRow
          testID="font-menu"
          icon="type"
          tint={TINT.gray}
          label="Police"
          value={appFont}
          options={APP_FONTS.map((f) => ({ value: f.key, label: f.label, sub: f.sub }))}
          onChange={(v) => chooseAppFont(v)}
        />
      </Group>

      <Group title="Couleur principale" footer={gold ? "Vous avez trouvé la ligne d’or." : accent === "ligne" ? "« Ma ligne » : l’appli prend la couleur de votre ligne principale, et la suit si vous en changez." : "Boutons, liens, interrupteurs, carte « Partez », boutons ronds de l’accueil et itinéraire prennent cette couleur."}>
        <View style={s.swatches}>
          {accents.map((a) => {
            const on = a === accent;
            const hex = accentHex(a, scheme);
            return (
              <Pressable key={a} testID={`accent-${a}`} onPress={() => setAccent(a)} style={s.swatchCell} hitSlop={4}>
                <View style={[s.swatchRing, { borderColor: on ? hex : "transparent" }]}>
                  <View style={[s.swatch, { backgroundColor: hex }]}>{on ? <Lucide name="check" size={16} color={a === "graphite" && scheme === "dark" ? "#111111" : "#FFFFFF"} /> : null}</View>
                </View>
                <Text style={[s.swatchLabel, on && { color: colors.onSurface }]} numberOfLines={1}>
                  {t(ACCENTS[a].label)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <ToggleRow
          testID="accent-icons"
          icon="palette"
          tint={TINT.purple}
          label="Pastilles à ma couleur"
          sub="Les icônes des réglages prennent la couleur principale"
          value={accentIcons}
          onChange={setAccentIcons}
        />
      </Group>

      <Text style={[s.fontSample, fontsReady && { fontFamily: font.family }]}>{t("Le métro arrive dans 3 minutes.")}</Text>
      <Text style={s.fontNote}>{t("Les grands chiffres de l’écran gardent leur police d’affichage ; celle de l’objet se règle dans Écran › Police.")}</Text>

      {/* V10 (version B) : l'icône, la langue et l'accessibilité, sur la même page */}
      <Group>
        <IconRow />
        <Row testID="row-language" icon="languages" tint={TINT.blue} label="Langue" value={getLangPref() === "auto" ? t("Automatique") : LANG_LABEL[getLangPref()]} onPress={() => router.push("/reglages/langue")} />
      </Group>
      <Section title="Accessibilité">
        <A11yPart />
      </Section>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { marginTop: 18, borderRadius: 20, padding: 14, gap: 12 },
  leave: { borderRadius: 16, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  leaveTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  leaveSub: { fontFamily: fonts.regular, fontSize: 13, opacity: 0.85 },
  leaveBtn: { borderRadius: 14, paddingHorizontal: 10, height: 28, justifyContent: "center" },
  leaveBtnText: { fontFamily: fonts.semibold, fontSize: 13 },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 2 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 14, paddingHorizontal: 10, height: 28 },
  chipText: { fontFamily: fonts.semibold, fontSize: 13 },
  link: { flex: 1, fontFamily: fonts.semibold, fontSize: 15 },
  toggle: { width: 46, height: 28, borderRadius: 14, padding: 2, alignItems: "flex-end" },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#FFFFFF" },
  previewFont: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted, textAlign: "center" },
  swatches: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingVertical: 12, rowGap: 10 },
  swatchCell: { width: "20%", alignItems: "center", gap: 5 },
  swatchRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  swatchLabel: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  fontSample: { marginTop: 22, textAlign: "center", fontFamily: fonts.medium, fontSize: 20, color: c.onSurface },
  fontNote: { marginTop: 6, paddingHorizontal: 16, textAlign: "center", fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
