// La police et la taille des textes de l'objet (V10 : sur la page Affichage, plus de sous-page Police) : les polices
// en cartes qu'on fait défiler, la taille sur 6 crans, « Chiffres plus gras ». Seulement les polices que l'objet sait
// dessiner : chaque carte montre la police de l'appli la plus proche.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, StyleSheet } from "react-native";

import { SCREEN_FONTS, ScreenFont, textStep } from "@/src/api";
import { Group, TINT, ToggleRow } from "@/src/components/IosList";
import { StepSlider } from "@/src/components/StepSlider";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { loadAppFont } from "@/src/appFonts";
import { fonts, inkFamily, makeStyles, useTheme, fs } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";


/** V12.1 (point 5) : `onLight` allume en orange, sur l'aperçu au-dessus, ce que le choix change */
export function FontPicker({ onLight }: { onLight?: (text: string, y?: number) => void } = {}) {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const d = m.device;
  // 13.0.1 : une police retirée est montrée comme Helvetica (celle que l'objet dessine maintenant)
  const font = SCREEN_FONTS.some((x) => x.value === d?.screen_font) ? d!.screen_font! : "helvetica";
  // la carte « Moderne » montre Manrope, chargée à la demande (sinon le téléphone mettrait sa police)
  const [, setReady] = React.useState(0);
  React.useEffect(() => {
    loadAppFont("manrope").then(() => setReady(1)).catch(() => undefined);
  }, []);
  const step = textStep(d?.text_step, d?.screen_text);
  const setFont = (f: ScreenFont) => {
    haptic("select");
    m.patchDevice({ screen_font: f }, { screen_font: f });
    const label = SCREEN_FONTS.find((x) => x.value === f)?.label;
    if (label) onLight?.(`${t("Police")} : ${t(label)}`, 0.45);
  };
  const setStep = (v: number) => {
    m.patchDevice({ text_step: v, screen_text: v >= 5 ? "grand" : "normal" }, { text_step: v });
    onLight?.(t("La taille de tout le texte"), 0.45);
  };
  // V11 (maquettes des réglages, Aspect › Texte) : les neuf polices en liste, chacune écrite dans sa police, une coche ;
  // puis la taille et les chiffres plus gras, sans petites phrases
  return (
    <>
      <Group title="Police" testID="font-cards">
        {SCREEN_FONTS.map((f, i) => {
          const on = f.value === font;
          const [regular, bold] = inkFamily(f.value);
          const generic = bold === "serif" || bold === "monospace" || bold === "sans-serif";
          return (
            <Pressable
              key={f.value}
              testID={`font-${f.value}`}
              onPress={() => setFont(f.value)}
              style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }, pressed && { backgroundColor: colors.surfaceTertiary }]}
            >
              <Text style={[s.aa, { fontFamily: bold, color: colors.onSurface }, generic ? { fontWeight: "700" } : null]}>Aa</Text>
              <Text style={[s.name, { fontFamily: regular === "Inter-Regular" ? fonts.regular : regular }]} numberOfLines={1}>{t(f.label)}</Text>
              {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
            </Pressable>
          );
        })}
      </Group>

      <Group title="Taille">
        <StepSlider testID="font-size" label={t("Taille du texte")} value={step} steps={6} onChange={setStep} />
        <ToggleRow testID="font-bold-digits" icon="bold" tint={TINT.gray} label="Chiffres plus gras" value={!!d?.bold_digits} onChange={(v) => (m.patchDevice({ bold_digits: v }, { bold_digits: v }), onLight?.(v ? t("Les minutes, plus grasses") : t("Les minutes, normales"), 0.4))} />
      </Group>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16 },
  aa: { width: 34, fontSize: fs.heading },
  name: { flex: 1, fontSize: fs.body, color: c.onSurface },
}));
