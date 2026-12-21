// Réglages › Langue (7.0, treize langues en 8.0, vingt-trois en 10.0) : neuf langues, c'était trop pour un petit menu. Une page à part, comme sur iPhone : chaque
// langue écrite dans sa propre langue (on la reconnaît même sans la lire), son nom dans la langue actuelle dessous, une
// coche. Le changement est immédiat, toute l'appli suit.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, Text as RNText, View } from "react-native";

import { Group, SubPage } from "@/src/components/IosList";
import { getLangPref, LANG_LABEL, LangPref, langOf, phoneLocale, setLangPref, t, useLang } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";
import { haptic } from "@/src/a11y";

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
  // V11 (maquettes des réglages) : une ligne, un nom ; la langue du téléphone en valeur à droite, sans sous-titre
  const Item = ({ k, title, value }: { k: LangPref; title: string; value?: string }) => {
    const on = pref === k;
    return (
      <Pressable testID={`lang-${k}`} onPress={() => pick(k)} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
        <View style={{ flex: 1 }}>
          {/* le nom natif n'est pas traduit : on le garde tel quel */}
          <RNText style={[s.title, on && { color: colors.brandPrimary }]}>{title}</RNText>
        </View>
        {value ? <RNText style={s.value}>{value}</RNText> : null}
        {on ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}
      </Pressable>
    );
  };
  return (
    <SubPage title="Langue" back="Réglages" testID="settings-language">
      {/* V11 (D10, maquette « langue-v11 ») : par défaut, comme le téléphone ; la langue réelle dessous */}
      <Group>
        <Item k="auto" title={t("Comme le téléphone")} value={LANG_LABEL[langOf(phoneLocale())]} />
      </Group>
      <Group title="Autres langues">
        {ORDER.map((k) => (
          <Item key={k} k={k} title={LANG_LABEL[k]} />
        ))}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 48, paddingVertical: 9 },
  title: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  value: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
}));
