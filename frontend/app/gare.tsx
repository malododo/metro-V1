// Horaires › une grande gare (V11, D17 · C05 · C06, maquettes « gare-v11 » et « gare-v11-arr ») : un onglet Départs /
// Arrivées ; chaque ligne : l'heure, la destination (ou « de » la provenance), dessous le train en petit et un état à
// part (À l'heure, +10 min · 19:26, Supprimé), à droite la voie quand la gare l'annonce, sinon « voie ? ».
// Un état inconnu ne devient jamais une heure. Données : /gares/board (SNCF en direct, ou CFF en Suisse).
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import React, { useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { api } from "@/src/api";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Board = "departs" | "arrivees";
type Row = { time: string; type: string; number: string; dest: string; platform: string; hint?: string; delay: number; cancelled: boolean };
type Resp = { id: string; board: Board; rows: Row[]; demo: boolean; source: string; updated: string };

const addMin = (hm: string, d: number) => {
  const [h, m] = hm.split(":").map(Number);
  const x = (h * 60 + m + d + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

export default function GarePage() {
  const { id: idParam, name, board: b0 } = useLocalSearchParams<{ id?: string; name?: string; board?: Board }>();
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const [board, setBoard] = useState<Board>(b0 === "arrivees" ? "arrivees" : "departs");
  // V13 (09/12) : tous les trains, les grandes lignes ou les RER et Transilien
  const [trains, setTrains] = useState<"tous" | "grandes" | "rer">("tous");
  // la gare par son nom quand on vient d'une station (Horaires › la station) : la grande gare du même nom
  const found = useQuery({
    queryKey: ["gare-id", name ?? ""],
    enabled: !idParam && !!name,
    queryFn: () => api<{ gares: { id: string; name: string }[] }>(`/gares?q=${encodeURIComponent(name ?? "")}`),
    staleTime: 86400000,
  });
  const id = idParam ?? found.data?.gares?.[0]?.id;
  const q = useQuery({
    queryKey: ["gare-board", id ?? "", board, trains],
    enabled: !!id,
    queryFn: () => api<Resp>(`/gares/board?id=${encodeURIComponent(id!)}&board=${board}&trains=${trains}`, { timeout: 30000 }),
    refetchInterval: 60000,
  });
  const green = scheme === "dark" ? "#30D158" : "#1F9D47";
  const orange = scheme === "dark" ? "#FF9F0A" : "#C2410C";
  const rows = q.data?.rows ?? [];
  const arr = board === "arrivees";
  return (
    <SubPage title={name ?? t("Gare")} back="Horaires" testID="gare-board">
      <View style={{ marginTop: 14 }}>
        <Segmented
          testID="gare-tab"
          value={board}
          onChange={setBoard}
          options={[
            { value: "departs" as const, label: t("Départs") },
            { value: "arrivees" as const, label: t("Arrivées") },
          ]}
        />
        {id?.startsWith("sncf:") ? (
          <View style={{ marginTop: 10 }}>
            <Segmented
              testID="gare-trains"
              value={trains}
              onChange={setTrains}
              options={[
                { value: "tous" as const, label: t("Tous") },
                { value: "grandes" as const, label: t("Grandes lignes") },
                { value: "rer" as const, label: t("RER") },
              ]}
            />
          </View>
        ) : null}
      </View>
      <View style={s.head}>
        <Text style={s.headText}>{t(arr ? "Heure · Provenance" : "Heure · Destination")}</Text>
        <Text style={s.headText}>{t("Voie")}</Text>
      </View>
      {q.isLoading || (!id && found.isLoading) ? (
        <View style={s.wait}>
          <ActivityIndicator color={colors.muted} />
        </View>
      ) : null}
      {(q.isError || (!id && !found.isLoading)) && !rows.length ? <Text style={s.foot}>{t("Tableau indisponible pour l’instant. Réessayez dans un moment.")}</Text> : null}
      {rows.length ? (
        <View style={[s.card, { backgroundColor: g.card }]} testID="gare-rows">
          {rows.map((r, i) => {
            const late = !r.cancelled && r.delay > 0;
            const state = r.cancelled ? t("Supprimé") : late ? `+${r.delay} min · ${addMin(r.time, r.delay)}` : t("À l’heure");
            const tone = r.cancelled ? colors.error : late ? orange : green;
            const train = [r.type, r.number].filter(Boolean).join(" ");
            return (
              <React.Fragment key={`${r.time}-${r.number}-${i}`}>
                {i ? <View style={s.sep} /> : null}
                <View style={s.row} testID={`gare-row-${i}`}>
                  <Text style={[s.time, r.cancelled && s.struck]}>{r.time}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.dest} numberOfLines={1}>
                      {arr ? `${t("de")} ${r.dest}` : r.dest}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {train ? `${train} · ` : ""}
                      <Text style={{ color: tone }}>{state}</Text>
                    </Text>
                  </View>
                  {r.platform ? (
                    <View style={[s.voie, { borderColor: colors.onSurface }]}>
                      <Text style={s.voieText}>{r.platform}</Text>
                    </View>
                  ) : (
                    <Text style={s.voieUnknown}>{r.hint === "—" ? "—" : r.hint ? r.hint : t("voie ?")}</Text>
                  )}
                </View>
              </React.Fragment>
            );
          })}
        </View>
      ) : q.data && !q.isLoading ? (
        <Text style={s.foot}>{t(arr ? "Aucune arrivée dans les trois prochaines heures." : "Aucun départ dans les trois prochaines heures.")}</Text>
      ) : null}
      {q.data ? (
        <Text style={s.foot}>
          {q.data.demo
            ? t("Démonstration : la gare ne répond pas pour l’instant.")
            : `${q.data.source} ${t("en direct")} · ${t("mis à jour à")} ${q.data.updated}. ${t("La voie s’affiche dès que la gare l’annonce.")}`}
        </Text>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", justifyContent: "space-between", marginTop: 22, marginBottom: 8, paddingHorizontal: 4 },
  headText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  card: { borderRadius: 22, overflow: "hidden" },
  sep: { height: 1, marginLeft: 16, backgroundColor: c.divider },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 16, minHeight: 62, paddingVertical: 8 },
  time: { width: 64, fontFamily: fonts.bold, fontSize: 19, color: c.onSurface, fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  dest: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  sub: { marginTop: 1, fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  voie: { minWidth: 44, height: 26, paddingHorizontal: 8, borderRadius: 7, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  voieText: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface },
  voieUnknown: { minWidth: 44, textAlign: "center", fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  wait: { paddingVertical: 30, alignItems: "center" },
  foot: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
