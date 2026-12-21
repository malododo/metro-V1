// V14 (ARCH-02) : les petits morceaux de l'accueil : l'état de l'objet, une tuile, le fondu du haut, les heures.
import Lucide from "@react-native-vector-icons/lucide";
import { GUIMARD } from "@/src/guimard";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { FitText } from "@/src/components/FitText";
import { Text } from "@/src/components/TText";
import { Image as ExpoImage } from "expo-image";
import { pictureSource, usePendingWrites } from "@/src/api";
import { TINT, useGrouped } from "@/src/components/IosList";
import { t } from "@/src/i18n";
import { PressableScale } from "@/src/components/ui";
import { useTheme, ink } from "@/src/theme";
import { DUR, EASE, move } from "@/src/motion";
import { quiet } from "@/src/quiet";
import { useStyles } from "@/src/home/styles";

// La ligne sous le cadre (V10, point 9) : « Au mur · vu il y a 2 min » (point vert : l'objet a lu il y a moins de 3 min,
// orange sinon), et « Envoi à l'écran… » tant qu'un changement attend le serveur.
export function SyncLine({ lastSeen, paired, onBand }: { lastSeen: string | null; paired: boolean; onBand?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const pending = usePendingWrites();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 10000);
    return () => clearInterval(id);
  }, []);
  if (!paired) return null;
  const ago = lastSeen ? Math.max(0, Math.round((Date.now() - new Date(lastSeen).getTime()) / 1000)) : null;
  const fresh = ago != null && ago < 180;
  // des phrases entières (pas des morceaux) : chaque langue garde son ordre des mots
  const seen = ago == null ? t("Écran jamais connecté") : ago < 60 ? t("Au mur · à l’instant") : ago < 3600 ? t(`Au mur · vu il y a ${Math.round(ago / 60)} min`) : t(`Au mur · vu il y a ${Math.round(ago / 3600)} h`);
  return (
    <View style={s.sync} testID="dashboard-sync">
      {pending ? <ActivityIndicator size="small" color={colors.brandPrimary} /> : <View style={[s.syncDot, { backgroundColor: fresh ? ink.green : TINT.orange }]} />}
      <Text style={[s.syncText, onBand && { color: "rgba(255,255,255,0.85)" }, pending ? { color: onBand ? ink.white : colors.brandPrimary } : null]} numberOfLines={1}>
        {pending ? t("Envoi à l’écran…") : seen}
      </Text>
    </View>
  );
}

// V10, point 7 : la seule trace du hors ligne à l'accueil. Rien à toucher : l'appli réessaie toute seule, les réglages
// changés entre-temps partent au retour du réseau (« Envoi à l'écran… »).
// V13, point 7 : un réglage changé hors ligne (un autre écran choisi en glissant…) attend le retour du réseau, et la
// ligne le dit
export function OfflineLine({ onBand }: { onBand?: boolean }) {
  const s = useStyles();
  const pending = usePendingWrites();
  return (
    <View style={s.sync} testID="dashboard-offline">
      <View style={[s.syncDot, { backgroundColor: TINT.orange }]} />
      <Text style={[s.syncText, onBand && { color: "rgba(255,255,255,0.85)" }]} numberOfLines={1}>
        {pending ? t("Hors ligne · envoyé dès le retour du réseau") : t("Hors ligne")}
      </Text>
    </View>
  );
}

// V11 suite, point 10 : « dans 274 min » devient l'heure du départ (5:39) ; la nuit, un départ du petit matin est le
// premier de la journée
export function clockIn(min: number, now = new Date()): string {
  const d = new Date(now.getTime() + min * 60000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function firstOfDay(min: number, now = new Date()): boolean {
  const d = new Date(now.getTime() + min * 60000);
  const h = now.getHours();
  return min >= 60 && (h >= 22 || h < 5) && d.getHours() >= 4 && d.getHours() < 8;
}

// Mélange deux couleurs #RRGGBB (t = part de la seconde) : le dégradé du bandeau suit la couleur de l'appli
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const [x, y] = [p(a), p(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// Heure habituelle du dernier métro parisien : vers 0 h 40 en semaine, 1 h 40 les nuits de vendredi et samedi
export function lastMetroTime(now: Date) {
  const base = new Date(now);
  if (base.getHours() < 5) base.setDate(base.getDate() - 1); // après minuit : la nuit d'hier
  const weekendNight = base.getDay() === 5 || base.getDay() === 6;
  const t = new Date(base);
  t.setDate(t.getDate() + 1);
  t.setHours(weekendNight ? 1 : 0, 40, 0, 0);
  return t;
}

// V13 (point 20, épuré) : une seule entrée douce pour tout ce qui arrive ensemble — plus de décalage d'une carte à
// l'autre (« delay » est gardé pour ne rien casser, mais ignoré) ; un fondu et 6 points de montée, en 0,3 s
export function Appear({ children }: { children: React.ReactNode; delay?: number }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    move(a, { toValue: 1, duration: DUR.open, easing: EASE.out, useNativeDriver: true }).start();
  }, [a]);
  return <Animated.View style={{ opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>{children}</Animated.View>;
}

// V11 suite, point 7 (proposé) : le dessin ou la photo qui est sur l'objet, en petit, dans son cadre en noyer
export function MiniPicture({ kind, v }: { kind: "drawing" | "photo"; v?: number | null }) {
  const s = useStyles();
  const [src, setSrc] = useState<{ uri: string; headers?: Record<string, string> } | null>(null);
  useEffect(() => {
    let alive = true;
    pictureSource(kind, v).then((x) => alive && setSrc(x)).catch(quiet("dashboard:1685"));
    return () => {
      alive = false;
    };
  }, [kind, v]);
  return (
    <View style={s.miniWalnut} testID={`mini-${kind}`}>
      <View style={[s.miniInk, { paddingHorizontal: 0, overflow: "hidden" }]}>
        {src ? <ExpoImage source={src} style={{ width: "100%", height: "100%" }} contentFit={kind === "photo" ? "cover" : "contain"} transition={150} /> : null}
      </View>
    </View>
  );
}

// Tuile du bas, comme le Centre de contrôle d'iOS : pastille ronde à gauche, nom en gras, état dessous.
// Éteinte : pastille grise, icône en couleur. Allumée : pastille pleine de sa couleur (icône blanche), état dans cette couleur.
export function ShortcutTile({ icon, label, state, short, color, on, onPress, onLongPress, testID }: { icon: string; label: string; state: string; short?: string[]; color: string; on: boolean; onPress: () => void; onLongPress?: () => void; testID: string }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const a = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    // V11 (Q05) : un fondu d'opacité (sur le fil natif) au lieu d'un mélange de couleurs (sur le fil JavaScript)
    Animated.timing(a, { toValue: on ? 1 : 0, duration: DUR.small, useNativeDriver: true }).start();
  }, [on, a]);
  return (
    <PressableScale testID={testID} onPress={onPress} onLongPress={onLongPress} style={[s.sc, { backgroundColor: g.card }]} scaleTo={0.96} accessibilityLabel={`${t(label)}, ${t(state)}`}>
      <View style={[s.scCircle, { backgroundColor: scheme === "dark" ? GUIMARD.offDark : GUIMARD.off, overflow: "hidden" }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: a }]} />
        <Lucide name={icon as any} size={21} color={on ? ink.white : color} />
      </View>
      {/* V11 suite, point 9 : le texte rétrécit, il ne passe jamais à la ligne lettre par lettre */}
      <View style={{ flex: 1, minWidth: 0 }}>
        <FitText text={label} style={s.scLabel} />
        <FitText text={state} short={short} style={[s.scState, { color: on ? color : colors.muted }]} />
      </View>
    </PressableScale>
  );
}

// V13 (09/12) : sous l'heure et les notifications, la couleur du bandeau, pleine en haut puis qui s'efface sur 28 points
const withAlpha = (hex: string, a: number) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export function StatusFade({ top, color, testID }: { top: number; color: string; testID?: string }) {
  const h = top + 28;
  return (
    <LinearGradient
      pointerEvents="none"
      testID={testID}
      colors={[withAlpha(color, 1), withAlpha(color, 0.96), withAlpha(color, 0.55), withAlpha(color, 0)]}
      locations={[0, Math.max(0.1, (top - 4) / h), Math.min(0.95, (top + 10) / h), 1]}
      style={{ position: "absolute", top: 0, left: 0, right: 0, height: h }}
    />
  );
}
