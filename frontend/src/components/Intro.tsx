// Ouverture de l'appli (≈ 2 s) : le pictogramme de l'icône choisie, sur sa couleur, et une rame qui file sur la ligne.
// Prend le relais de l'écran de démarrage d'Android, puis s'efface en fondu vers l'accueil.
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Text } from "@/src/components/TText";

import { getIcon, ICON_COLORS, ICON_GLYPHS, iconParts } from "@/src/appIcons";
import { introLine } from "@/src/secrets";
import { ACCENTS, fonts, getAccent, useTheme } from "@/src/theme";

const MIN_MS = 1150;
const TRACK = 168;
const TRAIN = 30;
const GLYPH = 218; // même taille que l'image de l'écran de démarrage : pas de saut entre les deux

export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { colors, scheme } = useTheme();
  const { design, color } = iconParts(getIcon());
  // la couleur choisie dans Apparence (ou celle de l'icône si elle en a une) : jamais un noir imposé
  const bg = color === "nuit" ? ACCENTS[getAccent()][scheme] : ICON_COLORS[color].bg;
  const reveal = useRef(new Animated.Value(0)).current;
  const appear = useRef(new Animated.Value(0)).current;
  const train = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(0)).current;
  const [elapsed, setElapsed] = useState(false);
  const [slow, setSlow] = useState(0);
  const [line] = useState(() => introLine());
  const done = useRef(false);

  useEffect(() => {
    // un disque de couleur qui s'ouvre depuis le centre, puis le pictogramme qui se pose
    Animated.timing(reveal, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    Animated.timing(appear, { toValue: 1, duration: 420, delay: 140, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(train, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(200),
        Animated.timing(train, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    const t0 = setTimeout(() => loop.start(), 120);
    const t = setTimeout(() => setElapsed(true), MIN_MS);
    const s = setInterval(() => setSlow((v) => v + 1), 1000);
    return () => {
      clearTimeout(t0);
      clearTimeout(t);
      clearInterval(s);
      loop.stop();
    };
  }, [appear, train, reveal]);

  useEffect(() => {
    if (!ready || !elapsed || done.current) return;
    done.current = true;
    // sortie : le pictogramme s'envole un peu, la couleur se retire vers le haut et dévoile l'accueil
    Animated.timing(out, { toValue: 1, duration: 380, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(() => onDone());
  }, [ready, elapsed, out, onDone]);

  const status = slow < 2 ? line : slow < 15 ? "Le serveur se réveille…" : "Encore un instant, ça peut prendre une minute";
  return (
    <View style={[st.root, { backgroundColor: colors.surface }]} testID="boot-loading">
      <Animated.View
        style={[
          st.fill,
          {
            opacity: out.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0.9, 0] }),
            transform: [{ translateY: out.interpolate({ inputRange: [0, 1], outputRange: [0, -60] }) }],
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[st.disc, { backgroundColor: bg, transform: [{ scale: reveal.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }] }]}
        />
        <Animated.View
          style={{
            opacity: appear,
            transform: [{ scale: Animated.add(appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }), out.interpolate({ inputRange: [0, 1], outputRange: [0, 0.25] })) }],
          }}
        >
          <Image source={ICON_GLYPHS[design]} style={{ width: GLYPH, height: GLYPH }} contentFit="contain" />
        </Animated.View>
        <Animated.View style={[st.bottom, { opacity: appear }]}>
          <View style={{ width: TRACK, height: 16, justifyContent: "center" }}>
            <View style={st.track} />
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[st.stop, { left: (i * (TRACK - 8)) / 3, backgroundColor: bg }]} />
            ))}
            <Animated.View
              style={[
                st.train,
                { transform: [{ translateX: train.interpolate({ inputRange: [0, 1], outputRange: [-TRAIN, TRACK] }) }] },
                { opacity: train.interpolate({ inputRange: [0, 0.1, 0.9, 1], outputRange: [0, 1, 1, 0] }) },
              ]}
            />
          </View>
          <Text style={[st.name, { fontFamily: fonts.semibold }]}>Quai d’heure</Text>
          <Text style={[st.line, { fontFamily: fonts.regular }]}>{status}</Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  disc: { position: "absolute", width: 2400, height: 2400, borderRadius: 1200, top: "50%", left: "50%", marginLeft: -1200, marginTop: -1200 },
  bottom: { position: "absolute", bottom: 86, alignItems: "center", gap: 10 },
  track: { position: "absolute", left: 0, right: 0, height: 2, borderRadius: 1, backgroundColor: "rgba(255,255,255,0.35)" },
  stop: { position: "absolute", width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: "rgba(255,255,255,0.6)" },
  train: { position: "absolute", width: TRAIN, height: 8, borderRadius: 4, backgroundColor: "#FFFFFF" },
  name: { marginTop: 8, fontSize: 17, color: "#FFFFFF", letterSpacing: -0.2 },
  line: { fontSize: 14, color: "rgba(255,255,255,0.7)" },
});
