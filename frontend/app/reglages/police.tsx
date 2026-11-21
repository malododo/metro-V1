// Réglages de l'écran › Écran › Police (10.0) : un vrai aperçu de l'écran en haut, les polices en cartes qu'on fait
// défiler, la taille du texte sur un curseur à 6 crans et « Chiffres plus gras ». Seulement les polices que l'objet sait
// dessiner (ses polices u8g2) : chaque carte montre la police de l'appli la plus proche. La taille ne charge aucune
// police de plus dans l'objet : chaque cran donne aux trois textes l'une des trois tailles de la police (14, 18, 24 px).
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SCREEN_FONTS, ScreenFont, textStep } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { StepSlider } from "@/src/components/StepSlider";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { loadAppFont } from "@/src/appFonts";
import { fonts, inkFamily, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const STEP_LABEL = ["Très compacte", "Compacte", "D’origine", "Plus grande", "Grande", "Très grande"];

const CARD_W = 112, CARD_GAP = 10;

export default function FontSettings() {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const d = m.device;
  const font = d?.screen_font ?? "helvetica";
  // la carte « Moderne » montre Manrope, chargée à la demande (sinon le téléphone mettrait sa police)
  const [, setReady] = React.useState(0);
  React.useEffect(() => {
    loadAppFont("manrope").then(() => setReady(1)).catch(() => undefined);
  }, []);
  // la police choisie est visible en arrivant (les cartes défilent jusqu'à elle)
  const at = Math.max(0, SCREEN_FONTS.findIndex((f) => f.value === font));
  const start = React.useRef(Math.max(0, at * (CARD_W + CARD_GAP) - CARD_W)).current;
  const cards = React.useRef<ScrollView>(null);
  const step = textStep(d?.text_step, d?.screen_text);
  const setFont = (f: ScreenFont) => {
    Haptics.selectionAsync().catch(() => undefined);
    m.patchDevice({ screen_font: f }, { screen_font: f });
  };
  const setStep = (v: number) => m.patchDevice({ text_step: v, screen_text: v >= 5 ? "grand" : "normal" }, { text_step: v });
  return (
    <SubPage title="Police" back="Écran" testID="settings-font" lead="La police et la taille des textes sur l’objet.">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v ? { ...m.v, display_mode: "transport" } : undefined} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      {/* les polices en cartes qu'on fait défiler */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.cards} testID="font-cards" style={{ marginHorizontal: -16 }} ref={cards} onLayout={() => cards.current?.scrollTo({ x: start, y: 0, animated: false })}>
        {SCREEN_FONTS.map((f) => {
          const on = f.value === font;
          const [regular, bold] = inkFamily(f.value);
          const generic = bold === "serif" || bold === "monospace" || bold === "sans-serif";
          return (
            <Pressable
              key={f.value}
              testID={`font-${f.value}`}
              onPress={() => setFont(f.value)}
              style={({ pressed }) => [s.card, { backgroundColor: colors.surface, borderColor: on ? colors.brandPrimary : "transparent", opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[s.aa, { fontFamily: bold, color: colors.onSurface }, generic ? { fontWeight: "700" } : null]}>Aa</Text>
              {on ? <View style={[s.check, { backgroundColor: colors.brandPrimary }]}><Lucide name="check" size={13} color={colors.onBrandPrimary} /></View> : null}
              <Text style={[s.name, { fontFamily: regular === "Inter-Regular" ? fonts.medium : regular, color: on ? colors.brandPrimary : colors.onSurface }]} numberOfLines={1}>{t(f.label)}</Text>
              <Text style={s.sub} numberOfLines={1}>{t(f.sub)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Group title="Taille" footer={`${t(STEP_LABEL[step - 1])}${step === 3 ? "" : ` (${step > 3 ? "+" : "−"}${Math.abs(step - 3)})`}. ${t("Les grands chiffres gardent leur taille : ils prennent toujours toute la place de leur case.")}`}>
        <StepSlider testID="font-size" label={t("Taille du texte")} value={step} steps={6} onChange={setStep} />
      </Group>

      <Group footer="Les minutes et les grands chiffres des cases, un peu plus épais pour se lire de loin. Les cadrans de l’Horloge ont leur propre épaisseur.">
        <ToggleRow testID="font-bold-digits" icon="bold" tint={TINT.gray} label="Chiffres plus gras" value={!!d?.bold_digits} onChange={(v) => m.patchDevice({ bold_digits: v }, { bold_digits: v })} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  cards: { gap: CARD_GAP, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 4 },
  card: { width: CARD_W, borderRadius: 22, borderWidth: 2, paddingVertical: 14, paddingHorizontal: 10, alignItems: "center", gap: 2 },
  check: { position: "absolute", top: 8, right: 8, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  aa: { fontSize: 34, lineHeight: 42 },
  name: { fontSize: 14, marginTop: 4 },
  sub: { fontFamily: fonts.regular, fontSize: 11.5, color: c.muted },
}));
