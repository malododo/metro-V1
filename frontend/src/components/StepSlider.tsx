// Curseur à crans (10.0, page Police : taille du texte de l'objet en 6 crans). On le fait glisser ou on touche un cran ;
// un petit retour haptique à chaque cran franchi. Un petit « A » à gauche, un grand à droite, les crans dessous.
// Accessible : « ajustable », avec les actions augmenter / diminuer.
import * as Haptics from "expo-haptics";
import React, { useContext, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";

import { ScrollLock } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const THUMB = 26;

export function StepSlider({ value, steps, onChange, label, testID }: { value: number; steps: number; onChange: (v: number) => void; label: string; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const lock = useContext(ScrollLock);
  const [measured, setW] = useState(0);
  const w = measured || 260; // avant la première mesure : la largeur habituelle
  const live = useRef({ w, x0: 0, v: value, moved: false, onChange, lock });
  Object.assign(live.current, { w, onChange, lock });
  const at = (x: number) => {
    const W = Math.max(1, live.current.w - THUMB);
    return 1 + Math.round(Math.max(0, Math.min(1, (x - THUMB / 2) / W)) * (steps - 1));
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => !live.current.moved,
        onPanResponderGrant: (e) => {
          live.current.x0 = e.nativeEvent.locationX;
          live.current.moved = false;
        },
        onPanResponderMove: (_e, gs) => {
          const L = live.current;
          if (!L.moved && Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy)) {
            L.moved = true;
            L.lock(true);
          }
          if (!L.moved) return;
          const v = at(L.x0 + gs.dx);
          if (v !== L.v) {
            L.v = v;
            L.onChange(v);
            Haptics.selectionAsync().catch(() => undefined);
          }
        },
        onPanResponderRelease: (_e, gs) => {
          const L = live.current;
          if (!L.moved && Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) {
            const v = at(L.x0); // un simple toucher sur la piste : ce cran
            if (v !== L.v) {
              L.v = v;
              L.onChange(v);
              Haptics.selectionAsync().catch(() => undefined);
            }
          }
          if (L.moved) L.lock(false);
          L.moved = false;
        },
        onPanResponderTerminate: () => {
          if (live.current.moved) live.current.lock(false);
          live.current.moved = false;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [steps],
  );
  if (!live.current.moved) live.current.v = value;
  const k = (Math.min(steps, Math.max(1, value)) - 1) / Math.max(1, steps - 1);
  const x = k * Math.max(0, w - THUMB);
  return (
    <View style={s.row}>
      <Text style={[s.a, { fontSize: 13 }]}>A</Text>
      <View style={{ flex: 1 }}>
        <View
          testID={testID}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min: 1, max: steps, now: value }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => onChange(Math.max(1, Math.min(steps, value + (e.nativeEvent.actionName === "increment" ? 1 : -1))))}
          onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
          style={s.slider}
          {...pan.panHandlers}
        >
          <View pointerEvents="none" style={[s.track, { backgroundColor: colors.surfaceTertiary }]} />
          <View pointerEvents="none" style={[s.fill, { width: x + THUMB / 2, backgroundColor: colors.brandPrimary }]} />
          <View pointerEvents="none" style={[s.thumb, { left: x, borderColor: colors.border }]} />
        </View>
        {/* les crans, sous la piste */}
        <View pointerEvents="none" style={s.ticks}>
          {Array.from({ length: steps }, (_, i) => (
            <View key={i} style={[s.tick, { backgroundColor: i + 1 === value ? colors.brandPrimary : colors.border }]} />
          ))}
        </View>
      </View>
      <Text style={[s.a, { fontSize: 24 }]}>A</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  a: { fontFamily: fonts.medium, color: c.onSurface, width: 18, textAlign: "center" },
  slider: { height: 36, justifyContent: "center" },
  track: { position: "absolute", left: 0, right: 0, top: 16, height: 4, borderRadius: 2 },
  fill: { position: "absolute", left: 0, top: 16, height: 4, borderRadius: 2 },
  thumb: { position: "absolute", top: 5, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: "#FFFFFF", borderWidth: 0.5, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  ticks: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: THUMB / 2 - 1, marginTop: 2 },
  tick: { width: 2, height: 8, borderRadius: 1 },
}));
