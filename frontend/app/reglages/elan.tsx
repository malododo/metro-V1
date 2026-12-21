// V13 (fluidité) : Réglages › Labo › Réglage de l'élan. La glisse de la carte quand on la lance du doigt : sa durée (plus
// longue = va plus loin et s'arrête plus doucement) et sa force (la vitesse du doigt reprise plus ou moins fort). Pris en
// compte tout de suite, sur la carte ouverte ; « Par défaut » remet les valeurs choisies pour tout le monde.
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { GLIDE_DEFAULT, type Glide, getGlide, loadGlide, saveGlide } from "@/src/map/glide";
import { fonts, useTheme, fs, radii } from "@/src/theme";

function Stepper({ value, onMinus, onPlus, testID }: { value: string; onMinus: () => void; onPlus: () => void; testID: string }) {
  const { colors } = useTheme();
  const b = { width: 40, height: 34, borderRadius: radii.chip, backgroundColor: colors.surfaceSecondary, alignItems: "center" as const, justifyContent: "center" as const };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Pressable testID={`${testID}-moins`} onPress={onMinus} style={b} hitSlop={6} accessibilityLabel={t("Moins")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: fs.heading, color: colors.onSurface }}>−</Text>
      </Pressable>
      <Text style={{ minWidth: 52, textAlign: "center", fontFamily: fonts.semibold, fontSize: fs.body, color: colors.onSurface, fontVariant: ["tabular-nums"] }}>{value}</Text>
      <Pressable testID={`${testID}-plus`} onPress={onPlus} style={b} hitSlop={6} accessibilityLabel={t("Plus")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: fs.heading, color: colors.onSurface }}>+</Text>
      </Pressable>
    </View>
  );
}

const round = (v: number) => Math.round(v * 100) / 100;

export default function ReglageElan() {
  const [g, setG] = useState<Glide>(getGlide());
  useEffect(() => {
    loadGlide().then(setG);
  }, []);
  const put = (n: Glide) => {
    const v: Glide = {
      ...n,
      tau: Math.min(1.4, Math.max(0.25, round(n.tau))),
      boost: Math.min(2, Math.max(0.7, round(n.boost))),
      friction: Math.min(0.03, Math.max(0.004, Math.round((n.friction ?? 0.015) * 10000) / 10000)),
    };
    setG(v);
    saveGlide(v);
  };
  return (
    <SubPage title={t("Réglage de l’élan")} back={t("Labo")} testID="reglage-elan">
      <Group title={t("Style de glisse")} footer={t("Façon Apple : la carte ralentit régulièrement. Façon Google Maps : elle part plus vite puis freine en douceur.")}>
        <Row testID="elan-apple" icon="smartphone" tint={TINT.gray} label={t("Façon Apple (Plans)")} onPress={() => put({ ...g, mode: "apple", tau: 0.5, boost: 1 })} chevron={false}
          right={g.mode !== "android" ? <Text style={{ color: TINT.blue, fontFamily: fonts.semibold, fontSize: fs.body }}>✓</Text> : undefined} />
        <Row testID="elan-android" icon="navigation" tint={TINT.green} label={t("Façon Google Maps")} onPress={() => put({ ...g, mode: "android", friction: 0.015, boost: 1 })} chevron={false}
          right={g.mode === "android" ? <Text style={{ color: TINT.blue, fontFamily: fonts.semibold, fontSize: fs.body }}>✓</Text> : undefined} />
      </Group>
      <Group footer={t("Lancez la carte du doigt pour essayer : le réglage s’applique tout de suite.")}>
        {g.mode === "android" ? (
          <Row icon="move-right" tint={TINT.blue} label={t("Distance de glisse")} sub={t("Plus : va plus loin")} chevron={false}
            right={<Stepper testID="elan-duree" value={`${Math.round((0.015 / (g.friction ?? 0.015)) * 100)} %`} onMinus={() => put({ ...g, friction: (g.friction ?? 0.015) * 1.15 })} onPlus={() => put({ ...g, friction: (g.friction ?? 0.015) / 1.15 })} />} />
        ) : (
          <Row icon="move-right" tint={TINT.blue} label={t("Distance de glisse")} sub={t("Plus long : va plus loin, s’arrête plus doucement")} chevron={false}
            right={<Stepper testID="elan-duree" value={`${g.tau.toFixed(2).replace(".", ",")} s`} onMinus={() => put({ ...g, tau: g.tau - 0.05 })} onPlus={() => put({ ...g, tau: g.tau + 0.05 })} />} />
        )}
        <Row icon="zap" tint={TINT.orange} label={t("Force du lancé")} sub={t("La vitesse du doigt, reprise plus ou moins fort")} chevron={false}
          right={<Stepper testID="elan-force" value={`× ${g.boost.toFixed(2).replace(".", ",")}`} onMinus={() => put({ ...g, boost: g.boost - 0.05 })} onPlus={() => put({ ...g, boost: g.boost + 0.05 })} />} />
      </Group>
      <Group>
        <Row testID="elan-defaut" icon="rotate-ccw" tint={TINT.gray} label={t("Valeurs des systèmes")} onPress={() => put(GLIDE_DEFAULT)} chevron={false} />
      </Group>
    </SubPage>
  );
}
