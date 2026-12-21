// V12 (1/12) : Réglages › Labo › État du serveur. La mémoire du serveur, ses temps de réponse (mesurés toutes les
// 10 minutes par la veille, deploy/veille.sh), le temps réel, les cartes préparées par GitHub, et l'alerte par e-mail
// (envoyée par la veille quand la mémoire ou une réponse dépasse son seuil deux fois de suite). Lecture seule.
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, View } from "react-native";

import { api } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { internalOnly } from "@/src/internal";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Etat = {
  memory: { used_mb: number | null; max_mb: number | null };
  veille: { times?: Record<string, number | null>; state?: string; checked_at?: number; to?: string; mem_max?: number; slow?: number; since?: number };
  cartes: { date: string | null; ready: number; total: number };
  restauration?: { ok: boolean; ecrans: number; base: number; at: number } | null;
  prim_pct?: Record<string, number>;
  prim_alert_at?: number;
  uptime_h: number;
  live: boolean;
};

const go = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1).replace(".", ",")} Go` : `${mb} Mo`);
const sec = (v: number | null | undefined) => (v == null ? t("pas de réponse") : `${v.toFixed(v < 1 ? 2 : 1).replace(".", ",")} s`);
const hhmm = (ts?: number) => (ts ? new Date(ts * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "—");

export default internalOnly(LaboServeur);

function LaboServeur() {
  const s = useStyles();
  const { colors } = useTheme();
  const q = useQuery({ queryKey: ["labo-serveur"], queryFn: () => api<Etat>("/labo/serveur", { timeout: 15000 }), refetchInterval: 30000 });
  const d = q.data;
  const used = d?.memory.used_mb ?? null;
  const max = d?.memory.max_mb ?? null;
  const pct = used != null && max ? Math.min(1, used / max) : null;
  const warn = d?.veille.mem_max ?? 80;
  const barColor = pct == null ? colors.border : pct * 100 >= warn ? "#FF3B30" : pct * 100 >= warn - 15 ? "#FF9500" : "#34C759";
  const times = d?.veille.times ?? {};
  const slowest = Object.entries(times).reduce<[string, number | null] | null>((a, [k, v]) => (a == null || (v ?? 99) > (a[1] ?? 99) ? [k, v] : a), null);
  const NAMES: Record<string, string> = { etat: "État du serveur", autour: "Autour de moi", carte: "La carte", recherche: "La recherche" };
  const PRIM: Record<string, string> = { passages: "Prochains passages", navitia: "Itinéraires et recherche", trafic: "Info trafic", global: "Rames en direct" };
  return (
    <SubPage title="État du serveur" back="Labo" testID="settings-labo-serveur">
      {q.isLoading ? <ActivityIndicator style={{ marginTop: 30 }} color={colors.muted} /> : null}
      {q.isError ? <Text style={s.note}>{t("Le serveur ne répond pas pour le moment.")}</Text> : null}
      {d ? (
        <>
          <Group title="Maintenant">
            <View style={s.memRow} testID="labo-serveur-memoire">
              <View style={{ flexDirection: "row" }}>
                <Text style={s.label}>{t("Mémoire")}</Text>
                <Text style={s.value}>{used != null && max ? `${go(used)} ${t("sur")} ${go(max)}` : "—"}</Text>
              </View>
              <View style={[s.bar, { backgroundColor: colors.border }]}>
                <View style={{ width: `${Math.round((pct ?? 0) * 100)}%`, height: "100%", borderRadius: 3, backgroundColor: barColor }} />
              </View>
            </View>
            <Row testID="labo-serveur-reponses" label="Réponses" value={slowest ? sec(slowest[1]) : "—"} chevron={false} />
            <Row label="Temps réel (PRIM)" value={t(d.live ? "En direct" : "Sans temps réel")} chevron={false} />
            <Row label="Sans redémarrer depuis" value={`${String(d.uptime_h).replace(".", ",")} h`} chevron={false} />
          </Group>
          {Object.keys(times).length ? (
            <Group title="Temps de réponse" footer={`${t("Mesurés à")} ${hhmm(d.veille.checked_at)} · ${t("toutes les 10 minutes")}`}>
              {Object.entries(times).map(([k, v]) => (
                <Row key={k} label={NAMES[k] ?? k} value={sec(v)} chevron={false} />
              ))}
            </Group>
          ) : null}
          <Group title="Cartes">
            <Row icon="map" tint={TINT.orange} label="Préparées par GitHub" value={d.cartes.date ? new Date(d.cartes.date.replace(" ", "T") + "Z").toLocaleDateString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" }) : "—"} chevron={false} />
            <Row label="Villes" value={d.cartes.total ? `${d.cartes.ready} ${t("sur")} ${d.cartes.total}` : "—"} chevron={false} />
          </Group>
          {/* V14 (STAB-04, STAB-05) : le quota PRIM du jour et la dernière restauration d'essai */}
          {d.prim_pct ? (
            <Group title="Quota PRIM du jour" footer={`${t("Un e-mail part à")} ${d.prim_alert_at ?? 80} %. ${t("Quota épuisé : les horaires théoriques prennent le relais.")}`}>
              {Object.entries(d.prim_pct).map(([k, v]) => (
                <Row key={k} testID={`labo-serveur-prim-${k}`} label={PRIM[k] ?? k} value={`${String(v).replace(".", ",")} %`} chevron={false} />
              ))}
            </Group>
          ) : null}
          <Group title="Sauvegarde" footer={t("Chaque mois, la dernière sauvegarde est relue dans une base d’essai.")}>
            <Row
              testID="labo-serveur-restauration"
              label="Restauration d’essai"
              value={d.restauration ? `${t(d.restauration.ok ? "Réussie" : "Ratée")} · ${new Date(d.restauration.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long" })}` : t("Pas encore")}
              chevron={false}
            />
          </Group>
          <Group title="Alerte" footer={t("Un e-mail quand la mémoire ou une réponse dépasse son seuil deux mesures de suite, puis un second quand tout est revenu.")}>
            <Row icon="mail" tint={TINT.blue} label="Prévenir par e-mail" value={d.veille.to ?? "OptiGoassist@gmail.com"} chevron={false} />
            <Row label="Quand" value={`${t("mémoire")} ${d.veille.mem_max ?? 80} % · ${String(d.veille.slow ?? 3).replace(".", ",")} s`} chevron={false} />
            <Row label="En ce moment" value={t(d.veille.state === "alerte" ? "Alerte envoyée" : d.veille.state ? "Tout va bien" : "Pas encore mesuré")} chevron={false} />
          </Group>
        </>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  memRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  label: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  value: { fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  note: { paddingHorizontal: 16, paddingTop: 18, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted },
}));
