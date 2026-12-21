// V14 (ARCH-02) : le détail d'un trajet : la frise, les étapes une à une.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { Journey } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { Calm, calmLine, Verdict10, verdictText } from "@/src/calm";
import { RamePos } from "@/src/components/RamePos";
import { fonts, useTheme, fs, ink } from "@/src/theme";
import { crowding } from "@/src/crowding";
import { useLabo } from "@/src/labo";
import { useStyles } from "@/src/journey/styles";
import { friseKey, railOf } from "@/src/journey/common";
import { CrowdChip } from "@/src/journey/cards";

/** V13 (11/12) : la frise d'un trajet (les heures, la marche, la ligne, où monter, les arrêts à déplier) ; dans la feuille
 *  du détail, et dépliée sous la réponse de la page Trajet (« Le détail ») */
function JourneyFrise({ j, from, to }: { j: Journey; from: string; to: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [stopsOpen, setStopsOpen] = useState<number | null>(null);
  const [lab] = useLabo();
  useEffect(() => setStopsOpen(null), [j?.dep_ts]);
  const gray = colors.muted + "59";
  const legs = j.legs;
  // la couleur du rail juste avant / juste après une étape : la ligne prise, ou le gris de la marche
  const colorAt = (k: number) => {
    const l = legs[k];
    return !l ? null : l.kind === "ride" ? railOf(l.line.color, colors.onSurface) : gray;
  };
  const rows: React.ReactNode[] = [];
  const firstRide = legs[0]?.kind === "ride";
  const lastRide = legs[legs.length - 1]?.kind === "ride";
  if (!firstRide)
    rows.push(
      <TRow key="start" time={j.dep} dot={colors.brandPrimary} down={colorAt(0)}>
        <Text style={s.tTitle} numberOfLines={1}>{from}</Text>
      </TRow>,
    );
  legs.forEach((l, k) => {
    if (l.kind !== "ride") {
      const transfer = k > 0 && k < legs.length - 1;
      rows.push(
        <TRow key={k} down={gray} thin>
          <View style={s.tWalk}>
            <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={14} color={colors.muted} />
            <Text style={s.tSub}>
              {l.kind === "wait" ? t(`${l.minutes} min d’attente`) : transfer ? t(`Correspondance : ${l.minutes} min à pied`) : t(l.to ? `${l.minutes} min à pied jusqu’à ${l.to}` : `${l.minutes} min à pied`)}
            </Text>
          </View>
        </TRow>,
      );
      return;
    }
    const c = railOf(l.line.color, colors.onSurface);
    const isLast = k === legs.length - 1;
    const isFirst = k === 0;
    const n = l.stop_list?.length ? l.stop_list.length - 1 : l.stops;
    rows.push(
      <TRow key={`${k}-d`} time={l.dep} dot={isFirst ? colors.brandPrimary : c} ring={c} up={isFirst ? null : colorAt(k - 1)} down={c}>
        <View style={s.tRide}>
          <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
          <Text style={s.tTitle}>{l.from}</Text>
          <Text style={s.tDir}>{`→ ${l.direction}`}</Text>
        </View>
        {isFirst && from ? <Text style={s.tSub} numberOfLines={1}>{t(`Depuis ${from}`)}</Text> : null}
      </TRow>,
    );
    rows.push(
      <TRow key={`${k}-m`} down={c}>
        <View style={{ gap: 8 }}>
          {l.position ? <RamePos p={l.position} color={l.line.color} testID={`journey-rame-${k}`} /> : null}
          {lab.crowding && l.dep_ts ? <CrowdChip c={crowding(l.line.mode, l.dep_ts)} testID={`journey-crowd-${k}`} /> : null}
          {n ? (
            <Pressable testID={`journey-stops-${k}`} onPress={() => setStopsOpen(stopsOpen === k ? null : k)} disabled={!l.stop_list?.length} hitSlop={6} style={s.tStops}>
              <Text style={s.tSub}>{`${n} ${t(n > 1 ? "arrêts" : "arrêt")} · ${l.minutes} min`}</Text>
              {l.stop_list?.length ? <Lucide name={stopsOpen === k ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} /> : null}
            </Pressable>
          ) : null}
          {stopsOpen === k
            ? (l.stop_list ?? []).slice(1, -1).map((st) => (
                <Text key={`${st.ts}-${st.name}`} style={s.stopItem}>{`${st.time}  ${st.name}`}</Text>
              ))
            : null}
          {l.disruption ? (
            <View style={[s.disrupt, { backgroundColor: colors.warning + "1F" }]}>
              <Lucide name="triangle-alert" size={13} color={colors.warning} />
              <Text style={[s.disruptText, { color: colors.warning }]} numberOfLines={3}>{l.disruption}</Text>
            </View>
          ) : null}
        </View>
      </TRow>,
    );
    rows.push(
      <TRow key={`${k}-a`} time={l.arr} dot={isLast ? colors.error : c} ring={c} square={isLast} up={c} down={isLast ? null : colorAt(k + 1)}>
        <Text style={s.tTitle} numberOfLines={1}>{l.to}</Text>
        {isLast && to ? <Text style={s.tSub} numberOfLines={1}>{to}</Text> : null}
      </TRow>,
    );
  });
  if (!lastRide)
    rows.push(
      <TRow key="end" time={j.arr} dot={colors.error} square up={colorAt(legs.length - 1)}>
        <Text style={s.tTitle} numberOfLines={1}>{to}</Text>
      </TRow>,
    );
  return <>{rows}</>;
}

// V14 (Malo, 13/12 : « chaque trajet, quand on le choisit, on peut l'ouvrir sur la carte ») : le déroulé d'un trajet
// n'est plus une feuille à part : c'est la feuille de la carte de CE trajet (la durée et ce que dit le verdict, la
// frise, « Partir » et « Vérifier mon retour », le CO₂, le réveil)
export function JourneyBody({ j, v, calm, from, to, onGo, onPlan, notes = [], onReturn, returnText }: {
  j: Journey; v: Verdict10 | null; calm: Calm | null; from: string; to: string; onGo: (j: Journey) => void; onPlan: (j: Journey) => void;
  notes?: { strong: string; text: string; tone: "warn" | "info"; testID: string }[]; onReturn?: () => void; returnText?: string | null;
}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const far = j.dep_ts * 1000 - Date.now() > 50 * 60000;
  return (
    <View style={{ gap: 14, paddingBottom: 6 }}>
      <View style={[s.dGroup, { backgroundColor: g.card }]} testID="journey-detail-summary">
        <View style={s.dRow}>
          <View style={[s.dTile, { backgroundColor: colors.brandPrimary }]}>
            <Lucide name="clock" size={17} color={ink.white} />
          </View>
          <Text style={s.dRowTitle}>{`${j.minutes} min`}</Text>
          <View style={{ flex: 1 }} />
          {to ? <Text style={s.dRowRight} numberOfLines={1}>{to}</Text> : null}
        </View>
        {v && v.parts.length ? (
          <>
            <View style={[s.dSep, { backgroundColor: colors.divider }]} />
            <View style={s.dRow} testID="journey-verdict">
              <View style={[s.dTile, { backgroundColor: v.warn ? colors.warning : ink.purple }]}>
                <Lucide name="sparkle" size={16} color={ink.white} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.dRowTitle, v.warn && { color: colors.warning }]} numberOfLines={2}>{verdictText(v)}</Text>
                {calm && calmLine(calm) ? <Text style={s.dRowSub} testID="journey-calm">{calmLine(calm)}</Text> : null}
              </View>
            </View>
          </>
        ) : calm && calmLine(calm) ? (
          <>
            <View style={[s.dSep, { backgroundColor: colors.divider }]} />
            <View style={s.dRow}>
              <View style={[s.dTile, { backgroundColor: ink.purple }]}>
                <Lucide name="sparkle" size={16} color={ink.white} />
              </View>
              <Text style={[s.dRowSub, { flex: 1, marginTop: 0, fontSize: fs.text }]} testID="journey-calm">{calmLine(calm)}</Text>
            </View>
          </>
        ) : null}
      </View>
      {/* V11 (P02 · P03) : ce qui change d'habitude, et le plan B d'une correspondance serrée */}
      {notes.map((n) => (
        <View key={n.testID} testID={n.testID} style={[s.note11, { backgroundColor: n.tone === "warn" ? (colors.warning + "1A") : (colors.brandPrimary + "14") }]}>
          <Text style={s.note11Text}>
            <Text style={{ fontFamily: fonts.semibold }}>{t(n.strong)}</Text>
            {` ${t(n.text)}`}
          </Text>
        </View>
      ))}
      <View style={[s.dCard, { backgroundColor: g.card }]} testID="journey-timeline"><JourneyFrise key={friseKey(j)} j={j} from={from} to={to} /></View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <PressableScale testID="journey-detail-go" onPress={() => onGo(j)} scaleTo={0.97} style={[s.go, { flex: 1, backgroundColor: colors.brandPrimary }]}>
          <Text style={[s.goText, { color: colors.onBrandPrimary }]}>{t("Partir")}</Text>
        </PressableScale>
        {onReturn ? (
          <PressableScale testID="journey-return" onPress={onReturn} scaleTo={0.97} style={[s.go, { flex: 1, backgroundColor: g.card }]}>
            <Text style={[s.goText, { color: colors.brandPrimary }]}>{t("Vérifier mon retour")}</Text>
          </PressableScale>
        ) : null}
      </View>
      {returnText ? <Text style={[s.goNote, { marginTop: -6 }]} testID="journey-return-text">{returnText}</Text> : null}
      {j.co2_g != null ? (
        <View style={[s.co2, { justifyContent: "center" }]}>
          <Lucide name="leaf" size={13} color={colors.success} />
          <Text style={[s.co2Text, { color: colors.success }]}>{`${j.co2_g < 1000 ? `${j.co2_g} g` : `${(j.co2_g / 1000).toFixed(1).replace(".", ",")} kg`} ${t("de CO₂, environ dix fois moins qu’en voiture")}`}</Text>
        </View>
      ) : null}
      {far ? (
        <Pressable testID="journey-plan" onPress={() => onPlan(j)} hitSlop={6} style={s.planLink}>
          <Lucide name="alarm-clock" size={15} color={colors.brandPrimary} />
          <Text style={[s.planLinkText, { color: colors.brandPrimary }]}>{t("Régler mon réveil pour ce trajet")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// Une ligne de la frise : l'heure à gauche, le rail (la couleur de la ligne au-dessus et au-dessous du point), le contenu.
// Sans point, le rail traverse toute la hauteur (fin et gris pour la marche).
function TRow({ time, dot, ring, square, up, down, thin, children }: {
  time?: string; dot?: string; ring?: string; square?: boolean; up?: string | null; down?: string | null; thin?: boolean; children: React.ReactNode;
}) {
  const s = useStyles();
  const g = useGrouped();
  return (
    <View style={s.tRow}>
      <Text style={s.tTime}>{time ?? ""}</Text>
      <View style={s.tRail}>
        {dot ? (
          <>
            {up ? <View style={[s.tUp, { backgroundColor: up }]} /> : null}
            {down ? <View style={[s.tDown, { backgroundColor: down }]} /> : null}
            {square ? (
              // V14, point 1 bis : l'arrivée prend l'épingle rouge de la carte Départ / Arrivée (avant : un petit carré)
              <View style={[s.tPin, { backgroundColor: g.card }]}>
                <Lucide name="map-pin" size={16} color={ink.red} />
              </View>
            ) : (
              <View style={[s.tDot, { borderColor: ring ?? dot, backgroundColor: ring && ring !== dot ? dot : g.card }]} />
            )}
          </>
        ) : down ? (
          <View style={[s.tFull, { backgroundColor: down }, thin && { width: 2, left: 8 }]} />
        ) : null}
      </View>
      <View style={[s.tBody, !dot && { paddingVertical: 6 }]}>{children}</View>
    </View>
  );
}
