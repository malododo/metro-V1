// Réglages › Transport › Style (V11 suite, point 2, maquette « Style : 6 styles dessinés ») : six styles — Quai, Épuré,
// Tableau, Londres, Gare, Sur mesure — chacun dessiné comme Sur mesure (des cases noires aux coins arrondis), tous dans
// le même cadre fin et gris ; le style choisi a un anneau fin à la couleur de l'appli et un ✓ devant son nom.
// Magazine est retiré. On touche un style : l'objet le prend tout de suite, et la page revient à Transport ;
// Sur mesure ouvre l'éditeur de cases.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { GareSheet } from "@/src/components/GareSheet";
import { SubPage } from "@/src/components/IosList";
import { StyleThumb } from "@/src/components/StyleThumb";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { STYLES, StyleKey, useTransportStyle } from "@/src/transportStyle";
import { useMetro } from "@/src/useMetro";

const ORDER: { key: StyleKey; label: string }[] = [
  ...STYLES.map((x) => ({ key: x.key, label: x.label })),
  { key: "custom", label: "Sur mesure" },
];

export default function StylePage() {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { style, apply } = useTransportStyle();
  const [gare, setGare] = useState(false);
  const [w, setW] = useState(0);
  const cw = w ? Math.floor((w - 14) / 2) : 0;
  return (
    <SubPage title="Style" back="Transport" testID="settings-style">
      <View style={s.grid} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        {cw
          ? ORDER.map((x) => {
              const on = x.key === style;
              return (
                <PressableScale
                  key={x.key}
                  testID={`style-${x.key}`}
                  scaleTo={0.97}
                  style={{ width: cw }}
                  accessibilityLabel={on ? `${t(x.label)}, ${t("choisi")}` : t(x.label)}
                  onPress={() => {
                    if (x.key === "custom") return router.push("/screen-editor" as any);
                    if (on) return router.back();
                    apply(x.key, () => setGare(true));
                    if (x.key !== "gare" || m.device?.gare) setTimeout(() => router.back(), 350);
                  }}
                >
                  {/* un seul cadre pour tous : 1 point gris ; choisi : un anneau de 2,5 points, le dessin ne bouge pas */}
                  <View style={[s.frame, { borderColor: on ? colors.brandPrimary : colors.divider }, on ? s.frameOn : null]}>
                    <StyleThumb k={x.key} line={m.profile?.line} station={m.profile?.station?.name} />
                  </View>
                  <View style={s.labelRow}>
                    {on ? <Lucide name="check" size={17} color={colors.brandPrimary} /> : null}
                    <Text style={[s.label, on && { color: colors.brandPrimary }]} numberOfLines={1}>{t(x.label)}</Text>
                  </View>
                </PressableScale>
              );
            })
          : null}
      </View>
      <GareSheet visible={gare} onClose={() => { setGare(false); router.back(); }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 18, marginTop: 16 },
  frame: { height: 104, borderRadius: radii.tile, borderWidth: 1, backgroundColor: ink.white, padding: 8 },
  frameOn: { borderWidth: 2.5, padding: 6.5 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, paddingLeft: 2 },
  label: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
}));
