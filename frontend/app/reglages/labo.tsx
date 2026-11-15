// Réglages du téléphone › Labo (10.0) : les fonctions en test, chacune avec son interrupteur et une phrase qui dit ce
// qu'elle fait. En haut, le badge BÊTA et l'avertissement « Peut buguer. À vos risques. ». Une fonction dont le code
// n'est pas encore là (ready: false dans src/labo.ts) garde son interrupteur, avec la pastille « bientôt ».
// Les drapeaux restent sur ce téléphone. En bas, « Signaler un souci » ouvre la feuille commune (journal joint).
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Group, SubPage, useGrouped } from "@/src/components/IosList";
import { ReportSheet } from "@/src/components/ReportSheet";
import { SwitchRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { LABO_FEATURES, laboCount, useLabo } from "@/src/labo";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const BETA = "#FF9500";

export default function Labo() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const [flags, setLabo] = useLabo();
  const [report, setReport] = useState(false);
  const n = laboCount(flags);

  return (
    <SubPage title="Labo" testID="settings-labo">
      {/* l'avertissement, avant tout interrupteur */}
      <View style={[s.warn, { backgroundColor: scheme === "dark" ? "rgba(255,149,0,0.16)" : "rgba(255,149,0,0.12)" }]} testID="labo-warning">
        <View style={s.warnHead}>
          <View style={[s.beta, { backgroundColor: BETA }]}>
            <Text style={s.betaText}>BÊTA</Text>
          </View>
          <Text style={[s.warnTitle, { color: scheme === "dark" ? "#FFB340" : "#B25000" }]}>{t("Peut buguer. À vos risques.")}</Text>
        </View>
        <Text style={[s.warnText, { color: colors.onSurface }]}>{t("Des fonctions en test. Chacune s’allume à part et reste sur ce téléphone.")}</Text>
      </View>

      <Group title="Fonctions en test" footer={n ? (n > 1 ? `${n} allumées` : "1 allumée") : "Tout est éteint : l’appli marche comme d’habitude."}>
        {LABO_FEATURES.map((f) => (
          <SwitchRow key={f.id} testID={`labo-${f.id}`} icon={f.icon} tint={f.tint} label={f.title} sub={f.text} soon={!f.ready} value={flags[f.id] === true} onChange={(v) => setLabo(f.id, v)} />
        ))}
      </Group>
      {LABO_FEATURES.some((f) => !f.ready) ? <Text style={[s.note, { color: colors.muted }]}>{t("« bientôt » : l’interrupteur est prêt, la fonction arrive dans une prochaine version.")}</Text> : null}

      <Pressable testID="labo-report" onPress={() => setReport(true)} style={({ pressed }: { pressed: boolean }) => [s.report, { backgroundColor: g.card }, pressed && { opacity: 0.7 }]}>
        <Lucide name="message-square-warning" size={18} color={colors.brandPrimary} />
        <Text style={[s.reportText, { color: colors.brandPrimary }]}>{t("Signaler un souci")}</Text>
      </Pressable>

      <ReportSheet visible={report} onClose={() => setReport(false)} from="Labo" journal />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  warn: { marginTop: 18, borderRadius: 22, padding: 16, gap: 6 },
  warnHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  beta: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  betaText: { fontFamily: fonts.bold, fontSize: 13, letterSpacing: 0.5, color: "#FFFFFF" },
  warnTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 16 },
  warnText: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  note: { paddingHorizontal: 16, paddingTop: 10, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  report: { marginTop: 22, height: 50, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  reportText: { fontFamily: fonts.semibold, fontSize: 16 },
}));
