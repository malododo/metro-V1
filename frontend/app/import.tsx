import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";

import { api, fetchDevice, updateDevice, Widget } from "@/src/api";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

// Deep link: metro://import?code=ABC123 → applies a shared layout to the current journey
export default function ImportLayout() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { code } = useLocalSearchParams<{ code?: string }>();
  const [state, setState] = useState<"loading" | "done" | "error">("loading");

  useEffect(() => {
    (async () => {
      try {
        const r = await api<{ widgets: Widget[] }>(`/layouts/${String(code ?? "").toUpperCase()}`);
        const dev = await fetchDevice();
        await updateDevice({
          profile_key: dev.active_profile,
          profile: { widgets: r.widgets.map((w) => ({ ...w, id: `${w.type}-${Math.random().toString(36).slice(2, 8)}` })) },
        });
        setState("done");
      } catch {
        setState("error");
      }
    })();
  }, [code]);

  if (state === "done") return <Redirect href="/screen-editor" />;
  return (
    <View style={s.screen} testID="import-layout-screen">
      {state === "loading" ? (
        <ActivityIndicator color={colors.muted} />
      ) : (
        <>
          <Text style={s.text}>Écran introuvable. Vérifiez le lien ou le code.</Text>
          <Pressable testID="import-back-button" style={s.back} onPress={() => router.replace("/")}>
            <Text style={s.backText}>Retour</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, padding: 24 },
  text: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, textAlign: "center" },
  back: { marginTop: 16, height: 48, paddingHorizontal: 24, borderRadius: radii.round, backgroundColor: c.surfaceSecondary, justifyContent: "center" },
  backText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.brandPrimary },
}));
