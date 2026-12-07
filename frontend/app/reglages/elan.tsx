// V13 (fluidité) : Réglages › Labo › Réglage de l'élan. La glisse de la carte quand on la lance du doigt : sa durée (plus
// longue = va plus loin et s'arrête plus doucement) et sa force (la vitesse du doigt reprise plus ou moins fort). Pris en
// compte tout de suite, sur la carte ouverte ; « Par défaut » remet les valeurs choisies pour tout le monde.
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { GLIDE_DEFAULT, type Glide, getGlide, loadGlide, saveGlide } from "@/src/map/glide";
import { fonts, useTheme } from "@/src/theme";

function Stepper({ value, onMinus, onPlus, testID }: { value: string; onMinus: () => void; onPlus: () => void; testID: string }) {
  const { colors } = useTheme();
  const b = { width: 40, height: 34, borderRadius: 10, backgroundColor: colors.surfaceSecondary, alignItems: "center" as const, justifyContent: "center" as const };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Pressable testID={`${testID}-moins`} onPress={onMinus} style={b} hitSlop={6} accessibilityLabel={t("Moins")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 20, color: colors.onSurface }}>−</Text>
      </Pressable>
      <Text style={{ minWidth: 52, textAlign: "center", fontFamily: fonts.semibold, fontSize: 16, color: colors.onSurface, fontVariant: ["tabular-nums"] }}>{value}</Text>
      <Pressable testID={`${testID}-plus`} onPress={onPlus} style={b} hitSlop={6} accessibilityLabel={t("Plus")}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 20, color: colors.onSurface }}>+</Text>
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
    const v = { tau: Math.min(1.4, Math.max(0.25, round(n.tau))), boost: Math.min(2, Math.max(0.7, round(n.boost))) };
    setG(v);
    saveGlide(v);
  };
  return (
    <SubPage title={t("Réglage de l’élan")} back={t("Labo")} testID="reglage-elan">
      <Group footer={t("Lancez la carte du doigt pour essayer : le réglage s’applique tout de suite.")}>
        <Row icon="move-right" tint={TINT.blue} label={t("Distance de glisse")} sub={t("Plus long : va plus loin, s’arrête plus doucement")} chevron={false}
          right={<Stepper testID="elan-duree" value={`${g.tau.toFixed(2).replace(".", ",")} s`} onMinus={() => put({ ...g, tau: g.tau - 0.05 })} onPlus={() => put({ ...g, tau: g.tau + 0.05 })} />} />
        <Row icon="zap" tint={TINT.orange} label={t("Force du lancé")} sub={t("La vitesse du doigt, reprise plus ou moins fort")} chevron={false}
          right={<Stepper testID="elan-force" value={`× ${g.boost.toFixed(2).replace(".", ",")}`} onMinus={() => put({ ...g, boost: g.boost - 0.05 })} onPlus={() => put({ ...g, boost: g.boost + 0.05 })} />} />
      </Group>
      <Group>
        <Row testID="elan-defaut" icon="rotate-ccw" tint={TINT.gray} label={t("Par défaut")} onPress={() => put(GLIDE_DEFAULT)} chevron={false} />
      </Group>
    </SubPage>
  );
}
