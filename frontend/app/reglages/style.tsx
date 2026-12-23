// Réglages › Transport › Style (V11 suite, point 2, maquette « Style : 6 styles dessinés ») : six styles — Quai, Épuré,
// Tableau, Londres, Gare, Sur mesure — chacun dessiné comme Sur mesure (des cases noires aux coins arrondis), tous dans
// le même cadre fin et gris ; le style choisi a un anneau fin à la couleur de l'appli et un ✓ devant son nom.
// Magazine est retiré. On touche un style : l'objet le prend tout de suite, et la page revient à Transport ;
// V14 (EDIT-03, maquette C) : Sur mesure ouvre une feuille avec l'écran en grand : « Mettre à l'écran » ou « Modifier les
// cases ». On retrouve ses cases en y revenant.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { api, DashboardView, Widget } from "@/src/api";
import { haptic } from "@/src/a11y";
import { EinkPreview } from "@/src/components/EinkPreview";
import { GareSheet } from "@/src/components/GareSheet";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { EmptyScreen } from "@/src/components/LitPreview";
import { announce } from "@/src/components/OnScreenPill";
import { Sheet } from "@/src/components/Sheet";
import { WalnutFrame } from "@/src/components/WalnutFrame";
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
  const g = useGrouped();
  const router = useRouter();
  const { style, apply, putCustom } = useTransportStyle();
  const [custom, setCustom] = useState(false);
  const pk = m.device?.active_profile ?? "home";
  // l'écran « Sur mesure » tel qu'il sera au mur, même si un autre style y est encore
  const mine = useQuery({
    queryKey: ["dashboard", m.device?.device_id, pk, "mine"],
    enabled: custom && !!m.device,
    queryFn: () => api<DashboardView>(`/dashboard/${m.device!.device_id}?profile=${pk}&layout=mine`),
  });
  const cells = mine.data?.widgets?.map((x) => ({ id: x.id, type: x.type, x: x.x, y: x.y, w: x.w, h: x.h, settings: x.settings ?? {} }));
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
                    if (x.key === "custom") return setCustom(true);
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
      <Sheet
        visible={custom}
        grouped
        title={t("Sur mesure")}
        right={
          <Pressable onPress={() => setCustom(false)} hitSlop={10} style={[s.close, { backgroundColor: g.card }]} accessibilityRole="button" accessibilityLabel={t("Fermer")} testID="custom-close">
            <Lucide name="x" size={17} color={colors.muted} />
          </Pressable>
        }
        onClose={() => setCustom(false)}
        testID="custom-sheet"
      >
        <View style={{ paddingBottom: 6 }}>
          <WalnutFrame testID="custom-frame">{mine.data ? <EinkPreview view={mine.data} fallback={{}} /> : <EmptyScreen />}</WalnutFrame>
        </View>
        {style === "custom" ? null : (
          <PressableScale
            testID="custom-put"
            scaleTo={0.97}
            disabled={!cells?.length}
            onPress={() => {
              haptic("select");
              putCustom(cells as Widget[]);
              announce("Sur mesure est à l’écran");
              setCustom(false);
              setTimeout(() => router.back(), 280);
            }}
            style={[s.button, { backgroundColor: colors.brandPrimary, opacity: cells?.length ? 1 : 0.5 }]}
          >
            <Lucide name="monitor" size={20} color={colors.onBrandPrimary} />
            <Text style={[s.buttonText, { color: colors.onBrandPrimary }]}>{t("Mettre à l’écran")}</Text>
          </PressableScale>
        )}
        <PressableScale
          testID="custom-edit"
          scaleTo={0.97}
          onPress={() => {
            setCustom(false);
            setTimeout(() => router.push("/screen-editor" as any), 280);
          }}
          style={[s.button, { backgroundColor: g.card }]}
        >
          <Lucide name="pencil" size={18} color={colors.brandPrimary} />
          <Text style={[s.buttonText, { color: colors.brandPrimary }]}>{t("Modifier les cases")}</Text>
        </PressableScale>
      </Sheet>
      <GareSheet visible={gare} onClose={() => { setGare(false); router.back(); }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 18, marginTop: 16 },
  frame: { height: 104, borderRadius: radii.tile, borderWidth: 1, backgroundColor: ink.white, padding: 8 },
  frameOn: { borderWidth: 2.5, padding: 6.5 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8, paddingLeft: 2 },
  close: { width: 32, height: 32, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  button: { height: 56, borderRadius: radii.round, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 11 },
  buttonText: { fontFamily: fonts.semibold, fontSize: fs.body },
  label: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
}));
