// Réglages › À propos (V12 : remplace aussi « Aide et infos » et « Nouveautés » des Réglages) : le nom de l'interface et la
// version sur les couleurs des lignes, la mise à jour, les nouveautés, l'aide, le programme bêta, l'objet, le temps réel,
// la confidentialité et « Réinitialiser l'appli ». Le petit secret de la version est toujours là (7 touchers sur
// Version) ; un appui long sur le nom fait l'annonce de quai.
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/src/components/TText";

import { forgetEverything, useDevice } from "@/src/api";
import { useAppUpdate } from "@/src/appUpdates";
import { useBetaToken } from "@/src/beta";
import { restartTour } from "@/src/components/HomeTour";
import { LinesHero } from "@/src/components/LinesHero";
import { resetTips } from "@/src/components/Tip";
import { VersionRow } from "@/src/components/AppRows";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { CHANGELOG } from "@/src/changelog";
import { announce } from "@/src/easter";
import { locale, t } from "@/src/i18n";
import { COVERAGE_KEY, fetchCoverage } from "@/src/realtime";
import { COVER_KEY, fetchCover } from "@/src/coverage";
import { useGold } from "@/src/secrets";
import { isWeb } from "@/src/web";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";
import { haptic } from "@/src/a11y";
import { APP_NAME, VERSION } from "@/src/version";


export default function About() {
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const { data: device } = useDevice();
  const gold = useGold();
  // 10.0 : combien des 30 plus grandes villes ont les minutes en direct (même cache que la page Temps réel)
  const { data: coverage } = useQuery({ queryKey: COVERAGE_KEY, queryFn: fetchCoverage, staleTime: 10 * 60_000 });
  // 10.0 : toute la France (même cache que la page Couverture)
  const { data: cover } = useQuery({ queryKey: COVER_KEY, queryFn: fetchCover, staleTime: 60 * 60_000, retry: false });
  const [said, setSaid] = useState<string | null>(null);
  const roll = () => {
    haptic("heavy");
    setSaid(announce());
    setTimeout(() => setSaid(null), 3500);
  };
  const version = VERSION;
  const built = (Constants.expoConfig?.extra as { buildDate?: string } | undefined)?.buildDate;
  const builtLabel = built ? new Date(built).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" }) : CHANGELOG[0]?.date;

  const reset = () =>
    iosAlert(
      "Réinitialiser l’appli ?",
      "Ce téléphone oublie vos écrans, l’apparence et les rappels. Les objets gardent leurs réglages : pour en retrouver un, saisissez son code ou scannez son QR code.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Réinitialiser",
          style: "destructive",
          onPress: async () => {
            await forgetEverything();
            router.replace("/");
          },
        },
      ],
    );

  // V12 : l'état de la mise à jour, dans la pastille sous la version
  const up = useAppUpdate();
  const waiting = up.state === "available" || up.state === "ready";
  const beta = useBetaToken();
  const chip = waiting ? t("Mise à jour disponible") : beta ? t("BÊTA") : up.state === "uptodate" || up.state === "off" || up.state === "idle" ? `● ${t("À jour")}` : undefined;

  return (
    <SubPage title="À propos" back="Réglages" testID="settings-about">
      {/* V12 (maquette « Les lignes ») : le nom de l'interface sur les couleurs des lignes, la version, puis des
          cartes en texte seul (une sous-page n'a pas d'icônes, comme sur iOS). Aide et infos et Nouveautés sont ici. */}
      <LinesHero
        testID="about-hero"
        version={`${version}${builtLabel ? ` · ${builtLabel}` : ""}`}
        chip={chip}
        chipTone={waiting ? "info" : beta ? "beta" : "ok"}
        onNameLongPress={roll}
      />
      {said ? <Text style={[s.said, { color: colors.brandPrimary, textAlign: "center" }]}>« {t(said)} »</Text> : null}

      {/* V12 (point 27) : la vibe iOS — une petite icône de couleur devant chaque ligne, comme dans les Réglages d'iPhone */}
      {isWeb ? null : <Group>
        <Row testID="row-app-update" icon="refresh-cw" tint={TINT.blue} label="Mise à jour de l’appli" value={waiting ? undefined : up.state === "uptodate" ? "À jour" : undefined} badge={waiting ? 1 : undefined} onPress={() => router.push("/reglages/mise-a-jour")} />
      </Group>}
      <Group>
        <Row testID="row-whats-new" icon="star" tint={TINT.orange} label="Nouveautés" value={version} onPress={() => router.push("/reglages/nouveautes")} />
        <Row testID="row-help" icon="circle-help" tint={TINT.green} label="Aide et signaler un souci" onPress={() => router.push("/reglages/aide")} />
        <Row testID="row-beta" icon="flask-conical" tint={TINT.purple} label="Programme bêta" value={beta ? t("Oui") : t("Non")} onPress={() => router.push("/reglages/beta" as any)} />
        <Row testID="row-tutorial" icon="play" tint={TINT.teal} label="Revoir la présentation" onPress={() => resetTips().then(restartTour).then(() => router.dismissTo("/dashboard"))} />
      </Group>
      <Group footer={gold ? "Vous avez trouvé la ligne d’or. ✦" : undefined}>
        <VersionRow />
        <Row icon="monitor" tint={BROWN} label="Logiciel de l’objet" value={device?.firmware_version != null ? `n° ${device.firmware_version}` : "—"} onPress={() => router.push("/reglages/objet")} />
        <Row testID="about-realtime" icon="radio" tint={TINT.green} label="Temps réel" value={coverage ? `${coverage.live} villes sur ${coverage.total}` : undefined} onPress={() => router.push("/reglages/temps-reel")} />
        <Row testID="about-coverage" icon="map" tint={TINT.blue} label="Couverture" value={cover ? t(`${cover.france.schedules} % des habitants`) : t("Toute la France")} onPress={() => router.push("/reglages/couverture" as any)} />
      </Group>
      <Group>
        <Row testID="row-privacy" icon="shield" tint={TINT.blue} label="Confidentialité" onPress={() => router.push("/reglages/confidentialite")} />
      </Group>
      <Group>
        <Row testID="reset-app" icon="rotate-ccw" tint={TINT.red} label="Réinitialiser l’appli…" danger chevron={false} onPress={reset} />
      </Group>
      {/* V12 (points 23 et 27) : la signature, deux petites lignes grises : la fin de la page se voit */}
      <View style={s.sign} testID="about-signature">
        <Text style={s.signText}>{`${APP_NAME} ${version}${beta ? ` · ${t("bêta")}` : ""}`}</Text>
        <Text style={s.signText}>{t("Fait à Paris, pour les quais du monde entier")}</Text>
      </View>
      {/* appli de développement seulement : tous les composants, en clair et en sombre */}
      {__DEV__ ? (
        <Group>
          <Row testID="about-reference" label="Composants" value="dév." onPress={() => router.push("/reference" as any)} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const BROWN = "#A2845E";

const useStyles = makeStyles((c) => ({
  sign: { alignItems: "center", marginTop: 22, gap: 2 },
  signText: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, textAlign: "center" },
  said: { fontFamily: fonts.medium, fontSize: fs.text, marginTop: -4, marginBottom: 8 },
}));
