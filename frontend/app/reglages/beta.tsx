// V12 : Réglages › À propos › Programme bêta. Sans code : on entre celui que Malo a donné. Testeur : les couleurs des
// lignes avec la pastille « BÊTA », recevoir ou non les bêtas, la version installée, un avis, les nouveautés de la bêta,
// et revenir à la version normale. L'organisateur (Malo) y trouve aussi « Mes testeurs ».
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { checkForUpdate } from "@/src/appUpdates";
import { fetchBeta, joinBeta, leaveBeta, useBetaToken } from "@/src/beta";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { CHANGELOG } from "@/src/changelog";
import { LinesHero } from "@/src/components/LinesHero";
import { ReportSheet } from "@/src/components/ReportSheet";
import { Text, TextInput } from "@/src/components/TText";
import { PrimaryButton, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { VERSION } from "@/src/version";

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
  const [news, setNews] = useState(false);
  const version = VERSION;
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
  // V12 (point 27) : le même fond qu'À propos, puis les lignes avec leurs icônes (recevoir les bêtas, version, nouveautés,
  // avis, Mes testeurs) et « Revenir à la version normale » en rouge
  return (
    <SubPage title="Programme bêta" back="À propos" testID="settings-beta">
      <LinesHero testID="beta-hero" version={`${version}${CHANGELOG[0]?.date ? ` · ${CHANGELOG[0].date}` : ""}`} chip={t("BÊTA")} chipTone="beta" />
      <Group>
        <Row testID="beta-on" icon="flask-conical" tint={TINT.purple} label="Recevoir les versions bêta" chevron={false} right={<Toggle label="Recevoir les versions bêta" testID="beta-on-toggle" value onChange={(v) => (v ? undefined : leave())} />} />
        <Row icon="info" tint={TINT.gray} label="Version installée" value={latest?.label ?? `${version} ${t("bêta")}`} chevron={false} />
      </Group>
      <Group>
        <Row testID="beta-news" icon="star" tint={TINT.orange} label="Nouveautés de la bêta" onPress={() => setNews(true)} />
        <Row testID="beta-feedback" icon="message-square" tint={TINT.pink} label="Envoyer un avis" onPress={() => setReport(true)} />
      </Group>
      {q.data?.admin ? (
        <Group>
          <Row testID="beta-testers" icon="users" tint={TINT.indigo} label="Mes testeurs" value={q.data.testers ? `${q.data.testers.length}` : undefined} onPress={() => router.push("/reglages/beta-testeurs" as any)} />
        </Group>
      ) : null}
      <Pressable testID="beta-leave" onPress={leave} style={({ pressed }) => [s.leaveCard, { backgroundColor: pressed ? colors.surfaceTertiary : g.card }]}>
        <Text style={[s.leaveText, { color: colors.error }]}>{t("Revenir à la version normale")}</Text>
      </Pressable>
      <Sheet visible={news} title={`${t("Nouveautés de la bêta")}${latest?.label ? ` · ${latest.label}` : ""}`} onClose={() => setNews(false)} testID="beta-news-sheet">
        <Group>
          {(latest?.notes?.length ? latest.notes : (CHANGELOG[0]?.items ?? []).slice(0, 6)).map((n, i) => (
            <Text key={i} style={s.note}>• {t(n)}</Text>
          ))}
        </Group>
      </Sheet>
      <ReportSheet visible={report} onClose={() => setReport(false)} from={`Bêta ${version}`} journal />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  leaveCard: { marginTop: 30, borderRadius: radii.card, minHeight: 50, alignItems: "center", justifyContent: "center" },
  leaveText: { fontFamily: fonts.regular, fontSize: fs.body },
  lead: { marginTop: 8, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  field: { minHeight: 52, paddingHorizontal: 16, justifyContent: "center" },
  code: { fontFamily: fonts.semibold, fontSize: fs.title, letterSpacing: 4, textAlign: "center", color: c.onSurface, paddingVertical: 10 },
  name: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface, paddingVertical: 12 },
  err: { marginTop: 10, marginHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.text },
  note: { paddingHorizontal: 16, paddingVertical: 6, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.onSurface },
}));
