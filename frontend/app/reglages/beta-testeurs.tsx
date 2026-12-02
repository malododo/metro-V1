// V12 : Labo › Mes testeurs (seulement pour l'organisateur de la bêta, Malo). Le code d'invitation (à partager, ou à
// changer), qui teste quelle version, et « Donner à tout le monde » pour la bêta en cours. Le premier téléphone qui
// ouvre cette page quand personne n'organise encore la bêta en devient l'organisateur.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Share, View } from "react-native";

import { haptic } from "@/src/a11y";
import { claimBeta, fetchBeta, newBetaCode, promoteBeta, removeTester } from "@/src/beta";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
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
  return (
    <SubPage title="Mes testeurs" back="Labo" testID="settings-beta-testers">
      <Group title="Code d’invitation" footer="Donnez ce code aux personnes qui testent. Un nouveau code n’enlève pas ceux qui testent déjà.">
        <Row testID="beta-code-value" label="Code" value={st?.code ?? "…"} chevron={false} />
        <Row testID="beta-share" label="Partager le code" onPress={share} />
        <Row testID="beta-new-code" label="Nouveau code" onPress={async () => {
          await newBetaCode().catch(() => undefined);
          refresh();
        }} />
      </Group>
      <Group title={`${t("Testeurs")} · ${st?.testers?.length ?? 0}`} footer={st?.testers?.length ? "Touchez un testeur pour le retirer de la bêta." : "Personne ne teste encore."}>
        {(st?.testers ?? []).map((x) => (
          <Row key={x.device} label={x.name || x.device} sub={x.seen ? `${t("Vu le")} ${ago(x.seen)}` : undefined} value={x.version} onPress={() =>
            iosAlert(t("Retirer ce testeur ?"), t("Il revient à la version de tout le monde."), [
              { text: "Annuler", style: "cancel" },
              { text: "Retirer", style: "destructive", onPress: async () => {
                await removeTester(x.device).catch(() => undefined);
                refresh();
              } },
            ])} />
        ))}
      </Group>
      <Group title="Bêta en cours" footer={latest ? "Donnée à tout le monde, elle arrive chez tous au prochain démarrage. Rien n’est republié." : "Pour publier une bêta : Actions › Publier la mise à jour de l’appli, À qui : beta."}>
        {latest ? (
          <>
            <Row label={latest.label ?? "—"} value={latest.created_at ? ago(latest.created_at) : undefined} chevron={false} />
            <View style={{ padding: 12 }}>
            <PrimaryButton testID="beta-promote" label="Donner à tout le monde" loading={busy} onPress={() =>
              iosAlert(t("Donner la bêta à tout le monde ?"), t("Tout le monde la reçoit au prochain démarrage de l’appli."), [
                { text: "Annuler", style: "cancel" },
                { text: "Donner", onPress: async () => {
                  setBusy(true);
                  await promoteBeta(latest.name ?? "").catch(() => undefined);
                  setBusy(false);
                  haptic("success");
                  refresh();
                } },
              ])} />
            </View>
          </>
        ) : (
          <Row label="Aucune bêta en cours" chevron={false} />
        )}
      </Group>
    </SubPage>
  );
}
