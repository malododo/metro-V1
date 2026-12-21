// 10.0 (easter egg) : secouer le téléphone sur l'accueil (pages Écran et Téléphone) fait traverser l'écran à une rame aux couleurs de la
// ligne principale. L'accéléromètre n'écoute que tant que la page est à l'écran et l'appli au premier plan
// (<ShakeTrain active />) ; trois secousses en moins d'une seconde suffisent, puis une pause de quelques secondes.
// « Réduire les animations » : la rame apparaît et s'efface sur place, sans traverser.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Animated, Easing, useWindowDimensions, View } from "react-native";
import { SensorType, useAnimatedReaction, useAnimatedSensor } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { haptic, useReduceMotion } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { fonts, fs, radii } from "@/src/theme";

type TrainLine = { code?: string | null; color?: string | null; text_color?: string | null } | null | undefined;

const PEAK = 22; // m/s² : une vraie secousse, que la gravité seule (9,8) n'atteint jamais
const CAR_W = 132;
const CAR_H = 46;

// Le capteur vit dans son propre composant : le monter l'allume, le démonter l'éteint.
function ShakeSensor({ onShake }: { onShake: () => void }) {
  const acc = useAnimatedSensor(SensorType.ACCELEROMETER, { interval: 40 });
  const fire = useCallback(() => onShake(), [onShake]);
  useAnimatedReaction(
    () => {
      const v = acc.sensor.value;
      return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) > PEAK;
    },
    (peak, was) => {
      if (peak && !was) scheduleOnRN(fire);
    },
  );
  return null;
}

/** La rame elle-même : deux voitures, la cabine à droite avec le numéro de ligne. Exportée pour la page de référence. */
export function TrainCars({ line }: { line: TrainLine }) {
  const body = line?.color || "#1A73E8";
  const ink = line?.text_color || "#FFFFFF";
  const car = (front: boolean, key: string) => (
    <View
      key={key}
      style={{
        width: CAR_W,
        height: CAR_H,
        backgroundColor: body,
        borderRadius: radii.chip,
        borderTopRightRadius: front ? 26 : 10,
        borderBottomRightRadius: front ? 14 : 10,
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 9,
        gap: 6,
      }}
    >
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 24, height: 15, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.88)", borderWidth: 1.5, borderColor: "rgba(0,0,0,0.18)", marginTop: -8 }} />
      ))}
      {/* les bogies */}
      {[12, CAR_W - 38].map((x) => (
        <View key={x} style={{ position: "absolute", left: x, bottom: -7, width: 26, height: 9, borderRadius: radii.round, backgroundColor: "#2B2B2E" }} />
      ))}
      {front ? (
        <View style={{ marginLeft: "auto", minWidth: 26, height: 22, borderRadius: radii.round, paddingHorizontal: 5, backgroundColor: ink, alignItems: "center", justifyContent: "center", marginTop: -8 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: fs.small, color: body }} numberOfLines={1}>
            {line?.code ?? ""}
          </Text>
        </View>
      ) : null}
      <View style={{ position: "absolute", left: 8, right: 8, bottom: 7, height: 3, borderRadius: radii.round, backgroundColor: "rgba(0,0,0,0.16)" }} />
    </View>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 4, paddingBottom: 7 }}>
      {car(false, "a")}
      {car(true, "b")}
    </View>
  );
}

export function ShakeTrain({ line, active }: { line: TrainLine; active: boolean }) {
  const { width, height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const [fg, setFg] = useState(AppState.currentState === "active");
  const [running, setRunning] = useState(false);
  const x = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const peaks = useRef<number[]>([]);
  const rest = useRef(0);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => setFg(st === "active"));
    return () => sub.remove();
  }, []);

  const run = useCallback(() => {
    setRunning(true);
    haptic("light");
    const done = () => setRunning(false);
    if (reduce) {
      fade.setValue(0);
      Animated.sequence([
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.delay(900),
        Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: true }),
      ]).start(done);
      return;
    }
    x.setValue(0);
    fade.setValue(1);
    Animated.timing(x, { toValue: 1, duration: 2300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start(done);
  }, [reduce, fade, x]);

  const onShake = useCallback(() => {
    const now = Date.now();
    if (now < rest.current) return;
    peaks.current = [...peaks.current.filter((t) => now - t < 1000), now];
    if (peaks.current.length >= 3) {
      peaks.current = [];
      rest.current = now + 6000;
      run();
    }
  }, [run]);

  const trainW = CAR_W * 2 + 4;
  const tx = reduce ? (width - trainW) / 2 : x.interpolate({ inputRange: [0, 1], outputRange: [-trainW - 20, width + 20] });
  return (
    <>
      {active && fg ? <ShakeSensor onShake={onShake} /> : null}
      {running ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: 0, top: Math.round(height * 0.62), opacity: fade, transform: [{ translateX: tx as any }] }}
          testID="shake-train"
        >
          <TrainCars line={line} />
        </Animated.View>
      ) : null}
    </>
  );
}
