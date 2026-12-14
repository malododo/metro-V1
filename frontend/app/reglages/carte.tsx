// /reglages/carte — V14 (point 6, maquette « Réglages de la carte, plus légers », gardée le 13/12) : une page courte.
// En haut, l'aperçu de la vraie carte (MapPreview) ; puis les 3 réglages principaux : le fond de carte en 4 vignettes
// (Plans, Transports, Sombre, Satellite), Ouvrir sur, Mode sombre ; puis 4 pages : Ce qu'on voit, Bouger la carte,
// Station touchée, Hors ligne. Développeur (le banc d'essai) seulement sur le compte de l'organisateur.
// (V13 : les 18 réglages étaient tous sur cette page.) Tout s'applique tout de suite à la carte ouverte.
import { router } from "expo-router";
import React from "react";
import { Pressable, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useShowAdmin } from "@/src/adminView";
import { Group, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { MapPreview } from "@/src/components/MapPreview";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { useMapLook } from "@/src/map/LayersSheet";
import { MapDark, MapOpen, useMapPrefs } from "@/src/map/mapPrefs";
import type { MapType } from "@/src/map/style";
import { fonts, useTheme } from "@/src/theme";

// une vignette par fond, dessinée comme sur la maquette : le fond, quelques rues, trois lignes de métro
const BG: Record<MapType, { bg: string; street: string; lines: boolean }> = {
  plans: { bg: "#F2F1EE", street: "#FFFFFF", lines: true },
  transport: { bg: "#F7F6F3", street: "#E4E2DD", lines: true },
  dark: { bg: "#1C1C1E", street: "#3A3A3C", lines: true },
  satellite: { bg: "#8C9C82", street: "#A9B5A0", lines: false },
};
function Vignette({ type, w, h }: { type: MapType; w: number; h: number }) {
  const v = BG[type];
  const dim = type === "dark" ? 0.75 : 1;
  return (
    <Svg width={w} height={h} viewBox="0 0 80 56">
      <Rect x={0} y={0} width={80} height={56} fill={v.bg} />
      {[10, 24, 38, 52].map((y) => (
        <Path key={`h${y}`} d={`M0 ${y} L80 ${y - 6}`} stroke={v.street} strokeWidth={2} />
      ))}
      {[14, 34, 54, 70].map((x) => (
        <Path key={`v${x}`} d={`M${x} 0 L${x + 6} 56`} stroke={v.street} strokeWidth={2} />
      ))}
      {v.lines ? (
        <>
          <Path d="M16 0 L30 56" stroke="#0064B0" strokeWidth={2.4} opacity={dim} />
          <Path d="M0 12 L34 20 L80 26" stroke="#FFCD00" strokeWidth={2.4} opacity={dim} />
          <Path d="M64 0 L50 56" stroke="#00814F" strokeWidth={2.4} opacity={dim} />
          <Path d="M0 50 L80 40" stroke="#CF009E" strokeWidth={2.4} opacity={dim} />
        </>
      ) : null}
    </Svg>
  );
}

export function MapBackgrounds() {
  const [look, setLook] = useMapLook();
  const { colors } = useTheme();
  const g = useGrouped();
  const types: { v: MapType; label: string }[] = [
    { v: "plans", label: "Plans" },
    { v: "transport", label: "Transports" },
    { v: "dark", label: "Sombre" },
    { v: "satellite", label: "Satellite" },
  ];
  return (
    <View style={{ marginTop: 22 }}>
      <Text style={{ paddingHorizontal: 16, paddingBottom: 7, fontFamily: fonts.medium, fontSize: 13.5, color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{t("Fond de carte")}</Text>
      <View style={{ backgroundColor: g.card, borderRadius: 22, padding: 12, flexDirection: "row", gap: 8 }}>
        {types.map(({ v, label }) => {
          const on = look.type === v;
          return (
            <Pressable key={v} onPress={() => setLook({ ...look, type: v })} style={{ flex: 1, alignItems: "center", gap: 6 }} testID={`carte-type-${v}`} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <View style={{ width: "100%", aspectRatio: 80 / 56, borderRadius: 10, overflow: "hidden", borderWidth: on ? 3 : 1, borderColor: on ? colors.brandPrimary : colors.divider }}>
                <Vignette type={v} w={200} h={140} />
              </View>
              <Text style={{ fontFamily: on ? fonts.semibold : fonts.regular, fontSize: 13, color: on ? colors.brandPrimary : colors.onSurface }} numberOfLines={1}>
                {t(label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function ReglagesCarte() {
  const [prefs, setPrefs] = useMapPrefs();
  const showAdmin = useShowAdmin();
  return (
    <SubPage title={t("Carte")} back={t("Réglages")} testID="reglages-carte">
      <View style={{ marginTop: 14 }}>
        <MapPreview />
      </View>
      <MapBackgrounds />
      <Group>
        <MenuRow<MapOpen>
          icon="navigation"
          tint={TINT.blue}
          label={t("Ouvrir sur")}
          value={prefs.open}
          options={[
            { value: "me", label: t("Ma position") },
            { value: "last", label: t("Là où je l’ai laissée") },
            { value: "home", label: t("Ma maison") },
          ]}
          onChange={(v) => setPrefs({ ...prefs, open: v })}
          testID="carte-open"
        />
        <MenuRow<MapDark>
          icon="moon"
          tint={TINT.indigo}
          label={t("Mode sombre")}
          value={prefs.dark}
          options={[
            { value: "auto", label: t("Comme le téléphone") },
            { value: "on", label: t("Toujours") },
            { value: "off", label: t("Jamais") },
          ]}
          onChange={(v) => setPrefs({ ...prefs, dark: v })}
          testID="carte-dark"
        />
      </Group>
      <Group>
        <Row icon="eye" tint={TINT.green} label={t("Ce qu’on voit")} onPress={() => router.push("/reglages/carte-voir" as any)} testID="carte-voir" />
        <Row icon="hand" tint={TINT.pink} label={t("Bouger la carte")} onPress={() => router.push("/reglages/carte-bouger" as any)} testID="carte-bouger" />
        <Row icon="bell" tint={TINT.orange} label={t("Station touchée")} onPress={() => router.push("/reglages/carte-station" as any)} testID="carte-station" />
        <Row icon="wifi-off" tint={TINT.gray} label={t("Hors ligne")} onPress={() => router.push("/reglages/hors-ligne" as any)} testID="carte-offline" />
      </Group>
      {showAdmin ? (
        <Group title={t("Développeur")}>
          <Row icon="chart-line" tint={TINT.gray} label={t("Banc d’essai de la carte")} onPress={() => router.push("/reglages/banc-carte" as any)} testID="carte-banc" />
        </Group>
      ) : null}
    </SubPage>
  );
}
