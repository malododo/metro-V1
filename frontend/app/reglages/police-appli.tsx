// Réglages › Apparence › Police (la police de l'appli ; celle de l'écran est dans police.tsx). V12 (point 28, maquette
// page 10, écran 3) : en haut une vraie carte de départ écrite dans la police choisie, qui change en direct ; dessous
// la liste des polices, chacune écrite dans sa police, avec sa petite phrase et une coche bleue.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { APP_FONTS, chooseAppFont, loadAllAppFonts } from "@/src/appFonts";
import { Group, SubPage, useGrouped } from "@/src/components/IosList";
import { t, useLang } from "@/src/i18n";
import { AppFont, fonts, makeStyles, useAppearance, useTheme } from "@/src/theme";

const PREFIX: Record<string, string | null> = { inter: "Inter", system: null, manrope: "Manrope", dmsans: "DMSans", nunito: "Nunito", plex: "Plex", outfit: "Outfit", jakarta: "Jakarta", grotesk: "Grotesk", fraunces: "Fraunces" };
const SYSTEM: Record<string, string> = { Regular: "sans-serif", Medium: "sans-serif-medium", SemiBold: "sans-serif-medium", Bold: "sans-serif" };
const fam = (f: string, w: "Regular" | "Medium" | "SemiBold" | "Bold") => (PREFIX[f] ? `${PREFIX[f]}-${w}` : SYSTEM[w]);

export default function AppFontPage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { appFont } = useAppearance();
  useLang();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    loadAllAppFonts().finally(() => setReady(true));
  }, []);
  const f = ready ? appFont : "inter";
  const bold = f === "system" ? { fontWeight: "700" as const } : null;

  return (
    <SubPage title="Police" back="Apparence" testID="settings-app-font">
      {/* l'aperçu : une carte de départ comme sur l'accueil */}
      <View style={[s.card, { backgroundColor: g.card }]} testID="font-preview">
        <View style={s.badge}>
          <Text style={[s.badgeText, { fontFamily: fam(f, "Bold") }, bold]}>12</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.dest, { color: colors.onSurface, fontFamily: fam(f, "SemiBold") }]} numberOfLines={1}>
            Mairie d’Issy
          </Text>
          <Text style={[s.sub, { fontFamily: fam(f, "Regular") }]} numberOfLines={1}>
            {`Abbesses · ${t("partez à")} 12:43`}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={[s.big, { color: colors.onSurface, fontFamily: fam(f, "Bold") }, bold]}>
            4<Text style={[s.unit, { fontFamily: fam(f, "SemiBold") }]}> min</Text>
          </Text>
          <Text style={[s.then, { fontFamily: fam(f, "Regular") }]}>{`${t("puis")} 9 min`}</Text>
        </View>
      </View>

      <Group>
        {APP_FONTS.map((x) => (
          <Pressable
            key={x.key}
            testID={`font-${x.key}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: x.key === appFont }}
            onPress={() => chooseAppFont(x.key as AppFont)}
            style={({ pressed }) => [s.fontRow, pressed && { backgroundColor: colors.surfaceTertiary }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[s.fontName, { color: colors.onSurface, fontFamily: ready ? fam(x.key, "Medium") : fonts.medium }]}>{x.label}</Text>
              <Text style={s.fontSub}>{t(x.sub)}</Text>
            </View>
            <View style={{ width: 22, alignItems: "center" }}>{x.key === appFont ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>
          </Pressable>
        ))}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  card: { marginTop: 6, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  badge: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#00814F", alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#FFFFFF", fontSize: 19 },
  dest: { fontSize: 18, letterSpacing: -0.2 },
  sub: { fontSize: 14, color: "#8E8E93", marginTop: 2 },
  big: { fontSize: 30, letterSpacing: -0.6, lineHeight: 32 },
  unit: { fontSize: 15, letterSpacing: 0 },
  then: { fontSize: 13, color: "#8E8E93", marginTop: 3 },
  fontRow: { flexDirection: "row", alignItems: "center", minHeight: 60, paddingVertical: 8, paddingLeft: 18, paddingRight: 16 },
  fontName: { fontSize: 17 },
  fontSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginTop: 1 },
}));
