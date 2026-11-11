import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { Text } from "@/src/components/TText";

import { useDevice } from "@/src/api";
import { isStandalone } from "@/src/components/InstallHint";
import { Intro } from "@/src/components/Intro";
import { Landing } from "@/src/site/Landing";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles } from "@/src/theme";
import { storage } from "@/src/utils/storage";

// L'animation d'ouverture ne se joue qu'une fois par lancement
let introPlayed = false;

export default function Index() {
  // Sur le web, l'adresse du site présente d'abord le projet ; l'appli web reste à /dashboard. Posée sur l'écran
  // d'accueil (iPhone, Android), elle s'ouvre droit sur l'appli.
  if (Platform.OS === "web" && !isStandalone()) return <Landing />;
  return <AppIndex />;
}

// L'appli elle-même : présentation, premier réglage ou accueil (aussi /demarrer, l'appli web depuis le site)
export function AppIndex() {
  const { data, isLoading, isError, refetch, isFetching } = useDevice();
  const s = useStyles();
  const [intro, setIntro] = useState(!introPlayed);
  const [tuto, setTuto] = useState<boolean | null>(null); // présentation déjà vue ?
  useEffect(() => {
    storage.getItem("tutorial_seen", "").then((v) => setTuto(String(v) === "1")).catch(() => setTuto(true));
  }, []);
  const finish = useCallback(() => {
    introPlayed = true;
    setIntro(false);
  }, []);

  if (intro || isLoading || tuto === null) return <Intro ready={!isLoading && tuto !== null} onDone={finish} />;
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
  const target = configured ? "/dashboard" : "/welcome";
  if (!tuto) return <Redirect href={`/tutoriel?next=${target}` as any} />;
  return <Redirect href={target} />;
}

const useStyles = makeStyles((c) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.surface },
  title: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -1.1, color: c.onSurface, textAlign: "center" },
  desc: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center" },
}));
