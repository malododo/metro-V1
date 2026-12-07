// Réglages du téléphone › Labo (10.0) : les fonctions en test, chacune avec son interrupteur et une phrase qui dit ce
// qu'elle fait. En haut, le badge BÊTA et l'avertissement « Peut buguer. À vos risques. ». Une fonction dont le code
// n'est pas encore là (ready: false dans src/labo.ts) garde son interrupteur, avec la pastille « bientôt ».
// Les drapeaux restent sur ce téléphone. En bas, « Signaler un souci » ouvre la feuille commune (journal joint).
import Lucide from "@react-native-vector-icons/lucide";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ReportSheet } from "@/src/components/ReportSheet";
import { SwitchRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { iosAlert } from "@/src/components/Dialog";
import { LABO_FEATURES, LaboId, laboCount, useLabo } from "@/src/labo";
import { askBackgroundLocation, startLive, stopLive, syncAutoDepart } from "@/src/liveTrip";
import { useMetro } from "@/src/useMetro";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { fetchBeta } from "@/src/beta";
import { setMapBackend } from "@/modules/app-icon";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const BETA = "#FF9500";

export default function Labo() {
  const beta = useQuery({ queryKey: ["beta-state", "labo"], queryFn: fetchBeta, staleTime: 60_000, retry: false });
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const [flags, setLabo] = useLabo();
  const [report, setReport] = useState(false);
  const n = laboCount(flags);
  const m = useMetro();
  // allumer une fonction qui suit la position : la position « toujours » est demandée à ce moment-là
  const toggle = async (id: LaboId, v: boolean) => {
    setLabo(id, v);
    if (id === "live_trip") {
      if (v) {
        const ok = await askBackgroundLocation();
        if (!ok) iosAlert(t("Position « toujours » refusée"), t("Le trajet en direct montrera l’étape du moment, sans se mettre à jour en route. Autorisez la position « toujours » dans les réglages du téléphone pour le suivi complet."));
        startLive();
      } else stopLive();
    }
    // les fonctions qui se passent sur l'objet : le réglage part au serveur (l'objet le lit à son prochain passage)
    if (id === "fireflies") m.patchDevice({ labo_fireflies: v }, { labo_fireflies: v });
    if (id === "ink_grain") {
      m.patchDevice({ labo_ink: v }, { labo_ink: v });
      if (v && !m.device?.week_photos) router.push("/reglages/photo");
    }
    if (id === "map_opengl") {
      setMapBackend(v ? "opengl" : "vulkan");
      iosAlert(t("Moteur de la carte"), t("Fermez complètement l’appli puis rouvrez-la : la carte sera dessinée par le nouveau moteur."));
    }
    if (id === "auto_depart") {
      if (v && !(await askBackgroundLocation())) {
        setLabo(id, false);
        iosAlert(t("Position « toujours » refusée"), t("Le départ automatique a besoin de savoir quand vous quittez la maison, même appli fermée."));
      }
      syncAutoDepart(m.device);
    }
  };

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
          <SwitchRow key={f.id} testID={`labo-${f.id}`} icon={f.icon} tint={f.tint} label={f.title} sub={f.text} soon={!f.ready} value={f.id === "fireflies" ? !!m.device?.labo_fireflies : f.id === "ink_grain" ? !!m.device?.labo_ink : flags[f.id] === true} onChange={(v) => toggle(f.id, v)} />
        ))}
      </Group>
      {LABO_FEATURES.some((f) => !f.ready) ? <Text style={[s.note, { color: colors.muted }]}>{t("« bientôt » : l’interrupteur est prêt, la fonction arrive dans une prochaine version.")}</Text> : null}

      {/* V12 : l'état du serveur (mémoire, temps de réponse, cartes, alerte par e-mail) */}
      <Group>
        <Row testID="labo-serveur" icon="server" tint={TINT.gray} label="État du serveur" onPress={() => router.push("/reglages/labo-serveur" as any)} />
        {/* V13 : le banc d'essai de la fluidité de la carte (sur le téléphone, avec le moteur de carte natif) */}
        {Platform.OS !== "web" ? <Row testID="labo-elan" icon="move-right" tint={TINT.blue} label="Réglage de l’élan" onPress={() => router.push("/reglages/elan" as any)} /> : null}
        {Platform.OS !== "web" ? <Row testID="labo-banc-carte" icon="gauge" tint={TINT.pink} label="Mesurer la fluidité de la carte" onPress={() => router.push("/reglages/banc-carte" as any)} /> : null}
        {/* V12 : les bêta-testeurs, pour l'organisateur de la bêta (ou tant que personne ne l'organise) */}
        {beta.data?.admin || beta.data?.claimable ? (
          <Row testID="labo-beta-testers" icon="users" tint={TINT.indigo} label="Mes testeurs" value={beta.data?.admin ? `${beta.data.testers?.length ?? 0}` : undefined} onPress={() => router.push("/reglages/beta-testeurs" as any)} />
        ) : null}
      </Group>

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
