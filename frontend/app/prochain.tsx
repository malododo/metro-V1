// 10.0 (Labo, « Ok Google, prochain métro ») : la réponse en une page, quand l'Assistant ne sait pas montrer le widget
// « Prochain départ » dans sa propre réponse (plugins/app-actions.js), ou depuis le raccourci « Prochain métro » de
// l'icône (frontend://prochain). Les trois prochains départs suivis, en grand, lus aussi au lecteur d'écran ; un bouton
// pour ouvrir l'appli, sinon rien d'autre.
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { AccessibilityInfo, Pressable, ScrollView, View } from "react-native";

import { departureSentence, useA11y } from "@/src/a11y";
import { Rolling } from "@/src/components/Rolling";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function Prochain() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const m = useMetro();
  const [a11y] = useA11y();
  const entries = (m.v?.transit ?? [])
    .filter((e) => e.visible !== false && e.state === "ok" && e.minutes != null)
    .sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0)) // le plus proche d'abord
    .slice(0, 3);
  const first = entries[0];
  const say = first
    ? t(`Prochain ${first.line.code} à ${first.station} dans ${first.minutes} min`)
    : m.v
      ? t("Pas de départ à venir pour vos lignes.")
      : "";
  useEffect(() => {
    if (say) AccessibilityInfo.announceForAccessibility(say);
  }, [say]);

  return (
    <ScrollView style={{ backgroundColor: colors.surface }} contentContainerStyle={s.page} testID="next-page">
      <Text style={s.brand}>OptiGo</Text>
      <Text style={s.title}>{t("Prochain départ")}</Text>
      {!m.v ? <Text style={s.muted}>{t("Chargement…")}</Text> : !entries.length ? <Text style={s.muted}>{say}</Text> : null}
      {entries.map((e, i) => (
        <View
          key={e.id}
          style={[s.card, { backgroundColor: colors.surfaceSecondary }, i === 0 && s.cardFirst]}
          testID={`next-${i}`}
          accessible={a11y.speak}
          accessibilityLabel={a11y.speak ? departureSentence(e.line.code, e.station, e.minutes, e.destination || e.direction) : undefined}
        >
          <LineBadge line={e.line} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.station} numberOfLines={1}>{e.station}</Text>
            <Text style={s.muted} numberOfLines={1}>{e.destination || e.direction ? `→ ${e.destination || e.direction}` : ""}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Rolling value={e.minutes === 0 ? t("à quai") : `${e.minutes} min`} style={[s.min, i === 0 && s.minFirst]} />
            {e.time ? <Text style={s.muted}>{e.time}</Text> : null}
          </View>
        </View>
      ))}
      <Pressable testID="next-open" onPress={() => router.replace("/dashboard")} style={[s.open, { backgroundColor: colors.brandPrimary }]} accessibilityRole="button">
        <Text style={[s.openText, { color: colors.onBrandPrimary }]}>{t("Ouvrir OptiGo")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: 20, paddingTop: 64, gap: 12 },
  brand: { fontFamily: fonts.medium, fontSize: fs.text, color: c.muted },
  title: { fontFamily: fonts.bold, fontSize: fs.hero, letterSpacing: -0.6, color: c.onSurface, marginBottom: 6 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radii.card, padding: 16 },
  cardFirst: { paddingVertical: 22 },
  station: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  muted: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  min: { fontFamily: fonts.semibold, fontSize: fs.title, color: c.onSurface, fontVariant: ["tabular-nums"] },
  minFirst: { fontSize: fs.hero, letterSpacing: -0.5 },
  open: { marginTop: 18, height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  openText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
