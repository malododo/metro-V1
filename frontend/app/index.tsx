import { Redirect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { useDevice } from "@/src/api";
import { Intro } from "@/src/components/Intro";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles } from "@/src/theme";

// L'animation d'ouverture ne se joue qu'une fois par lancement
let introPlayed = false;

export default function Index() {
  const { data, isLoading, isError, refetch, isFetching } = useDevice();
  const s = useStyles();
  const [intro, setIntro] = useState(!introPlayed);
  const finish = useCallback(() => {
    introPlayed = true;
    setIntro(false);
  }, []);

  if (intro || isLoading) return <Intro ready={!isLoading} onDone={finish} />;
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
  return <Redirect href={configured ? "/dashboard" : "/welcome"} />;
}

const useStyles = makeStyles((c) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.surface },
  title: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -1.1, color: c.onSurface, textAlign: "center" },
  desc: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: c.muted, textAlign: "center" },
}));
