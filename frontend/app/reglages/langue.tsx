// Réglages › Langue (7.0, treize langues en 8.0, vingt-trois en 10.0) : neuf langues, c'était trop pour un petit menu. Une page à part, comme sur iPhone : chaque
// langue écrite dans sa propre langue (on la reconnaît même sans la lire), son nom dans la langue actuelle dessous, une
// coche. Le changement est immédiat, toute l'appli suit.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, Text as RNText, View } from "react-native";

import { Group, SubPage } from "@/src/components/IosList";
import { getLangPref, LANG_LABEL, LangPref, langOf, phoneLocale, setLangPref, t, useLang } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";

// le nom de chaque langue, en français (traduit dans la langue choisie)
const NAME_FR: Record<Exclude<LangPref, "auto">, string> = {
  fr: "Français", en: "Anglais", es: "Espagnol", pt: "Portugais (Brésil)", it: "Italien", de: "Allemand", ru: "Russe", hi: "Hindi", zh: "Chinois",
  nl: "Néerlandais", tr: "Turc", ja: "Japonais", ko: "Coréen",
  pl: "Polonais", uk: "Ukrainien", sv: "Suédois", da: "Danois", nb: "Norvégien", fi: "Finnois", cs: "Tchèque", ro: "Roumain", ca: "Catalan", el: "Grec",
};
// 10.0 : 23 langues, les voisines ensemble (latines, germaniques et nordiques, slaves, puis les autres alphabets)
const ORDER: Exclude<LangPref, "auto">[] = ["fr", "en", "es", "ca", "pt", "it", "ro", "de", "nl", "sv", "da", "nb", "fi", "pl", "cs", "tr", "el", "uk", "ru", "hi", "zh", "ja", "ko"];

export default function Language() {
  useLang();
  const s = useStyles();
  const { colors } = useTheme();
  const pref = getLangPref();
  const pick = (p: LangPref) => {
    if (p === pref) return;
    haptic("select");
    (globalThis as any).__afterLang = "/reglages/langue"; // l'appli se redessine : on revient ici
    setLangPref(p);
  };
  const Item = ({ k, title, sub }: { k: LangPref; title: string; sub?: string }) => {
    const on = pref === k;
    return (
      <Pressable testID={`lang-${k}`} onPress={() => pick(k)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={{ flex: 1, gap: 2 }}>
          {/* le nom natif n'est pas traduit : on le garde tel quel */}
          <RNText style={[s.title, on && { color: colors.brandPrimary }]}>{title}</RNText>
          {sub ? <RNText style={s.sub}>{sub}</RNText> : null}
        </View>
        {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
      </Pressable>
    );
  };
  return (
    <SubPage title="Langue" back="Apparence et langue" testID="settings-language">
      {/* V11 (D10, maquette « langue-v11 ») : par défaut, comme le téléphone ; la langue réelle dessous */}
      <Group>
        <Item k="auto" title={t("Comme le téléphone")} sub={LANG_LABEL[langOf(phoneLocale())]} />
      </Group>
      <Group title="Choisir une autre langue" footer="Change les textes de l’appli. Les lignes et les pays couverts restent les mêmes ; l’écran de l’objet garde le français.">
        {ORDER.map((k) => {
          const native = LANG_LABEL[k];
          const here = t(NAME_FR[k]);
          return <Item key={k} k={k} title={native} sub={here !== native ? here : undefined} />;
        })}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 56, paddingVertical: 9 },
  title: { fontFamily: fonts.medium, fontSize: 17, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
}));
