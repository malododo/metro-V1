// Briques « à la Réglages d'iPhone » : listes groupées, lignes avec pastille d'icône, coches, interrupteurs, sous-pages.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Toggle } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

// Fond de page gris et cartes blanches (inversé en sombre), comme Réglages
export function useGrouped() {
  const { scheme, colors } = useTheme();
  return scheme === "dark"
    ? { page: colors.surface, card: colors.surfaceSecondary }
    : { page: colors.surfaceSecondary, card: colors.surface };
}

// Couleurs des pastilles d'icône (une teinte par famille de réglages)
export const TINT = {
  blue: "#0A84FF",
  orange: "#FF9500",
  purple: "#AF52DE",
  red: "#FF3B30",
  green: "#34C759",
  indigo: "#5856D6",
  gray: "#8E8E93",
  teal: "#30B0C7",
  pink: "#FF2D55",
  yellow: "#FFCC00",
};

export function Group({ title, footer, children, testID }: { title?: string; footer?: string; children: React.ReactNode; testID?: string }) {
  const s = useStyles();
  const g = useGrouped();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={s.group} testID={testID}>
      {title ? <Text style={s.groupTitle}>{title}</Text> : null}
      <View style={[s.card, { backgroundColor: g.card }]}>
        {items.map((child, i) => (
          <View key={i}>
            {child}
            {i < items.length - 1 ? <View style={s.sep} /> : null}
          </View>
        ))}
      </View>
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

function Icon({ name, tint }: { name: string; tint: string }) {
  const s = useStyles();
  return (
    <View style={[s.icon, { backgroundColor: tint }]}>
      <Lucide name={name as any} size={17} color="#FFFFFF" />
    </View>
  );
}

export function Row({
  icon,
  tint = TINT.gray,
  label,
  sub,
  value,
  onPress,
  right,
  chevron = true,
  danger,
  badge,
  testID,
}: {
  icon?: string;
  tint?: string;
  label: string;
  sub?: string;
  value?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  chevron?: boolean;
  danger?: boolean;
  badge?: number; // pastille rouge, comme une mise à jour dans Réglages d'iPhone
  testID?: string;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && onPress ? { backgroundColor: colors.surfaceTertiary } : null]}>
      {icon ? <Icon name={icon} tint={tint} /> : null}
      <View style={{ flex: 1, gap: 2, paddingVertical: sub ? 10 : 0 }}>
        <Text style={[s.label, danger && { color: colors.error }]} numberOfLines={1}>
          {label}
        </Text>
        {sub ? (
          <Text style={s.sub} numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={s.value} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {badge ? (
        <View style={s.badge}>
          <Text style={s.badgeText}>{badge}</Text>
        </View>
      ) : null}
      {right}
      {onPress && chevron && !right ? <Lucide name="chevron-right" size={18} color={colors.border} /> : null}
    </Pressable>
  );
}

export function ToggleRow({ icon, tint, label, sub, value, onChange, testID }: {
  icon?: string;
  tint?: string;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID: string;
}) {
  return <Row icon={icon} tint={tint} label={label} sub={sub} right={<Toggle testID={testID} value={value} onChange={onChange} />} />;
}

export function CheckRow({ label, sub, selected, onPress, testID }: { label: string; sub?: string; selected: boolean; onPress: () => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <Row
      testID={testID}
      label={label}
      sub={sub}
      onPress={onPress}
      right={<View style={{ width: 22, alignItems: "center" }}>{selected ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>}
    />
  );
}

// Sous-page : bouton retour, grand titre, contenu défilant sur fond groupé
export function SubPage({ title, back = "Accueil", children, testID }: { title: string; back?: string; children: React.ReactNode; testID?: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: g.page, paddingTop: insets.top }} testID={testID}>
      <Pressable testID="subpage-back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/dashboard"))} style={s.back} hitSlop={10}>
        <Lucide name="chevron-left" size={24} color={colors.brandPrimary} />
        <Text style={s.backText}>{back}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
        <Text style={s.title}>{title}</Text>
        {children}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  group: { marginTop: 22 },
  groupTitle: { paddingHorizontal: 16, paddingBottom: 6, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  card: { borderRadius: 12, overflow: "hidden" },
  sep: { height: 1, backgroundColor: c.divider, marginLeft: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 6, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  row: { minHeight: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  label: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  value: { fontFamily: fonts.regular, fontSize: 17, color: c.muted, maxWidth: "50%" },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: "#FF3B30", alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.semibold, fontSize: 13, color: "#FFFFFF" },
  back: { height: 44, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", alignSelf: "flex-start" },
  backText: { fontFamily: fonts.regular, fontSize: 17, color: c.brandPrimary },
  title: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -0.8, color: c.onSurface, paddingHorizontal: 4, marginTop: 4 },
}));
