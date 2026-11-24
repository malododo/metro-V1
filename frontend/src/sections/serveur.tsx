// Réglages › Horaires : le serveur a-t-il les vrais horaires (clé PRIM acceptée) ou des horaires de démonstration ?
// Et si c'est la démo : pourquoi, et quoi faire, pas à pas.
import Lucide from "@react-native-vector-icons/lucide";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fetchStatus, ServerStatus, useServerStatus } from "@/src/api";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { locale } from "@/src/i18n";

const at = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "");

export default function ServerPage() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { data: st, isError, isLoading } = useServerStatus();
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      const r = await fetchStatus(true);
      qc.setQueryData<ServerStatus>(["status"], r);
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch {
      qc.invalidateQueries({ queryKey: ["status"] });
    } finally {
      setBusy(false);
    }
  };
  const live = !!st?.live;
  const tint = isError ? TINT.gray : live ? TINT.green : TINT.orange;
  const title = isError ? "Serveur injoignable" : isLoading ? "Vérification…" : live ? "Horaires en temps réel" : "Horaires de démonstration";
  const text = isError
    ? "Le serveur ne répond pas. Sur l’offre gratuite de Render, il dort après 15 minutes et met jusqu’à une minute à se réveiller."
    : live
      ? `Les minutes viennent d’Île-de-France Mobilités${st?.prim_at ? ` (dernière réponse à ${at(st.prim_at)})` : ""}.`
      : `Les minutes affichées sont inventées. ${st?.reason ?? ""}`.trim();

  return (
    <SubPage title="Horaires" testID="settings-server">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.badge, { backgroundColor: tint }]}>
          <Lucide name={isError ? "cloud-off" : live ? "radio-tower" : "flask-conical"} size={28} color="#FFFFFF" />
        </View>
        <Text style={s.title}>{title}</Text>
        <Text style={s.text}>{text}</Text>
      </View>
      <View style={{ marginTop: 16 }}>
        <PrimaryButton testID="server-check" label="Vérifier maintenant" loading={busy} onPress={check} />
      </View>

      {st && !live ? (
        <Group title="Pour avoir les vrais horaires" footer="Ensuite, touchez « Vérifier maintenant ». Les écrans choisis en démo passent tout seuls aux vrais arrêts.">
          <Row icon="key-round" tint={TINT.blue} label="1. Créer une clé PRIM" sub="prim.iledefrance-mobilites.fr › Mon jeton d’API" onPress={() => Linking.openURL("https://prim.iledefrance-mobilites.fr").catch(() => undefined)} />
          <Row icon="server" tint={TINT.purple} label="2. La coller sur Render" sub="metro-api › Environment › PRIM_API_KEY" onPress={() => Linking.openURL("https://dashboard.render.com").catch(() => undefined)} />
          <Row icon="rotate-cw" tint={TINT.green} label="3. Redéployer" sub="Save, rebuild and deploy : 2 à 3 minutes" chevron={false} />
        </Group>
      ) : null}

      {st ? (
        <Group title="Aujourd’hui" footer="Le serveur répartit ses demandes sur la journée pour ne jamais dépasser le quota gratuit.">
          <Row icon="train-front" tint={TINT.blue} label="Demandes de passages" value={`${st.usage.passages} / ${st.quota.passages}`} chevron={false} />
          <Row icon="map" tint={TINT.teal} label="Recherches d’arrêts" value={`${st.usage.navitia} / ${st.quota.navitia}`} chevron={false} />
          <Row icon="database" tint={st.db ? TINT.green : TINT.red} label="Base de données" value={st.db ? "OK" : "Erreur"} chevron={false} />
        </Group>
      ) : null}
      <Text style={[s.foot, { color: colors.muted }]}>La clé reste sur le serveur : elle n’est jamais dans l’appli ni sur GitHub.</Text>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: radii.card, padding: 22, alignItems: "center", gap: 6 },
  badge: { width: 60, height: 60, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
  foot: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
}));
