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
  const legs = j.legs;
  const rows: React.ReactNode[] = [];
  const firstRide = legs[0]?.kind === "ride";
  const lastRide = legs[legs.length - 1]?.kind === "ride";
  // V14 (UI-05) : les minutes suivent les heures affichées juste à côté (13:32 → 13:38 : 6 min, et non 7 par arrondi)
  const fit = (a: string | undefined, b: string | undefined, m: number) => {
    const g = gapMin(a, b);
    return g != null && Math.abs(g - m) <= 1 ? g : m;
  };
  const rideAt = (k: number) => (legs[k]?.kind === "ride" ? (legs[k] as { dep?: string; arr?: string }) : null);
  if (!firstRide)
    rows.push(
      <Stop key="start" time={j.dep}>
        <Text style={s.tTitle} numberOfLines={1}>{from}</Text>
      </Stop>,
    );
  legs.forEach((l, k) => {
    if (l.kind !== "ride") {
      const transfer = k > 0 && k < legs.length - 1;
      const mins = fit(k === 0 ? j.dep : rideAt(k - 1)?.arr, k === legs.length - 1 ? j.arr : rideAt(k + 1)?.dep, l.minutes);
      rows.push(
        <View key={k} style={[s.tBlock, { backgroundColor: colors.surfaceSecondary }]} testID={`journey-walk-${k}`} accessible accessibilityLabel={`${t(l.kind === "wait" ? "Attente" : transfer ? "Correspondance à pied" : "À pied")}, ${mins} min`}>
          <Lucide name={l.kind === "walk" ? "footprints" : "hourglass"} size={18} color={colors.muted} />
          <Text style={s.tBlockText} numberOfLines={1}>{t(l.kind === "wait" ? "Attente" : transfer ? "Correspondance à pied" : "À pied")}</Text>
          <Text style={s.tBlockMin}>{`${mins} min`}</Text>
        </View>,
      );
      return;
    }
    const c = railOf(l.line.color, colors.onSurface);
    const isLast = k === legs.length - 1;
    const isFirst = k === 0;
    const n = l.stop_list?.length ? l.stop_list.length - 1 : l.stops;
    const aim = isLast && !!to; // le trajet se termine à la gare même
    rows.push(
      <View key={k} style={s.tLine}>
        <View style={[s.tEdge, { backgroundColor: c }]} />
        <Stop time={l.dep}>
          <View style={s.tRide}>
            <LineBadge line={{ id: `${k}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
            <Text style={[s.tTitle, s.tStrong, { flexShrink: 1 }]}>{l.from}</Text>
          </View>
          <Text style={s.tDir}>{`→ ${l.direction}`}</Text>
          {isFirst && from ? <Text style={s.tSub} numberOfLines={1}>{t(`Depuis ${from}`)}</Text> : null}
          <View style={s.tMid}>
            {l.position ? <RamePos p={l.position} color={l.line.color} short testID={`journey-rame-${k}`} /> : null}
            {lab.crowding && l.dep_ts ? <CrowdChip c={crowding(l.line.mode, l.dep_ts)} testID={`journey-crowd-${k}`} /> : null}
            {n ? (
              <Pressable testID={`journey-stops-${k}`} onPress={() => setStopsOpen(stopsOpen === k ? null : k)} disabled={!l.stop_list?.length} hitSlop={8} style={s.tStops}>
                <Text style={s.tCount}>{`${n} ${t(n > 1 ? "arrêts" : "arrêt")} · ${fit(l.dep, l.arr, l.minutes)} min`}</Text>
                {l.stop_list?.length ? <Lucide name={stopsOpen === k ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} /> : null}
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
        </Stop>
        <Stop time={l.arr} pin={isLast}>
          <Text style={[s.tTitle, aim && s.tStrong]} numberOfLines={2}>{l.to}</Text>
          {aim ? <Text style={s.tSub} numberOfLines={2}>{to}</Text> : null}
        </Stop>
      </View>,
    );
  });
  if (!lastRide) {
    const l = legs[legs.length - 1];
    const street = l && l.kind === "walk" && l.to && l.to !== to ? l.to : null; // l'adresse, sous le nom du lieu
    rows.push(
      <Stop key="end" time={j.arr} pin>
        <Text style={[s.tTitle, s.tStrong]} numberOfLines={2}>{to}</Text>
        {street ? <Text style={s.tSub} numberOfLines={2}>{street}</Text> : null}
      </Stop>,
    );
  }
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
      {(v && v.parts.length) || (calm && calmLine(calm)) ? (
        <View style={[s.dGroup, { backgroundColor: g.card }]} testID="journey-detail-summary">
          <View style={s.dRow} testID="journey-verdict">
            <View style={[s.dTile, { backgroundColor: v?.warn ? colors.warning : ink.purple }]}>
              <Lucide name="sparkles" size={17} color={ink.white} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {v && v.parts.length ? <Text style={[s.dRowTitle, v.warn && { color: colors.warning }]} numberOfLines={2}>{verdictText(v)}</Text> : null}
              {calm && calmLine(calm) ? <Text style={s.dRowSub} testID="journey-calm">{calmLine(calm)}</Text> : null}
            </View>
          </View>
        </View>
      ) : null}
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
          <PressableScale testID="journey-return" accessibilityLabel={t("Vérifier mon retour")} onPress={onReturn} scaleTo={0.97} style={[s.go, { flex: 1, backgroundColor: g.card }]}>
            <Text style={[s.goText, { color: colors.brandPrimary }]} numberOfLines={1}>{t("Mon retour")}</Text>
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

/** Les minutes entre deux heures « 13:32 » et « 13:38 » (minuit compris), ou null. */
function gapMin(a?: string, b?: string): number | null {
  const m = (x?: string) => {
    const r = /^(\d{1,2}):(\d{2})$/.exec(x ?? "");
    return r ? +r[1] * 60 + +r[2] : null;
  };
  const p = m(a), q = m(b);
  return p == null || q == null ? null : (q - p + 1440) % 1440;
}

// V14 (UI-05, maquette B « la marche en bloc ») : une étape : l'heure à gauche, d'un seul tenant quelle que soit la taille du
// texte du téléphone, et le contenu à côté. L'arrivée porte l'épingle rouge à droite.
function Stop({ time, pin, children }: { time?: string; pin?: boolean; children: React.ReactNode }) {
  const s = useStyles();
  return (
    <View style={s.tRow}>
      <Text style={s.tTime} numberOfLines={1}>{time ?? ""}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {pin ? (
        <View style={s.tPin}>
          <Lucide name="map-pin" size={19} color={ink.red} />
        </View>
      ) : null}
    </View>
  );
}
