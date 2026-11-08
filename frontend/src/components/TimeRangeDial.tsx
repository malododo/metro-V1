// Une plage horaire sur un cadran de 24 heures, comme le réglage du coucher sur iPhone : minuit en haut, midi en bas.
// On tire le début ou la fin (les poignées rondes), ou l'arc entier pour décaler la plage ; tout se cale au quart
// d'heure, avec un petit cran sous le doigt. Le milieu dit la plage et sa durée.
import * as Haptics from "expo-haptics";
import React, { useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";

import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const DAY = 1440;
const STEP = 15;
export const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return ((h * 60 + m) % DAY + DAY) % DAY;
};
export const fromMin = (m: number) => {
  const v = ((Math.round(m) % DAY) + DAY) % DAY;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};
const snap = (m: number) => ((Math.round(m / STEP) * STEP) % DAY + DAY) % DAY;
export function durationLabel(a: number, b: number) {
  const d = ((b - a) % DAY + DAY) % DAY || DAY;
  const h = Math.floor(d / 60), mm = d % 60;
  return h ? `${h} h${mm ? ` ${String(mm).padStart(2, "0")}` : ""}` : `${mm} min`;
}

export function TimeRangeDial({ start, end, tint, size = 300, onChange, onDragging, testID }: {
  start: string;
  end: string;
  tint: string;
  size?: number;
  onChange: (start: string, end: string) => void; // à chaque cran (l'appelant enregistre quand il veut)
  onDragging?: (on: boolean) => void;
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const C = size / 2;
  const STROKE = 34;
  const R = C - STROKE / 2 - 4;
  const a = toMin(start), b = toMin(end);
  const pt = (m: number, r = R) => {
    const ang = (m / DAY) * 2 * Math.PI - Math.PI / 2;
    return { x: C + r * Math.cos(ang), y: C + r * Math.sin(ang) };
  };
  const live = useRef({ a, b, onChange, onDragging });
  live.current = { a, b, onChange, onDragging };
  const [held, setHeld] = useState<null | "start" | "end" | "both">(null);
  const g0 = useRef({ x: 0, y: 0, mode: null as null | "start" | "end" | "both", a: 0, b: 0, m0: 0, last: "" });

  const minAt = (x: number, y: number) => {
    let ang = Math.atan2(y - C, x - C) + Math.PI / 2;
    if (ang < 0) ang += 2 * Math.PI;
    return (ang / (2 * Math.PI)) * DAY;
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (e) => {
          const { locationX: x, locationY: y } = e.nativeEvent;
          const { a: sa, b: sb } = live.current;
          const near = (m: number) => {
            const p = pt(m);
            return Math.hypot(p.x - x, p.y - y);
          };
          const ds = near(sa), de = near(sb);
          let mode: null | "start" | "end" | "both" = null;
          if (Math.min(ds, de) < 34) mode = ds <= de ? "start" : "end";
          else if (Math.abs(Math.hypot(x - C, y - C) - R) < STROKE) {
            // sur l'arc : on décale toute la plage
            const m = minAt(x, y);
            const inArc = sa < sb ? m >= sa && m <= sb : m >= sa || m <= sb;
            if (inArc) mode = "both";
          }
          if (!mode) return false;
          g0.current = { x, y, mode, a: sa, b: sb, m0: minAt(x, y), last: "" };
          return true;
        },
        onMoveShouldSetPanResponder: () => false,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          setHeld(g0.current.mode);
          live.current.onDragging?.(true);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        },
        onPanResponderMove: (_e, gs) => {
          const st = g0.current;
          const m = minAt(st.x + gs.dx, st.y + gs.dy);
          let na = st.a, nb = st.b;
          if (st.mode === "start") na = snap(m);
          else if (st.mode === "end") nb = snap(m);
          else {
            let d = m - st.m0;
            if (d > DAY / 2) d -= DAY;
            if (d < -DAY / 2) d += DAY;
            na = snap(st.a + d);
            nb = snap(st.b + d);
          }
          if (na === nb) return; // une plage vide n'a pas de sens
          const key = `${na}-${nb}`;
          if (key === st.last) return;
          st.last = key;
          Haptics.selectionAsync().catch(() => undefined);
          live.current.onChange(fromMin(na), fromMin(nb));
        },
        onPanResponderRelease: () => {
          setHeld(null);
          live.current.onDragging?.(false);
        },
        onPanResponderTerminate: () => {
          setHeld(null);
          live.current.onDragging?.(false);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [size],
  );

  // l'arc de la plage (dans le sens des aiguilles, minuit en haut)
  const arcLen = ((b - a) % DAY + DAY) % DAY || DAY;
  const p0 = pt(a), p1 = pt(b);
  const large = arcLen > DAY / 2 ? 1 : 0;
  const arc = `M ${p0.x} ${p0.y} A ${R} ${R} 0 ${large} 1 ${p1.x} ${p1.y}`;
  const ticks = Array.from({ length: 24 }, (_, h) => {
    if (h % 6 === 0) return null; // 0 h, 6 h, 12 h, 18 h : leur chiffre suffit
    const big = h % 3 === 0;
    const q0 = pt(h * 60, R - STROKE / 2 - 6), q1 = pt(h * 60, R - STROKE / 2 - (big ? 14 : 10));
    return <Line key={h} x1={q0.x} y1={q0.y} x2={q1.x} y2={q1.y} stroke={colors.muted} strokeWidth={big ? 2 : 1.2} strokeLinecap="round" />;
  });
  const labels = [0, 6, 12, 18].map((h) => {
    const p = pt(h * 60, R - STROKE / 2 - 16);
    return (
      <Text key={h} style={[s.label, { left: p.x - 20, top: p.y - 9 }]}>
        {`${h}h`}
      </Text>
    );
  });
  const crosses = a > b;
  return (
    <View style={{ width: size, height: size, alignSelf: "center" }} {...pan.panHandlers} testID={testID}>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={C} cy={C} r={R} stroke={colors.surfaceTertiary} strokeWidth={STROKE} fill="none" />
        {ticks}
        <Path d={arc} stroke={tint} strokeWidth={STROKE - 6} strokeLinecap="round" fill="none" opacity={held === "both" ? 0.85 : 1} />
        {[{ m: a, k: "start" }, { m: b, k: "end" }].map(({ m, k }) => {
          const p = pt(m);
          const on = held === k || held === "both";
          return (
            <React.Fragment key={k}>
              <Circle cx={p.x} cy={p.y} r={on ? 16 : 13} fill="#FFFFFF" stroke={tint} strokeWidth={on ? 3 : 0} />
              <Circle cx={p.x} cy={p.y} r={k === "start" ? 4 : 5} fill={k === "start" ? "#FFFFFF" : tint} stroke={tint} strokeWidth={k === "start" ? 2.5 : 0} />
            </React.Fragment>
          );
        })}
      </Svg>
      {labels}
      <View style={[s.center, { left: C - 90, top: C - 44 }]}>
        <Text style={s.time}>{`${start} – ${end}`}</Text>
        <Text style={[s.dur, { color: tint }]}>{durationLabel(a, b)}</Text>
        {crosses ? <Text style={s.night}>{t("jusqu’au lendemain")}</Text> : null}
      </View>
      </View>
    </View>
  );
}

// La plage en petit (dans la liste) : le même cadran, sans poignées
export function MiniDial({ start, end, tint, track, size = 46 }: { start: string; end: string; tint: string; track: string; size?: number }) {
  const C = size / 2, W = 7, R = C - W / 2 - 1;
  const a = toMin(start), b = toMin(end);
  const pt = (m: number) => {
    const ang = (m / DAY) * 2 * Math.PI - Math.PI / 2;
    return { x: C + R * Math.cos(ang), y: C + R * Math.sin(ang) };
  };
  const len = ((b - a) % DAY + DAY) % DAY || DAY;
  const p0 = pt(a), p1 = pt(b);
  return (
    <View pointerEvents="none" style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={C} cy={C} r={R} stroke={track} strokeWidth={W} fill="none" />
        <Path d={`M ${p0.x} ${p0.y} A ${R} ${R} 0 ${len > DAY / 2 ? 1 : 0} 1 ${p1.x} ${p1.y}`} stroke={tint} strokeWidth={W} strokeLinecap="round" fill="none" />
      </Svg>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  label: { position: "absolute", width: 40, textAlign: "center", fontFamily: fonts.semibold, fontSize: 12.5, color: c.muted },
  center: { position: "absolute", width: 180, height: 88, alignItems: "center", justifyContent: "center", gap: 2 },
  time: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.5, color: c.onSurface, fontVariant: ["tabular-nums"] },
  dur: { fontFamily: fonts.semibold, fontSize: 15 },
  night: { fontFamily: fonts.regular, fontSize: 12.5, color: c.muted },
}));
