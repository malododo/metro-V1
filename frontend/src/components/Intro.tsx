// Ouverture de l'appli (≈ 2 s) : le pictogramme de l'icône choisie, sur sa couleur, et une rame qui file sur la ligne.
// Prend le relais de l'écran de démarrage d'Android, puis s'efface en fondu vers l'accueil.
// 5.0 : chaque icône a son entrée — l'horloge du quai tourne jusqu'à l'heure, la rame arrive en gare, le ticket est
// poinçonné, la ligne se trace, la pastille « M » s'allume, l'afficheur clignote avant de se fixer. L'animation attend
// que l'image soit prête (plus d'icône qui apparaît d'un coup après coup).
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Text } from "@/src/components/TText";

import { getIcon, ICON_COLORS, IconDesign, iconGlyph, iconParts } from "@/src/appIcons";
import { introLine } from "@/src/secrets";
import { ACCENTS, fonts, getAccent, useTheme, fs, radii, ink } from "@/src/theme";
import { move } from "@/src/motion";
import { reduceMotionNow } from "@/src/a11y";

const MIN_MS = 1150;
const TRACK = 168;
const TRAIN = 30;
const GLYPH = 218; // même taille que l'image de l'écran de démarrage : pas de saut entre les deux

export function Intro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const { colors, scheme } = useTheme();
  const { design, color, style } = iconParts(getIcon());
  // la couleur choisie dans Apparence (ou celle de l'icône si elle en a une) : jamais un noir imposé ; V12 : une icône
  // Signature s'ouvre sur son fond noir, avec son détail en couleur (comme l'icône)
  const bg = style === "signature" ? ink.black : color === "nuit" ? ACCENTS[getAccent()][scheme] : ICON_COLORS[color].bg2;
  const reveal = useRef(new Animated.Value(0)).current;
  const appear = useRef(new Animated.Value(0)).current;
  const train = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(0)).current;
  const [elapsed, setElapsed] = useState(false);
  const [slow, setSlow] = useState(0);
  const [line] = useState(() => introLine());
  const done = useRef(false);
  const [loaded, setLoaded] = useState(false);
  // l'image tarde (premier lancement) : on n'attend pas plus de 400 ms
  useEffect(() => {
    const h = setTimeout(() => setLoaded(true), 400);
    return () => clearTimeout(h);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    // le pictogramme se pose à sa façon (voir ENTRY), une fois l'image prête
    const ease = design === "pastille" ? Easing.out(Easing.back(2.2)) : design === "depart" ? Easing.linear : Easing.out(Easing.cubic);
    move(appear, { toValue: 1, duration: design === "depart" ? 620 : design === "quai" ? 700 : 520, delay: 80, easing: ease, useNativeDriver: true }).start();
  }, [loaded, appear, design]);

  useEffect(() => {
    // un disque de couleur qui s'ouvre depuis le centre
    move(reveal, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(train, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(200),
        Animated.timing(train, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    const t0 = setTimeout(() => !reduceMotionNow() && loop.start(), 120); // « Réduire les animations » : la rame ne passe pas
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
    move(out, { toValue: 1, duration: 380, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(() => onDone());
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
        <Animated.View style={entry(design, appear, out)}>
          <Image source={iconGlyph(getIcon())} style={{ width: GLYPH, height: GLYPH }} contentFit="contain" onLoad={() => setLoaded(true)} onDisplay={() => setLoaded(true)} />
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
          <Text style={[st.name, { fontFamily: fonts.semibold }]}>OptiGo</Text>
          <Text style={[st.line, { fontFamily: fonts.regular }]}>{status}</Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

// L'entrée propre à chaque icône (a : 0 → 1), plus le petit envol de la sortie (o : 0 → 1)
function entry(design: IconDesign, a: Animated.Value, o: Animated.Value) {
  const grow = o.interpolate({ inputRange: [0, 1], outputRange: [0, 0.25] });
  const opacity = a.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] });
  switch (design) {
    case "quai": // l'horloge tourne jusqu'à l'heure
      return { opacity, transform: [{ rotate: a.interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "0deg"] }) }, { scale: Animated.add(a.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }), grow) }] };
    case "rame": // la rame entre en gare : elle arrive du bas et freine
      return { opacity, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [140, 0] }) }, { scale: Animated.add(a.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }), grow) }] };
    case "ticket": // le ticket glisse dans le composteur, se redresse
      return { opacity, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-120, 0] }) }, { rotate: a.interpolate({ inputRange: [0, 0.7, 1], outputRange: ["-14deg", "3deg", "0deg"] }) }, { scale: Animated.add(1, grow) }] };
    case "ligne": // la ligne se trace de gauche à droite
      return { opacity: a.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-60, 0] }) }, { scaleX: a.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }, { scale: Animated.add(1, grow) }] };
    case "pastille": // la pastille s'allume d'un coup, avec un rebond
      return { opacity, transform: [{ scale: Animated.add(a.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }), grow) }] };
    case "depart": // l'afficheur clignote, puis reste allumé
      return { opacity: a.interpolate({ inputRange: [0, 0.15, 0.3, 0.45, 0.6, 1], outputRange: [0, 1, 0.2, 1, 0.4, 1] }), transform: [{ scale: Animated.add(1, grow) }] };
    default:
      return { opacity, transform: [{ scale: Animated.add(a.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }), grow) }] };
  }
}

const st = StyleSheet.create({
  root: { flex: 1 },
  fill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  disc: { position: "absolute", width: 2400, height: 2400, borderRadius: radii.round, top: "50%", left: "50%", marginLeft: -1200, marginTop: -1200 },
  bottom: { position: "absolute", bottom: 86, alignItems: "center", gap: 10 },
  track: { position: "absolute", left: 0, right: 0, height: 2, borderRadius: radii.round, backgroundColor: "rgba(255,255,255,0.35)" },
  stop: { position: "absolute", width: 8, height: 8, borderRadius: radii.round, borderWidth: 2, borderColor: "rgba(255,255,255,0.6)" },
  train: { position: "absolute", width: TRAIN, height: 8, borderRadius: radii.round, backgroundColor: ink.white },
  name: { marginTop: 8, fontSize: fs.body, color: ink.white, letterSpacing: -0.2 },
  line: { fontSize: fs.text, color: "rgba(255,255,255,0.7)" },
});
