// V14 lot 10 (VILLE-05) : la fiche d'une ligne de Hong Kong. La ville ne publie pas de grille horaire : la fiche montre les
// prochains passages en direct, puis la journée (premier, dernier, fréquence). Bus : les départs du terminus publiés par le
// Transport Department ; métro et tram : ce que notre serveur a relevé ces 14 derniers jours — « Bientôt » tant qu'il n'a
// pas assez de jours. Jamais une heure inventée.
import React from "react";
import { ActivityIndicator, View } from "react-native";

import type { Line } from "@/src/api";
import { everyText, type HkCard as Card, hourIn } from "@/src/cityTime";
import { useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, fs, makeStyles, radii, useTheme } from "@/src/theme";
import { useStopNext } from "@/src/trains";

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function HkCard({ station, line, names, card, loading, children }: {
  station: { id: string; name: string; lat?: number; lon?: number };
  line: Line;
  names: string[]; // les terminus de ce sens ; vide : tous
  card?: Card;
  loading: boolean;
  children: React.ReactNode; // le choix du jour (Semaine, Samedi, Dimanche)
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const bus = line.mode === "bus";
  const next = useStopNext({ ...station, lines: [line] }, true);
  const mine = next.data?.lines[0];
  const want = names.map(plain);
  const at = next.dataUpdatedAt || Date.now();
  const deps = (mine?.directions ?? [])
    .filter((d) => !want.length || want.includes(plain(d.destination)))
    .flatMap((d) => d.minutes.map((m) => ({ m, to: d.destination })))
    .sort((a, b) => a.m - b.m)
    .slice(0, 4);
  const several = new Set(deps.map((d) => d.to)).size > 1; // Lo Wu et Lok Ma Chau : le terminus de chaque train
  const off = mine?.live === "off" || next.isError;
  const wait = next.isLoading || next.data?.loading || (next.data?.partial && !deps.length);
  const soon = card?.kind === "rail";
  const value = (v: string | null | undefined) => (v ? <Text style={s.value}>{v}</Text> : <Text style={[s.value, { opacity: 0.7 }]}>{t(soon ? "Bientôt" : "–")}</Text>);
  const every = (v: number[] | null | undefined) => {
    const x = everyText(v);
    return value(x ? t(x) : null);
  };
  const row = (label: string, v: React.ReactNode, k: number, id?: string) => (
    <View key={label} style={[s.row, k > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }]} testID={id}>
      <Text style={s.label} numberOfLines={1}>{t(label)}</Text>
      {v}
    </View>
  );
  const rows: [string, React.ReactNode, string][] = !card
    ? []
    : [
        [bus ? "Premier bus" : "Premier train", value(card.first), "hk-first"],
        ...(card.peak || soon ? [["Heure de pointe", every(card.peak), "hk-peak"] as [string, React.ReactNode, string]] : []),
        [card.peak || soon ? "Le reste du temps" : "Dans la journée", every(card.rest), "hk-rest"],
        [bus ? "Dernier bus" : "Dernier train", value(card.last), "hk-last"],
      ];
  return (
    <>
        <Text style={s.head}>{t(bus ? "Prochains bus" : "Prochains trains")}</Text>
        <View style={[s.card, { backgroundColor: g.card }]} testID="hk-next">
          {deps.length ? (
            deps.map((d, i) => (
              <View key={`${d.m}-${d.to}-${i}`} style={[s.row, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.time, i === 0 && { color: colors.success }]}>{hourIn(at + d.m * 60000, station.id)}</Text>
                  {several ? <Text style={s.sub} numberOfLines={1}>{d.to}</Text> : null}
                </View>
                <Text style={s.value}>{t(d.m <= 0 ? "maintenant" : `dans ${d.m} min`)}</Text>
              </View>
            ))
          ) : (
            <View style={s.row}>
              {wait ? <ActivityIndicator color={colors.muted} /> : <Text style={s.value}>{t(off ? "Pas de direct pour l’instant" : "Aucun passage annoncé")}</Text>}
            </View>
          )}
        </View>
        {deps.length ? <Text style={s.note}>{`${t("Mis à jour à")} ${hourIn(at, station.id)}, ${t("heure de Hong Kong")}`}</Text> : null}
      <Text style={s.head}>{t("La journée")}</Text>
      {children}
      {loading ? (
      <View style={{ paddingVertical: 24 }}>
        <ActivityIndicator color={colors.muted} />
      </View>
    ) : !card || card.unknown ? (
      <Text style={s.note}>{t("Pas de fréquence publiée pour cette ligne.")}</Text>
    ) : card.none ? (
      <Text style={s.note}>{t("Cette ligne ne circule pas ce jour-là.")}</Text>
    ) : (
      <>
        <View style={[s.card, { backgroundColor: g.card, marginTop: 12 }]} testID="hk-day">
          {rows.map(([label, v, id], k) => row(label, v, k, id))}
        </View>
        <Text style={s.note} testID="hk-source">
          {bus
            ? t(`Au départ de ${card.from ?? ""}. Source : Transport Department.`)
            : t(card.soon ? "OptiGo relève les trains chaque jour : les chiffres qui manquent arrivent bientôt." : "Relevé par OptiGo ces 14 derniers jours.")}
        </Text>
      </>
      )}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  head: { marginTop: 22, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  card: { borderRadius: radii.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, marginLeft: 16, paddingRight: 16, minHeight: 52, paddingVertical: 8 },
  label: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  value: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, fontVariant: ["tabular-nums"] },
  time: { fontFamily: fonts.bold, fontSize: fs.title, color: c.onSurface, fontVariant: ["tabular-nums"] },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  note: { marginTop: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
}));
