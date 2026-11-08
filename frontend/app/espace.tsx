// Site › Mon espace : se connecter avec son compte Quai d'heure, puis voir les prochains passages de ses écrans
// (ceux du compte et ceux qu'on vous partage), remis à jour chaque minute.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { login, logout, useAccount } from "@/src/account";
import { api, DashboardView } from "@/src/api";
import { LineBadge, PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

function DeviceCard({ id, name }: { id: string; name: string }) {
  const s = useStyles();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["web-dash", id],
    queryFn: () => api<DashboardView>(`/dashboard/${id}`),
    refetchInterval: 60000,
  });
  const entries = (data?.transit ?? []).filter((e: any) => e.visible !== false).slice(0, 4);
  return (
    <View style={s.card} testID={`space-device-${id}`}>
      <View style={s.cardHead}>
        <Lucide name="monitor" size={18} color="#8E8E93" />
        <Text style={s.cardTitle}>{name}</Text>
        {data?.time ? <Text style={s.time}>{data.time}</Text> : null}
      </View>
      {isLoading ? <Text style={s.muted}>Chargement…</Text> : isError ? <Text style={s.muted}>Écran injoignable pour le moment.</Text> : null}
      {entries.map((e: any) => (
        <View key={e.id} style={s.row}>
          {e.line ? <LineBadge line={e.line} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={s.station} numberOfLines={1}>{e.station}</Text>
            <Text style={s.muted} numberOfLines={1}>{e.direction ? `→ ${e.direction}` : "Les deux directions"}</Text>
          </View>
          <Text style={s.minutes}>{e.minutes != null ? `${e.minutes} min` : "—"}</Text>
        </View>
      ))}
      {data && !entries.length && !isLoading ? <Text style={s.muted}>Aucun transport choisi sur cet écran.</Text> : null}
    </View>
  );
}

export default function Space() {
  const s = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const { data: acc, isLoading } = useAccount();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await login(email.trim(), pw);
    } catch (e: any) {
      setErr(e?.status === 401 ? "E-mail ou mot de passe incorrect" : "Connexion impossible pour le moment");
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView style={s.page} contentContainerStyle={s.content} testID="site-space">
      <View style={s.nav}>
        <Pressable onPress={() => router.replace("/")} hitSlop={8}>
          <Text style={s.brand}>Quai d’heure</Text>
        </Pressable>
        {acc ? (
          <Pressable onPress={() => logout()} hitSlop={8}>
            <Text style={[s.link, { color: colors.brandPrimary }]}>Se déconnecter</Text>
          </Pressable>
        ) : null}
      </View>
      {isLoading ? null : acc ? (
        <View style={{ gap: 16 }}>
          <Text style={s.h1}>Bonjour {acc.name || ""}</Text>
          <Text style={s.lead}>Les prochains passages de vos écrans, mis à jour chaque minute.</Text>
          {[...acc.devices, ...acc.shared].map((d) => (
            <DeviceCard key={d.id} id={d.id} name={d.name} />
          ))}
          {!acc.devices.length && !acc.shared.length ? <Text style={s.lead}>Aucun écran relié : connectez-vous dans l’appli avec ce compte, vos écrans s’y ajoutent tout seuls.</Text> : null}
        </View>
      ) : (
        <View style={s.login}>
          <Text style={s.h1}>Mon espace</Text>
          <Text style={s.lead}>Connectez-vous avec le compte créé dans l’appli pour voir vos prochains passages.</Text>
          <TextInput value={email} onChangeText={setEmail} placeholder="E-mail" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" style={s.input} testID="space-email" />
          <TextInput value={pw} onChangeText={setPw} placeholder="Mot de passe" placeholderTextColor={colors.muted} secureTextEntry style={s.input} testID="space-password" onSubmitEditing={go} />
          {err ? <Text style={[s.muted, { color: colors.error }]}>{err}</Text> : null}
          <PrimaryButton testID="space-go" label="Me connecter" loading={busy} disabled={!email || !pw} onPress={go} />
        </View>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.surface },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 20, paddingBottom: 60 },
  nav: { height: 72, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brand: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface },
  link: { fontFamily: fonts.semibold, fontSize: 15 },
  h1: { fontFamily: fonts.bold, fontSize: 34, letterSpacing: -1, color: c.onSurface },
  lead: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 25, color: c.muted },
  login: { gap: 14, maxWidth: 420 },
  input: { height: 52, borderRadius: 14, paddingHorizontal: 16, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 20, padding: 18, gap: 10 },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  time: { fontFamily: fonts.semibold, fontSize: 15, color: c.muted },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  station: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  minutes: { fontFamily: fonts.bold, fontSize: 22, color: c.onSurface },
  muted: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
}));
