// Réglages › Transport › Style (V10, point 12) : les vrais rendus de l'écran, un par style, avec vos départs du moment.
// On touche un style : l'objet le prend tout de suite, et la page revient à Transport.
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, SubPage } from "@/src/components/IosList";
import { GareSheet } from "@/src/components/GareSheet";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { OLD_STYLES, STYLES, useTransportStyle } from "@/src/transportStyle";
import { useMetro } from "@/src/useMetro";

export default function StylePage() {
  const m = useMetro();
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { style, apply } = useTransportStyle();
  const [gare, setGare] = useState(false);
  const [w, setW] = useState(0);
  const list = [...STYLES, ...OLD_STYLES.filter((x) => x.key === style && x.key !== "custom")]; // « Sur mesure » : sa carte, sous la grille
  // l'écran Transport tel quel (ses cases du serveur), dessiné dans chaque style
  // V11 : même la nuit (écran au repos), chaque aperçu montre le style, pas l'écran de nuit
  const view = m.v ? { ...m.v, display_mode: "transport" as const, widgets_custom: false, screen_on: true } : undefined;
  const cw = w ? Math.floor((w - 12) / 2) : 0;
  return (
    <SubPage title="Style" back="Transport" testID="settings-style">
      <View style={s.grid} onLayout={(e) => setW(Math.floor(e.nativeEvent.layout.width))}>
        {cw
          ? list.map((x) => {
              const on = x.key === style;
              return (
                <PressableScale
                  key={x.key}
                  testID={`style-${x.key}`}
                  scaleTo={0.97}
                  style={{ width: cw }}
                  onPress={() => {
                    if (on) return router.back();
                    apply(x.key, () => setGare(true));
                    if (x.key !== "gare" || m.device?.gare) setTimeout(() => router.back(), 350);
                  }}
                >
                  <View style={[s.frame, { borderColor: on ? colors.brandPrimary : colors.divider, borderWidth: on ? 3 : 1 }]}>
                    <AfterTransition height={Math.round(cw * 0.6)}>
                      <EinkPreview view={view} board={x.key === "custom" ? undefined : x.key} width={cw - (on ? 6 : 2)} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
                    </AfterTransition>
                  </View>
                  <View style={s.labelRow}>
                    {on ? <Lucide name="circle-check" size={17} color={colors.brandPrimary} /> : null}
                    <Text style={[s.label, on && { color: colors.brandPrimary }]} numberOfLines={1}>{t(x.label)}</Text>
                  </View>
                </PressableScale>
              );
            })
          : null}
        {/* V11 (D26, maquette « style-v11 ») : sous les six styles, la tuile « Sur mesure » ; elle ouvre l'éditeur
            existant, avec les cases déjà enregistrées */}
        {cw ? (
          <PressableScale testID="style-custom" scaleTo={0.97} style={{ width: cw }} onPress={() => router.push("/screen-editor" as any)}>
            <View style={[s.frame, s.custom, { height: Math.round(cw * 0.6) + 6, borderColor: colors.brandPrimary, backgroundColor: "#FFFFFF" }]}>
              <View style={[s.block, { flex: 2, backgroundColor: "#111111" }]} />
              <View style={{ flex: 1, gap: 8 }}>
                <View style={[s.block, { flex: 1, backgroundColor: "#9A9A9A" }]} />
                <View style={[s.block, { flex: 1, borderWidth: 1.5, borderStyle: "dashed", borderColor: "#9A9A9A" }]} />
              </View>
            </View>
            <View style={s.labelRow}>
              <Text style={[s.label, style === "custom" && { color: colors.brandPrimary }]} numberOfLines={1}>{t("Sur mesure")}</Text>
              <Lucide name="chevron-right" size={17} color={colors.border} />
            </View>
            <Text style={s.customSub} numberOfLines={1}>{t("Vos cases, à votre place")}</Text>
          </PressableScale>
        ) : null}
      </View>
      <Text style={s.note}>{t("Chaque aperçu montre vos départs du moment, comme l’objet les afficherait.")}</Text>
      <GareSheet visible={gare} onClose={() => { setGare(false); router.back(); }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, rowGap: 18, marginTop: 16 },
  frame: { borderRadius: 10, overflow: "hidden" },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  label: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  custom: { borderWidth: 3, flexDirection: "row", gap: 8, padding: 10 },
  block: { borderRadius: 6 },
  customSub: { marginTop: 2, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  note: { paddingHorizontal: 4, paddingTop: 18, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
