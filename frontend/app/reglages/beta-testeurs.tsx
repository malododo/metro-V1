// V12 : Labo › Mes testeurs (seulement pour l'organisateur de la bêta, Malo). Le code d'invitation (à partager, ou à
// changer), qui teste quelle version, et « Donner à tout le monde » pour la bêta en cours. Le premier téléphone qui
// ouvre cette page quand personne n'organise encore la bêta en devient l'organisateur.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import Lucide from "@react-native-vector-icons/lucide";
import { Pressable, Share, StyleSheet, View } from "react-native";

import { haptic } from "@/src/a11y";
import * as WebBrowser from "expo-web-browser";

import { claimBeta, fetchBeta, fetchMailer, linkMailer, newBetaCode, promoteBeta, removeTester, testMailer, unlinkMailer } from "@/src/beta";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Initials } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { useDevice } from "@/src/api";
import { fonts, useTheme, fs, ink } from "@/src/theme";
import { locale, t } from "@/src/i18n";

const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
};

export default function BetaTesters() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["beta-state", "admin"], queryFn: fetchBeta, staleTime: 15_000 });
  const [busy, setBusy] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["beta-state"] });
  const st = q.data;
  const { colors } = useTheme();
  const mine = useDevice().data?.device_id;
  // V13, point 9 : les e-mails de l'appli partent par l'API Gmail, du compte relié ici
  const mq = useQuery({ queryKey: ["beta-mailer"], queryFn: fetchMailer, staleTime: 15_000, enabled: !!st?.admin, retry: 0 });
  const [mailNote, setMailNote] = useState<string | null>(null);

  if (st && !st.admin)
    return (
      <SubPage title="Mes testeurs" back="Labo" testID="settings-beta-testers">
        <Group footer={st.claimable ? "Personne n’organise encore la bêta. Ce téléphone deviendra l’organisateur : il créera le code d’invitation et verra les testeurs." : "La bêta a déjà un organisateur."}>
          {st.claimable ? (
            <Row testID="beta-claim" label="Organiser la bêta" onPress={async () => {
              setBusy(true);
              await claimBeta().catch(() => undefined);
              setBusy(false);
              haptic("success");
              refresh();
            }} />
          ) : null}
        </Group>
      </SubPage>
    );

  const share = () => st?.code && Share.share({ message: `${t("Rejoignez la bêta d’OptiGo : Réglages › À propos › Programme bêta, code")} ${st.code}` }).catch(() => undefined);
  const latest = st?.latest;
  // V12 (point 27) : le code avec ses icônes, chaque testeur avec son initiale dans un rond de couleur, et « Donner à
  // tout le monde »
  const promote = () =>
    latest &&
    iosAlert(t("Donner la bêta à tout le monde ?"), t("Tout le monde la reçoit au prochain démarrage de l’appli."), [
      { text: "Annuler", style: "cancel" },
      { text: "Donner", onPress: async () => {
        setBusy(true);
        // V12.0.3 : un refus (clé de l'organisateur absente, réseau) se dit, au lieu d'une vibration de réussite
        const ok = await promoteBeta(latest.name ?? "")
          .then(() => true)
          .catch((e: any) => {
            iosAlert(t("La bêta n’a pas été donnée"), e?.message || t("Pas de connexion au serveur."), [{ text: "OK" }]);
            return false;
          });
        setBusy(false);
        if (ok) haptic("success");
        refresh();
      } },
    ]);
  return (
    <SubPage title="Mes testeurs" back="Programme bêta" testID="settings-beta-testers">
      <Group title="Code d’invitation">
        <Row testID="beta-code-value" icon="lock" tint={TINT.orange} label="Code" value={st?.code ?? "…"} chevron={false} />
        <Row testID="beta-share" icon="share" tint={TINT.green} label="Partager le code" onPress={share} />
        <Row testID="beta-new-code" icon="refresh-cw" tint={TINT.blue} label="Nouveau code" chevron={false} onPress={async () => {
          await newBetaCode().catch(() => undefined);
          refresh();
        }} />
      </Group>
      <Group title="Testeurs">
        {(st?.testers ?? []).length ? (
          (st?.testers ?? []).map((x, i) => (
            <Pressable
              key={x.device}
              testID={`beta-tester-${i}`}
              onPress={() =>
                iosAlert(t("Retirer ce testeur ?"), t("Il revient à la version de tout le monde."), [
                  { text: "Annuler", style: "cancel" },
                  { text: "Retirer", style: "destructive", onPress: async () => {
                    await removeTester(x.device).catch(() => undefined);
                    refresh();
                  } },
                ])
              }
              style={({ pressed }) => [st2.row, pressed && { backgroundColor: colors.surfaceTertiary }]}
            >
              <Initials name={x.name || "?"} size={29} tint={DOTS[i % DOTS.length]} />
              <View style={{ flex: 1 }}>
                <Text style={[st2.name, { color: colors.onSurface }]} numberOfLines={1}>{`${x.name || x.device}${x.device === mine ? ` (${t("ce téléphone")})` : ""}`}</Text>
                <Text style={[st2.sub, { color: colors.muted }]} numberOfLines={1}>{[x.version ? `${x.version}` : null, x.seen ? `${t("vu le")} ${ago(x.seen)}` : null].filter(Boolean).join(" · ")}</Text>
              </View>
            </Pressable>
          ))
        ) : (
          <Row label="Personne ne teste encore" chevron={false} />
        )}
      </Group>
      <Group
        title="E-mails de l’appli"
        footer={mailNote ?? (mq.data?.last_fail && (!mq.data.last_ok || mq.data.last_fail.at > mq.data.last_ok.at) ? `${t("Dernier échec")} : ${mq.data.last_fail.error}` : "Les codes de confirmation et les alertes du serveur partent de ce compte Gmail, par l’API Gmail.")}
      >
        <Row
          testID="beta-mailer"
          icon="mail"
          tint={TINT.red}
          label={mq.data?.linked ? (mq.data.email ?? "Gmail") : "Relier un compte Gmail"}
          value={mq.isLoading ? "…" : mq.data?.linked ? t("Relié") : undefined}
          chevron={!mq.data?.linked}
          onPress={
            mq.data?.linked
              ? undefined
              : async () => {
                  setMailNote(null);
                  const r = await linkMailer().catch((e: any) => (setMailNote(e?.message || t("Pas de connexion au serveur.")), null));
                  if (r?.url) {
                    await WebBrowser.openAuthSessionAsync(r.url, "frontend://reglages/beta-testeurs").catch(() => undefined);
                    qc.invalidateQueries({ queryKey: ["beta-mailer"] });
                  }
                }
          }
        />
        {mq.data?.linked ? (
          <>
            <Row
              testID="beta-mailer-test"
              icon="send"
              tint={TINT.blue}
              label="Envoyer un e-mail d’essai"
              chevron={false}
              onPress={async () => {
                setMailNote(t("Envoi…"));
                const r = await testMailer().catch((e: any) => ({ ok: false, via: null, error: e?.message ?? null }));
                setMailNote(r.ok ? t("Parti par Gmail : regardez la boîte de réception.") : `${t("Pas parti")} : ${r.error ?? ""}`);
                qc.invalidateQueries({ queryKey: ["beta-mailer"] });
              }}
            />
            <Row
              testID="beta-mailer-unlink"
              label="Délier ce compte"
              danger
              chevron={false}
              onPress={() =>
                iosAlert(t("Délier ce compte Gmail ?"), t("Les e-mails de l’appli ne partiront plus tant qu’un autre compte n’est pas relié."), [
                  { text: "Annuler", style: "cancel" },
                  { text: "Délier", style: "destructive", onPress: () => unlinkMailer().finally(() => qc.invalidateQueries({ queryKey: ["beta-mailer"] })) },
                ])
              }
            />
          </>
        ) : null}
      </Group>
      <Group title="Bêta en cours">
        {latest ? (
          <>
            <Row icon="info" tint={TINT.gray} label={latest.label ?? "—"} value={latest.created_at ? ago(latest.created_at) : undefined} chevron={false} />
            <Pressable testID="beta-promote" disabled={busy} onPress={promote} style={({ pressed }) => [st2.row, pressed && { backgroundColor: colors.surfaceTertiary }]}>
              <View style={[st2.icon, { backgroundColor: TINT.blue }]}>
                <Lucide name="star" size={17} color={ink.white} />
              </View>
              <Text style={[st2.name, { color: colors.brandPrimary, fontSize: fs.body }]}>{busy ? t("Envoi…") : t("Donner à tout le monde")}</Text>
            </Pressable>
          </>
        ) : (
          <Row label="Aucune bêta en cours" chevron={false} />
        )}
      </Group>
    </SubPage>
  );
}

const DOTS = [ink.indigo, ink.pink, ink.teal, ink.orange, ink.green, ink.purple];
const st2 = StyleSheet.create({
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: fonts.regular, fontSize: fs.body },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, marginTop: 1 },
});
