// V14 (UX-31, maquettes F6, G2 et P validées le 21/12) : la fiche d'une station, d'une gare ou d'un arrêt de bus, façon
// Plans aux arrondis de l'appli. En haut l'icône, le nom, ce que c'est ; des boutons égaux (trois, puis cinq quand on
// l'agrandit) ; « Départs », un bloc par réseau sous son icône ; agrandie : l'état du trafic, tous les départs, « À côté ».
// Une gare d'Île-de-France où passent des grandes lignes montre son tableau (heure, état, voie), le métro à part.
// Rien n'est inventé : sans distance connue, le premier bouton dit « Itinéraire » ; « temps réel » seulement quand il l'est.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { haptic } from "@/src/a11y";
import type { Line, MapStop } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { StationIcon } from "@/src/components/StationIcon";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { cityOf, isHK } from "@/src/cityTime";
import { clockIn as clockOf } from "@/src/passages";
import { families, ringColors, stationKind, type StationKind } from "@/src/map/stationKind";
import { type BlockKey, cardBlocks, type Dep, lineCodes, lineRows } from "@/src/map/cardRows";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { addMinutes, GareRow, trainLine } from "@/src/trains";

export type CardDep = Dep<Line>;
/** L'état du trafic d'une station : `short` et `line` pour la pastille et la phrase, `n` : combien d'alertes. */
export type AlertInfo = { line: string | null; title: string; when: string; place: string; full: string; level: number };
export type StopTraffic = { normal: boolean; text?: string; short?: string; line?: string | null; n?: number; info?: AlertInfo; more?: AlertInfo[] };
const WALK = ["m7 21 3-6 2 2v5", "m16 21-2-6-3-3 1-4 3 3h3", "m7 11 1-3 4-1"];

function useTones() {
  const { scheme } = useTheme();
  const dark = scheme === "dark";
  return { box: dark ? ink.nightCard : ink.paleGray, btn: dark ? "#353537" : "#EDEDF0", sep: dark ? "#3E3E41" : "#E0E0E5", green: dark ? ink.greenNight : "#1E8A3E", halo: dark ? "rgba(48,209,88,0.18)" : "#E3F4E7", orange: dark ? ink.orangeNight : ink.orangeText, orangeHalo: dark ? "rgba(255,159,10,0.18)" : "#FDEBDD" };
}

/** La pastille d'une ligne : ronde (métro, tram), carrée arrondie (RER, train), rectangle (bus). */
function RowBadge({ line, size = 26 }: { line: Line; size?: number }) {
  const m = line.mode ?? "metro";
  const wide = m === "bus" || line.code.length > 2;
  return (
    <View style={{ minWidth: wide ? Math.max(size, m === "bus" ? size * 1.6 : size * 1.3) : size, height: size, paddingHorizontal: wide ? 5 : 0, borderRadius: m === "metro" || (m === "tram" && !wide) ? size / 2 : m === "bus" ? 3 : size * 0.24, backgroundColor: line.color || ink.gray, alignItems: "center", justifyContent: "center" }}>
      <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: size * (wide && m !== "bus" ? 0.48 : 0.53), lineHeight: size * 0.75, includeFontPadding: false, color: line.text_color || ink.white }}>
        {line.code}
      </Text>
    </View>
  );
}
function Live({ color }: { color: string }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
      <Path d="M5 19a14 14 0 0 1 14-14" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
      <Path d="M5 13a8 8 0 0 1 8-8" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
      <Circle cx={6} cy={18} r={1.8} fill={color} />
    </Svg>
  );
}

/** Ce que c'est, sous le nom : « Station de métro », « Arrêt de bus », « Gare » ; pour un pôle, ses réseaux. */
export function kindLabel(kind: StationKind, lines: Line[]): string {
  // V14 (MAP-11) : Jean Macé, le métro B et le tram T2 : « Métro et tram »
  if (kind === "metro" && lines.some((l) => l.mode === "tram")) return t("Métro et tram");
  if (kind !== "pole") return t({ metro: "Station de métro", rer: "Station de RER", tram: "Station de tram", train: "Gare", bus: "Arrêt de bus" }[kind]);
  const f = families(lines);
  return f.map((x) => t({ train: "trains", rer: "RER", metro: "métro", tram: "tram" }[x])).join(", ");
}

/** L'en-tête : l'icône (celle de la carte), le nom, ce que c'est ; un pôle montre aussi toutes ses lignes. */
export function StopHead({ stop, onClose }: { stop: MapStop; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const tone = useTones();
  const kind = stationKind(stop.lines);
  const sorted = lineRows(stop.lines, []).heavy.map((x) => x.line);
  const many = kind === "pole" || (kind === "metro" && stop.lines.some((l) => l.mode === "tram"));
  return (
    <View style={s.head} testID={`map-card-kind-${kind}`}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={s.titleRow}>
          <StationIcon kind={kind} ring={ringColors(stop.lines)} scale={kind === "pole" ? 0.95 : 1.35} />
          <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{stop.name}</Text>
        </View>
        <View style={s.subRow}>
          {many ? sorted.slice(0, 11).map((l) => <RowBadge key={l.id} line={l} size={20} />) : null}
          {/* beaucoup de lignes (Châtelet, Saint-Lazare) : les pastilles suffisent */}
          {many && sorted.length > 6 ? null : <Text style={s.sub} numberOfLines={1}>{(many ? "· " : "") + kindLabel(kind, stop.lines)}</Text>}
        </View>
      </View>
      <Pressable onPress={onClose} hitSlop={10} style={[s.close, { backgroundColor: tone.btn }]} testID="map-card-close" accessibilityRole="button" accessibilityLabel={t("Fermer")}>
        <Lucide name="x" size={16} color={colors.muted} />
      </Pressable>
    </View>
  );
}
function uniq(lines: Line[]) {
  const seen = new Set<string>();
  return lines.filter((l) => {
    const k = `${l.mode}:${l.code}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

export type CardAction = { id: string; icon: string; label: string; on: () => void; off?: boolean };
/** Les boutons, tous pareils ; le premier, en bleu, y emmène (le temps de marche s'il est connu, sinon « Itinéraire »). */
export function StopActions({ walk, onGo, actions }: { walk: number | null; onGo?: () => void; actions: CardAction[] }) {
  const go = t(actions.length > 2 ? "Y aller" : "Itinéraire"); // V14 : cinq boutons, « Itinéra… » ne tenait pas
  const s = useStyles();
  const { colors } = useTheme();
  const tone = useTones();
  return (
    <View style={s.acts} testID="map-card-actions">
      {!!onGo && <PressableScale testID="map-go" onPress={onGo} scaleTo={0.96} accessibilityLabel={walk != null ? `${t("Itinéraire")}, ${walk} ${t("min à pied")}` : t("Itinéraire")} style={[s.act, { backgroundColor: colors.brandPrimary }]}>
        {walk != null ? (
          <Svg width={19} height={19} viewBox="0 0 24 24" fill="none">
            <Circle cx={13} cy={4} r={2} stroke={colors.onBrandPrimary} strokeWidth={2} />
            {WALK.map((d) => <Path key={d} d={d} stroke={colors.onBrandPrimary} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />)}
          </Svg>
        ) : (
          <Lucide name="navigation" size={18} color={colors.onBrandPrimary} />
        )}
        <Text style={[s.actText, { color: colors.onBrandPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{walk != null ? `${walk} min` : go}</Text>
      </PressableScale>}
      {actions.map((a) => (
        <PressableScale key={a.id} testID={a.id} onPress={a.off ? undefined : a.on} scaleTo={0.96} style={[s.act, { backgroundColor: tone.btn, opacity: a.off ? 0.45 : 1 }]}>
          <Lucide name={a.icon as any} size={19} color={colors.brandPrimary} />
          <Text style={[s.actText, { color: colors.brandPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{t(a.label)}</Text>
        </PressableScale>
      ))}
    </View>
  );
}

const BLOCK_LABEL: Record<BlockKey, string> = { train: "Trains", rer: "RER et Transilien", metro: "Métro", tram: "Tramway", bus: "Bus" };
export type GareInfo = { rows: GareRow[]; updated: string; source: string } | null;

export function StopBody(p: {
  stop: MapStop;
  big: boolean;
  rows: CardDep[];
  off?: boolean; // V14 (VILLE-02) : la source du direct ne répond pas (Hong Kong : pas d'horaires pour la remplacer)
  loading: boolean; // la première réponse n'est pas là, ou le réseau se lit encore
  answered: boolean;
  traffic?: StopTraffic | null;
  clock: string; // l'heure de la dernière lecture
  gare: GareInfo; // le tableau de la gare, quand des grandes lignes y passent
  near: MapStop[]; // « À côté »
  onRow: (r: CardDep) => void;
  alertOpen: boolean; // ouverte sur place (sans feuille : Hong Kong, un ancien serveur)
  onAlert: () => void;
  onMore: () => void;
  onBoard: (() => void) | null;
  onNear: (st: MapStop) => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const tone = useTones();
  const { stop, big, gare } = p;
  const { alertOpen } = p;
  const idf = stop.lines.some((l) => l.id.includes("IDFM"));
  // V14 (VILLE-03) : une heure de départ est celle de la ville de la station
  const clockIn = (min: number) => clockOf(min, Date.now(), stop.id);
  const city = cityOf(stop.id);
  // Hong Kong : le métro et le tram ne donnent que des trains en direct ; un bus peut n'être que prévu : sans le signe
  const live = (r: CardDep) => ((r as { rt?: boolean }).rt === false ? false : idf || (isHK(stop.id) && r.line.mode !== "bus"));
  const sep = { borderTopWidth: 1, borderTopColor: tone.sep };
  const heavy = uniq(stop.lines.filter((l) => l.mode !== "bus"));

  const Sys = ({ f, label }: { f: BlockKey; label?: string }) => (
    <View style={s.sys} testID={`map-card-group-${f}`}>
      <StationIcon kind={f} scale={0.85} />
      <Text style={s.sysText}>{t(label ?? BLOCK_LABEL[f])}</Text>
    </View>
  );
  // V14 (22/12, vu la nuit à Bordeaux : « 129, 152, 171 min ») : à partir d'1 h 30, l'heure du départ
  const far = (r: CardDep) => (r.minutes[0] ?? 0) >= 90;
  const dep = (r: CardDep, k: number) => (
    <Pressable key={`${r.line.id}-${r.destination}-${k}`} onPress={() => p.onRow(r)} style={({ pressed }) => [s.dep, sep, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={`${r.line.code}, ${r.destination}, ${far(r) ? r.minutes.slice(0, 3).map((x) => clockIn(x)).join(", ") : `${r.minutes.slice(0, 3).join(", ")} min`}`}>
      <RowBadge line={r.line} />
      <Text style={s.dest} numberOfLines={1}>{r.destination}</Text>
      <View style={s.times}>
        {live(r) ? <Live color={tone.green} /> : null}
        <Text style={[s.min, { color: tone.green }]}>
          {far(r) ? clockIn(r.minutes[0]) : r.minutes[0]}
          <Text style={s.then}>{far(r) ? r.minutes.slice(1, 3).map((x) => `, ${clockIn(x)}`).join("") : r.minutes.length > 1 ? `, ${r.minutes.slice(1, 3).join(", ")} min` : " min"}</Text>
        </Text>
      </View>
    </Pressable>
  );
  const train = (r: GareRow, k: number) => {
    const tl = trainLine(r.type);
    const late = !r.cancelled && r.delay > 0;
    return (
      <View key={`${r.time}-${r.number}-${k}`} style={[s.dep, sep, { minHeight: 62 }]}>
        <Text style={[s.hour, r.cancelled && s.struck]}>{r.time}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.dest, s.destCol, r.cancelled && s.struck]} numberOfLines={1}>{r.dest}</Text>
          <View style={s.state}>
            {tl ? <RowBadge line={tl} size={20} /> : r.type ? <View style={[s.kind, { backgroundColor: tone.sep }]}><Text style={s.kindText} numberOfLines={1}>{r.type}</Text></View> : null}
            <Text style={[s.stateText, { color: r.cancelled ? colors.error : late ? tone.orange : tone.green }]} numberOfLines={1}>
              {r.cancelled ? t("Supprimé") : late ? `+${r.delay} min · ${addMinutes(r.time, r.delay)}` : t("À l’heure")}
            </Text>
          </View>
        </View>
        {r.platform ? <View style={[s.voie, { borderColor: colors.onSurface }]}><Text style={s.voieText} numberOfLines={1}>{r.platform}</Text></View> : <Text style={s.then} accessibilityLabel={t("voie pas encore annoncée")}>—</Text>}
      </View>
    );
  };
  const box = (key: string, kids: React.ReactNode) => <View key={key} style={[s.box, { backgroundColor: tone.box }]}>{kids}</View>;
  const link = (label: string, on: () => void, id: string) => (
    <Pressable onPress={() => (haptic("select"), on())} style={[s.more, sep]} testID={id} accessibilityRole="button">
      <Text style={[s.moreText, { color: colors.brandPrimary }]}>{t(label)}</Text>
    </Pressable>
  );

  // le trafic : toujours quand il est perturbé ; « Trafic normal » seulement dans la fiche agrandie
  const tr = p.traffic && (big || !p.traffic.normal) && (p.traffic.normal || p.traffic.text) ? p.traffic : null;
  const codes = heavy.slice(0, 6).map((l) => l.code);
  // V14 (FICHE-02) : l'alerte tient sur une ligne (la pastille, puis la phrase) ; on la touche pour tout lire
  const hit = tr && !tr.normal && tr.line ? stop.lines.find((l) => l.id === tr.line) : null;
  // V14 (ALERTE-02, maquette A) : fermée, le titre et l'endroit, en entier ; « En savoir plus » ouvre la feuille
  const inf = tr && !tr.normal && tr.info?.full ? tr.info : null;
  const traffic = !tr ? null : tr.normal ? (
    <View style={[s.box, s.near, { backgroundColor: tone.box, marginTop: 14 }]} testID="map-card-traffic">
      <View style={[s.dot, { backgroundColor: tone.halo }]}>
        <Lucide name="check" size={15} color={tone.green} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.nearName} numberOfLines={1}>{t("Trafic normal")}</Text>
        {codes.length ? <Text style={s.nearSub} numberOfLines={1}>{codes.length > 1 ? `${t("Lignes")} ${codes.join(", ")}` : `${t("Ligne")} ${codes[0]}`}</Text> : null}
      </View>
    </View>
  ) : inf ? (
    <Pressable onPress={() => (haptic("select"), p.onAlert())} style={({ pressed }) => [s.box, s.alert, { backgroundColor: tone.box }, pressed && { opacity: 0.6 }]} testID="map-card-traffic" accessibilityRole="button" accessibilityLabel={`${hit ? `${hit.code}, ` : ""}${inf.title}. ${placeText(inf.place)}. ${t("En savoir plus")}`}>
      {hit ? <RowBadge line={hit} /> : <View style={[s.dot, { backgroundColor: tone.orangeHalo }]}><Lucide name="triangle-alert" size={15} color={tone.orange} /></View>}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.alertTitle}>{inf.title}</Text>
        <Text style={s.alertText} numberOfLines={3}>{placeText(inf.place) || inf.full}</Text>
        <Text style={[s.alertMore, { color: colors.brandPrimary }]}>{t("En savoir plus")}</Text>
      </View>
    </Pressable>
  ) : (
    <Pressable onPress={() => (haptic("select"), p.onAlert())} style={({ pressed }) => [s.box, s.near, { backgroundColor: tone.box, marginTop: 14, paddingVertical: 9 }, pressed && { opacity: 0.6 }]} testID="map-card-traffic" accessibilityRole="button" accessibilityLabel={tr.text} accessibilityState={{ expanded: alertOpen }}>
      <View style={[s.dot, { backgroundColor: tone.orangeHalo }]}>
        <Lucide name="triangle-alert" size={15} color={tone.orange} />
      </View>
      {hit ? <RowBadge line={hit} size={20} /> : null}
      <Text style={[s.nearName, { flex: 1, minWidth: 0 }]} numberOfLines={alertOpen ? undefined : 1}>{hit && tr.short ? tr.short : tr.text}</Text>
      <Lucide name={alertOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
    </Pressable>
  );

  // V14 (FICHE-01, maquette A) : réduite, une rangée par ligne avec ses deux sens, puis tous les bus sur une rangée
  const lr = lineRows(stop.lines, p.rows);
  const times = (r: CardDep, size: "one" | "two") => (
    <View style={s.times}>
      {live(r) ? <Live color={tone.green} /> : null}
      <Text style={[s.min, { color: tone.green }, size === "two" && s.minTwo]}>
        {far(r) ? clockIn(r.minutes[0]) : r.minutes[0]}
        <Text style={[s.then, size === "two" && s.minTwo]}>{far(r) ? r.minutes.slice(1, 2).map((x) => `, ${clockIn(x)}`).join("") : r.minutes.length > 1 ? `, ${r.minutes.slice(1, 2).join(", ")} min` : " min"}</Text>
      </Text>
    </View>
  );
  // V14 (FICHE-07) : une petite station (trois lignes au plus) : une rangée par direction, la minute en grand, les suivants à
  // leur heure dessous. Au-delà (Châtelet), rien ne change.
  const small = heavy.length ? heavy.length <= 3 : stop.lines.length <= 3;
  const bigDep = (r: CardDep, k: number) => (
    <Pressable key={`${r.line.id}-${r.destination}-${k}`} onPress={() => p.onRow(r)} style={({ pressed }) => [s.dep, { minHeight: 62, gap: 13, paddingHorizontal: 16 }, pressed && { opacity: 0.6 }]} accessibilityRole="button" testID={`map-card-big-${k}`} accessibilityLabel={`${r.line.code}, ${r.destination}, ${far(r) ? clockIn(r.minutes[0]) : `${r.minutes[0]} min`}`}>
      {k ? <View style={[s.bigSep, { backgroundColor: tone.sep }]} /> : null}
      <RowBadge line={r.line} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.bigDest} numberOfLines={1}>{r.destination}</Text>
        {r.minutes.length > 1 ? <Text style={s.nearSub} numberOfLines={1}>{`${t("puis")} ${r.minutes.slice(1, big ? 3 : 2).map((x) => clockIn(x)).join(" · ")}`}</Text> : null}
      </View>
      <View style={s.times}>
        {live(r) ? <Live color={tone.green} /> : null}
        <Text style={[s.bigMin, { color: live(r) ? tone.green : colors.onSurface }]}>
          {far(r) ? clockIn(r.minutes[0]) : r.minutes[0]}
          {far(r) ? null : <Text style={s.bigUnit}> min</Text>}
        </Text>
      </View>
    </Pressable>
  );
  const lineRow = (x: (typeof lr.heavy)[number], k: number) => (
    <View key={`${x.line.mode}-${x.line.code}`} style={[s.two, k > 0 && sep]} testID={`map-card-line-${x.line.code}`}>
      <RowBadge line={x.line} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {x.dirs.length ? (
          x.dirs.slice(0, 2).map((r, i) => (
            <Pressable key={`${r.destination}-${i}`} onPress={() => p.onRow(r)} style={({ pressed }) => [s.dir, x.dirs.length === 1 && { minHeight: 36 }, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityLabel={`${r.line.code}, ${r.destination}, ${far(r) ? clockIn(r.minutes[0]) : `${r.minutes.slice(0, 2).join(", ")} min`}`}>
              <Text style={s.dirName} numberOfLines={1}>{r.destination}</Text>
              {times(r, "two")}
            </Pressable>
          ))
        ) : (
          <Text style={[s.nearSub, { lineHeight: 36 }]} numberOfLines={1}>{p.loading ? "…" : t(p.off ? "Pas de direct" : "Pas de passage annoncé")}</Text>
        )}
      </View>
    </View>
  );
  const busRow = () => (
    <Pressable key="bus" onPress={() => (haptic("select"), p.onMore())} style={({ pressed }) => [s.box, s.near, { backgroundColor: tone.box }, pressed && { opacity: 0.6 }]} testID="map-card-bus" accessibilityRole="button" accessibilityLabel={`${t("Bus")} ${lr.bus.map((l) => l.code).join(", ")}`}>
      <StationIcon kind="bus" scale={0.85} />
      <Text style={s.nearName}>{t("Bus")}</Text>
      <View style={s.busCodes}>
        {lr.bus.slice(0, 3).map((l) => <RowBadge key={l.id} line={l} size={21} />)}
        {lr.bus.length > 3 ? <Text style={s.nearSub}>{`+${lr.bus.length - 3}`}</Text> : null}
      </View>
      <Lucide name="chevron-right" size={18} color={colors.muted} />
    </Pressable>
  );
  // une ligne sans aucun passage, dans la fiche agrandie : elle reste écrite, sous les autres
  const quiet = (ls: Line[], key: string) =>
    ls.length ? (
      <View key={key} style={[s.dep, sep, { flexWrap: "wrap", gap: 6 }]} testID="map-card-quiet">
        {ls.map((l) => <RowBadge key={l.id} line={l} size={21} />)}
        <Text style={[s.nearSub, { marginLeft: 4 }]}>{t(p.off ? "Pas de direct" : "Pas de passage annoncé")}</Text>
      </View>
    ) : null;
  const silent = p.answered && !p.loading ? [...lr.heavy.filter((x) => !x.dirs.length).map((x) => x.line), ...lr.bus.filter((l) => !lr.busRows.some((r) => r.line.code === l.code))] : [];

  let blocks: React.ReactNode[] = [];
  if (!big && lr.heavy.length) {
    const gl = gare ? gare.rows.filter((r) => r.group !== "local") : [];
    if (gl.length) blocks.push(box("gl", <><Sys f="train" label="Grandes lignes et TER" />{gl.slice(0, 1).map(train)}</>));
    const rows = lr.heavy.flatMap((x) => x.dirs.slice(0, 2));
    if (small && rows.length) {
      const none = lr.heavy.filter((x) => !x.dirs.length);
      blocks.push(box("lines", <>{rows.map(bigDep)}{none.map((x) => lineRow(x, 1))}</>));
    } else blocks.push(box("lines", <>{lr.heavy.map(lineRow)}</>));
    if (lr.bus.length) blocks.push(busRow());
  } else if (gare) {
    // une gare d'Île-de-France avec des grandes lignes : son tableau, puis le métro et le tram de la station
    const gl = gare.rows.filter((r) => r.group !== "local");
    const local = gare.rows.filter((r) => r.group === "local");
    blocks.push(box("gl", <><Sys f="train" label="Grandes lignes et TER" />{gl.slice(0, big ? 4 : 1).map(train)}{big && p.onBoard ? link("Tout le tableau (voies, arrivées)", p.onBoard, "map-card-board") : null}</>));
    if (local.length) blocks.push(box("rer", <><Sys f="rer" label="RER et Transilien" />{local.slice(0, 6).map(train)}</>));
    const rest = cardBlocks(p.rows, true).blocks.filter((b) => b.family === "metro" || b.family === "tram");
    for (const b of rest) blocks.push(box(b.family, <><Sys f={b.family} />{b.rows.map(dep)}</>));
    const bus = cardBlocks(p.rows, true).blocks.find((b) => b.family === "bus");
    if (bus) blocks.push(box("bus", <><Sys f="bus" />{bus.rows.map(dep)}</>));
  } else {
    const { blocks: bs, more } = cardBlocks(p.rows, big);
    blocks = bs.map((b, i) =>
      box(
        b.family,
        <>
          {small && bs.length === 1 ? null : <Sys f={b.family} />}
          {b.rows.map(small ? bigDep : dep)}
          {big && p.onBoard && b.family === (bs.some((x) => x.family === "train") ? "train" : "rer") ? link("Tableau de la gare (voies, arrivées)", p.onBoard, "map-card-board") : null}
          {more && i === bs.length - 1 ? link("Plus de départs", p.onMore, "map-card-all") : null}
        </>,
      ),
    );
  }
  if (big) {
    const h = quiet(silent.filter((l) => l.mode !== "bus"), "h");
    const b = quiet(silent.filter((l) => l.mode === "bus"), "b");
    if (h || b) blocks.push(box("quiet", <>{h}{b}</>));
  }
  const right = gare ? `${gare.source} ${t("en direct")} · ${gare.updated}` : idf ? `${t("temps réel")} · ${p.clock}` : `${t("mis à jour à")} ${p.clock}${city ? ` (${city.city})` : ""}`;
  // réduite, les lignes sont là tout de suite, même avant leurs passages ; « aucun passage » seulement quand tout est vide
  const empty = !gare && !p.rows.length && (big || !p.loading || !lr.heavy.length);
  return (
    <>
      {traffic}
      <View style={s.sec}>
        <Text style={s.secTitle}>{t("Départs")}</Text>
        {p.answered && !empty ? <Text style={s.secRight} numberOfLines={1}>{right}</Text> : null}
      </View>
      {empty ? (
        <View style={[s.box, s.wait, { backgroundColor: tone.box }]} testID={p.loading ? "map-card-loading" : "map-card-none"}>
          {p.loading ? <ActivityIndicator size="small" color={colors.muted} /> : null}
          <Text style={s.nearSub}>{t(p.loading ? "Horaires en chargement…" : p.off ? "Pas de direct pour l’instant" : "Aucun passage prévu pour le moment")}</Text>
        </View>
      ) : (
        <View style={{ gap: 10 }} testID="map-card-next">{blocks}</View>
      )}
      {big && p.near.length ? (
        <>
          <View style={s.sec}><Text style={s.secTitle}>{t("À côté")}</Text></View>
          <View style={[s.box, { backgroundColor: tone.box }]} testID="map-card-near">
            {p.near.map((x, i) => {
              const k = stationKind(x.lines);
              return (
                <Pressable key={x.id} onPress={() => p.onNear(x)} style={({ pressed }) => [s.near, i > 0 && sep, pressed && { opacity: 0.6 }]} accessibilityRole="button" testID={`map-card-near-${i}`}>
                  <StationIcon kind={k} ring={ringColors(x.lines)} scale={k === "pole" ? 0.8 : 1.2} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.nearName} numberOfLines={1}>{x.name}</Text>
                    <Text style={s.nearSub} numberOfLines={1}>{`${k === "pole" ? t("Gare") : kindLabel(k, x.lines)} · ${lineCodes(k === "bus" ? x.lines : x.lines.filter((l) => l.mode !== "bus"))}`}</Text>
                  </View>
                  <Lucide name="chevron-right" size={18} color={colors.muted} />
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </>
  );
}

/** « Pigalle - Jules Joffrin » → « Entre Pigalle et Jules Joffrin » ; « après Porte de Versailles » → majuscule. */
const placeText = (x: string) => {
  const m = /^(.+) - (.+)$/.exec(x);
  return m ? t(`Entre ${m[1]} et ${m[2]}`) : x ? `${x[0].toUpperCase()}${x.slice(1)}` : "";
};

/** V14 (ALERTE-02, maquette A) : l'alerte d'une station dans une feuille : quand, où, tout le texte (rien de coupé), un trajet
 *  sans cette ligne, et les autres infos de la station. */
export function AlertSheet({ stop, traffic, visible, onClose, onAvoid }: { stop: MapStop | null; traffic: StopTraffic | null; visible: boolean; onClose: () => void; onAvoid: (line: Line) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [at, setAt] = React.useState(0);
  const [list, setList] = React.useState(false);
  React.useEffect(() => {
    if (visible) {
      setAt(0);
      setList(false);
    }
  }, [visible, stop?.id]);
  const all = traffic?.info ? [traffic.info, ...(traffic.more ?? [])] : [];
  const a = all[at] ?? all[0];
  const lineOf = (x?: AlertInfo) => stop?.lines.find((l) => l.id === x?.line) ?? null;
  const line = lineOf(a);
  const others = all.length - 1;
  const where = a ? a.place.replace(" - ", " ↔ ").replace(/^./, (c) => c.toUpperCase()) : "";
  return (
    <Sheet
      visible={visible && !!a}
      grouped
      title={a?.title ?? ""}
      onClose={onClose}
      testID="alert-sheet"
      header={
        <View style={s.aHead}>
          {list ? (
            <Pressable onPress={() => setList(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("Retour")} testID="alert-back"><Lucide name="chevron-left" size={24} color={colors.brandPrimary} /></Pressable>
          ) : line ? <RowBadge line={line} /> : null}
          <Text style={s.aTitle} numberOfLines={2} accessibilityRole="header">{list ? stop?.name : a?.title}</Text>
          <Pressable onPress={onClose} hitSlop={10} style={[s.close, { backgroundColor: g.card }]} accessibilityRole="button" accessibilityLabel={t("Fermer")} testID="alert-close"><Lucide name="x" size={17} color={colors.muted} /></Pressable>
        </View>
      }
    >
      {list ? (
        <View style={[s.aCard, { backgroundColor: g.card }]}>
          {all.map((x, i) => {
            const l = lineOf(x);
            return (
              <Pressable key={i} testID={`alert-item-${i}`} onPress={() => (haptic("select"), setAt(i), setList(false))} style={({ pressed }) => [s.aRow, pressed && { opacity: 0.6 }]} accessibilityRole="button">
                {i ? <View style={[s.aSep, { backgroundColor: colors.divider }]} /> : null}
                {l ? <RowBadge line={l} /> : <Lucide name="info" size={22} color={colors.muted} />}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.nearName}>{x.title}</Text>
                  {x.when ? <Text style={s.nearSub}>{x.when}</Text> : null}
                </View>
                <Lucide name="chevron-right" size={18} color={colors.chevron} />
              </Pressable>
            );
          })}
        </View>
      ) : a ? (
        <>
          {a.when || where ? (
            <View style={[s.aCard, { backgroundColor: g.card }]}>
              {([["calendar", ink.orange, "Quand", a.when], ["map-pin", ink.red, "Où", where]] as const)
                .filter((x) => x[3])
                .map(([icon, tint, label, value], i) => (
                  <View key={label} style={s.aRow}>
                    {i ? <View style={[s.aSep, { backgroundColor: colors.divider }]} /> : null}
                    <View style={[s.aTile, { backgroundColor: tint }]}><Lucide name={icon} size={18} color={ink.white} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.nearSub}>{t(label)}</Text>
                      <Text style={s.nearName}>{value}</Text>
                    </View>
                  </View>
                ))}
            </View>
          ) : null}
          <View style={[s.aCard, s.aBody, { backgroundColor: g.card }]}>
            <Text style={s.aText} selectable testID="alert-text">{a.full}</Text>
          </View>
          {(line && /^line:IDFM:C\d{5}$/.test(line.id)) || others > 0 ? (
            <View style={[s.aCard, { backgroundColor: g.card }]}>
              {line && /^line:IDFM:C\d{5}$/.test(line.id) ? (
                <Pressable testID="alert-avoid" onPress={() => (haptic("select"), onAvoid(line))} style={({ pressed }) => [s.aRow, { minHeight: 54 }, pressed && { opacity: 0.6 }]} accessibilityRole="button">
                  <View style={[s.aTile, { backgroundColor: ink.blue }]}><Lucide name="route" size={18} color={ink.white} /></View>
                  <Text style={[s.nearName, { flex: 1 }]}>{t(`Trajet sans la ligne ${line.code}`)}</Text>
                  <Lucide name="chevron-right" size={18} color={colors.chevron} />
                </Pressable>
              ) : null}
              {others > 0 ? (
                <Pressable testID="alert-others" onPress={() => (haptic("select"), setList(true))} style={({ pressed }) => [s.aRow, { minHeight: 54 }, pressed && { opacity: 0.6 }]} accessibilityRole="button">
                  {line ? <View style={[s.aSep, { backgroundColor: colors.divider }]} /> : null}
                  <View style={[s.aTile, { backgroundColor: ink.gray }]}><Lucide name="triangle-alert" size={18} color={ink.white} /></View>
                  <Text style={[s.nearName, { flex: 1 }]}>{t(others === 1 ? "L’autre info de la station" : `Les ${others} autres infos de la station`)}</Text>
                  <Lucide name="chevron-right" size={18} color={colors.chevron} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  alert: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 14, paddingVertical: 13, marginTop: 14 },
  alertTitle: { fontFamily: fonts.semibold, fontSize: fs.body, lineHeight: 23, color: c.onSurface },
  alertText: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, marginTop: 1 },
  alertMore: { fontFamily: fonts.semibold, fontSize: fs.text, marginTop: 9 },
  bigSep: { position: "absolute", left: 16, right: 0, top: 0, height: 1 },
  bigDest: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.onSurface },
  bigMin: { fontFamily: fonts.bold, fontSize: fs.title, fontVariant: ["tabular-nums"] },
  bigUnit: { fontFamily: fonts.medium, fontSize: fs.small, color: c.muted },
  aHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 12 },
  aTitle: { flex: 1, fontFamily: fonts.bold, fontSize: fs.title, letterSpacing: -0.4, color: c.onSurface },
  aCard: { borderRadius: radii.card, overflow: "hidden", marginBottom: 14 },
  aRow: { flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 16, paddingVertical: 10, minHeight: 62 },
  aSep: { position: "absolute", left: 16, right: 0, top: 0, height: 1 },
  aTile: { width: 31, height: 31, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  aBody: { paddingHorizontal: 17, paddingVertical: 15 },
  aText: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 24, color: c.onSurface },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { flex: 1, fontFamily: fonts.bold, fontSize: fs.large, lineHeight: 34, letterSpacing: -0.3, color: c.onSurface },
  subRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4, minHeight: 20 },
  sub: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  close: { width: 31, height: 31, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  acts: { flexDirection: "row", gap: 8, marginTop: 14 },
  act: { flex: 1, height: 60, borderRadius: radii.card, alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 2 },
  actText: { fontFamily: fonts.semibold, fontSize: fs.small },
  sec: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginTop: 20, marginBottom: 7 },
  secTitle: { fontFamily: fonts.bold, fontSize: fs.heading, color: c.onSurface },
  secRight: { flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  box: { borderRadius: radii.card, overflow: "hidden" },
  sys: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 8 },
  sysText: { fontFamily: fonts.semibold, fontSize: fs.small, color: c.muted },
  dep: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8 },
  // dans une colonne, « flex: 1 » donnerait une hauteur nulle au nom de la destination
  destCol: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  dest: { flex: 1, minWidth: 0, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  two: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 6 },
  dir: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 },
  dirName: { flex: 1, minWidth: 0, fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface },
  minTwo: { fontSize: fs.text },
  busCodes: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 5 },
  times: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  min: { fontFamily: fonts.semibold, fontSize: fs.body, fontVariant: ["tabular-nums"] },
  then: { fontFamily: fonts.medium, fontSize: fs.body, color: c.muted },
  hour: { width: 50, fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface, fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  state: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  stateText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: fs.small },
  kind: { borderRadius: 5, paddingHorizontal: 5, paddingVertical: 3 },
  kindText: { fontFamily: fonts.bold, fontSize: fs.micro, color: c.onSurface },
  voie: { minWidth: 26, height: 23, paddingHorizontal: 6, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  voieText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  more: { paddingHorizontal: 14, paddingVertical: 12 },
  moreText: { fontFamily: fonts.medium, fontSize: fs.text },
  near: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  nearName: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  nearSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  dot: { width: 26, height: 26, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  wait: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 20 },
}));
