// Réglages › Apparence : thème, police de l'appli, couleur principale (boutons, liens, interrupteurs, cartes, et si l'on
// veut les pastilles des réglages) et l'icône. Un petit aperçu montre le résultat tout de suite. V11 (maquettes des
// réglages) : la langue et l'accessibilité ont chacune leur ligne dans les Réglages ; plus de petites phrases.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS, chooseAppFont, loadAllAppFonts } from "@/src/appFonts";
import { Group, MenuRow, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { IconRow } from "@/src/components/AppRows";
import { t, useLang } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";
import { useGold } from "@/src/secrets";
import { updateProfile, useAccount } from "@/src/account";
import { PressableScale } from "@/src/components/ui";
import { Accent, accentHex, ACCENTS, fonts, makeStyles, setAccent, setAccentIcons, setThemePreference, ThemePreference, useAppearance, useTheme } from "@/src/theme";

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: "auto", label: "Automatique" },
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
];

export default function Appearance() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const { accent, appFont, preference, accentIcons } = useAppearance();
  useLang();
  const m = useMetro();
  const gold = useGold();
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    loadAllAppFonts().finally(() => setFontsReady(true));
  }, []);
  const accents = (Object.keys(ACCENTS) as Accent[]).filter((a) => !ACCENTS[a].secret || gold);
  const font = APP_FONTS.find((f) => f.key === appFont) ?? APP_FONTS[0];

  return (
    <SubPage title="Apparence" testID="settings-appearance">
      {/* aperçu : une carte de l'accueil, dans la couleur et la police choisies */}
      <View style={[s.preview, { backgroundColor: g.card }]} testID="appearance-preview">
        <View style={[s.leave, { backgroundColor: colors.brandPrimary }]}>
          <Lucide name="footprints" size={20} color={colors.onBrandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={[s.leaveTitle, { color: colors.onBrandPrimary }, fontsReady && { fontFamily: font.family }]}>{t("Partez dans 4 min")}</Text>
            <Text style={[s.leaveSub, { color: colors.onBrandPrimary }]}>{t("Ligne 12 · Abbesses")}</Text>
          </View>
          <View style={[s.leaveBtn, { backgroundColor: colors.onBrandPrimary }]}>
            <Text style={[s.leaveBtnText, { color: colors.brandPrimary }]}>{t("Me prévenir")}</Text>
          </View>
        </View>
        <View style={s.previewRow}>
          <View style={[s.chip, { backgroundColor: colors.brandHalo }]}>
            <Text style={[s.chipText, { color: colors.brandPrimary }]}>{t("Domicile")}</Text>
          </View>
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Mes lieux")} ›</Text>
          <View style={[s.toggle, { backgroundColor: colors.brandPrimary }]}>
            <View style={s.knob} />
          </View>
        </View>
      </View>

      {/* V11 (maquettes des réglages) : ni sous-titres, ni petites phrases ; la langue et l'accessibilité ont leur page */}
      <Group>
        <MenuRow testID="theme-menu" icon={scheme === "dark" ? "moon" : "sun"} tint={TINT.indigo} label="Thème" value={preference} options={THEMES} onChange={(v) => setThemePreference(v)} />
        <MenuRow
          testID="font-menu"
          icon="type"
          tint={TINT.gray}
          label="Police"
          value={appFont}
          options={APP_FONTS.map((f) => ({ value: f.key, label: f.label }))}
          onChange={(v) => chooseAppFont(v)}
        />
      </Group>

      <Group title="Couleur">
        <View style={s.swatches}>
          {accents.map((a) => {
            const on = a === accent;
            const hex = accentHex(a, scheme);
            const mine = a === "ligne";
            return (
              <Pressable key={a} testID={`accent-${a}`} accessibilityLabel={t(ACCENTS[a].label)} onPress={() => setAccent(a)} style={s.swatchCell} hitSlop={4}>
                <View style={[s.swatchRing, { borderColor: on ? hex : "transparent" }]}>
                  <View style={[s.swatch, mine ? { backgroundColor: g.card, borderWidth: 2, borderColor: hex } : { backgroundColor: hex }]}>
                    {on && !mine ? <Lucide name="check" size={16} color={a === "graphite" && scheme === "dark" ? "#111111" : "#FFFFFF"} /> : null}
                    {mine ? <Text style={[s.mine, { color: hex }]} numberOfLines={1}>{m.profile?.line?.code ?? "•"}</Text> : null}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
        <ToggleRow testID="accent-icons" icon="palette" tint={TINT.purple} label="Pastilles à ma couleur" value={accentIcons} onChange={setAccentIcons} />
      </Group>

      <ProfileColor />

      <Group>
        <IconRow />
      </Group>
    </SubPage>
  );
}

// V12.1 (point 6) : la couleur du rond de profil (sans photo) quitte la page Compte : un réglage à un seul endroit
const AVATAR_COLORS = ["#0A84FF", "#FF2D55", "#FF9500", "#34C759", "#AF52DE", "#30B0C7", "#5856D6", "#1C1C1E"];
function ProfileColor() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const { data: acc } = useAccount();
  if (!acc || acc.avatar) return null;
  const cur = acc.color ?? AVATAR_COLORS[0];
  return (
    <Group title="Couleur de mon profil">
      <View style={s.dots}>
        {AVATAR_COLORS.map((c) => {
          const dark = c === "#1C1C1E" && scheme === "dark";
          return (
            <PressableScale key={c} testID={`account-color-${c}`} onPress={() => updateProfile({ color: c }).catch(() => undefined)} scaleTo={0.85} style={[s.dotRing, cur === c && { borderColor: dark ? colors.muted : c }]}>
              <View style={[s.dot, { backgroundColor: c }, dark && { borderWidth: 1, borderColor: colors.muted }]} />
            </PressableScale>
          );
        })}
      </View>
    </Group>
  );
}

const useStyles = makeStyles((c) => ({
  dots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  dotRing: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  dot: { width: 26, height: 26, borderRadius: 13 },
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
  swatches: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 8, paddingVertical: 12, rowGap: 10 },
  swatchCell: { width: "16.66%", alignItems: "center" },
  swatchRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  swatch: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  mine: { fontFamily: fonts.bold, fontSize: 13 },
}));
