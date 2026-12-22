// Réglages › Apparence › Couleur. V12 (point 28, maquette page 10, écran 2) : l'aperçu en haut change en direct, les 11
// couleurs avec leur nom (4 par ligne), « Pastilles à ma couleur ». La couleur de mon rond est seulement dans Compte › Moi (elle était en double ici).
import Lucide from "@react-native-vector-icons/lucide";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { Group, SubPage, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Toggle } from "@/src/components/ui";
import { t, useLang } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";
import { useGold } from "@/src/secrets";
import { Accent, accentHex, ACCENTS, fonts, makeStyles, setAccent, setAccentIcons, useAppearance, useTheme, fs, radii, ink } from "@/src/theme";

export default function ColorPage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const { accent, accentIcons } = useAppearance();
  useLang();
  const m = useMetro();
  const gold = useGold();
  const accents = (Object.keys(ACCENTS) as Accent[]).filter((a) => !ACCENTS[a].secret || gold);

  return (
    <SubPage title="Couleur" back="Apparence" testID="settings-color">
      {/* l'aperçu : une carte de l'accueil dans la couleur choisie */}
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
            <Text style={[s.chipText, { color: colors.brandPrimary }]}>{t("Domicile")}</Text>
          </View>
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Mes lieux")} ›</Text>
          <View pointerEvents="none">
            <Toggle label="Aperçu" testID="preview-toggle" value onChange={() => undefined} />
          </View>
        </View>
      </View>

      <Group title="Couleur de l’appli" footer="Les pastilles des réglages peuvent aussi prendre votre couleur. « Ma ligne » prend celle de votre ligne.">
        <View style={s.grid}>
          {accents.map((a) => {
            const on = a === accent;
            const hex = accentHex(a, scheme);
            const mine = a === "ligne";
            return (
              <Pressable key={a} testID={`accent-${a}`} accessibilityLabel={t(ACCENTS[a].label)} accessibilityState={{ selected: on }} onPress={() => setAccent(a)} style={s.cell} hitSlop={4}>
                <View style={[s.ring, { borderColor: on ? hex : "transparent" }]}>
                  <View style={[s.swatch, mine ? { borderWidth: 2.5, borderColor: hex } : { backgroundColor: hex }]}>
                    {on && !mine ? <Lucide name="check" size={16} color={a === "graphite" && scheme === "dark" ? "#111111" : ink.white} /> : null}
                    {mine ? <Text style={[s.mine, { color: hex }]} numberOfLines={1}>{m.profile?.line?.code ?? "•"}</Text> : null}
                  </View>
                </View>
                <Text style={[s.name, on ? { color: colors.onSurface, fontFamily: fonts.semibold } : null]} numberOfLines={1}>
                  {t(ACCENTS[a].label)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <ToggleRow testID="accent-icons" label="Pastilles à ma couleur" value={accentIcons} onChange={setAccentIcons} />
      </Group>

    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { marginTop: 6, borderRadius: radii.card, padding: 14, gap: 12 },
  leave: { borderRadius: radii.card, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  leaveTitle: { fontFamily: fonts.semibold, fontSize: fs.body },
  leaveSub: { fontFamily: fonts.regular, fontSize: fs.small, opacity: 0.85 },
  leaveBtn: { borderRadius: radii.round, paddingHorizontal: 12, height: 30, justifyContent: "center" },
  leaveBtnText: { fontFamily: fonts.semibold, fontSize: fs.text },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  chip: { borderRadius: radii.round, paddingHorizontal: 11, height: 28, justifyContent: "center" },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.text },
  link: { flex: 1, fontFamily: fonts.semibold, fontSize: fs.body },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 6, paddingTop: 16, paddingBottom: 14, rowGap: 12 },
  cell: { width: "25%", alignItems: "center" },
  ring: { width: 44, height: 44, borderRadius: radii.round, borderWidth: 2.5, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  swatch: { width: 34, height: 34, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  mine: { fontFamily: fonts.bold, fontSize: fs.text },
  name: { fontFamily: fonts.regular, fontSize: fs.small, color: ink.gray },
}));
