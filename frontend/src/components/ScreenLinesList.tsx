// Les lignes de l'écran, dans l'ordre de l'objet (V10, point 12). Dans Réglages › Transport, on les range au doigt
// (la poignée ≡) et celles au-delà du nombre affiché sont grisées ; dans Mes lieux, la même liste sans poignée (l'ordre
// ne se règle qu'à un endroit). Toucher une ligne ouvre sa feuille (direction, lieu, la retirer).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useState } from "react";
import { Pressable, View } from "react-native";

import { orderLines, usePendingWrites } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { DragList } from "@/src/components/DragList";
import { LineSheet, ScreenLine, screenLines } from "@/src/components/LineSheet";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export function ScreenLinesList({ draggable, footer }: { draggable: boolean; footer?: string }) {
  const m = useMetro();
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const good = scheme === "dark" ? "#30D158" : colors.success; // vert lisible sur fond clair comme sur fond sombre
  const pending = usePendingWrites();
  const places = m.device?.places ?? [];
  const lines = screenLines(m.device);
  const shown = m.custom ? lines.length : m.count;
  const live = new Map((m.v?.transit ?? []).map((e) => [e.id, e]));
  const [open, setOpen] = useState<ScreenLine | null>(null);
  const placeOf = (id: string | null) => places.find((p) => p.id === id);
  const [order, setOrder] = useState<string[] | null>(null); // l'ordre choisi, affiché tout de suite
  const sorted = order ? [...lines].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : lines;
  const commit = (ids: string[]) => {
    setOrder(ids);
    orderLines(ids)
      .catch(() => undefined)
      .finally(() => setTimeout(() => setOrder(null), 1500));
  };
  const separator = (i: number) =>
    i === shown - 1 && shown < lines.length ? (
      <View style={[s.reserve, { backgroundColor: g.page }]}>
        <Text style={s.reserveText}>{t(draggable ? "En réserve — montez-les pour les voir sur l’écran" : "En réserve")}</Text>
      </View>
    ) : (
      <View style={[s.sep, { marginLeft: 64 }]} />
    );
  const render = (l: ScreenLine, i: number, handle: React.ReactNode, dragging: boolean) => {
    const e = live.get(l.id);
    const off = (i >= shown || !l.visible) && !dragging;
    const pl = placeOf(l.placeId);
    return (
      <View style={[s.line, { backgroundColor: dragging ? colors.surfaceTertiary : g.card }, !draggable && { paddingRight: 0 }]} testID={`line-${l.id}`}>
        <Pressable testID={`line-open-${l.id}`} onPress={() => setOpen(l)} style={[s.lineMain, off && { opacity: 0.45 }]}>
          <LineBadge line={l.line} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.lineName} numberOfLines={1}>{l.station.name}</Text>
            <Text style={s.lineSub} numberOfLines={1}>
              {[l.both ? t("Les deux directions") : `→ ${l.direction ?? ""}`, pl && places.length > 1 ? pl.name : null].filter(Boolean).join(" · ")}
            </Text>
          </View>
          {e && e.state === "ok" && e.minutes != null ? (
            // sous la minute, d'où elle vient : « en direct » (signal vert) ou « prévu » (horaire de la fiche)
            <View style={s.minCol} testID={`line-minutes-${l.id}`} accessible accessibilityLabel={`${e.far ? e.time : `${e.minutes} min`}${e.realtime === true ? `, ${t("en direct")}` : e.realtime === false ? `, ${t("horaire prévu")}` : ""}`}>
              {e.far ? <Text style={s.min}>{e.time}</Text> : <Text style={s.min}>{e.minutes}<Text style={s.minUnit}> min</Text></Text>}
              {e.realtime === true ? (
                <View style={s.live} testID={`line-live-${l.id}`}>
                  <Lucide name="radio" size={11} color={good} />
                  <Text style={[s.liveText, { color: good }]}>{t("en direct")}</Text>
                </View>
              ) : e.realtime === false ? (
                <Text style={s.liveText} testID={`line-planned-${l.id}`}>{t("prévu")}</Text>
              ) : null}
            </View>
          ) : (
            <Lucide name="chevron-right" size={18} color={colors.border} />
          )}
        </Pressable>
        {handle}
      </View>
    );
  };
  return (
    <>
      {lines.length ? (
        <View style={[s.card, { backgroundColor: g.card }]}>
          {draggable ? (
            <DragList testID="lines-drag" items={sorted} keyOf={(l) => l.id} onOrder={commit} separator={separator} render={render} />
          ) : (
            sorted.map((l, i) => (
              <React.Fragment key={l.id}>
                {i ? separator(i - 1) : null}
                {render(l, i, null, false)}
              </React.Fragment>
            ))
          )}
        </View>
      ) : (
        <View style={[s.empty, { backgroundColor: g.card }]}>
          <Lucide name="train-front" size={28} color={colors.muted} />
          <Text style={s.emptyText}>{t("Aucune ligne pour l’instant. Ajoutez celle que vous prenez le plus souvent.")}</Text>
        </View>
      )}
      {/* V11 suite, point 1 : footer="" → pas de phrase sous la liste (seulement « Envoi en cours… » au besoin) */}
      {footer === "" && !pending ? null : (
        <Text style={s.footer}>
          {footer ?? (
            <>
              {draggable && lines.length > 1 ? `${t("Glissez une ligne par sa poignée pour changer l’ordre.")} ` : ""}
              {m.custom ? t("Écran « Sur mesure » : chaque case choisit sa ligne.") : shown > 1 ? `${t("Les")} ${shown} ${t("premières lignes s’affichent sur l’écran.")}` : t("Seule la première ligne s’affiche sur l’écran.")}
            </>
          )}
          {pending ? `  ${t("Envoi en cours…")}` : ""}
        </Text>
      )}
      <LineSheet line={open} places={places} onClose={() => setOpen(null)} />
    </>
  );
}

const useStyles = makeStyles((c) => ({
  card: { borderRadius: 22, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4 }, // 9/12 : la poignée ≡ à droite
  lineMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingRight: 14, minHeight: 60, paddingVertical: 8 },
  lineName: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  lineSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  min: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface, minWidth: 44, textAlign: "right" },
  minUnit: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  minCol: { alignItems: "flex-end", gap: 1 },
  live: { flexDirection: "row", alignItems: "center", gap: 3 },
  liveText: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  sep: { height: 0.5, marginLeft: 16, backgroundColor: c.border },
  reserve: { paddingHorizontal: 16, paddingVertical: 7 },
  reserveText: { fontFamily: fonts.medium, fontSize: 13, color: c.muted },
  empty: { borderRadius: 22, padding: 22, alignItems: "center", gap: 10 },
  emptyText: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted, textAlign: "center" },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
