// V11 (maquettes des réglages, Famille et partage) : une ligne qu'on glisse vers la gauche pour faire apparaître
// « Retirer », comme sur iPhone. Un simple défilement horizontal aimanté (pas de bibliothèque : marche aussi sur le web).
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { Dimensions, Pressable, ScrollView, View } from "react-native";

import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, ink } from "@/src/theme";

const ACTION = 88;

// V14 (point 7) : `icon` — une icône devant le mot (la corbeille de « Supprimer »), `width` — la place du bouton rouge
export function SwipeRow({ children, onRemove, label = "Retirer", testID, icon, width = ACTION }: { children: React.ReactNode; onRemove: () => void; label?: string; testID?: string; icon?: string; width?: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [w, setW] = useState(() => Dimensions.get("window").width - 32); // jamais « sans largeur » : un texte long poussait la ligne hors de sa carte
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} testID={testID}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToOffsets={[0, width]} decelerationRate="fast" bounces={false} disableIntervalMomentum>
        <View style={{ width: w || undefined }}>{children}</View>
        <Pressable testID={testID ? `${testID}-remove` : undefined} accessibilityRole="button" accessibilityLabel={t(label)} onPress={onRemove} style={[s.action, { width, backgroundColor: colors.error }, icon ? { flexDirection: "row", gap: 6 } : null]}>
          {icon ? <Lucide name={icon as any} size={17} color={ink.white} /> : null}
          <Text style={s.actionText}>{t(label)}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  action: { width: ACTION, alignItems: "center", justifyContent: "center" },
  actionText: { fontFamily: fonts.semibold, fontSize: fs.body, color: ink.white },
}));
