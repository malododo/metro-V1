import { Redirect } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";

import { useDevice } from "@/src/api";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function Index() {
  const { data, isLoading, isError, refetch, isFetching } = useDevice();
  const { colors } = useTheme();
  const s = useStyles();

  if (isLoading) {
    return (
      <View style={s.center} testID="boot-loading">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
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
