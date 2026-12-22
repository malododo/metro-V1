// Réglages › Apparence. V12 (point 28, maquette page 10, « façon iPhone ») : la page ne garde que le thème — deux
// grandes vignettes Clair / Sombre (la choisie entourée de bleu) et « Automatique » — puis trois lignes : Couleur,
// Police, Icône de l'appli. V13 : la Langue en bas, avec ces lignes-là. Chaque réglage a sa sous-page (couleur.tsx, police-appli.tsx, icone.tsx).
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS } from "@/src/appFonts";
import { Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { IconRow } from "@/src/components/AppRows";
import { useHomeBg } from "@/src/homeBg";
import { getLangPref, LANG_LABEL, langOf, phoneLocale, t, useLang } from "@/src/i18n";
import { isWeb } from "@/src/web";
import { ACCENTS, fonts, makeStyles, setThemePreference, useAppearance, useTheme, fs, radii } from "@/src/theme";

const BLUE = "#0A84FF";

export default function Appearance() {
  const s = useStyles();
  const router = useRouter();
  const { scheme } = useTheme();
  const { accent, appFont, preference } = useAppearance();
  useLang();
  const font = APP_FONTS.find((f) => f.key === appFont) ?? APP_FONTS[0];
  const auto = preference === "auto";
  const homeBg = useHomeBg();

  return (
    <SubPage title="Apparence" testID="settings-appearance">
      <Group title="Thème" footer="En automatique, l’appli suit le thème du téléphone.">
        <View style={s.tiles}>
          <ThemeTile dark={false} on={scheme === "light"} onPress={() => setThemePreference("light")} />
          <ThemeTile dark on={scheme === "dark"} onPress={() => setThemePreference("dark")} />
        </View>
        {/* Automatique coupé : on garde le thème affiché à ce moment-là */}
        <ToggleRow testID="theme-auto" label="Automatique" value={auto} onChange={(v) => setThemePreference(v ? "auto" : scheme)} />
      </Group>

      <Group>
        <Row testID="row-color" icon="palette" tint={TINT.blue} label="Couleur" value={ACCENTS[accent]?.label} onPress={() => router.push("/reglages/couleur" as any)} />
        <Row testID="row-font" icon="type" tint={TINT.gray} label="Police" value={font.label} onPress={() => router.push("/reglages/police-appli" as any)} />
        {/* V14 (maquette « le plan de métro en fond du bleu ») : la seule ligne ajoutée à la page */}
        <Row testID="row-home-bg" icon="map" tint={TINT.teal} label="Fond de l’accueil" value={t(homeBg.mode === "plan" ? "Plan" : "Cercle")} onPress={() => router.push("/reglages/fond-accueil" as any)} />
        {isWeb ? null : <IconRow />}
        <Row testID="row-language" icon="languages" tint={TINT.blue} label="Langue" value={getLangPref() === "auto" ? LANG_LABEL[langOf(phoneLocale())] : LANG_LABEL[getLangPref()]} onPress={() => router.push("/reglages/langue" as any)} />
      </Group>
    </SubPage>
  );
}

// Une vignette : un dégradé bleu (clair ou nuit) avec deux petites cartes de départ, comme l'accueil
function ThemeTile({ dark, on, onPress }: { dark: boolean; on: boolean; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  // des cadres pleins, comme les widgets de l'iPhone (transparents, le bleu passait à travers)
  const card = dark ? "#1C1C24" : "#FFFFFF";
  const bar = dark ? "rgba(235,235,245,0.5)" : "rgba(60,60,67,0.45)";
  const ink = dark ? "#FFFFFF" : "#1C1C1E";
  const label = dark ? "Sombre" : "Clair";
  return (
    <Pressable testID={`theme-${dark ? "dark" : "light"}`} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={t(label)} onPress={onPress} style={s.tileCell}>
      {/* la choisie : un anneau blanc puis bleu, comme sur iPhone */}
      <View style={[s.ringOut, { borderColor: on ? BLUE : "transparent" }]}>
        <View style={[s.ringIn, { borderColor: on ? g.card : "transparent" }]}>
          <LinearGradient
            colors={dark ? ["#2A3A7A", "#16204A", "#0A0E22"] : ["#6FA8FF", "#3D7BFF", "#2B4FD8"]}
            locations={dark ? [0, 0.5, 1] : [0, 0.45, 1]}
            start={{ x: 0.35, y: 0 }}
            end={{ x: 0.65, y: 1 }}
            style={s.tile}
          >
            {[
              { code: "12", color: "#00814F", min: "4 min" },
              { code: "4", color: "#BE418D", min: "9 min" },
            ].map((r) => (
              <View key={r.code} style={[s.mini, dark ? s.miniDark : s.miniLight, { backgroundColor: card }]}>
                <View style={[s.miniBadge, { backgroundColor: r.color }]}>
                  <Text style={s.miniCode}>{r.code}</Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={[s.miniBar, { width: "70%", backgroundColor: bar }]} />
                  <View style={[s.miniBar, { width: "45%", backgroundColor: bar }]} />
                </View>
                <Text style={[s.miniMin, { color: ink }]}>{r.min}</Text>
              </View>
            ))}
          </LinearGradient>
        </View>
      </View>
      <Text style={[s.tileLabel, on ? { color: BLUE, fontFamily: fonts.semibold } : { color: colors.onSurface }]}>{t(label)}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  tiles: { flexDirection: "row", justifyContent: "center", gap: 22, paddingTop: 22, paddingBottom: 18 },
  tileCell: { alignItems: "center" },
  ringOut: { borderRadius: radii.card + 6, borderWidth: 2.5, padding: 0 },
  ringIn: { borderRadius: radii.card + 3.5, borderWidth: 3.5 },
  // la même marge des quatre côtés (12) ; les deux cadres remplissent la vignette, leurs coins suivent les siens (24 − 12)
  tile: { width: 140, height: 126, borderRadius: radii.card, padding: 12, gap: 8 },
  mini: { flex: 1, borderRadius: radii.chip, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 7 },
  miniLight: { shadowColor: "#000028", shadowOpacity: 0.18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  miniDark: { borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.12)" },
  miniBadge: { width: 18, height: 18, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  miniCode: { color: "#FFFFFF", fontFamily: fonts.bold, fontSize: fs.micro },
  miniBar: { height: 4, borderRadius: radii.round },
  miniMin: { fontFamily: fonts.bold, fontSize: fs.text },
  tileLabel: { fontFamily: fonts.regular, fontSize: fs.text, marginTop: 12, color: c.onSurface },
}));
