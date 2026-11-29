// V11 (maquettes des réglages, Famille et partage) : une ligne qu'on glisse vers la gauche pour faire apparaître
// « Retirer », comme sur iPhone. Un simple défilement horizontal aimanté (pas de bibliothèque : marche aussi sur le web).
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const ACTION = 88;

export function SwipeRow({ children, onRemove, label = "Retirer", testID }: { children: React.ReactNode; onRemove: () => void; label?: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} testID={testID}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToOffsets={[0, ACTION]} decelerationRate="fast" bounces={false} disableIntervalMomentum>
        <View style={{ width: w || undefined }}>{children}</View>
        <Pressable testID={testID ? `${testID}-remove` : undefined} accessibilityRole="button" accessibilityLabel={t(label)} onPress={onRemove} style={[s.action, { backgroundColor: colors.error }]}>
          <Text style={s.actionText}>{t(label)}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  action: { width: ACTION, alignItems: "center", justifyContent: "center" },
  actionText: { fontFamily: fonts.semibold, fontSize: 17, color: "#FFFFFF" },
}));
