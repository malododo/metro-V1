// V11 (règle 14) : une page de réglages montre un libellé, sa valeur et une action. Les explications ne s'étalent plus
// sous chaque groupe : elles attendent derrière ce petit lien « En savoir plus », dans une feuille du bas.
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";

export type LearnItem = { title?: string; text: string };

export function LearnMore({ title, items, testID = "learn-more" }: { title: string; items: LearnItem[]; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable testID={testID} onPress={() => setOpen(true)} hitSlop={8} style={s.link}>
        <Text style={[s.linkText, { color: colors.brandPrimary }]}>{t("En savoir plus")}</Text>
      </Pressable>
      <Sheet visible={open} title={t(title)} onClose={() => setOpen(false)} testID={`${testID}-sheet`}>
        <View style={s.body}>
          {items.map((x, i) => (
            <View key={i} style={s.item}>
              {x.title ? <Text style={s.itemTitle}>{t(x.title)}</Text> : null}
              <Text style={s.itemText}>{t(x.text)}</Text>
            </View>
          ))}
        </View>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  link: { alignSelf: "flex-start", paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  linkText: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18 },
  body: { gap: 18, paddingBottom: 8 },
  item: { gap: 4 },
  itemTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  itemText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted },
}));
