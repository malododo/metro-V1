// V12 : Réglages › À propos › Programme bêta. Sans code : on entre celui que Malo a donné. Testeur : les couleurs des
// lignes avec la pastille « BÊTA », recevoir ou non les bêtas, la version installée, un avis, les nouveautés de la bêta,
// et revenir à la version normale. L'organisateur (Malo) y trouve aussi « Mes testeurs ».
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Switch, View } from "react-native";

import { haptic } from "@/src/a11y";
import { checkForUpdate } from "@/src/appUpdates";
import { fetchBeta, joinBeta, leaveBeta, useBetaToken } from "@/src/beta";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, useGrouped } from "@/src/components/IosList";
import { LinesHero } from "@/src/components/LinesHero";
import { ReportSheet } from "@/src/components/ReportSheet";
import { Text, TextInput } from "@/src/components/TText";
import { PrimaryButton } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export default function Beta() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const token = useBetaToken();
  const q = useQuery({ queryKey: ["beta-state", !!token], queryFn: fetchBeta, staleTime: 30_000 });
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState(false);
  const version = Constants.expoConfig?.version ?? "";
  const member = !!token;

  const join = async () => {
    setBusy(true);
    setErr(null);
    try {
      await joinBeta(code, name);
      haptic("success");
      qc.invalidateQueries({ queryKey: ["beta-state"] });
      checkForUpdate().catch(() => undefined);
    } catch (e) {
      haptic("warning");
      setErr(t(e instanceof Error ? e.message : "Pas de connexion au serveur."));
    } finally {
      setBusy(false);
    }
  };
  const leave = () =>
    iosAlert("Revenir à la version normale ?", "Vous ne recevrez plus les bêtas. L’appli revient à la version de tout le monde au prochain démarrage ; vos réglages restent.", [
      { text: "Annuler", style: "cancel" },
      {
        text: "Revenir",
        style: "destructive",
        onPress: async () => {
          await leaveBeta();
          qc.invalidateQueries({ queryKey: ["beta-state"] });
          checkForUpdate().catch(() => undefined);
        },
      },
    ]);

  const admin = q.data?.admin ? (
    <Group footer="Vous organisez la bêta : le code, les testeurs, et donner une bêta à tout le monde.">
      <Row testID="beta-testers" label="Mes testeurs" value={q.data.testers ? `${q.data.testers.length}` : undefined} onPress={() => router.push("/reglages/beta-testeurs" as any)} />
    </Group>
  ) : null;

  if (!member)
    return (
      <SubPage title="Programme bêta" back="À propos" testID="settings-beta">
        <Text style={s.lead}>Essayez les nouveautés avant tout le monde. Elles peuvent encore avoir des petits soucis : vous pourrez nous le dire en un geste, et revenir à la version normale quand vous voulez.</Text>
        <Group title="Code d’invitation" footer="Malo vous a donné un code ? Entrez-le ici.">
          <View style={[s.field, { backgroundColor: g.card }]}>
            <TextInput testID="beta-code" value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder="QUAI-XXXX" placeholderTextColor={colors.muted} autoCapitalize="characters" autoCorrect={false} style={s.code} />
          </View>
          <View style={[s.field, { backgroundColor: g.card, borderTopWidth: 0.5, borderTopColor: colors.border }]}>
            <TextInput testID="beta-name" value={name} onChangeText={setName} placeholder={t("Votre prénom (facultatif)")} placeholderTextColor={colors.muted} style={s.name} />
          </View>
        </Group>
        {err ? <Text style={[s.err, { color: colors.error }]}>{err}</Text> : null}
        <View style={{ marginTop: 14 }}>
          {busy ? <ActivityIndicator /> : <PrimaryButton testID="beta-join" label="Rejoindre la bêta" onPress={join} disabled={code.trim().length < 4} />}
        </View>
        {admin}
        {q.data?.claimable ? (
          <Group footer="Personne n’organise encore la bêta. Ce téléphone en deviendra l’organisateur, et testeur en même temps.">
            <Row testID="beta-organize" label="Organiser la bêta" onPress={() => router.push("/reglages/beta-testeurs" as any)} />
          </Group>
        ) : null}
      </SubPage>
    );

  const latest = q.data?.latest;
  return (
    <SubPage title="Programme bêta" back="À propos" testID="settings-beta">
      <LinesHero testID="beta-hero" version={version} chip={`${t("BÊTA")} · ${version}`} chipTone="beta" />
      <Group>
        <Row testID="beta-on" label="Recevoir les versions bêta" chevron={false} right={<Switch value onValueChange={(v) => (v ? undefined : leave())} />} />
        <Row label="Version installée" value={version} chevron={false} />
      </Group>
      <Group>
        <Row testID="beta-feedback" label="Envoyer un avis sur la bêta" onPress={() => setReport(true)} />
      </Group>
      {latest?.notes?.length ? (
        <Group title={`${t("Nouveautés de la bêta")} · ${latest.label ?? ""}`}>
          {latest.notes.map((n, i) => (
            <Text key={i} style={s.note}>• {n}</Text>
          ))}
        </Group>
      ) : null}
      <Group footer="On revient à la dernière version pour tous. Vos réglages restent.">
        <Row testID="beta-leave" label="Revenir à la version normale" danger chevron={false} onPress={leave} />
      </Group>
      {admin}
      <ReportSheet visible={report} onClose={() => setReport(false)} from={`Bêta ${version}`} journal />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 8, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  field: { minHeight: 52, paddingHorizontal: 16, justifyContent: "center" },
  code: { fontFamily: fonts.semibold, fontSize: 22, letterSpacing: 4, textAlign: "center", color: c.onSurface, paddingVertical: 10 },
  name: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface, paddingVertical: 12 },
  err: { marginTop: 10, marginHorizontal: 16, fontFamily: fonts.regular, fontSize: 14 },
  note: { paddingHorizontal: 16, paddingVertical: 6, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface },
}));
