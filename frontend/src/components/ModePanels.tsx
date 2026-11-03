// Les deux modes de l'objet, réglés depuis l'app :
//  • Transport : 1, 2 ou 3 métros / RER / bus, chacun avec sa mise en page dédiée sur l'écran ;
//  • Horloge : 4 cadrans (numérique, aiguilles, en lettres, chevet) et leurs options.
// Le bouton de l'objet passe de l'un à l'autre (appui court) ; un appui long change de cadran.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { CLOCK_STYLES, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, DisplayMode } from "@/src/api";
import { ClockData, DESIGN_H, DESIGN_W, EinkClockScreen } from "@/src/components/EinkClock";
import { Segmented, Toggle } from "@/src/components/ui";
import { EinkInvert, fonts, makeStyles, useTheme } from "@/src/theme";

// ------------------------------------------------------------------ vignette e-ink (mise à l'échelle)
export function MiniCanvas({ children, dark, testID }: { children: React.ReactNode; dark?: boolean; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const k = w / DESIGN_W;
  return (
    <View
      testID={testID}
      style={[s.mini, dark && { backgroundColor: colors.einkInk, borderColor: colors.einkInk }]}
      onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)}
    >
      {w > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            width: DESIGN_W,
            height: DESIGN_H,
            padding: 15,
            left: (w - DESIGN_W) / 2,
            top: (w / (800 / 480) - DESIGN_H) / 2,
            transform: [{ scale: k }],
          }}
        >
          <EinkInvert value={!!dark}>{children}</EinkInvert>
        </View>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ sélecteur de mode
export function ModeSwitch({ mode, onChange }: { mode: DisplayMode; onChange: (m: DisplayMode) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const items: { m: DisplayMode; label: string; icon: string }[] = [
    { m: "transport", label: "Transport", icon: "train-front" },
    { m: "clock", label: "Horloge", icon: "clock" },
  ];
  return (
    <View style={s.switch} testID="mode-switch" accessibilityRole="radiogroup">
      {items.map((it) => {
        const on = mode === it.m;
        return (
          <Pressable
            key={it.m}
            testID={`mode-${it.m}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(it.m)}
            style={[s.switchItem, on && { backgroundColor: colors.surface, borderColor: colors.onSurface }]}
          >
            <Lucide name={it.icon as any} size={20} color={on ? colors.onSurface : colors.muted} />
            <Text style={[s.switchLabel, on && { color: colors.onSurface }]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ------------------------------------------------------------------ mode Transport : combien ?
// Petit schéma de l'écran pour 1, 2 ou 3 transports (la même mise en page que l'objet)
function CountThumb({ n }: { n: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ink = colors.einkInk;
  const bar = (w: string | number, h = 5, o = 1) => <View style={{ width: w as any, height: h, borderRadius: h / 2, backgroundColor: ink, opacity: o }} />;
  if (n === 1)
    return (
      <View style={s.thumb}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={[s.dot, { backgroundColor: ink }]} />
          {bar("45%", 4)}
        </View>
        <Text style={[s.thumbBig, { color: ink }]}>4</Text>
        {bar("30%", 3, 0.5)}
      </View>
    );
  if (n === 2)
    return (
      <View style={[s.thumb, { flexDirection: "row", gap: 6 }]}>
        {["4", "11"].map((m, i) => (
          <View key={i} style={{ flex: 1, gap: 3, borderLeftWidth: i ? 1 : 0, borderColor: ink, paddingLeft: i ? 6 : 0 }}>
            <View style={[s.dot, { backgroundColor: ink }]} />
            <Text style={[s.thumbMid, { color: ink }]}>{m}</Text>
          </View>
        ))}
      </View>
    );
  return (
    <View style={[s.thumb, { justifyContent: "space-evenly" }]}>
      {["4", "11", "7"].map((m, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={[s.dotSm, { backgroundColor: ink }]} />
          <View style={{ flex: 1 }}>{bar("70%", 3)}</View>
          <Text style={[s.thumbSm, { color: ink }]}>{m}</Text>
        </View>
      ))}
    </View>
  );
}

// Vignette « Sur mesure » : une grille de widgets
function CustomThumb() {
  const s = useStyles();
  const { colors } = useTheme();
  const cell = (flex: number) => <View style={{ flex, borderWidth: 1, borderColor: colors.einkInk, borderRadius: 3 }} />;
  return (
    <View style={[s.thumb, { gap: 3 }]}>
      <View style={{ flex: 2, flexDirection: "row", gap: 3 }}>
        {cell(1)}
        {cell(1)}
      </View>
      <View style={{ flex: 1, flexDirection: "row", gap: 3 }}>
        {cell(2)}
        {cell(1)}
      </View>
    </View>
  );
}

// « Un seul / Deux / Trois / Sur mesure » : les 3 mises en page simples, ou la disposition libre avec des widgets
export function TransportCount({
  count,
  available,
  dark,
  custom,
  onChange,
  onCustom,
}: {
  count: number;
  available: number; // nombre de transports enregistrés
  dark: boolean;
  custom: boolean; // une disposition sur mesure (widgets) est active
  onChange: (n: number) => void;
  onCustom: () => void; // ouvre l'éditeur de widgets
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const [confirm, setConfirm] = useState<number | null>(null);
  const labels = ["Un seul", "Deux", "Trois"];
  // Quitter « Sur mesure » remplace la disposition : on demande un 2e appui pour ne rien perdre par erreur
  const pick = (n: number) => {
    if (custom && confirm !== n) return setConfirm(n);
    setConfirm(null);
    onChange(n);
  };
  const tile = (key: string, on: boolean, label: string, thumb: React.ReactNode, onPress: () => void, hint?: string | null) => (
    <Pressable
      key={key}
      testID={`transport-count-${key}`}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[s.countTile, on && { borderColor: colors.brandPrimary, backgroundColor: colors.selectedCard }]}
    >
      <View style={[s.countScreen, dark && { backgroundColor: colors.einkInk, borderColor: colors.einkInk }]}>
        <EinkInvert value={dark}>{thumb}</EinkInvert>
      </View>
      <Text style={[s.countLabel, on && { color: colors.brandPrimary }]} numberOfLines={1}>
        {label}
      </Text>
      {hint ? <Text style={s.countHint}>{hint}</Text> : null}
    </Pressable>
  );
  return (
    <View>
      <View style={s.countRow} testID="transport-count">
        {[1, 2, 3].map((n) =>
          tile(String(n), !custom && count === n, labels[n - 1], <CountThumb n={n} />, () => pick(n), n > available ? `+ ${n - available} à ajouter` : null),
        )}
        {tile("custom", custom, "Sur mesure", <CustomThumb />, onCustom, "widgets")}
      </View>
      {confirm != null ? (
        <Text style={[s.optSub, { paddingTop: 8, paddingHorizontal: 4, color: colors.warning }]} testID="transport-count-confirm">
          Touchez encore « {labels[confirm - 1]} » pour remplacer votre disposition sur mesure.
        </Text>
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ mode Horloge : cadran + options
export function ClockPanel({
  style,
  options,
  clock,
  onStyle,
  onOptions,
}: {
  style: ClockStyle;
  options?: ClockOptions;
  clock: ClockData;
  onStyle: (st: ClockStyle) => void;
  onOptions: (o: ClockOptions) => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const o = { ...DEFAULT_CLOCK_OPTIONS, ...(options ?? {}) };
  const set = (patch: Partial<ClockOptions>) => onOptions({ ...o, ...patch });
  const row = (label: string, key: "dark" | "show_date" | "show_weather" | "show_alarm", sub?: string, last?: boolean) => (
    <View style={[s.optRow, !last && s.divider]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.optLabel}>{label}</Text>
        {sub ? <Text style={s.optSub}>{sub}</Text> : null}
      </View>
      <Toggle testID={`clock-opt-${key}`} value={o[key]} onChange={(v) => set({ [key]: v } as Partial<ClockOptions>)} />
    </View>
  );
  return (
    <View testID="clock-panel">
      <View style={s.grid}>
        {CLOCK_STYLES.map((c) => {
          const on = c.style === style;
          return (
            <Pressable
              key={c.style}
              testID={`clock-style-${c.style}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${c.label} : ${c.desc}`}
              onPress={() => onStyle(c.style)}
              style={[s.tile, on && { borderColor: colors.brandPrimary, backgroundColor: colors.selectedCard }]}
            >
              <MiniCanvas dark={o.dark}>
                <EinkClockScreen style={c.style} data={clock} options={o} />
              </MiniCanvas>
              <View style={s.tileFooter}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.tileLabel, on && { color: colors.brandPrimary }]}>{c.label}</Text>
                  <Text style={s.tileDesc} numberOfLines={1}>
                    {c.desc}
                  </Text>
                </View>
                {on ? <Lucide name="check" size={16} color={colors.brandPrimary} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={s.opts}>
        {row("Fond noir", "dark", "Chiffres blancs sur fond noir")}
        {style !== "alarm" ? row("Date", "show_date") : null}
        {style !== "alarm" ? row("Météo", "show_weather") : null}
        {row("Prochain réveil", "show_alarm", undefined, style !== "digital" && style !== "analog")}
        {style === "digital" ? (
          <View style={s.optRow}>
            <Text style={[s.optLabel, { flex: 1 }]}>Chiffres</Text>
            <Segmented<ClockOptions["digits"]>
              testID="clock-digits"
              value={o.digits}
              onChange={(v) => set({ digits: v })}
              options={[
                { value: "segments", label: "Épais" },
                { value: "thin", label: "Fins" },
              ]}
            />
          </View>
        ) : null}
        {style === "analog" ? (
          <View style={s.optRow}>
            <Text style={[s.optLabel, { flex: 1 }]}>Graduations</Text>
            <Segmented<ClockOptions["ticks"]>
              testID="clock-ticks"
              value={o.ticks}
              onChange={(v) => set({ ticks: v })}
              options={[
                { value: "all", label: "Toutes" },
                { value: "hours", label: "Heures" },
                { value: "none", label: "Aucune" },
              ]}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  // sélecteur de mode
  switch: { flexDirection: "row", gap: 8 },
  switchItem: {
    flex: 1,
    height: 64,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  switchLabel: { fontFamily: fonts.semibold, fontSize: 15, color: c.muted },
  // vignettes
  mini: {
    width: "100%",
    aspectRatio: 800 / 480,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.einkBg,
    overflow: "hidden",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { width: "48%", flexGrow: 1, borderRadius: 16, borderWidth: 2, borderColor: "transparent", backgroundColor: c.surfaceSecondary, padding: 8, gap: 8 },
  tileFooter: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2 },
  tileLabel: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  tileDesc: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  // nombre de transports
  countRow: { flexDirection: "row", gap: 6 },
  countTile: { flex: 1, borderRadius: 14, borderWidth: 2, borderColor: "transparent", backgroundColor: c.surfaceSecondary, padding: 6, gap: 5, alignItems: "center" },
  countScreen: { width: "100%", aspectRatio: 800 / 480, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.einkBg, overflow: "hidden" },
  countLabel: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
  countHint: { fontFamily: fonts.regular, fontSize: 11, color: c.muted, marginTop: -4 },
  thumb: { flex: 1, padding: 6, gap: 2 },
  thumbBig: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 28, letterSpacing: -1 },
  thumbMid: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 20 },
  thumbSm: { fontFamily: fonts.bold, fontSize: 10, lineHeight: 11 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  dotSm: { width: 6, height: 6, borderRadius: 3 },
  // options
  opts: { marginTop: 10, borderRadius: 20, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  optRow: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  optLabel: { fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  optSub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
}));
