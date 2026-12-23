// V14 (COMPTE-01, maquette B validée le 23/12) : une page dont le haut est le bandeau bleu de Mes transports, avec un plan de
// lignes en blanc très léger ; le contenu commence à cheval sur le bas du bandeau. La page Compte et la connexion du site.
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useContext, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { GlassButton } from "@/src/components/GlassButton";
import { Embedded, useGrouped } from "@/src/components/IosList";
import { useKeyboardLift } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useWide } from "@/src/web";
import { mixHex } from "@/src/home/parts";
import { t } from "@/src/i18n";
import { fonts, fs, ink, makeStyles, radii, useTheme } from "@/src/theme";

const LINES = ["M-10 60C80 40 90 130 190 120S300 30 400 60", "M40 -10C60 90 160 90 150 200S240 300 230 340", "M-10 230C90 190 170 260 260 190S360 150 400 170", "M300 -10C280 90 340 130 320 220S360 300 350 340"];
const DOTS = [[190, 120], [150, 200], [260, 190], [320, 180], [80, 70]];

type Props = {
  title: string;
  lead?: string;
  /** à la place du titre : la photo et le nom */
  head?: React.ReactNode;
  /** de combien le contenu monte sur le bandeau */
  overlap: number;
  children: React.ReactNode;
  testID?: string;
};

/** Une page de l'appli (avec son retour). */
export function BandPage(p: Props) {
  const router = useRouter();
  const embedded = useContext(Embedded);
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    React.useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return <BandView {...p} focused={focused} onBack={embedded ? undefined : () => (router.canGoBack() ? router.back() : router.replace("/dashboard"))} />;
}

/** Le même dessin, hors de la navigation (la connexion du site). */
export function BandView({ title, lead, head, overlap, children, testID, focused = true, onBack }: Props & { focused?: boolean; onBack?: () => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const embedded = useContext(Embedded);
  const wide = useWide();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const lift = useKeyboardLift(focused);
  return (
    <View style={{ flex: 1, backgroundColor: g.page }} testID={testID} onLayout={lift.onLayout}>
      {focused && !embedded ? <StatusBar style="light" /> : null}
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never" contentContainerStyle={{ paddingBottom: insets.bottom + 28 + lift.kb }}>
        <View style={[s.band, { paddingTop: insets.top + 6, backgroundColor: colors.brandPrimary }, embedded && { borderRadius: radii.card, marginTop: 8 }]} onLayout={(e) => setBox({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}>
          {box.w ? (
            <Svg width={box.w} height={box.h} style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id="qh-account-band" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={mixHex(colors.brandPrimary, ink.white, 0.2)} />
                  <Stop offset="1" stopColor={mixHex(colors.brandPrimary, ink.black, 0.1)} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={box.w} height={box.h} fill="url(#qh-account-band)" />
              <G transform={`scale(${Math.max(box.w / 386, box.h / 330)})`} opacity={0.32}>
                {LINES.map((d) => (
                  <Path key={d} d={d} fill="none" stroke={ink.white} strokeWidth={2.5} />
                ))}
                {DOTS.map(([x, y]) => (
                  <Circle key={x} cx={x} cy={y} r={4} fill={ink.white} />
                ))}
              </G>
            </Svg>
          ) : null}
          {onBack ? (
            <GlassButton testID="subpage-back" icon="chevron-left" size={24} tint={ink.white} label={t("Retour")} onPress={onBack} style={s.back} />
          ) : (
            <View style={{ height: 20 }} />
          )}
          {head ?? (
            <>
              <Text style={s.title} accessibilityRole="header">{t(title)}</Text>
              {lead ? <Text style={s.lead}>{t(lead)}</Text> : null}
            </>
          )}
        </View>
        <View style={[{ marginTop: -overlap, paddingHorizontal: 16 }, wide && !embedded && s.wide]}>{children}</View>
      </ScrollView>
    </View>
  );
}

const CURVE = 34; // le bas du bandeau, comme sur la maquette
const useStyles = makeStyles(() => ({
  band: { minHeight: 268, paddingHorizontal: 16, paddingBottom: 48, borderBottomLeftRadius: CURVE, borderBottomRightRadius: CURVE, overflow: "hidden" },
  back: { backgroundColor: "rgba(255,255,255,0.22)", shadowOpacity: 0, elevation: 0, borderWidth: 0 },
  title: { fontFamily: fonts.bold, fontSize: fs.hero, letterSpacing: -0.7, color: ink.white, marginTop: 14, marginHorizontal: 5 },
  lead: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 23, color: ink.white, opacity: 0.92, marginTop: 6, marginHorizontal: 5 },
  wide: { width: "100%", maxWidth: 552, alignSelf: "center" },
}));
