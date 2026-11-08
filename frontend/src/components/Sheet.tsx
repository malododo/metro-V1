// Feuille qui monte du bas (style iOS), un calendrier mensuel compact, et le cercle d'initiales des contacts.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MONTHS } from "@/src/birthdays";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export function Sheet({
  visible,
  title,
  onClose,
  children,
  right,
  testID,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  right?: React.ReactNode;
  testID?: string;
}) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable style={s.backdrop} onPress={onClose}>
          <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 16 }]} testID={testID}>
            <View style={s.grabber} />
            <View style={s.head}>
              <Text style={s.title}>{title}</Text>
              {right}
            </View>
            <ScrollView style={{ maxHeight: 560 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const WEEK = ["L", "M", "M", "J", "V", "S", "D"];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Calendrier d'un mois, comme le sélecteur de date d'iPhone : jours passés grisés, jour choisi dans un rond plein
export function MonthGrid({ value, onChange, min, testID }: { value: string | null; onChange: (ymd: string) => void; min?: Date; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const today = new Date();
  const start = value ? new Date(`${value}T12:00:00`) : today;
  const [cursor, setCursor] = useState(new Date(start.getFullYear(), start.getMonth(), 1));
  const first = (cursor.getDay() + 6) % 7;
  const days = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const floor = min ? new Date(min.getFullYear(), min.getMonth(), min.getDate()) : null;
  const move = (n: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const canBack = !floor || new Date(cursor.getFullYear(), cursor.getMonth(), 1) > floor;
  return (
    <View testID={testID}>
      <View style={s.monthHead}>
        <Text style={s.monthTitle}>
          {MONTHS[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
        <View style={{ flexDirection: "row", gap: 18 }}>
          <Pressable onPress={() => canBack && move(-1)} hitSlop={10} testID={`${testID}-prev`}>
            <Lucide name="chevron-left" size={22} color={canBack ? colors.brandPrimary : colors.border} />
          </Pressable>
          <Pressable onPress={() => move(1)} hitSlop={10} testID={`${testID}-next`}>
            <Lucide name="chevron-right" size={22} color={colors.brandPrimary} />
          </Pressable>
        </View>
      </View>
      <View style={s.weekRow}>
        {WEEK.map((w, i) => (
          <Text key={i} style={s.weekDay}>
            {w}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={s.weekRow}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={s.cell} />;
            const date = new Date(cursor.getFullYear(), cursor.getMonth(), d);
            const key = ymd(date);
            const past = !!floor && date < floor;
            const sel = key === value;
            const isToday = key === ymd(today);
            return (
              <Pressable key={i} style={s.cell} disabled={past} onPress={() => onChange(key)} testID={`${testID}-${key}`}>
                <View collapsable={false} style={[s.dayDot, { backgroundColor: sel ? colors.brandPrimary : "transparent" }]}>
                  <Text style={[s.dayText, past && { color: colors.border }, isToday && !sel && { color: colors.brandPrimary, fontFamily: fonts.semibold }, sel && { color: colors.onBrandPrimary, fontFamily: fonts.semibold }]}>
                    {d}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function Initials({ name, size = 32, tint }: { name: string; size?: number; tint?: string }) {
  const s = useStyles();
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <View style={[s.initials, { width: size, height: size, borderRadius: size / 2 }, tint ? { backgroundColor: tint } : null]}>
      <Text style={[s.initialsText, { fontSize: size * 0.4 }, tint ? { color: "#FFFFFF" } : null]}>{letters || "?"}</Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 12, gap: 14 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 100, backgroundColor: c.border },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 32 },
  title: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.5, color: c.onSurface },
  monthHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 8 },
  monthTitle: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, textTransform: "capitalize" },
  weekRow: { flexDirection: "row" },
  weekDay: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: 12, color: c.muted, paddingVertical: 4 },
  cell: { flex: 1, height: 44, alignItems: "center", justifyContent: "center" },
  dayDot: { width: 38, height: 38, borderRadius: 19, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fonts.regular, fontSize: 18, color: c.onSurface },
  initials: { backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  initialsText: { fontFamily: fonts.semibold, color: c.onSurfaceTertiary },
}));
