import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { Text } from "@/src/components/TText";

import { showCachedDevice, useDevice, useFreshDevice } from "@/src/api";
import { isStandalone } from "@/src/components/InstallHint";
import { Intro } from "@/src/components/Intro";
import { Landing } from "@/src/site/Landing";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, fs } from "@/src/theme";

// L'animation d'ouverture ne se joue qu'une fois par lancement
let introPlayed = false;
// V14 (AUTH-04, captures du 20/12 : 10 s en tout sur réseau lent) : le délai compte à partir du moment où l'appli est
// lue ; avec le chargement de l'appli et la fin de l'animation, 6 s ici font au plus 8 s pour la personne
const BOOT_WAIT_MS = 6000;

export default function Index() {
  // Sur le web, l'adresse du site présente d'abord le projet ; l'appli web reste à /dashboard. Posée sur l'écran
  // d'accueil (iPhone, Android), elle s'ouvre droit sur l'appli.
  if (Platform.OS === "web" && process.env.EXPO_PUBLIC_WEB_BASE_PATH !== "/app" && !isStandalone()) return <Landing />;
  return <AppIndex />;
}

// L'appli elle-même : premier réglage ou accueil (aussi /demarrer, l'appli web depuis le site)
export function AppIndex() {
  // V14 (AUTH-01) : sans écran (premier lancement, ou après une déconnexion), droit sur Bienvenue, sans rien créer
  const fresh = useFreshDevice();
  const dev = useDevice();
  const { data, isError, refetch, isFetching } = dev;
  const isLoading = fresh.isPending || dev.isLoading;
  const s = useStyles();
  const [intro, setIntro] = useState(!introPlayed);
  const finish = useCallback(() => {
    introPlayed = true;
    setIntro(false);
  }, []);
  // V14 (AUTH-04) : sans réponse au bout de 8 s (réseau lent, serveur injoignable), on n'attend plus : l'accueil avec
  // l'écran gardé sur ce téléphone, ou « Pas de connexion » ; la demande continue derrière et prend le relais.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isLoading) return;
    let live = true;
    const t = setTimeout(() => {
      showCachedDevice()
        .catch(() => false)
        .then(() => live && setSlow(true));
    }, BOOT_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [isLoading]);

  if (intro || (isLoading && !slow)) return <Intro ready={!isLoading || slow} onDone={finish} />;
  if (fresh.data) return <Redirect href="/welcome" />;
  if (isError || !data) {
    return (
      <View style={[s.center, { paddingHorizontal: 24, gap: 16 }]} testID="boot-error">
        <Text style={s.title}>Pas de connexion</Text>
        <Text style={s.desc}>Impossible de joindre le serveur. Vérifiez votre réseau, puis réessayez.</Text>
        <View style={{ alignSelf: "stretch" }}>
          <PrimaryButton testID="boot-retry-button" label="Réessayer" loading={isFetching} onPress={() => refetch()} />
        </View>
      </View>
    );
  }
  const configured = !!(data.profiles.home?.station || data.profiles.work?.station);
  // V10, point 16 : plus de présentation avant le premier réglage ; ses trois bulles viennent sur l'accueil, après
  return <Redirect href={configured ? "/dashboard" : "/welcome"} />;
}

const useStyles = makeStyles((c) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.surface },
  title: { fontFamily: fonts.bold, fontSize: fs.hero, letterSpacing: -1.1, color: c.onSurface, textAlign: "center" },
  desc: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 24, color: c.muted, textAlign: "center" },
}));
