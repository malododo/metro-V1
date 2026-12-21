// Pavé de code à 4 chiffres, comme l'écran de verrouillage d'iPhone : quatre points, des touches rondes.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { reduceMotionNow } from "@/src/a11y";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];
const LETTERS: Record<string, string> = { "2": "ABC", "3": "DEF", "4": "GHI", "5": "JKL", "6": "MNO", "7": "PQRS", "8": "TUV", "9": "WXYZ" };

export function PinPad({ title, sub, error, onDone, testID, compact }: { compact?: boolean; title: string; sub?: string; error?: string | null; onDone: (code: string) => Promise<boolean | void> | boolean | void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [code, setCode] = useState("");
  const shake = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!error || reduceMotionNow()) return; // « Réduire les animations » : pas de secousse (la vibration reste)
    Animated.sequence([10, -10, 8, -8, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 50, useNativeDriver: true }))).start();
  }, [error, shake]);

  const press = async (k: string) => {
    if (k === "del") return setCode(code.slice(0, -1));
    if (!k || code.length >= 4) return;
    const next = code + k;
    setCode(next);
    if (next.length === 4) {
      const ok = await onDone(next);
      if (ok === false) setTimeout(() => setCode(""), 250);
      else setCode("");
    }
  };

  return (
    <View style={s.wrap} testID={testID}>
      <Text style={s.title}>{title}</Text>
      {sub ? <Text style={[s.sub, error ? { color: colors.error } : null]}>{error ?? sub}</Text> : error ? <Text style={[s.sub, { color: colors.error }]}>{error}</Text> : null}
      <Animated.View style={[s.dots, compact && { marginVertical: 12 }, { transform: [{ translateX: shake }] }]}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[s.dot, i < code.length && { backgroundColor: colors.onSurface }]} />
        ))}
      </Animated.View>
      <View style={[s.pad, compact && { width: 232, rowGap: 10 }]}>
        {KEYS.map((k, i) =>
          k === "" ? (
            <View key={i} style={[s.key, compact && s.small]} />
          ) : (
            <Pressable key={i} testID={`pin-key-${k}`} onPress={() => press(k)} style={({ pressed }) => [s.key, compact && s.small, k !== "del" && s.keyBg, pressed && k !== "del" && { backgroundColor: colors.surfaceTertiary }]}>
              {k === "del" ? (
                <Lucide name="delete" size={26} color={colors.onSurface} />
              ) : (
                <>
                  <Text style={[s.keyNum, compact && { fontSize: fs.large, lineHeight: 34 }]}>{k}</Text>
                  {LETTERS[k] ? <Text style={s.keyLetters}>{LETTERS[k]}</Text> : null}
                </>
              )}
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}

// Plein écran : l'objet a un code, ce téléphone ne le connaît pas encore
export function PinScreen({ locked, onCode }: { locked: boolean; onCode: (code: string) => Promise<boolean> }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [err, setErr] = useState<string | null>(null);
  return (
    <View style={[s.screen, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]} testID="pin-gate">
      <View style={s.lock}>
        <Lucide name="lock" size={22} color={ink.white} />
      </View>
      <PinPad
        title="Code de l’écran"
        sub={locked ? "Trop d’essais. Réessayez dans 10 minutes." : "Cet écran est protégé par un code à 4 chiffres."}
        error={err}
        onDone={async (code) => {
          const ok = await onCode(code);
          setErr(ok ? null : "Code incorrect");
          return ok;
        }}
      />
      <Text style={s.forgot}>Code oublié ? Demandez-le à la personne qui l’a choisi.</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface, alignItems: "center" },
  lock: { width: 44, height: 44, borderRadius: radii.chip, backgroundColor: c.onSurface, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  wrap: { alignItems: "center", gap: 10 },
  title: { fontFamily: fonts.semibold, fontSize: fs.heading, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, textAlign: "center", paddingHorizontal: 32, minHeight: 20 },
  dots: { flexDirection: "row", gap: 22, marginVertical: 22 },
  dot: { width: 13, height: 13, borderRadius: radii.round, borderWidth: 1.5, borderColor: c.onSurface },
  pad: { width: 300, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 16 },
  key: { width: 80, height: 80, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  small: { width: 60, height: 60, borderRadius: radii.round }, // petit téléphone : tout le pavé tient avec le reste de la page
  keyBg: { backgroundColor: c.surfaceSecondary },
  keyNum: { fontFamily: fonts.regular, fontSize: fs.hero, color: c.onSurface, lineHeight: 41 },
  keyLetters: { fontFamily: fonts.semibold, fontSize: fs.micro, letterSpacing: 1.5, color: c.muted },
  forgot: { marginTop: "auto", fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, textAlign: "center", paddingHorizontal: 32 },
}));
