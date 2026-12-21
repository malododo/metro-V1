// V12 (maquette « Les lignes », choisie par Malo) : le haut d'À propos et du Programme bêta — les couleurs des lignes de
// métro en fondu derrière le nom de l'interface, la version dessous et une pastille (« À jour », ou « BÊTA »).
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";

import { Text } from "@/src/components/TText";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { INTERFACE_NAME } from "@/src/version";


const LINES: [string, string][] = [
  ["#6CA6E8", "M-20 40 C 140 100, 230 10, 420 40"],
  ["#FFCD00", "M-20 80 C 90 40, 210 150, 420 70"],
  ["#E2231A", "M-20 120 C 80 200, 300 60, 420 150"],
  ["#00643C", "M-20 150 C 120 110, 250 190, 420 120"],
  ["#00A88F", "M-20 190 C 160 140, 220 230, 420 210"],
  ["#A0006E", "M-20 210 C 100 170, 260 250, 420 180"],
  ["#FA9ABA", "M-20 250 C 140 220, 240 280, 420 240"],
];

export function LinesHero({ version, chip, chipTone = "ok", onVersionPress, onNameLongPress, testID }: {
  version: string;
  chip?: string;
  chipTone?: "ok" | "beta" | "info";
  onVersionPress?: () => void;
  onNameLongPress?: () => void;
  testID?: string;
}) {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  const tone = chipTone === "beta" ? { bg: dark ? "#3A2A10" : "#FFF4E0", fg: dark ? ink.orangeNight : "#C77700" }
    : chipTone === "info" ? { bg: dark ? "#0B2A4A" : "#E5F0FF", fg: colors.brandPrimary }
    : { bg: dark ? "#0F3320" : "#E8F7EC", fg: dark ? ink.greenNight : ink.greenText };
  return (
    <View style={s.wrap} testID={testID}>
      <Svg width="100%" height={250} viewBox="0 0 393 250" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={ink.white} stopOpacity="0" />
            <Stop offset="0.28" stopColor={ink.white} stopOpacity="1" />
            <Stop offset="0.6" stopColor={ink.white} stopOpacity="1" />
            <Stop offset="1" stopColor={ink.white} stopOpacity="0" />
          </LinearGradient>
          <Mask id="m">
            <Rect x="0" y="0" width="393" height="250" fill="url(#fade)" />
          </Mask>
        </Defs>
        {LINES.map(([c, d]) => (
          <Path key={c} d={d} stroke={c} strokeWidth={7} strokeLinecap="round" fill="none" opacity={dark ? 0.45 : 0.38} mask="url(#m)" />
        ))}
      </Svg>
      <Pressable onLongPress={onNameLongPress} delayLongPress={450} accessibilityRole="header">
        <Text style={s.name}>
          OptiGo <Text style={[s.name, { color: colors.brandPrimary }]}>{INTERFACE_NAME}</Text>
        </Text>
      </Pressable>
      <Pressable onPress={onVersionPress} disabled={!onVersionPress} hitSlop={8}>
        <Text style={s.version}>{version}</Text>
      </Pressable>
      {chip ? (
        <View style={[s.chip, { backgroundColor: tone.bg }]}>
          <Text style={[s.chipText, { color: tone.fg }]}>{chip}</Text>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  wrap: { height: 230, alignItems: "center", justifyContent: "center", marginHorizontal: -16, overflow: "hidden", gap: 4 },
  name: { fontFamily: fonts.bold, fontSize: 40, letterSpacing: -1, color: c.onSurface },
  version: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, marginTop: 2 },
  chip: { marginTop: 10, borderRadius: radii.chip, paddingHorizontal: 11, paddingVertical: 4 },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.small },
}));
