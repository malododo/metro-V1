// Chargement « en ligne de métro » : une rame qui file d'une station à l'autre, et un mot sur ce qui se passe.
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

const TRACK = 200;
const TRAIN = 34;

export function TransitLoader({ label, testID }: { label?: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(250),
        Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    anim.start();
    const t = setInterval(() => setSecs((v) => v + 1), 1000);
    return () => {
      anim.stop();
      clearInterval(t);
    };
  }, [x]);
  const status = label ?? (secs < 3 ? "Connexion…" : secs < 15 ? "Le serveur se réveille…" : "Encore un instant, ça peut prendre une minute");
  return (
    <View style={s.wrap} testID={testID}>
      <View style={{ width: TRACK, height: 24, justifyContent: "center" }}>
        <View style={[s.track, { backgroundColor: colors.border }]} />
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[s.stop, { left: (i * (TRACK - 10)) / 3, borderColor: colors.border, backgroundColor: colors.surface }]} />
        ))}
        <Animated.View
          style={[
            s.train,
            { backgroundColor: colors.brandPrimary, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-TRAIN, TRACK] }) }] },
            { opacity: x.interpolate({ inputRange: [0, 0.08, 0.92, 1], outputRange: [0, 1, 1, 0] }) },
          ]}
        >
          <View style={s.window} />
          <View style={s.window} />
          <View style={s.window} />
        </Animated.View>
      </View>
      <Text style={s.text}>{status}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { alignItems: "center", gap: 18 },
  track: { position: "absolute", left: 0, right: 0, height: 3, borderRadius: radii.round },
  stop: { position: "absolute", width: 10, height: 10, borderRadius: radii.round, borderWidth: 2.5 },
  train: { position: "absolute", width: TRAIN, height: 16, borderRadius: radii.round, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  window: { width: 6, height: 5, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.9)" },
  text: { fontFamily: fonts.medium, fontSize: fs.text, color: c.muted, textAlign: "center" },
}));
