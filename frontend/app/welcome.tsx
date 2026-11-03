import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { Animated, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useDevice } from "@/src/api";
import { PrimaryButton } from "@/src/components/ui";
import { startDraft } from "@/src/draft";
import { fonts, makeStyles } from "@/src/theme";

export default function Welcome() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data } = useDevice();
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 500, useNativeDriver: true }).start();
  }, [fade]);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]} testID="welcome-screen">
      <Animated.View
        style={[
          s.message,
          { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
        ]}
      >
        <Text style={s.name} testID="welcome-app-name">
          Quai d’heure
        </Text>
        <Text style={s.tagline}>Arrivez sur le quai pile à l’heure.</Text>
      </Animated.View>
      <View style={[s.actions, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>
        <PrimaryButton
          testID="welcome-get-started-button"
          label="Commencer"
          onPress={() => {
            startDraft("home", data?.profiles.home);
            router.push("/setup/address?profile=home");
          }}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  message: { flex: 1, justifyContent: "center", paddingHorizontal: 32, gap: 16 },
  name: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -1, color: c.onSurface },
  tagline: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 26, color: c.muted },
  actions: { paddingHorizontal: 24, paddingTop: 14 },
}));
