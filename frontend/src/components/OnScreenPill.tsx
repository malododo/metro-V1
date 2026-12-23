// V14 (EDIT-03, maquette C) : « ✓ Sur mesure est à l'écran » : la confirmation, en bas de la page où l'on revient. Elle
// s'annonce avant de changer de page, et la page suivante la montre deux secondes et demie.
import Lucide from "@react-native-vector-icons/lucide";
import { useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { DUR, EASE } from "@/src/motion";
import { fonts, fs, ink, makeStyles, radii } from "@/src/theme";

let waiting: string | null = null;
let show: ((s: string) => void) | null = null;
/** Le texte (français) à montrer : tout de suite si une pastille est à l'écran, sinon sur la page où l'on arrive. */
export function announce(text: string, now = false) {
  if (now && show) show(text);
  else waiting = text;
}

export function OnScreenPill() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState<string | null>(null);
  const a = useRef(new Animated.Value(0)).current;
  useFocusEffect(
    useCallback(() => {
      show = setText;
      const id = setTimeout(() => {
        if (waiting) setText(waiting);
        waiting = null;
      }, 250);
      return () => {
        clearTimeout(id);
        if (show === setText) show = null;
      };
    }, []),
  );
  useEffect(() => {
    if (!text) return;
    Animated.timing(a, { toValue: 1, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start();
    const id = setTimeout(() => Animated.timing(a, { toValue: 0, duration: DUR.small, useNativeDriver: true }).start(() => setText(null)), 2500);
    return () => clearTimeout(id);
  }, [text, a]);
  if (!text) return null;
  return (
    <View pointerEvents="none" style={[s.wrap, { bottom: insets.bottom + 28 }]}>
      <Animated.View style={[s.pill, { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]} testID="on-screen-pill" accessibilityLiveRegion="polite">
        <Lucide name="check" size={19} color={ink.white} />
        <Text style={s.text} numberOfLines={1}>{t(text)}</Text>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderRadius: radii.round, paddingHorizontal: 20, backgroundColor: ink.nightCard },
  text: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: fs.body, color: ink.white },
}));
