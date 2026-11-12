// Réglages › Mode tableau (9.0) : une tablette, un vieux téléphone, un ordinateur devient un Quai d'heure. En haut,
// l'aperçu en direct (le vrai tableau, en petit, dans un cadre de tablette) ; dessous, ce qu'il montre, son thème, la
// veilleuse de nuit, la protection des écrans OLED, l'écran à suivre ; et « Lancer ».
import Lucide from "@react-native-vector-icons/lucide";
import { router } from "expo-router";
import React from "react";
import { Platform, useWindowDimensions, View } from "react-native";

import { useDeviceId, useMyDevices } from "@/src/api";
import { BOARD_SHOWS, BoardView, useBoardOpts, useNow } from "@/src/components/Board";
import { CheckRow, Group, MenuRow, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function BoardSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const { width } = useWindowDimensions();
  const [opts, set] = useBoardOpts();
  const mine = useDeviceId();
  const { data: screens = [] } = useMyDevices();
  const [screen, setScreen] = React.useState<string | null>(null);
  const id = (screen || mine.data || "").toUpperCase();
  const now = useNow();
  // l'aperçu : une tablette en paysage, à la largeur de la page
  const W = Math.min(width, 560) - 32;
  const pw = W - 20;
  const ph = Math.round(pw * 0.66);

  return (
    <SubPage title="Mode tableau" back="Réglages" testID="settings-board">
      <Text style={s.lead}>{t("Une tablette, un ancien téléphone ou un ordinateur devient un Quai d’heure : en grand, à lire de loin, toujours à l’heure.")}</Text>

      <View style={[s.tablet, { width: W, backgroundColor: scheme === "dark" ? "#3A3A3C" : "#1C1C1E" }]} testID="board-settings-preview">
        <View style={[s.screen, { width: pw, height: ph }]}>
          <BoardView id={id} opts={opts} w={pw} h={ph} preview now={now} />
        </View>
      </View>

      <PressableScale testID="board-launch" onPress={() => router.push((screen ? `/tableau?d=${screen}` : "/tableau") as any)} scaleTo={0.97} style={[s.launch, { backgroundColor: colors.brandPrimary }]}>
        <Lucide name="play" size={18} color={colors.onBrandPrimary} />
        <Text style={[s.launchText, { color: colors.onBrandPrimary }]}>{t("Lancer le mode tableau")}</Text>
      </PressableScale>

      <Group title="Afficher">
        {BOARD_SHOWS.map((o) => (
          <CheckRow key={o.value} testID={`board-show-${o.value}`} label={o.label} sub={o.sub} selected={opts.show === o.value} onPress={() => set({ show: o.value })} />
        ))}
      </Group>

      <Group title="Apparence" footer="La veilleuse ne garde que l’heure, en gris sur noir, du coucher au lever du soleil : la pièce reste sombre.">
        <MenuRow
          testID="board-look"
          icon="sun-moon"
          tint={TINT.indigo}
          label="Thème"
          value={opts.look}
          options={[
            { value: "auto", label: "Automatique", sub: "Papier le jour, encre la nuit" },
            { value: "paper", label: "Jour" },
            { value: "ink", label: "Nuit" },
          ]}
          onChange={(look) => set({ look })}
        />
        <ToggleRow testID="board-night" icon="moon" tint={TINT.purple} label="Veilleuse la nuit" value={opts.night} onChange={(night) => set({ night })} />
        <ToggleRow testID="board-shift" icon="move" tint={TINT.gray} label="Protéger l’écran" sub="Décale tout de quelques pixels chaque minute (écrans OLED)" value={opts.shift} onChange={(shift) => set({ shift })} />
      </Group>

      {screens.length > 1 ? (
        <Group title="Écran suivi">
          {screens.map((d) => (
            <CheckRow key={d.id} testID={`board-screen-${d.id}`} label={d.name || d.id} selected={(screen || mine.data) === d.id} onPress={() => setScreen(d.id === mine.data ? null : d.id)} />
          ))}
        </Group>
      ) : null}

      <View style={s.tips}>
        {[
          ["plug-zap", "Branchez l’appareil : l’écran reste allumé tant que le tableau est ouvert."],
          [Platform.OS === "android" ? "rotate-ccw-square" : "monitor", Platform.OS === "android" ? "Posé en paysage, il tourne tout seul ; les barres du téléphone s’effacent." : "Sur un ordinateur, le bouton plein écran est en haut à droite."],
          ["pointer", "Touchez l’écran pour faire revenir les boutons ; ils s’effacent après 5 s."],
        ].map(([icon, text]) => (
          <View key={icon} style={s.tip}>
            <Lucide name={icon as any} size={17} color={colors.muted} />
            <Text style={s.tipText}>{t(text)}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 40 }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  tablet: { alignSelf: "center", marginTop: 18, borderRadius: 22, padding: 10, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  screen: { borderRadius: 12, overflow: "hidden" },
  launch: { marginTop: 18, height: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  launchText: { fontFamily: fonts.semibold, fontSize: 16.5 },
  tips: { marginTop: 22, gap: 12, paddingHorizontal: 6 },
  tip: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  tipText: { flex: 1, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19, color: c.muted },
}));
