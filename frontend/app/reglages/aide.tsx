// Réglages › À propos › Aide (V12 : une seule page pour l'aide et les soucis) : en haut le gros bouton « Signaler un
// souci » (la feuille commune src/components/ReportSheet.tsx, avec le journal de l'appli et le diagnostic du réveil
// cochés), puis les questions qu'on pose vraiment (la réponse s'ouvre sur place), puis écrire à l'équipe.
// Ouverte avec ?report=1 (la recherche des réglages, « Signaler un souci »), la feuille s'ouvre tout de suite.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ReportSheet, SUPPORT_MAIL } from "@/src/components/ReportSheet";
import { Text } from "@/src/components/TText";
import { t, useLang } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { VERSION } from "@/src/version";

const FAQ: [string, string][] = [
  ["L’écran ne se met pas à jour", "Regardez Réglages de l’écran › L’objet : s’il est « Hors ligne », vérifiez qu’il est branché ou chargé et que le Wi-Fi n’a pas changé. Il se remet à jour tout seul dès qu’il retrouve le Wi-Fi."],
  ["Un réveil n’a pas sonné", "Le téléphone doit pouvoir sonner en arrière-plan : vérifiez que les notifications sont permises et que l’économie de batterie ne bloque pas OptiGo. Signalez-le avec le diagnostic du réveil coché : on verra ce qui s’est passé."],
  ["Les minutes sont « prévues », pas en direct", "Certaines lignes n’ont pas de temps réel, ou il manque un moment : l’appli montre alors les horaires prévus. Le point vert à côté des minutes veut dire « en direct »."],
  ["Relier l’objet au Wi-Fi", "Quand l’objet ne trouve pas de Wi-Fi connu, il ouvre le réseau « OptiGo » : rejoignez-le avec le téléphone, puis choisissez votre Wi-Fi dans la page qui s’ouvre. Pour changer de Wi-Fi, maintenez le bouton BOOT de la carte 3 secondes en la rallumant."],
  // V14 (inventaire 2) : l'explication quittée de la page Dessin
  ["Un dessin sur l’écran", "Le dessin remplace l’écran habituel pendant la durée choisie, puis tout revient. Touchez « T » pour écrire un mot, puis faites-le glisser. Un appui sur le bouton de l’objet ne l’efface pas : retirez-le depuis Envoyer à l’écran › Dessin."],
  ["Partager un écran avec un proche", "Réglages de l’écran › Famille et partage : invitez la personne, elle règle le même écran depuis son téléphone."],
];

export default function Help() {
  useLang();
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const params = useLocalSearchParams<{ report?: string }>();
  const [report, setReport] = useState(params?.report === "1");
  const [open, setOpen] = useState<number | null>(null);
  const version = VERSION;
  const mail = () =>
    Linking.openURL(
      `mailto:${SUPPORT_MAIL}?subject=${encodeURIComponent(`OptiGo ${version}`)}&body=${encodeURIComponent(`\n\n—\nVersion ${version} · objet ${device?.device_id ?? "?"} · programme n° ${device?.firmware_version ?? "?"}`)}`,
    ).catch(() => undefined);

  return (
    <SubPage title="Aide" back="À propos" testID="settings-help">
      <Pressable testID="help-report" onPress={() => (haptic("select"), setReport(true))} style={({ pressed }) => [s.report, { backgroundColor: g.card }, pressed && { opacity: 0.7 }]}>
        <View style={[s.reportIcon, { backgroundColor: TINT.orange }]}>
          <Lucide name="message-square-warning" size={22} color={ink.white} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.reportTitle}>Signaler un souci</Text>
          <Text style={s.reportSub}>Le journal de l’appli et de l’objet part avec, pour comprendre vite</Text>
        </View>
        <Lucide name="chevron-right" size={18} color={colors.chevron} />
      </Pressable>

      <Group title="Questions fréquentes">
        {FAQ.map(([q, a], i) => (
          <View key={q}>
            <Pressable testID={`help-faq-${i}`} onPress={() => setOpen(open === i ? null : i)} style={({ pressed }) => [s.q, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <Text style={s.qText}>{q}</Text>
              <Lucide name={open === i ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
            </Pressable>
            {open === i ? <Text style={s.a}>{a}</Text> : null}
          </View>
        ))}
      </Group>

      <Group title="Nous joindre" footer="Une idée ? Écrivez-nous, on lit tout.">
        <Row testID="help-mail" label="Écrire un e-mail" sub={SUPPORT_MAIL} onPress={mail} />
      </Group>

      <ReportSheet visible={report} onClose={() => setReport(false)} from="Aide" journal diagnostic />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  report: { marginTop: 18, borderRadius: radii.card, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  reportIcon: { width: 44, height: 44, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  reportTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  reportSub: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted },
  q: { minHeight: 50, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  qText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  a: { paddingHorizontal: 16, paddingBottom: 14, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted },
}));
