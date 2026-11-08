import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isPinError, joinDevice, useDevice } from "@/src/api";
import { PinPad } from "@/src/components/PinPad";
import { QrScanner } from "@/src/components/QrScanner";
import { Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { startDraft } from "@/src/draft";
import { fonts, makeStyles } from "@/src/theme";

export default function Welcome() {
  const s = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data } = useDevice();
  const fade = useRef(new Animated.Value(0)).current;
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [needPin, setNeedPin] = useState<string | null>(null);
  const [pinErr, setPinErr] = useState<string | null>(null);

  // Deuxième téléphone de la famille : on scanne le QR code affiché par l'objet (trois appuis sur son bouton)
  const join = async (code: string, pin = "") => {
    try {
      await joinDevice(code, "Moi", pin);
      setNeedPin(null);
      router.replace("/");
      return true;
    } catch (e) {
      if (isPinError(e)) {
        if (pin) setPinErr((e as any).locked ? "Trop d’essais. Réessayez dans 10 minutes." : "Code incorrect");
        setNeedPin(code);
        return false;
      }
      setMsg("Écran introuvable. Réessayez.");
      return false;
    }
  };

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
        <Pressable testID="welcome-join" onPress={() => setScan(true)} style={s.join} hitSlop={8}>
          <Text style={s.joinText}>{msg ?? "Rejoindre l’écran d’un proche"}</Text>
        </Pressable>
      </View>
      <QrScanner visible={scan} onClose={() => setScan(false)} onCode={(code) => { setScan(false); join(code); }} />
      <Sheet visible={!!needPin} title="" onClose={() => setNeedPin(null)}>
        <View style={{ paddingBottom: 12 }}>
          <PinPad title="Code de l’écran" sub="Cet écran est protégé par un code à 4 chiffres." error={pinErr} onDone={(pin) => join(needPin ?? "", pin)} />
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  message: { flex: 1, justifyContent: "center", paddingHorizontal: 32, gap: 16 },
  name: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -1, color: c.onSurface },
  tagline: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 26, color: c.muted },
  actions: { paddingHorizontal: 24, paddingTop: 14, gap: 6 },
  join: { alignSelf: "center", paddingVertical: 12 },
  joinText: { fontFamily: fonts.regular, fontSize: 16, color: c.brandPrimary },
}));
