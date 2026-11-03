import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, Pressable, StyleProp, Text, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { Line } from "@/src/api";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export function PressableScale({
  children,
  style,
  onPress,
  disabled,
  testID,
  hitSlop,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
  hitSlop?: number;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      style={({ pressed }) => [style, pressed && !disabled ? { opacity: 0.7, transform: [{ scale: 0.98 }] } : null]}
    >
      {children}
    </Pressable>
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
      {loading ? <ActivityIndicator color={colors.onBrandPrimary} /> : <Text style={s.primaryLabel}>{label}</Text>}
    </PressableScale>
  );
}

export function LineBadge({ line, mono, dim, testID }: { line: Line; mono?: boolean; dim?: boolean; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View
      testID={testID}
      style={[
        s.badge,
        // pastille ronde (métro), carré arrondi (RER), rectangle arrondi plus large (bus)
        line.mode === "rer" ? { borderRadius: 6 } : line.mode === "bus" ? { borderRadius: 8, paddingHorizontal: 8 } : null,
        { backgroundColor: mono ? colors.einkInk : line.color, opacity: dim ? 0.3 : 1 },
      ]}
    >
      <Text style={[s.badgeText, { color: mono ? colors.einkBg : line.text_color }]} numberOfLines={1}>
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

export function Toggle({ value, onChange, testID }: { value: boolean; onChange: (v: boolean) => void; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const x = useRef(new Animated.Value(value ? 20 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 20 : 0, duration: 180, useNativeDriver: true }).start();
  }, [value, x]);
  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={s.toggleHit}
    >
      <View style={[s.track, { backgroundColor: value ? colors.brandPrimary : colors.toggleOff }]}>
        <Animated.View style={[s.thumb, { transform: [{ translateX: x }] }]} />
      </View>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  testID: string;
}) {
  const s = useStyles();
  return (
    <View style={s.segmented} testID={testID}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={`${testID}-${o.value}`}
            onPress={() => onChange(o.value)}
            style={[s.segment, active && s.segmentActive]}
          >
            <Text style={[s.segmentLabel, active && s.segmentLabelActive]} numberOfLines={1}>
              {o.label}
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
    borderRadius: 20,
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
  segmented: { flexDirection: "row", height: 54, borderRadius: 20, padding: 3, gap: 3, backgroundColor: c.surfaceSecondary },
  segment: { flex: 1, height: 48, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  segmentActive: { backgroundColor: c.brandPrimary },
  segmentLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  segmentLabelActive: { fontFamily: fonts.semibold, color: c.onBrandPrimary },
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
