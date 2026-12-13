// Réglages › Horloge › Ajouter un cadran › une famille (V14, point 4, maquette validée le 12/12) : « 1900 · 4 sur 5 »,
// les 5 cadrans qu'on fait glisser, le nom et la phrase du cadran du milieu ; en bas, « Ajouter à Mes cadrans », ou
// « Déjà dans Mes cadrans » (grisé). Ajouter ramène sur la page Horloge, le nouveau cadran au centre du carrousel.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CLOCK_FAMILIES, ClockFamily, ClockStyle } from "@/src/api";
import { FamilyPager } from "@/src/components/ClockFaces";
import { SubPage } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { useMine } from "@/src/useMine";

export default function AddFaceFamily() {
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ family?: string }>();
  const family = (CLOCK_FAMILIES.some((f) => f.key === params.family) ? params.family : "digits") as ClockFamily;
  const label = CLOCK_FAMILIES.find((f) => f.key === family)!.label;
  const { mine, add } = useMine();
  const [face, setFace] = useState<ClockStyle | null>(null);
  const pick = useRef<() => ClockStyle>(() => face as ClockStyle);
  const have = !!face && mine.includes(face);
  const footer = face ? (
    <View style={[s.footer, { paddingBottom: 12 + Math.max(insets.bottom, 8) }]}>
      {have ? (
        <View style={[s.primary, { backgroundColor: colors.surfaceTertiary }]} testID="addface-have">
          <Lucide name="check" size={18} color={colors.success} />
          <Text style={[s.primaryText, { color: colors.success }]}>{t("Déjà dans Mes cadrans")}</Text>
        </View>
      ) : (
        <PressableScale
          testID="addface-add"
          onPress={() => {
            const st = pick.current();
            if (mine.includes(st)) return;
            haptic("success");
            add(st);
            // retour à la page Horloge (deux pages plus haut), le nouveau cadran au centre
            router.dismissTo("/reglages/horloge" as any);
          }}
          scaleTo={0.97}
          style={[s.primary, { backgroundColor: colors.brandPrimary }]}
        >
          <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
          <Text style={[s.primaryText, { color: colors.onBrandPrimary }]}>{t("Ajouter à Mes cadrans")}</Text>
        </PressableScale>
      )}
    </View>
  ) : null;
  return (
    <SubPage title={label} back="Ajouter" fixedTitle testID="settings-addface-family" footer={footer}>
      <FamilyPager
        family={family}
        mine={mine}
        pad={16}
        noButton
        onAdd={add}
        onFace={(st, p) => {
          setFace(st);
          pick.current = p;
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles(() => ({
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12 },
  primary: { height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  primaryText: { fontFamily: fonts.semibold, fontSize: 17 },
}));
