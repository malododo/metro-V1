// Réglages › Horaires : le serveur a-t-il les vrais horaires (clé PRIM acceptée) ou des horaires de démonstration ?
// Et si c'est la démo : pourquoi, et quoi faire, pas à pas.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, View } from "react-native";
import { Text } from "@/src/components/TText";

import { fetchStatus, ServerStatus, useServerStatus } from "@/src/api";
import { fetchBeta } from "@/src/beta";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, useTheme, radii, fs, ink } from "@/src/theme";
import { locale } from "@/src/i18n";

const at = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" }) : "");

export default function ServerPage() {
  const s = useStyles();
  const g = useGrouped();
  const qc = useQueryClient();
  const { data: st, isError, isLoading } = useServerStatus();
  const [busy, setBusy] = useState(false);
  // V13 : les compteurs de PRIM ne servent qu'à l'organisateur de la bêta (rattaché à son compte), pas à tout le monde
  const beta = useQuery({ queryKey: ["beta-state", "settings"], queryFn: fetchBeta, staleTime: 5 * 60_000, retry: false });
  const admin = !!beta.data?.admin;
  const n = (x?: number) => (x ?? 0).toLocaleString(locale());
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
  // V11 (maquettes des réglages) : un titre court et une ligne, sans explication
  const title = isError ? "Serveur injoignable" : isLoading ? "Vérification…" : live ? "En temps réel" : "Démonstration";
  const text = isError ? "Le serveur ne répond pas." : live ? (st?.prim_at ? `Dernière réponse à ${at(st.prim_at)}` : "") : "Les minutes affichées sont inventées.";

  return (
    <SubPage title="Horaires" testID="settings-server">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.badge, { backgroundColor: tint }]}>
          <Lucide name={isError ? "cloud-off" : live ? "radio-tower" : "flask-conical"} size={28} color={ink.white} />
        </View>
        <Text style={s.title}>{title}</Text>
        {text ? <Text style={s.text}>{text}</Text> : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <PrimaryButton testID="server-check" label="Vérifier maintenant" loading={busy} onPress={check} />
      </View>

      {st && !live ? (
        <Group title="Pour les vrais horaires">
          <Row icon="key-round" tint={TINT.blue} label="1. Créer une clé PRIM" onPress={() => Linking.openURL("https://prim.iledefrance-mobilites.fr").catch(() => undefined)} />
          <Row icon="server" tint={TINT.purple} label="2. La coller sur le serveur" chevron={false} />
          <Row icon="rotate-cw" tint={TINT.green} label="3. Redémarrer le serveur" chevron={false} />
        </Group>
      ) : null}

      {st && admin ? (
        <Group title="Aujourd’hui · PRIM" footer="Visible seulement par l’organisateur de la bêta.">
          <Row icon="train-front" tint={TINT.blue} label="Passages" value={`${n(st.usage.passages)} / ${n(st.quota.passages)}`} chevron={false} />
          <Row icon="route" tint={TINT.teal} label="Itinéraires et recherches" value={`${n(st.usage.navitia)} / ${n(st.quota.navitia)}`} chevron={false} />
          {st.quota.trafic ? <Row icon="triangle-alert" tint={TINT.red} label="Info trafic" value={`${n(st.usage.trafic)} / ${n(st.quota.trafic)}`} chevron={false} /> : null}
          {st.quota.global ? <Row icon="radio" tint={TINT.pink} label="Rames en direct" value={`${n(st.usage.global)} / ${n(st.quota.global)}`} chevron={false} /> : null}
          <Row icon="database" tint={st.db ? TINT.green : TINT.red} label="Base de données" value={st.db ? "OK" : "Erreur"} chevron={false} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: radii.card, padding: 22, alignItems: "center", gap: 6 },
  badge: { width: 60, height: 60, borderRadius: radii.tile, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: fs.heading, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted, textAlign: "center" },
}));
