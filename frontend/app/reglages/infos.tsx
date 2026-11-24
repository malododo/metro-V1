// Réglages du téléphone › Aide et infos (V10, version B) : la version et sa mise à jour, les nouveautés, l'aide, et
// À propos (qui garde le temps réel et la couverture). Autrefois cinq lignes à part dans les réglages.
import Constants from "expo-constants";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { useAppUpdate } from "@/src/appUpdates";
import { getIcon, iconImage } from "@/src/appIcons";
import { restartTour } from "@/src/components/HomeTour";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { resetTips } from "@/src/components/Tip";
import { Text } from "@/src/components/TText";
import { CHANGELOG } from "@/src/changelog";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";

export default function Infos() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const up = useAppUpdate();
  const waiting = up.state === "available" || up.state === "ready";
  const version = Constants.expoConfig?.version ?? "";
  return (
    <SubPage title="Aide et infos" testID="settings-infos">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <Image source={iconImage(getIcon())} style={s.icon} contentFit="contain" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.name}>{`OptiGo ${version}`}</Text>
          <Text style={s.sub}>{t(waiting ? "Une mise à jour attend" : "À jour")}</Text>
        </View>
      </View>
      <Group>
        <Row testID="row-app-update" icon="download" tint={TINT.gray} label="Mise à jour de l’appli" badge={waiting ? 1 : undefined} onPress={() => router.push("/reglages/mise-a-jour")} />
        <Row testID="row-whats-new" icon="sparkles" tint={TINT.pink} label="Nouveautés" value={CHANGELOG[0]?.version ?? ""} onPress={() => router.push("/reglages/nouveautes")} />
      </Group>
      <Group title="Aide">
        <Row testID="row-help" icon="life-buoy" tint={TINT.green} label="Aide" onPress={() => router.push("/reglages/aide")} />
        <Row testID="row-report" icon="message-square-warning" tint={TINT.orange} label="Signaler un souci" onPress={() => router.push("/reglages/aide?report=1" as any)} />
        <Row testID="row-tutorial" icon="graduation-cap" tint={TINT.green} label="Revoir la présentation" onPress={() => resetTips().then(restartTour).then(() => router.dismissTo("/dashboard"))} />
      </Group>
      <Group footer="La version, le temps réel ville par ville, la couverture de la France et le contact.">
        <Row testID="row-about" icon="info" tint={TINT.gray} label="À propos" value={version} onPress={() => router.push("/reglages/apropos")} />
      </Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 16, borderRadius: 22, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 },
  icon: { width: 58, height: 58, borderRadius: 14 },
  name: { fontFamily: fonts.semibold, fontSize: 18, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
}));
