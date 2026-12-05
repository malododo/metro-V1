// Réglages › Apparence. V12 (point 28, maquette page 10, « façon iPhone ») : la page ne garde que le thème — deux
// grandes vignettes Clair / Sombre (la choisie entourée de bleu) et « Automatique » — puis trois lignes : Couleur,
// Police, Icône de l'appli. Chaque réglage a sa sous-page (couleur.tsx, police-appli.tsx, icone.tsx).
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS } from "@/src/appFonts";
import { Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { IconRow } from "@/src/components/AppRows";
import { t, useLang } from "@/src/i18n";
import { ACCENTS, fonts, makeStyles, setThemePreference, useAppearance, useTheme } from "@/src/theme";

const BLUE = "#0A84FF";

export default function Appearance() {
  const s = useStyles();
  const router = useRouter();
  const { scheme } = useTheme();
  const { accent, appFont, preference } = useAppearance();
  useLang();
  const font = APP_FONTS.find((f) => f.key === appFont) ?? APP_FONTS[0];
  const auto = preference === "auto";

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
        <IconRow />
      </Group>
    </SubPage>
  );
}

// Une vignette : un dégradé bleu (clair ou nuit) avec deux petites cartes de départ, comme l'accueil
function ThemeTile({ dark, on, onPress }: { dark: boolean; on: boolean; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  const card = dark ? "rgba(18,18,22,0.78)" : "rgba(255,255,255,0.72)";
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
              <View key={r.code} style={[s.mini, { backgroundColor: card }]}>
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
  ringOut: { borderRadius: 30, borderWidth: 2.5, padding: 0 },
  ringIn: { borderRadius: 27.5, borderWidth: 3.5 },
  tile: { width: 140, height: 126, borderRadius: 24, paddingHorizontal: 11, gap: 8, justifyContent: "center" },
  mini: { borderRadius: 12, paddingHorizontal: 9, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 7 },
  miniBadge: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  miniCode: { color: "#FFFFFF", fontFamily: fonts.bold, fontSize: 10 },
  miniBar: { height: 4, borderRadius: 2 },
  miniMin: { fontFamily: fonts.bold, fontSize: 13 },
  tileLabel: { fontFamily: fonts.regular, fontSize: 15, marginTop: 12, color: c.onSurface },
}));
