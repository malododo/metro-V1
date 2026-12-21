// V13 (point 32, « L'heure de partir ») : les morceaux de l'itinéraire sur la carte, d'après les maquettes du 10/12
// (planches « parcours » 1 à 6) :
//   - SafeBadge : « Sûr » (vert) ou « Juste » (orange), d'après la ponctualité relevée par le serveur (Journey.safe) ;
//   - safeLine : la phrase de la marge (« Arrivée avant 21:58 9 soirs sur 10… », « 1 changement serré à… ») ;
//   - AnswerCard : la réponse (« Partez dans 4 min » · Sûr), la chaîne des lignes, les heures, la marge ;
//   - MarginBars : la marge en barres, les 20 derniers jours (A2) ;
//   - ActionRow : Prévenir · Sur l'objet · La maison · Partager (sous « Partir ») ;
//   - OtherCard : un autre trajet (« Le plus rapide · 24 min » · Juste) ;
//   - WakePlanCard : « Ce qu'OptiGo propose » — réveil, départ, arrivée sûre (A1) ;
//   - orderBySafety : la réponse d'abord, puis les autres, du plus sûr au moins sûr.
// Rien n'est inventé : sans relevés, pas de « Sûr » (« On apprend encore cette ligne »).
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { View } from "react-native";

import type { Journey } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

const hm = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const rides = (j: Journey) => j.legs.filter((l): l is Extract<Journey["legs"][number], { kind: "ride" }> => l.kind === "ride");
const arrOf = (j: Journey) => j.arr_ts ?? j.dep_ts + j.minutes * 60;

/** « matins », « soirs » ou « jours », d'après l'heure du départ */
export function moments(ts: number): string {
  const h = new Date(ts * 1000).getHours();
  return h >= 5 && h < 12 ? t("matins") : h >= 18 || h < 5 ? t("soirs") : t("jours");
}
function moment1(ts: number): string {
  const h = new Date(ts * 1000).getHours();
  return h >= 5 && h < 12 ? t("matin") : h >= 18 || h < 5 ? t("soir") : t("jour");
}

/** La phrase de la marge, sous la réponse. `deadline` : « arriver à » (secondes). */
export function safeLine(j: Journey, deadline?: number | null): { text: string; strong?: string; tone: "ok" | "warn" | "muted" } {
  const s = j.safe;
  const r0 = rides(j)[0];
  const line = r0 ? r0.line.code : "";
  if (!s || s.verdict == null) {
    const n = s?.days ?? 0;
    return {
      tone: "muted",
      text: n > 1 ? t(`On apprend encore cette ligne à cette heure : ${n} jours relevés sur 5.`) : n === 1 ? t("On apprend encore cette ligne à cette heure : 1 jour relevé sur 5.") : t("Pas encore de relevés sur cette ligne à cette heure : on apprend."),
    };
  }
  if (s.transfer && s.verdict === "juste") {
    return { tone: "warn", text: t(`1 changement serré à ${s.transfer.at} : raté ${s.transfer.k} ${moment1(j.dep_ts)} sur ${s.transfer.n}.`) };
  }
  const safeBy = s.safe_by_ts ? hm(s.safe_by_ts) : null;
  if (deadline) {
    if (s.verdict === "sur" && safeBy) return { tone: "ok", strong: safeBy, text: t(`Arrivée ${hm(arrOf(j))} d’ordinaire, avant ${safeBy} 9 ${moments(j.dep_ts)} sur 10.`) };
    const over = s.safe_by_ts ? Math.max(1, Math.round((s.safe_by_ts - deadline) / 60)) : s.margin ?? 0;
    return { tone: "warn", text: t(`Juste : avec les retards relevés, il peut manquer ${over} min.`) };
  }
  if (s.verdict === "sur" && safeBy) return { tone: "ok", strong: safeBy, text: t(`Arrivée avant ${safeBy} 9 ${moments(j.dep_ts)} sur 10 : la ${line} à cette heure-ci est régulière.`) };
  return { tone: "warn", text: t(`La ${line} est irrégulière à cette heure : comptez ${s.margin ?? 0} min de plus.`) };
}

export function SafeBadge({ j, testID }: { j: Journey; testID?: string }) {
  const s = useStyles();
  const v = j.safe?.verdict;
  if (!v) return null;
  const sur = v === "sur";
  return (
    <View style={[s.badge, { backgroundColor: sur ? "#DFF6E4" : "#FFF1DC" }]} testID={testID}>
      <Text style={[s.badgeText, { color: sur ? ink.greenText : ink.orangeText }]}>{t(sur ? "Sûr" : "Juste")}</Text>
    </View>
  );
}

/** La chaîne : marche › ligne durée › … › marche */
export function LegChainSmall({ j }: { j: Journey }) {
  const s = useStyles();
  const { colors } = useTheme();
  const parts: React.ReactNode[] = [];
  j.legs.forEach((l, i) => {
    if (l.kind === "wait") return;
    if (parts.length) parts.push(<Text key={`s${i}`} style={s.chainSep}>›</Text>);
    if (l.kind === "walk")
      parts.push(
        <View key={i} style={s.chainItem}>
          <Lucide name="footprints" size={13} color={colors.muted} />
          <Text style={s.chainText}>{l.minutes}</Text>
        </View>,
      );
    else
      parts.push(
        <View key={i} style={s.chainItem}>
          <LineBadge line={{ id: `${i}`, code: l.line.code, color: l.line.color, text_color: l.line.text_color, mode: l.line.mode }} />
          <Text style={s.chainText}>{rides(j).length > 1 ? `${l.minutes}` : `${l.minutes} min`}</Text>
        </View>,
      );
  });
  return <View style={s.chain}>{parts}</View>;
}

export function leaveIn(j: Journey, now = Date.now()): string {
  const m = Math.round((j.dep_ts * 1000 - now) / 60000);
  if (m <= 0) return t("Partez maintenant");
  if (m >= 60) return t(`Partez à ${hm(j.dep_ts)}`);
  return t(`Partez dans ${m} min`);
}

/** La réponse d'abord (le premier « sûr », sinon le premier), puis les autres : sûrs, puis sans verdict, puis justes */
export function orderBySafety(js: Journey[], deadline?: number | null): number[] {
  if (!js.length) return [];
  const rank = (j: Journey) => (j.safe?.verdict === "sur" ? 0 : j.safe?.verdict == null ? 1 : 2);
  const idx = js.map((_, i) => i);
  let first: number;
  if (deadline) {
    // arriver à : le départ le plus tardif dont l'arrivée sûre tient (comme le serveur, tripplan.py), sinon le dernier à l'heure
    const sure = idx.filter((i) => (js[i].safe?.safe_by_ts ?? arrOf(js[i]) + 300) <= deadline);
    const ontime = idx.filter((i) => arrOf(js[i]) <= deadline);
    const pool = sure.length ? sure : ontime.length ? ontime : idx;
    first = pool.reduce((a, b) => (js[b].dep_ts > js[a].dep_ts ? b : a));
  } else {
    first = idx.find((i) => js[i].safe?.verdict === "sur") ?? 0;
  }
  const rest = idx.filter((i) => i !== first).sort((a, b) => rank(js[a]) - rank(js[b]) || js[a].dep_ts - js[b].dep_ts);
  return [first, ...rest];
}

/** « Conseillé », « Le plus rapide », « Moins de marche », « Moins de changements » : ce qu'un trajet a de mieux */
export function otherTitle(js: Journey[], i: number, first: number): string {
  const j = js[i];
  if (i === first) return t("Conseillé");
  const fastest = js.reduce((a, b) => (arrOf(b) < arrOf(a) ? b : a));
  if (j === fastest) return t("Le plus rapide");
  const walk = (x: Journey) => x.walk_minutes ?? x.legs.reduce((n, l) => n + (l.kind === "walk" ? l.minutes : 0), 0);
  if (js.every((x) => walk(j) <= walk(x))) return t("Moins de marche");
  if (js.every((x) => j.transfers <= x.transfers)) return t("Moins de changements");
  return t("Autre trajet");
}

export function OtherCard({ j, title, deadline, onPress, testID }: { j: Journey; title: string; deadline?: number | null; onPress: () => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const sl = safeLine(j, deadline);
  return (
    <PressableScale onPress={() => (haptic("select"), onPress())} scaleTo={0.98} style={[s.other, { backgroundColor: colors.surface }]} testID={testID}>
      <View style={s.row}>
        <Text style={s.otherTitle} numberOfLines={1}>{`${title} · ${j.minutes} min`}</Text>
        <View style={{ flex: 1 }} />
        <SafeBadge j={j} />
      </View>
      <LegChainSmall j={j} />
      <Text style={s.sub}>{`${leaveIn(j)} · ${j.dep} → ${j.arr}`}</Text>
      <Text style={[s.otherNote, { color: sl.tone === "warn" ? ink.orangeText : sl.tone === "muted" ? colors.muted : colors.onSurface }]}>{sl.text}</Text>
    </PressableScale>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center" },
  badge: { borderRadius: radii.chip, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontFamily: fonts.bold, fontSize: fs.small },
  chain: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5, marginTop: 8 },
  chainItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  chainText: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  chainSep: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  card: { borderRadius: radii.card, paddingHorizontal: 16, paddingVertical: 14 },
  answerTitle: { fontFamily: fonts.bold, fontSize: fs.title, color: c.onSurface, letterSpacing: -0.3 },
  sub: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: 4 },
  hair: { height: 0.5, marginVertical: 11 },
  safeText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19 },
  marginTitle: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  marginSub: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted, marginTop: 2, marginBottom: 10 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 70 },
  bar: { width: 9, borderRadius: 3 },
  barsLegend: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  barsLegendText: { fontFamily: fonts.regular, fontSize: fs.micro, color: c.muted },
  acts: { flexDirection: "row", gap: 8, marginTop: 10 },
  act: { flex: 1, borderRadius: radii.tile, paddingTop: 10, paddingBottom: 8, alignItems: "center", gap: 4 },
  actText: { fontFamily: fonts.semibold, fontSize: fs.small },
  other: { borderRadius: radii.card, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10 },
  otherTitle: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  otherNote: { fontFamily: fonts.regular, fontSize: fs.small, marginTop: 6, lineHeight: 18 },
  planRow: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  planLabel: { fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, width: 58 },
  planBig: { fontFamily: fonts.bold, fontSize: fs.hero, color: c.onSurface, letterSpacing: -0.5 },
  planText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 20, color: c.onSurface, marginTop: 8 },
}));
