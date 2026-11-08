// Widgets du téléphone : ce que l'écran d'accueil d'Android peut montrer sans ouvrir l'appli. Chaque widget est
// dessiné à sa vraie taille, sur un fond d'écran, avec vos départs (ou un exemple) ; un toucher sur « Ajouter » le pose.
import Lucide from "@react-native-vector-icons/lucide";
import { LinearGradient } from "expo-linear-gradient";
import React, { useMemo, useState } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { Text } from "@/src/components/TText";

import { pinWidget } from "@/modules/app-icon";
import { SubPage } from "@/src/components/IosList";
import { PressableScale } from "@/src/components/ui";
import { PHONE_WIDGETS, PhoneWidget, previewData, widgetSize } from "@/src/components/WidgetPreviews";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { widgetData } from "@/src/widget";

// Les petits widgets vont par deux, côte à côte ; les grands seuls
function panels(list: PhoneWidget[]): PhoneWidget[][] {
  const out: PhoneWidget[][] = [];
  let pair: PhoneWidget[] = [];
  for (const w of list) {
    if (w.cols === 4) out.push([w]);
    else {
      pair.push(w);
      if (pair.length === 2) (out.push(pair), (pair = []));
    }
  }
  if (pair.length) out.push(pair);
  return out;
}

export default function Widgets() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [msg, setMsg] = useState<string | null>(null);
  const d = useMemo(() => previewData(m.v ? widgetData(m.v) : null), [m.v]);
  const avail = Math.min(width, 520) - 32 - 2 * 18; // page − marges − bords du fond d'écran
  const wall = scheme === "dark" ? ["#1F2B47", "#2F2746", "#45302F"] : ["#A9C3F0", "#D3C2EE", "#F6D2C8"];
  const add = (name: string) => {
    const ok = Platform.OS === "android" && pinWidget(name);
    setMsg(ok ? t("Confirmez sur l’écran d’accueil") : t("Appui long sur l’écran d’accueil › Widgets › Quai d’heure"));
    setTimeout(() => setMsg(null), 4000);
  };
  const AddButton = ({ w }: { w: PhoneWidget }) => (
    <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w.name)} style={[s.addBtn, { backgroundColor: colors.brandHalo }]} scaleTo={0.94} hitSlop={6}>
      <Lucide name="plus" size={15} color={colors.brandPrimary} />
      <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter")}</Text>
    </PressableScale>
  );

  return (
    <SubPage title="Widgets" back="Accueil" testID="widgets-page">
      <Text style={s.lead}>{t("Sur l’écran d’accueil du téléphone : vos départs d’un coup d’œil, sans ouvrir l’appli. Ils se mettent à jour tout seuls.")}</Text>
      {msg ? (
        <View style={[s.toast, { backgroundColor: colors.brandHalo }]}>
          <Lucide name="info" size={16} color={colors.brandPrimary} />
          <Text style={[s.toastText, { color: colors.brandPrimary }]}>{msg}</Text>
        </View>
      ) : null}
      {panels(PHONE_WIDGETS).map((group) => (
        <View key={group[0].name} style={s.block}>
          <LinearGradient colors={wall as [string, string, string]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.wall}>
            <View style={s.wallRow}>
              {group.map((w) => {
                const z = widgetSize(avail, w.cols, w.rows);
                return (
                  <View key={w.name} testID={`widget-preview-${w.name}`}>
                    <w.Draw d={d} w={z.w} h={z.h} />
                  </View>
                );
              })}
            </View>
          </LinearGradient>
          <View style={s.captions}>
            {group.map((w) => (
              <View key={w.name} style={[s.caption, group.length === 1 && s.captionWide]}>
                <View style={{ flex: group.length === 1 ? 1 : undefined, gap: 2 }}>
                  <Text style={s.label} numberOfLines={1}>{t(w.label)}</Text>
                  <Text style={s.sub} numberOfLines={2}>{t(w.sub)}</Text>
                  <Text style={s.size}>{`${w.cols} × ${w.rows}`}</Text>
                </View>
                <AddButton w={w} />
              </View>
            ))}
          </View>
        </View>
      ))}
      <Text style={s.foot}>{t("Les widgets se règlent comme l’appli : vos lignes et leur ordre viennent de « Mes départs ».")}</Text>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 12, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  toast: { marginTop: 12, borderRadius: 14, padding: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  toastText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
  block: { marginTop: 22 },
  wall: { borderRadius: 26, padding: 18, overflow: "hidden" },
  wallRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 14 },
  captions: { flexDirection: "row", gap: 14, paddingHorizontal: 4, paddingTop: 12 },
  caption: { flex: 1, gap: 8 },
  captionWide: { flexDirection: "row", alignItems: "center", gap: 12 },
  label: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  size: { fontFamily: fonts.medium, fontSize: 11.5, color: c.muted, marginTop: 2 },
  addBtn: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, height: 32, borderRadius: 16 },
  addText: { fontFamily: fonts.semibold, fontSize: 14 },
  foot: { marginTop: 24, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted, textAlign: "center" },
}));
