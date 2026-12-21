// Réglages du téléphone › Accessibilité. V12 (point 26, choix B « Avec aperçu », maquette page 48) : en haut, une vraie
// rangée de l'accueil (12 Abbesses → Mairie d'Issy, 7 min) qui grossit et change de contraste en direct pendant qu'on
// règle ; puis Texte (la taille du texte en glissière, l'appli suit aussi la taille choisie dans Android ; le contraste
// renforcé), Mouvement et Lecteur d'écran. Les icônes de couleur restent, comme dans Réglages › Accessibilité d'iPhone.
import { useRef, useState } from "react";
import { LayoutChangeEvent, View } from "react-native";

import { A11Y_WIRED, A11yPrefs, haptic, MotionSpeed, TEXT_SIZES, textSizeIndex, useA11y } from "@/src/a11y";
import { MOTION_SPEEDS } from "@/src/motion";
import { Group, MenuRow, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

function Option({ k, icon, tint, label }: { k: keyof A11yPrefs; icon: string; tint: string; label: string }) {
  const [a11y, set] = useA11y();
  return <SwitchRow testID={`a11y-${k}`} icon={icon} tint={tint} label={label} soon={!A11Y_WIRED[k]} value={!!a11y[k]} onChange={(v) => set({ [k]: v } as Partial<A11yPrefs>)} />;
}

// 9/12 : la vitesse de toutes les animations (src/motion.ts)
function SpeedRow() {
  const [a11y, set] = useA11y();
  return (
    <MenuRow<MotionSpeed>
      testID="a11y-motion-speed"
      icon="gauge"
      tint={TINT.teal}
      label="Vitesse des animations"
      value={a11y.motionSpeed ?? "normale"}
      options={MOTION_SPEEDS.map((x) => ({ value: x.value, label: x.label }))}
      onChange={(v) => set({ motionSpeed: v })}
    />
  );
}

// la glissière à 4 crans (Petit, Standard, Grand, Très grand), entre un petit et un grand « A »
function SizeSlider() {
  const s = useStyles();
  const { colors } = useTheme();
  const [a11y, set] = useA11y();
  const i = textSizeIndex(a11y);
  const [w, setW] = useState(0);
  const left = useRef(0);
  const pick = (x: number) => {
    if (!w) return;
    const n = Math.max(0, Math.min(3, Math.round((x / w) * 3)));
    if (n !== textSizeIndex()) {
      haptic("select");
      set({ textSize: n, bigText: n >= 2 });
    }
  };
  return (
    <View style={s.slider}>
      <Text style={[s.aSmall, { color: colors.onSurface }]} allowFontScaling={false}>A</Text>
      <View
        style={s.track}
        onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          left.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
          pick(e.nativeEvent.locationX);
        }}
        onResponderMove={(e) => pick(e.nativeEvent.pageX - left.current)}
        testID="a11y-text-size"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t("Taille du texte")}
        accessibilityValue={{ text: t(TEXT_SIZES[i].label) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => set({ textSize: Math.max(0, Math.min(3, i + (e.nativeEvent.actionName === "increment" ? 1 : -1))) })}
      >
        <View style={[s.rail, { backgroundColor: colors.surfaceTertiary }]} />
        <View style={[s.rail, { backgroundColor: colors.brandPrimary, width: (w * i) / 3 }]} />
        <View pointerEvents="none" style={[s.thumb, { left: (w * i) / 3 - 14 }]} />
      </View>
      <Text style={[s.aBig, { color: colors.onSurface }]} allowFontScaling={false}>A</Text>
    </View>
  );
}

export default function Accessibility() {
  const s = useStyles();
  const g = useGrouped();
  const [a11y] = useA11y();
  const i = textSizeIndex(a11y);
  return (
    <SubPage title="Accessibilité" back="Réglages" testID="settings-accessibility">
      {/* l'aperçu : la rangée de l'accueil telle qu'elle sera avec ces réglages */}
      <Group title="Aperçu" footer="L’accueil tel qu’il sera avec vos réglages.">
        <View style={[s.preview, { backgroundColor: g.card }]} testID="a11y-preview">
          <LineBadge line={{ id: "demo-12", code: "12", color: "#007852", text_color: ink.white, mode: "metro" } as any} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={s.pName} numberOfLines={1}>Abbesses → Mairie d’Issy</Text>
            <Text style={s.pState} numberOfLines={1}>{`● ${t("Trafic normal")}`}</Text>
          </View>
          <Text style={s.pMin}>
            7<Text style={s.pUnit}> min</Text>
          </Text>
        </View>
      </Group>

      <Group title="Texte">
        <Row icon="a-large-small" tint={TINT.blue} label="Taille du texte" value={TEXT_SIZES[i].label} chevron={false} />
        <SizeSlider />
        <Option k="contrast" icon="contrast" tint={TINT.gray} label="Contraste renforcé" />
      </Group>

      <Group title="Mouvement">
        <Option k="reduceMotion" icon="move" tint={TINT.purple} label="Réduire les animations" />
        <SpeedRow />
        <Option k="haptics" icon="vibrate" tint={TINT.orange} label="Vibrations" />
      </Group>

      <Group title="Lecteur d’écran">
        <Option k="speak" icon="audio-lines" tint={TINT.green} label="Lire les départs en phrases" />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  pName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  pState: { fontFamily: fonts.medium, fontSize: fs.small, color: ink.greenText },
  pMin: { fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.4, color: c.onSurface },
  pUnit: { fontFamily: fonts.medium, fontSize: fs.text, letterSpacing: 0 },
  slider: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  aSmall: { fontFamily: fonts.regular, fontSize: fs.small },
  aBig: { fontFamily: fonts.regular, fontSize: fs.title },
  track: { flex: 1, height: 32, justifyContent: "center" },
  rail: { position: "absolute", left: 0, right: undefined, height: 4, borderRadius: radii.round, width: "100%" },
  thumb: { position: "absolute", width: 28, height: 28, borderRadius: radii.round, backgroundColor: ink.white, shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
}));
