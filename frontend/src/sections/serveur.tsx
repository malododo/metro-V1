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
  // V11 (maquettes des réglages) : un titre court et une ligne, sans explication
  const title = isError ? "Serveur injoignable" : isLoading ? "Vérification…" : live ? "En temps réel" : "Démonstration";
  const text = isError ? "Le serveur ne répond pas." : live ? (st?.prim_at ? `Dernière réponse à ${at(st.prim_at)}` : "") : "Les minutes affichées sont inventées.";

  return (
    <SubPage title="Horaires" testID="settings-server">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.badge, { backgroundColor: tint }]}>
          <Lucide name={isError ? "cloud-off" : live ? "radio-tower" : "flask-conical"} size={28} color="#FFFFFF" />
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

      {st ? (
        <Group title="Aujourd’hui">
          <Row icon="train-front" tint={TINT.blue} label="Passages" value={`${st.usage.passages} / ${st.quota.passages}`} chevron={false} />
          <Row icon="map" tint={TINT.teal} label="Recherches d’arrêts" value={`${st.usage.navitia} / ${st.quota.navitia}`} chevron={false} />
          <Row icon="database" tint={st.db ? TINT.green : TINT.red} label="Base de données" value={st.db ? "OK" : "Erreur"} chevron={false} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: radii.card, padding: 22, alignItems: "center", gap: 6 },
  badge: { width: 60, height: 60, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 22, color: c.muted, textAlign: "center" },
}));
