// La carte « relier » (agenda, mails, messages, tâches) : une icône, ce que ça fait en une phrase, trois points
// (avec leur icône), un grand bouton, et en petit les applis concernées. Quand c'est relié, LinkSteps montre où l'on
// en est (les étapes faites cochées), comme l'appairage d'un appareil.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { View } from "react-native";

import { Embedded, Group, Row, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export function LinkHero({ icon, tint, title, text, points, cta, onPress, busy, foot, testID, alt }: {
  icon: string;
  tint: string;
  title: string;
  text: string;
  points: { icon: string; title: string; text: string }[];
  cta: string;
  onPress: () => void;
  busy?: boolean;
  foot?: string;
  testID?: string;
  alt?: { label: string; onPress: () => void; testID?: string }; // une autre façon de relier, plus discrète
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  // V10 : posée dans une page réunie (ex. Tâches dans Agenda), la carte devient une simple ligne « Relier »
  if (React.useContext(Embedded))
    return (
      <Group footer={text}>
        <Row testID={testID} icon={icon} tint={tint} label={cta} value={busy ? "…" : undefined} onPress={onPress} />
        {alt ? <Row testID={alt.testID} label={alt.label} onPress={alt.onPress} /> : null}
      </Group>
    );
  return (
    <View style={[s.hero, { backgroundColor: g.card }]}>
      <View style={[s.heroIcon, { backgroundColor: tint }]}>
        <Lucide name={icon as any} size={32} color={ink.white} />
      </View>
      <Text style={s.heroTitle}>{t(title)}</Text>
      <Text style={s.heroText}>{t(text)}</Text>
      <View style={s.features}>
        {points.map((p) => (
          <View key={p.title} style={s.feature}>
            <Lucide name={p.icon as any} size={22} color={colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={s.featureTitle}>{t(p.title)}</Text>
              <Text style={s.featureText}>{t(p.text)}</Text>
            </View>
          </View>
        ))}
      </View>
      <PrimaryButton testID={testID ?? "link-hero-cta"} label={t(cta)} loading={busy} onPress={onPress} />
      {alt ? (
        <Text onPress={alt.onPress} testID={alt.testID} style={[s.heroAlt, { color: colors.brandPrimary }]} suppressHighlighting>
          {t(alt.label)}
        </Text>
      ) : null}
      {foot ? <Text style={s.heroNote}>{t(foot)}</Text> : null}
    </View>
  );
}

// Les étapes d'un lien (« Autoriser l'accès », « Relié ») : faites, en cours, à venir
export function LinkSteps({ steps }: { steps: { label: string; sub?: string; done: boolean; action?: string; onPress?: () => void }[] }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const cur = steps.findIndex((x) => !x.done);
  return (
    <View style={[s.steps, { backgroundColor: g.card }]}>
      {steps.map((st, i) => {
        const now = i === cur;
        return (
          <View key={st.label} style={s.step}>
            <View style={[s.dot, { backgroundColor: st.done ? colors.success : now ? colors.brandPrimary : g.page }]}>
              {st.done ? <Lucide name="check" size={14} color={ink.white} /> : <Text style={[s.dotText, { color: now ? ink.white : colors.muted }]}>{i + 1}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.stepLabel, !st.done && !now && { color: colors.muted }]}>{t(st.label)}</Text>
              {st.sub ? <Text style={s.stepSub}>{t(st.sub)}</Text> : null}
            </View>
            {now && st.action && st.onPress ? (
              <Text onPress={st.onPress} style={[s.stepAction, { color: colors.brandPrimary }]} suppressHighlighting>
                {t(st.action)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: radii.card, padding: 20, gap: 14, alignItems: "stretch" },
  heroIcon: { alignSelf: "center", width: 64, height: 64, borderRadius: radii.tile, alignItems: "center", justifyContent: "center", marginTop: 4 },
  heroTitle: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.5, color: c.onSurface, textAlign: "center" },
  heroText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, textAlign: "center" },
  heroAlt: { fontFamily: fonts.semibold, fontSize: fs.text, textAlign: "center", paddingVertical: 12 },
  heroNote: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted, textAlign: "center" },
  features: { gap: 14, paddingVertical: 6 },
  feature: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  featureTitle: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  featureText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  steps: { marginTop: 20, borderRadius: radii.tile, paddingHorizontal: 16, paddingVertical: 6 },
  step: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11 },
  dot: { width: 26, height: 26, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  dotText: { fontFamily: fonts.semibold, fontSize: fs.small },
  stepLabel: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  stepSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  stepAction: { fontFamily: fonts.semibold, fontSize: fs.text },
}));
