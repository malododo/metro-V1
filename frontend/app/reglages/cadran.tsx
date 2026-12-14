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
import { BG_OPTIONS, BULB_OPTIONS, FACE_SETTINGS, FaceSetting, NUMERAL_OPTIONS, SEP_OPTIONS, SET_TINT, TICK_OPTIONS, WEIGHT_LABEL } from "@/src/clockSettings";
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
  // V14 : les 5 réglages de chaque cadran, comme sur les maquettes du 13/12 (src/clockSettings.ts : FACE_SETTINGS)
  const list = FACE_SETTINGS[style] ?? [];
  const setX = (i: number, v: number) => {
    const x = [...fo.x];
    x[i] = v;
    setFace({ x });
  };
  const row = (z: FaceSetting) => {
    const id = `face-${z.field ?? `x${z.i}`}`;
    switch (z.field) {
      case "weight":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={fo.weight} options={(FACE_WEIGHTS[style] ?? ["normal", "gras"]).map((x) => ({ value: x, ...WEIGHT_LABEL[x] }))} onChange={(v) => setFace({ weight: v })} />;
      case "sep":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={fo.sep} options={SEP_OPTIONS} onChange={(v) => setFace({ sep: v })} />;
      case "bg":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={fo.bg} options={BG_OPTIONS} onChange={(v) => setFace({ bg: v })} />;
      case "bulbs":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={fo.bulbs} options={BULB_OPTIONS} onChange={(v) => setFace({ bulbs: v })} />;
      case "numerals":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={o.numerals} options={NUMERAL_OPTIONS} onChange={(v) => set({ numerals: v })} />;
      case "ticks":
        return <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={o.ticks} options={TICK_OPTIONS} onChange={(v) => set({ ticks: v })} />;
      case "moon":
        return <ToggleRow key={id} icon={z.icon} tint={z.tint} label={z.label} value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID={id} />;
      case "date":
        return <ToggleRow key={id} icon={z.icon} tint={z.tint} label={z.label} value={fo.show_date} onChange={(x) => setFace({ show_date: x })} testID={id} />;
    }
    const v = fo.x[z.i] ?? 0;
    return z.options ? (
      <MenuRow key={id} icon={z.icon} tint={z.tint} testID={id} label={z.label} value={v} options={z.options.map((label, value) => ({ value, label }))} onChange={(n) => setX(z.i, n as number)} />
    ) : (
      <ToggleRow key={id} icon={z.icon} tint={z.tint} label={z.label} value={z.off ? v === 1 : v === 0} onChange={(on) => setX(z.i, z.off ? (on ? 1 : 0) : on ? 0 : 1)} testID={id} />
    );
  };
  const group = (g: "Style" | "Affichage") => {
    const l = list.filter((z) => z.group === g);
    return l.length ? <Group title={g} key={g}>{l.map(row)}</Group> : null;
  };
  const famLabel = CLOCK_FAMILIES.find((f) => f.key === face.family)?.label ?? "";
  const w = Math.round(Math.min(screenW - 72, 360));

  return (
    <SubPage title={face.label} back="Horloge" testID="settings-face">
      <View style={s.preview} testID="face-preview">
        <FaceThumb style={style} width={w} />
      </View>
      {list.length ? (
        <>
          {group("Style")}
          {group("Affichage")}
        </>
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
