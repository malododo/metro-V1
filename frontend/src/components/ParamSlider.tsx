// V14 (lot 12, MAP-20) : un curseur de réglage — son nom et sa valeur, ce qu'il fait, puis la piste. Un trait gris rappelle
// la valeur de départ dès qu'on s'en éloigne. On le fait glisser ou on touche la piste ; un petit retour haptique à chaque
// pas. La page ne défile pas pendant qu'on le tient. Accessible : « ajustable », avec augmenter et diminuer.
import React, { useContext, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";

import { haptic } from "@/src/a11y";
import { ScrollLock } from "@/src/components/ScrollLock";
import { Text } from "@/src/components/TText";
import { fonts, fs, ink, makeStyles, radii, useTheme } from "@/src/theme";

const THUMB = 26;

type Props = { label: string; sub: string; text: string; value: number; min: number; max: number; step: number; base: number; onChange: (v: number) => void; off?: boolean; testID: string };

export function ParamSlider({ label, sub, text, value, min, max, step, base, onChange, off, testID }: Props) {
  const s = useStyles();
  const { colors } = useTheme();
  const lock = useContext(ScrollLock);
  const [measured, setW] = useState(0);
  const w = measured || 300; // avant la première mesure : la largeur habituelle
  const live = useRef({ w, x0: 0, v: value, moved: false, min, max, step, onChange, lock });
  Object.assign(live.current, { w, min, max, step, onChange, lock });
  const pan = useMemo(() => {
    const round = (v: number) => {
      const L = live.current;
      return Math.min(L.max, Math.max(L.min, Number((L.min + Math.round((v - L.min) / L.step) * L.step).toFixed(3))));
    };
    const go = (x: number) => {
      const L = live.current;
      const v = round(L.min + Math.max(0, Math.min(1, (x - THUMB / 2) / Math.max(1, L.w - THUMB))) * (L.max - L.min));
      if (v === L.v) return;
      L.v = v;
      L.onChange(v);
      haptic("select");
    };
    const end = () => {
      if (live.current.moved) live.current.lock(false);
      live.current.moved = false;
    };
    return PanResponder.create({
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
        if (L.moved) go(L.x0 + gs.dx);
      },
      onPanResponderRelease: (_e, gs) => {
        if (!live.current.moved && Math.abs(gs.dx) < 6 && Math.abs(gs.dy) < 6) go(live.current.x0); // un simple toucher sur la piste
        end();
      },
      onPanResponderTerminate: end,
    });
  }, []);
  if (!live.current.moved) live.current.v = value;
  const at = (v: number) => ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * Math.max(0, w - THUMB);
  const nudge = (d: number) => onChange(Math.min(max, Math.max(min, Number((value + d * step).toFixed(3)))));
  return (
    <View style={s.box}>
      <View style={s.head}>
        <Text style={s.label}>{label}</Text>
        <Text style={s.value} testID={`${testID}-valeur`}>{text}</Text>
      </View>
      <Text style={s.sub}>{sub}</Text>
      <View
        testID={testID}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === "increment" ? 1 : -1)}
        onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
        style={s.slider}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={[s.track, { right: 0, backgroundColor: colors.surfaceTertiary }]} />
        <View pointerEvents="none" style={[s.track, { width: at(value) + THUMB / 2, backgroundColor: colors.brandPrimary }]} />
        {value !== base ? <View pointerEvents="none" testID={`${testID}-depart`} style={[s.base, { left: at(base) + THUMB / 2 - 1.5 }]} /> : null}
        <View pointerEvents="none" style={[s.thumb, { left: at(value), borderColor: colors.border }, off && s.flat]} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10 },
  label: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  value: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.brandPrimary, fontVariant: ["tabular-nums"] },
  sub: { marginTop: 1, fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  slider: { height: 34, justifyContent: "center" },
  track: { position: "absolute", left: 0, top: 15, height: 4, borderRadius: radii.round },
  base: { position: "absolute", top: 10, width: 3, height: 14, borderRadius: 2, backgroundColor: ink.gray },
  flat: { elevation: 0, shadowOpacity: 0 }, // éteint : l'ombre d'Android se voit au travers d'un rond transparent
  thumb: { position: "absolute", top: 4, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: ink.white, borderWidth: 0.5, shadowColor: ink.black, shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
}));
