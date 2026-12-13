// Réglages › Horloge › « Réglages de ce cadran » (V14, point 3, maquette validée le 13/12) : l'aperçu du cadran en haut,
// qui suit les réglages, puis ce que CE cadran règle pour lui seul (épaisseur, séparateur, fond, ampoules, chiffres,
// graduations, lune). Ce qui marche sur tous les cadrans d'une famille (date, météo, réveil, couleurs…) est dans
// « Réglages de la famille ». Une couleur par réglage, la même partout (src/clockSettings.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import React from "react";
import { useWindowDimensions, View } from "react-native";

import { CLOCK_FAMILIES, CLOCK_STYLES, clockFace, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, FACE_WEIGHTS, FaceOptions, faceOptions } from "@/src/api";
import { FaceThumb } from "@/src/components/ClockFaces";
import { Group, MenuRow, Row, SubPage, ToggleRow } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { BG_OPTIONS, BULB_OPTIONS, faceOwn, NUMERAL_OPTIONS, SEP_OPTIONS, SET_TINT, TICK_OPTIONS, V14_SETTINGS, WEIGHT_LABEL } from "@/src/clockSettings";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function FaceSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const { width: screenW } = useWindowDimensions();
  const params = useLocalSearchParams<{ style?: string }>();
  const style = (CLOCK_STYLES.some((c) => c.style === params.style) ? params.style : m.clockStyle) as ClockStyle;
  const face = clockFace(style);
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const fo = faceOptions(o, style);
  const set = (patch: Partial<ClockOptions>) => {
    const next = { ...o, ...patch };
    m.patchDevice({ clock_options: next }, { clock_options: next });
  };
  const setFace = (patch: FaceOptions) => set({ faces: { ...(o.faces ?? {}), [style]: { ...(o.faces?.[style] ?? {}), ...patch } } });
  const own = faceOwn(style);
  // V14 (point 4) : les nouveaux cadrans ont leurs 5 réglages (src/clockSettings.ts : V14_SETTINGS)
  const v14 = V14_SETTINGS[style];
  const any = Object.values(own).some(Boolean) || !!v14;
  const setX = (i: number, v: number) => {
    const x = [...fo.x];
    x[i] = v;
    setFace({ x });
  };
  const v14Group = (group: "Style" | "Affichage") => {
    const list = (v14 ?? []).filter((z) => z.group === group);
    if (!list.length) return null;
    return (
      <Group title={group} key={group}>
        {list.map((z) =>
          z.options ? (
            <MenuRow key={z.i} icon={z.icon} tint={z.tint} testID={`face-x${z.i}`} label={z.label} value={fo.x[z.i] ?? 0} options={z.options.map((label, value) => ({ value, label }))} onChange={(v) => setX(z.i, v as number)} />
          ) : (
            <ToggleRow key={z.i} icon={z.icon} tint={z.tint} label={z.label} value={(fo.x[z.i] ?? 0) === 0} onChange={(on) => setX(z.i, on ? 0 : 1)} testID={`face-x${z.i}`} />
          ),
        )}
      </Group>
    );
  };
  const famLabel = CLOCK_FAMILIES.find((f) => f.key === face.family)?.label ?? "";
  const w = Math.round(Math.min(screenW - 72, 360));

  return (
    <SubPage title={face.label} back="Horloge" testID="settings-face">
      <View style={s.preview} testID="face-preview">
        <FaceThumb style={style} width={w} />
      </View>
      {v14 ? (
        <>
          {v14Group("Style")}
          {v14Group("Affichage")}
        </>
      ) : any ? (
        <Group title="Style" footer={style === "grid" ? "La grille reste seule à l’écran, pour être lisible de loin : pas de message ni de bandeau." : undefined}>
          {own.weight ? (
            <MenuRow icon="bold" tint={SET_TINT.weight} testID="face-weight" label="Épaisseur" value={fo.weight} options={FACE_WEIGHTS[style]!.map((x) => ({ value: x, ...WEIGHT_LABEL[x] }))} onChange={(v) => setFace({ weight: v })} />
          ) : null}
          {own.sep ? <MenuRow icon="ellipsis-vertical" tint={SET_TINT.sep} testID="face-sep" label="Séparateur" value={fo.sep} options={SEP_OPTIONS} onChange={(v) => setFace({ sep: v })} /> : null}
          {own.bg ? <MenuRow icon="layout-grid" tint={SET_TINT.bg} testID="face-bg" label="Fond" value={fo.bg} options={BG_OPTIONS} onChange={(v) => setFace({ bg: v })} /> : null}
          {own.bulbs ? <MenuRow icon="lightbulb" tint={SET_TINT.bulbs} testID="face-bulbs" label="Ampoules" value={fo.bulbs} options={BULB_OPTIONS} onChange={(v) => setFace({ bulbs: v })} /> : null}
          {own.numerals ? <MenuRow icon="clock-3" tint={SET_TINT.numerals} testID="face-numerals" label="Chiffres du cadran" value={o.numerals} options={NUMERAL_OPTIONS} onChange={(v) => set({ numerals: v })} /> : null}
          {own.ticks ? <MenuRow icon="ruler" tint={SET_TINT.ticks} testID="face-ticks" label="Graduations" value={o.ticks} options={TICK_OPTIONS} onChange={(v) => set({ ticks: v })} /> : null}
          {own.moon ? <ToggleRow icon="moon-star" tint={SET_TINT.moon} label="Phase de la lune" value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID="face-moon" /> : null}
        </Group>
      ) : (
        <Text style={s.none} testID="face-none">{t("Ce cadran n’a pas de réglage à lui seul : la date, la météo et les couleurs sont dans les réglages de sa famille.")}</Text>
      )}
      <Group>
        <Row icon="layout-grid" tint={SET_TINT.family} label={`${t("Réglages de la famille")} ${t(famLabel)}`} onPress={() => router.push({ pathname: "/reglages/famille", params: { family: face.family, style } } as any)} testID="face-to-family" />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  preview: { alignItems: "center", paddingTop: 10, paddingBottom: 18 },
  none: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, textAlign: "center", marginHorizontal: 28, marginBottom: 18 },
}));
