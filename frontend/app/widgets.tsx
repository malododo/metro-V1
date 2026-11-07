// Widgets du téléphone : ce que l'écran d'accueil d'Android peut montrer sans ouvrir l'appli.
// Ils sont propres au téléphone (l'objet au mur a ses propres cases) ; un appui les pose directement.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useState } from "react";
import { Platform, Text, View } from "react-native";

import { pinWidget } from "@/modules/app-icon";
import { Group, SubPage, useGrouped } from "@/src/components/IosList";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const LIST = [
  { name: "expo.modules.appicon.CountdownWidget", label: "Compte à rebours", sub: "Les minutes avant votre métro défilent jusqu’à zéro", img: null, icon: "timer" },
  { name: "QuaiPartir", label: "Quand partir", sub: "L’heure à laquelle sortir, marche comprise", img: require("../assets/images/widget-partir.png"), icon: "footprints" },
  { name: "QuaiLignes", label: "Mes lignes", sub: "Trois lignes, leurs deux prochains passages", img: require("../assets/images/widget-lignes.png"), icon: "rows-3" },
  { name: "QuaiDepart", label: "Prochain départ", sub: "En très grand", img: require("../assets/images/widget-depart.png"), icon: "train-front" },
  { name: "QuaiTrafic", label: "Info trafic", sub: "L’état de vos lignes", img: require("../assets/images/widget-trafic.png"), icon: "triangle-alert" },
  { name: "QuaiJournee", label: "Ma journée", sub: "Météo, rendez-vous, anniversaire", img: require("../assets/images/widget-journee.png"), icon: "sun-medium" },
  { name: "QuaiReveil", label: "Réveil de l’écran", sub: "Le prochain réveil de votre objet", img: require("../assets/images/widget-reveil.png"), icon: "alarm-clock" },
];

export default function Widgets() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [msg, setMsg] = useState<string | null>(null);
  const add = (name: string) => {
    const ok = Platform.OS === "android" && pinWidget(name);
    setMsg(ok ? t("Confirmez sur l’écran d’accueil") : t("Appui long sur l’écran d’accueil › Widgets › Quai d’heure"));
    setTimeout(() => setMsg(null), 4000);
  };
  return (
    <SubPage title="Widgets" back="Accueil" testID="widgets-page">
      <Text style={s.lead}>{t("Seulement sur le téléphone : vos départs sur l’écran d’accueil, sans ouvrir l’appli.")}</Text>
      {msg ? <Text style={[s.msg, { color: colors.brandPrimary }]}>{msg}</Text> : null}
      <Group>
        {LIST.map((w) => (
          <View key={w.name} style={s.row}>
            <View style={[s.preview, { backgroundColor: g.page }]}>
              {w.img ? <Image source={w.img} style={{ width: "100%", height: "100%" }} contentFit="contain" /> : <Lucide name={w.icon as any} size={28} color={colors.onSurface} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.label}>{t(w.label)}</Text>
              <Text style={s.sub}>{t(w.sub)}</Text>
            </View>
            <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w.name)} style={[s.addBtn, { backgroundColor: colors.brandPrimary }]} scaleTo={0.92}>
              <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
            </PressableScale>
          </View>
        ))}
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 14, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  msg: { marginTop: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  preview: { width: 64, height: 48, borderRadius: 10, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  label: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  addBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
}));
