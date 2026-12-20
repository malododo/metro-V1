import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, StyleProp, View, ViewStyle } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Line } from "@/src/api";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic, reduceMotionNow } from "@/src/a11y";
import { DUR, EASE, spring, SPRING } from "@/src/motion";

// Bouton qui s'enfonce un peu sous le doigt et revient avec un léger rebond (comme sur iPhone)
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
export function PressableScale({
  children,
  style,
  onPress,
  onLongPress,
  disabled,
  testID,
  hitSlop,
  scaleTo = 0.96,
  accessibilityLabel,
  accessibilityRole = "button",
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  testID?: string;
  hitSlop?: number;
  scaleTo?: number;
  accessibilityLabel?: string;
  accessibilityRole?: "button" | "link" | "tab" | "none"; // V14 (A11Y-01) : un bouton pour le lecteur d'écran, par défaut
}) {
  const a = useRef(new Animated.Value(1)).current;
  // « Réduire les animations » : le bouton ne rapetisse plus sous le doigt
  // V12 (point 18) : l'appui répond en 0,1 s (un léger enfoncement), et la vibration courte au toucher
  const to = (v: number) =>
    !reduceMotionNow() &&
    (v === 1
      ? Animated.spring(a, { toValue: 1, useNativeDriver: true, ...SPRING })
      : Animated.timing(a, { toValue: v, duration: DUR.press, useNativeDriver: true })
    ).start();
  return (
    <AnimatedPressable
      testID={testID}
      onPress={onPress ? () => (haptic("select"), onPress()) : undefined}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      onPressIn={() => !disabled && to(scaleTo)}
      onPressOut={() => to(1)}
      style={[style, { transform: [{ scale: a }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  loading,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  testID: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <PressableScale testID={testID} onPress={onPress} disabled={disabled || loading} style={[s.primary, (disabled || loading) && { opacity: 0.4 }]}>
      {loading ? <ActivityIndicator color={colors.onBrandPrimary} /> : <Text style={s.primaryLabel}>{t(label)}</Text>}
    </PressableScale>
  );
}

export function LineBadge({ line, mono, dim, testID, narrow }: { line: Line; mono?: boolean; dim?: boolean; testID?: string; narrow?: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View
      testID={testID}
      style={[
        s.badge,
        // pastille ronde (métro), carré arrondi (RER), rectangle (bus), numéro entre deux barres (tram)
        // le train (Transilien) : un rectangle bien arrondi, comme sur les panneaux
        line.mode === "rer" ? { borderRadius: 6 } : line.mode === "train" ? { borderRadius: 10, paddingHorizontal: 8, minWidth: 34 } : line.mode === "bus" ? (narrow ? { borderRadius: 3, paddingHorizontal: 5, minWidth: 30 } : { borderRadius: 3, paddingHorizontal: 9, minWidth: 40 }) : null,
        line.mode === "tram"
          ? { borderRadius: 0, paddingHorizontal: 6, backgroundColor: "transparent", borderTopWidth: 3, borderBottomWidth: 3, borderColor: mono ? colors.einkInk : line.color, opacity: dim ? 0.3 : 1 }
          : { backgroundColor: mono ? colors.einkInk : line.color, opacity: dim ? 0.3 : 1 },
      ]}
    >
      <Text style={[s.badgeText, { color: line.mode === "tram" ? (mono ? colors.einkInk : colors.onSurface) : mono ? colors.einkBg : line.text_color }]} numberOfLines={1}>
        {line.code}
      </Text>
    </View>
  );
}

export function SelectionCircle({ selected }: { selected: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View
      style={[
        s.selection,
        selected
          ? { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary }
          : { backgroundColor: colors.selectionEmpty, borderColor: colors.border },
      ]}
    >
      {selected ? <Lucide name="check" size={15} color={colors.onBrandPrimary} /> : null}
    </View>
  );
}

export function Toggle({ value, onChange, testID, tint }: { value: boolean; onChange: (v: boolean) => void; testID: string; tint?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const x = useRef(new Animated.Value(value ? 20 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 20 : 0, duration: DUR.small, easing: EASE.out, useNativeDriver: true }).start();
  }, [value, x]);
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        haptic("light");
        onChange(!value);
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={s.toggleHit}
    >
      <View style={[s.track, { backgroundColor: value ? tint ?? colors.brandPrimary : colors.toggleOff }]}>
        <Animated.View style={[s.thumb, { transform: [{ translateX: x }] }]} />
      </View>
    </Pressable>
  );
}

// Contrôle segmenté façon iOS : une pastille qui glisse d'une option à l'autre
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: { value: T; label: string; icon?: string; tint?: string }[]; // V14 (inventaire 7) : une petite icône de sa couleur
  value: T;
  onChange: (v: T) => void;
  testID: string;
}) {
  const s = useStyles();
  const { scheme } = useTheme();
  const [w, setW] = useState(0);
  const found = options.findIndex((o) => o.value === value);
  const idx = Math.max(0, found); // (aucun choix — « Sur mesure » des Notifications : pas de pastille)
  const x = useRef(new Animated.Value(idx)).current;
  useEffect(() => {
    spring(x, { toValue: idx, useNativeDriver: true, ...SPRING }).start();
  }, [idx, x]);
  const segW = w ? (w - 6) / options.length : 0;
  const last = Math.max(1, options.length - 1);
  return (
    <View
      style={[s.segmented, { backgroundColor: scheme === "dark" ? "rgba(118,118,128,0.24)" : "rgba(118,118,128,0.12)" }]}
      testID={testID}
      onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)}
    >
      {segW && found >= 0 ? (
        <Animated.View
          style={[
            s.segPill,
            { width: segW, backgroundColor: scheme === "dark" ? "#636366" : "#FFFFFF" },
            { transform: [{ translateX: x.interpolate({ inputRange: [0, last], outputRange: [0, segW * last] }) }] },
          ]}
        />
      ) : null}
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable key={o.value} testID={`${testID}-${o.value}`} onPress={() => onChange(o.value)} style={[s.segment, o.icon ? { flexDirection: "row", gap: 6 } : null]} accessibilityRole="button" accessibilityState={{ selected: active }}>
            {o.icon ? <Lucide name={o.icon as any} size={15} color={o.tint} /> : null}
            <Text style={[s.segmentLabel, active && s.segmentLabelActive]} numberOfLines={1}>
              {t(o.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function BatteryBars({ level, testID }: { level: number; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const filled = Math.round(Math.max(0, Math.min(100, level)) / 20);
  return (
    <View style={s.batteryRow} testID={testID} accessibilityLabel={`Batterie ${filled * 20} %`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View
          key={i}
          style={[
            s.batterySeg,
            i < filled
              ? { backgroundColor: colors.onSurface, borderColor: colors.onSurface }
              : { backgroundColor: colors.surfaceSecondary, borderColor: colors.muted },
          ]}
        />
      ))}
    </View>
  );
}

export function StepNav({ step, onBack }: { step?: number; onBack?: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={s.nav}>
      <PressableScale
        testID="nav-back-button"
        style={s.back}
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/")))}
      >
        <Lucide name="chevron-left" size={22} color={colors.onSurface} />
      </PressableScale>
      {step ? (
        <View style={s.progress} testID="setup-progress">
          {[1, 2, 3, 4].map((i) => (
            <View key={i} style={[s.step, i === step ? s.stepActive : null]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function SetupScaffold({
  step,
  title,
  description,
  children,
  footer,
  testID,
}: {
  step?: number;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testID: string;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.screen, { paddingTop: insets.top }]} testID={testID}>
      <StepNav step={step} />
      <View style={s.intro}>
        <Text style={s.title} testID={`${testID}-title`}>
          {title}
        </Text>
        {description ? <Text style={s.description}>{description}</Text> : null}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
      {footer ? <View style={[s.actions, { paddingBottom: Math.max(insets.bottom, 14) + 8 }]}>{footer}</View> : null}
    </View>
  );
}

export function DemoLabel() {
  const s = useStyles();
  return (
    <View style={s.demo} testID="demo-data-label">
      <Text style={s.demoText}>Données démo</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  primary: {
    height: 56,
    borderRadius: 28, // V14 : les grands boutons en pilule, partout
    backgroundColor: c.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryLabel: { fontFamily: fonts.semibold, fontSize: 17, color: c.onBrandPrimary },
  badge: { minWidth: 24, height: 24, borderRadius: 100, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  badgeText: { fontFamily: fonts.bold, fontSize: 13 },
  selection: { width: 24, height: 24, borderRadius: 100, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  toggleHit: { width: 51, height: 48, justifyContent: "center" },
  track: { width: 51, height: 31, borderRadius: 100, padding: 2 },
  thumb: {
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: c.thumb,
    shadowColor: c.shadow,
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segmented: { flexDirection: "row", height: 40, borderRadius: 100, padding: 3 },
  segPill: { position: "absolute", left: 3, top: 3, bottom: 3, borderRadius: 100, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  segment: { flex: 1, alignItems: "center", justifyContent: "center" },
  segmentLabel: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  segmentLabelActive: { fontFamily: fonts.semibold },
  batteryRow: { flexDirection: "row", gap: 3 },
  batterySeg: { width: 6, height: 15, borderRadius: 1, borderWidth: 1 },
  nav: { height: 64, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  progress: { flexDirection: "row", gap: 6, paddingRight: 12 },
  step: { width: 6, height: 6, borderRadius: 100, backgroundColor: c.border },
  stepActive: { width: 20, backgroundColor: c.brandPrimary },
  intro: { paddingHorizontal: 24, gap: 8, paddingBottom: 24 },
  title: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 41, letterSpacing: -1.1, color: c.onSurface },
  description: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted },
  actions: { paddingHorizontal: 24, paddingTop: 14 },
  demo: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    height: 20,
    borderRadius: 100,
    backgroundColor: c.surfaceSecondary,
    justifyContent: "center",
  },
  demoText: { fontFamily: fonts.medium, fontSize: 11, color: c.muted },
}));
