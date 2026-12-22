// V13 (10/12, catalogue validé par Malo, maquettes v13-catalogue-1 à 3) : le dessin de chaque raccourci de Mes transports,
// dans chacune de ses tailles (0 petit · 1 large · 2 grand · 3 tout le long, la carte seulement). Chaque case : le nom en
// couleur en haut, la réponse en grand, le détail dessous, et en large un petit dessin à droite (l'anneau de Me prévenir,
// la pastille de la ligne dans son anneau, les lignes avec leur coche, la maison, la lune…). Fond gris clair, posé dans
// le cadre blanc ajusté (PhoneShortcuts). Seulement des données vraies : ce que l'appli ne sait pas n'est pas inventé.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, Path, Rect, Text as SvgText } from "react-native-svg";

import type { Alert, Line, TransitEntry } from "@/src/api";
import { weatherIcon } from "@/src/api";
import { MapSnapshot } from "@/src/components/MapSnapshot";
import { FitText } from "@/src/components/FitText";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { clockIn, FAR_MIN, whenText } from "@/src/passages";
import type { ShortcutKey } from "@/src/shortcuts";
import type { TimetableTile } from "@/src/timetableTile";
import { addMinutes, trainLine } from "@/src/trains";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";

export const C = {
  teal: "#1A9BB3",
  red: "#E0352B",
  green: ink.greenText,
  greenMap: "#1E9E45",
  orange: "#E07B00",
  orangeText: ink.orangeText,
  blue: ink.blue,
  indigo: ink.indigo,
  purple: ink.purple,
  cut: "#D70015",
};
export type WeatherNow = {
  temperature: number;
  weather_code: number;
  precip?: string | null;
  day?: { min: number; max: number } | null;
  hourly?: { label?: string; temperature: number; weather_code: number }[];
};
export type TileData = {
  first?: TransitEntry;
  entries: TransitEntry[];
  alerts: Alert[];
  lastMetro?: { at: string; on: boolean };
  weather?: WeatherNow | null;
  home?: { min: number; dep: string; codes: string[]; lines?: Line[] } | null;
  homeName?: string;
  velib?: { name: string; bikes: number; docks: number; m: number }[] | null;
  widgets?: number;
  walkStation?: string | null;
  trip?: { arr: string; lines: Line[] } | null;
  mapAt?: { lat: number; lon: number } | null;
  mapLabel?: string;
  /** la taille d'une case (carrée), pour la photo de la carte */
  cell?: number;
  /** V14 (HOR-05) : la tuile Horaires — le tableau de ta gare, ou les passages de ta station */
  tt?: TimetableTile;
};

// ------------------------------------------------------------------ petites briques
const minsUntil = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  if (Number.isNaN(h)) return null;
  const now = new Date();
  const at = new Date(now);
  at.setHours(h, m || 0, 0, 0);
  let d = Math.round((at.getTime() - now.getTime()) / 60000);
  if (d < -60) d += 24 * 60;
  return Math.max(0, d);
};
const hmIn = (min: number) => {
  const d = new Date(Date.now() + min * 60000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
function Badge({ line, size = 16 }: { line: Line; size?: number }) {
  const sq = line.mode === "rer" || line.mode === "train";
  const bus = line.mode === "bus";
  return (
    <View style={{ minWidth: size, height: size, paddingHorizontal: bus ? 3 : 0, borderRadius: sq ? size * 0.28 : bus ? 3 : size / 2, backgroundColor: line.color ?? ink.night, alignItems: "center", justifyContent: "center" }}>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: size * 0.56, lineHeight: size * 0.72, color: line.text_color ?? ink.white }}>{line.code}</Text>
    </View>
  );
}
function Lab({ icon, name, color, small }: { icon: string; name: string; color: string; small?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: small ? 3 : 4 }}>
      <Lucide name={icon as any} size={small ? 11 : 13} color={color} />
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flexShrink: 1, fontFamily: fonts.semibold, fontSize: small ? fs.micro : fs.small, color, includeFontPadding: false }}>{name}</Text>
    </View>
  );
}
function Big({ text, unit, size = 24, color }: { text: string; unit?: string; size?: number; color?: string }) {
  const { colors } = useTheme();
  return (
    <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontFamily: fonts.bold, fontSize: size, lineHeight: size * 1.08, includeFontPadding: false, letterSpacing: -size * 0.03, color: color ?? colors.onSurface }}>
      {text}
      {unit ? <Text style={{ fontFamily: fonts.semibold, fontSize: Math.max(11, size * 0.45), letterSpacing: 0 }}>{` ${unit}`}</Text> : null}
    </Text>
  );
}
/** V14 (UX-09) : la réponse de la tuile quand c'est une phrase : elle rétrécit, puis passe à sa forme courte */
function BigFit({ text, short, size, color }: { text: string; short?: string[]; size: number; color: string }) {
  return <FitText fixed min={0.7} text={text} short={short} style={{ fontFamily: fonts.bold, fontSize: size, lineHeight: size * 1.08, includeFontPadding: false, letterSpacing: -size * 0.03, color }} />;
}
function Foot({ text, color, bold }: { text: string; color?: string; bold?: boolean }) {
  const { colors } = useTheme();
  return (
    <FitText fixed min={0.75} text={text} style={{ marginTop: 2, fontFamily: bold ? fonts.semibold : fonts.medium, fontSize: fs.micro, lineHeight: 13, includeFontPadding: false, color: color ?? colors.muted }} />
  );
}
const Fill = () => <View style={{ flex: 1 }} />;
function Col({ children, pad = 8 }: { children: React.ReactNode; pad?: number }) {
  return <View style={{ flex: 1, padding: pad, paddingHorizontal: pad }}>{children}</View>;
}
/** large : le texte à gauche, le dessin à droite (le texte s'arrête avant le dessin : rien n'est coupé) */
function Wide({ children, art }: { children: React.ReactNode; art: React.ReactNode }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "stretch", gap: 8, paddingVertical: 8, paddingLeft: 12, paddingRight: 10 }}>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      <View style={{ justifyContent: "center", flexShrink: 0 }}>{art}</View>
    </View>
  );
}
function Row({ children, first }: { children: React.ReactNode; first?: boolean }) {
  const { colors } = useTheme();
  return <View style={[{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 5 }, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>{children}</View>;
}

// ------------------------------------------------------------------ les dessins
function arcPath(frac: number, r = 18, c = 23) {
  const a = 2 * Math.PI * Math.max(0.02, Math.min(0.999, frac));
  const x = c + r * Math.sin(a);
  const y = c - r * Math.cos(a);
  return `M${c} ${c - r} A${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(1)} ${y.toFixed(1)}`;
}
/** Me prévenir : l'anneau orange du temps qui reste (sur 30 min), les minutes au milieu */
export function Ring({ minutes, size = 46 }: { minutes: number; size?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 46 46">
      <Circle cx={23} cy={23} r={18} fill="none" stroke="#FFE2BF" strokeWidth={5} />
      <Path d={arcPath(minutes / 30)} fill="none" stroke={ink.orange} strokeWidth={5} strokeLinecap="round" />
      <SvgText x={23} y={27.5} textAnchor="middle" fontFamily={fonts.bold} fontWeight="700" fontSize={13} fill={colors.onSurface}>{`${minutes}′`}</SvgText>
    </Svg>
  );
}
/** Horaires : la pastille de la ligne dans un anneau qui se remplit jusqu'au prochain passage */
function LineRing({ line, frac }: { line: Line; frac: number }) {
  const sq = line.mode === "rer" || line.mode === "train";
  return (
    <Svg width={46} height={46} viewBox="0 0 46 46">
      <Circle cx={23} cy={23} r={18} fill="none" stroke="#D3EEF3" strokeWidth={4.5} />
      <Path d={arcPath(frac)} fill="none" stroke={ink.teal} strokeWidth={4.5} strokeLinecap="round" />
      {sq ? <Rect x={12} y={12} width={22} height={22} rx={5} fill={line.color ?? ink.night} /> : <Circle cx={23} cy={23} r={11.5} fill={line.color ?? ink.night} />}
      <SvgText x={23} y={27.3} textAnchor="middle" fontFamily={fonts.bold} fontWeight="700" fontSize={line.code.length > 2 ? 9.5 : 12.5} fill={line.text_color ?? ink.white}>{line.code}</SvgText>
    </Svg>
  );
}
/** Horaires en petit : les prochaines rames posées sur une petite ligne, à leur minute */
function Timeline({ mins, width }: { mins: number[]; width: number }) {
  const max = Math.max(20, ...mins);
  return (
    <Svg width={width} height={12}>
      <Path d={`M2 6H${width - 2}`} stroke="#CFE9EE" strokeWidth={3} strokeLinecap="round" />
      {mins.slice(0, 3).map((m, i) => (
        <Circle key={i} cx={4 + ((width - 8) * Math.min(m, max)) / max} cy={6} r={i === 0 ? 4 : 3} fill={i === 0 ? ink.teal : ink.white} stroke={ink.teal} strokeWidth={2} />
      ))}
    </Svg>
  );
}
/** Trafic : tes lignes en pastilles serrées, une coche verte (ou un « ! » de la couleur du souci) par-dessus */
function LinesMark({ lines, bad, bg }: { lines: Line[]; bad: string | null; bg: string }) {
  const pos = [
    { x: 4, y: 7 },
    { x: 20, y: 7 },
    { x: 11, y: 24 },
  ];
  return (
    <Svg width={46} height={46} viewBox="0 0 46 46">
      {lines.slice(0, 3).map((l, i) => {
        const p = pos[i];
        const sq = l.mode !== "metro";
        return (
          <React.Fragment key={i}>
            {sq ? <Rect x={p.x} y={p.y} width={18} height={18} rx={4} fill={l.color ?? ink.night} stroke={bg} strokeWidth={2} /> : <Circle cx={p.x + 9} cy={p.y + 9} r={9} fill={l.color ?? ink.night} stroke={bg} strokeWidth={2} />}
            <SvgText x={p.x + 9} y={p.y + 13} textAnchor="middle" fontFamily={fonts.bold} fontWeight="700" fontSize={l.code.length > 2 ? 7.5 : 10.5} fill={l.text_color ?? ink.white}>{l.code}</SvgText>
          </React.Fragment>
        );
      })}
      <Circle cx={35} cy={34} r={8} fill={bad ?? ink.green} stroke={bg} strokeWidth={2.5} />
      {bad ? (
        <>
          <Path d="M35 30v4.5" stroke={ink.white} strokeWidth={2.4} strokeLinecap="round" />
          <Circle cx={35} cy={37.6} r={1.3} fill={ink.white} />
        </>
      ) : (
        <Path d="M31.5 34.2l2.4 2.4 4.4-4.6" stroke={ink.white} strokeWidth={2.2} fill="none" strokeLinecap="round" />
      )}
    </Svg>
  );
}
function HouseArt({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Circle cx={22} cy={22} r={20} fill="#E5F0FF" />
      <Path d="M11 21 22 12l11 9v12H26v-7h-8v7h-7z" fill={ink.blue} />
      <Rect x={28} y={13} width={3} height={5} fill={ink.blue} />
    </Svg>
  );
}
function MoonArt({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Circle cx={22} cy={22} r={20} fill="#EEEBFF" />
      <Path d="M28 27a10 10 0 1 1-9.5-13.5 7.5 7.5 0 0 0 9.5 13.5z" fill={ink.indigo} />
      <Circle cx={31} cy={12} r={1.4} fill={ink.indigo} />
      <Circle cx={35} cy={19} r={1} fill={ink.indigo} />
    </Svg>
  );
}
function StepsArt({ size = 40 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Circle cx={22} cy={22} r={20} fill="#F5E9FB" />
      <Ellipse cx={17} cy={26} rx={4} ry={6} fill={ink.purple} />
      <Ellipse cx={27} cy={16} rx={4} ry={6} fill={ink.purple} opacity={0.55} />
    </Svg>
  );
}
function BikesArt({ bikes, docks }: { bikes: number; docks: number }) {
  const n = 9;
  const on = Math.round((n * bikes) / Math.max(1, bikes + docks));
  return (
    <Svg width={62} height={28}>
      {Array.from({ length: n }, (_, i) => (
        <Rect key={i} x={i * 7} y={6} width={5} height={16} rx={2.5} fill={i < on ? ink.green : "#D9F2DF"} />
      ))}
    </Svg>
  );
}
function MapArt() {
  return (
    <Svg width={38} height={38} viewBox="0 0 40 40">
      <Path d="M4 10l10-4 12 4 10-4v24l-10 4-12-4-10 4z" fill="#CDEBC3" />
      <Path d="M14 6v24l12 4V10z" fill="#B5DCF5" />
      <Path d="M14 6v24M26 10v24" stroke={ink.white} strokeWidth={1.5} />
      <Path d="M24 5a6 6 0 0 1 6 6c0 4.5-6 10-6 10s-6-5.5-6-10a6 6 0 0 1 6-6z" fill={ink.red} />
      <Circle cx={24} cy={11} r={2.3} fill={ink.white} />
    </Svg>
  );
}
/** la pluie de chaque heure, d'après le temps prévu (bruine, pluie, averses, orage) */
const rainOf = (code: number) => (code >= 95 ? 1 : code >= 80 ? 0.85 : code >= 71 && code <= 77 ? 0.5 : code >= 65 ? 0.9 : code >= 61 ? 0.65 : code >= 51 ? 0.35 : 0.06);
function RainBars({ codes, width, height }: { codes: number[]; width: number; height: number }) {
  const n = Math.max(1, codes.length);
  const bw = width / n - 2;
  return (
    <Svg width={width} height={height}>
      {codes.map((c, i) => {
        const v = rainOf(c);
        return <Rect key={i} x={i * (bw + 2)} y={height - v * height} width={bw} height={v * height} rx={1.5} fill={ink.blue} opacity={0.35 + 0.65 * v} />;
      })}
    </Svg>
  );
}

// ------------------------------------------------------------------ chaque raccourci
const dirOf = (e: TransitEntry) => e.direction ?? e.destination ?? e.station;
function nextMins(e?: TransitEntry) {
  if (!e || e.minutes == null) return [] as number[];
  return [e.minutes, ...(e.following ?? []).map(minsUntil).filter((x): x is number => x != null)];
}
export function badOf(d: TileData) {
  const mine = new Set(d.entries.map((e) => e.line.code));
  const hits = d.alerts.filter((a) => !a.upcoming && (a.line_codes ?? []).some((c) => mine.has(c)));
  const level = Math.max(0, ...hits.map((a) => a.level ?? 1));
  return { hits, level, color: !hits.length ? null : level >= 3 ? C.cut : C.orange };
}
const uniqLines = (d: TileData) => {
  const seen = new Set<string>();
  return d.entries.filter((e) => (seen.has(e.line.code) ? false : (seen.add(e.line.code), true))).map((e) => e.line);
};

// ---- V14 (HOR-05, maquettes A1 à A5) : la tuile Horaires, le tableau de ta gare comme sur la page de la gare
// (heure, destination, la ligne et son état, la voie), autant de trains que la place en permet ; sans gare, les
// prochains passages de ta station. Petit : le prochain ; Large : deux trains d'une ligne ; Grand : trois trains ;
// Tout le long : les titres des colonnes et les noms complets ; Très grand : jusqu'à huit trains.
const TT_TIME = 42;
const TT_VOIE = 30;
export function shortName(n: string) {
  // petites tailles : « Conflans-Ste-Honorine » → « Conflans », « Versailles Rive Droite » → « Versailles »,
  // « St-Nom-la-Bretèche » → « St-Nom », « Paris Saint-Lazare » → « St-Lazare », « La Défense » reste entier
  let x = n.trim().replace(/^paris\s+(?=\S)/i, "").replace(/^gare\s+(de\s+la\s+|de\s+l['’]|du\s+|des\s+|de\s+|d['’])/i, "");
  x = x.replace(/^saint(?=[\s-])/i, "St").replace(/^sainte(?=[\s-])/i, "Ste");
  const m = /^([^\s-]+)(\s+-\s+|[\s-]+)([^\s-]+)/.exec(x);
  if (!m) return x || n;
  const joins = /^(st|ste|la|le|les|bois|val|pont|port|mont|porte)$/i.test(m[1]) || m[1].length <= 2 || /['’]$/.test(m[1]);
  return joins ? `${m[1]}${m[2].trim() ? m[2] : " "}${m[3].replace(/^saint$/i, "St").replace(/^sainte$/i, "Ste")}` : m[1];
}
/** Le nom d'une gare dans une petite tuile : sans « Paris » ni « Gare de » devant (« St-Lazare », « Gare du Nord » → « Nord »). */
function placeShort(n: string) {
  return n.replace(/^paris\s+/i, "").replace(/^gare\s+(de\s+la\s+|de\s+l['’]|du\s+|des\s+|de\s+|d['’])/i, "").replace(/^saint-/i, "St-").replace(/^sainte-/i, "Ste-");
}
function TtVoie({ r }: { r: { platform: string; hint?: string } }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: TT_VOIE, alignItems: "flex-end" }}>
      {r.platform ? (
        <View style={{ minWidth: 26, height: 19, paddingHorizontal: 4, borderRadius: 5, borderWidth: 1.2, borderColor: colors.onSurface, alignItems: "center", justifyContent: "center" }}>
          <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: fs.micro, lineHeight: 14, includeFontPadding: false, color: colors.onSurface }}>{r.platform}</Text>
        </View>
      ) : (
        <View style={{ width: 9, height: 1.5, marginRight: 8, borderRadius: radii.round, backgroundColor: colors.muted, opacity: 0.6 }} />
      )}
    </View>
  );
}
function TimetablesTile({ size, d }: { size: number; d: TileData }) {
  const { colors, scheme } = useTheme();
  const tt = d.tt;
  const cell = d.cell ?? 76;
  const H = size >= 4 ? 4 * cell + 30 : size >= 2 ? 2 * cell + 10 : cell;
  const wide = size >= 3;
  const green = scheme === "dark" ? ink.greenNight : ink.greenText;
  const orange = scheme === "dark" ? ink.orangeNight : ink.orangeText;
  const head = (name?: string) => (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <Lab icon="table-2" name={t("Horaires")} color={C.teal} small={size === 0} />
      {name && size > 0 ? (
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ marginLeft: "auto", flexShrink: 1, paddingLeft: 8, fontFamily: fonts.regular, fontSize: wide ? fs.small : fs.micro, color: colors.muted }}>
          {wide ? name : placeShort(name)}
        </Text>
      ) : null}
    </View>
  );
  // rien à montrer encore (ou plus) : le nom, et pourquoi
  if (!tt || tt.kind === "none" || !tt.rows.length) {
    const why = !tt || tt.kind === "none" ? t("Ajoutez votre gare") : tt.loading ? t("Chargement…") : tt.failed ? t("Tableau indisponible") : t(tt.kind === "gare" ? "Aucun départ" : "Aucun passage");
    return (
      <Col pad={size === 0 ? 8 : 10}>
        {head(tt && tt.kind !== "none" ? tt.name : undefined)}
        <Fill />
        <Big text={t("Horaires")} size={size === 0 ? 15 : 20} />
        <Foot text={why} />
      </Col>
    );
  }
  if (tt.kind === "gare") {
    const rows = tt.rows;
    if (size === 0) {
      const r = rows[0];
      return (
        <Col>
          {head()}
          <Fill />
          <Big text={r.time} size={20} />
          <Foot text={shortName(r.dest)} />
        </Col>
      );
    }
    if (size === 1)
      return (
        <Col pad={10}>
          {head(tt.name)}
          <Fill />
          {rows.slice(0, 2).map((r, i) => (
            <View key={`${r.time}-${i}`} style={{ flexDirection: "row", alignItems: "center", marginTop: i ? 4 : 0, opacity: r.cancelled ? 0.5 : 1 }}>
              <Text allowFontScaling={false} style={{ width: TT_TIME, fontFamily: fonts.bold, fontSize: fs.small, fontVariant: ["tabular-nums"], color: colors.onSurface }}>{r.time}</Text>
              <FitText fixed text={shortName(r.dest)} style={{ flex: 1, minWidth: 0, fontFamily: fonts.medium, fontSize: fs.small, color: colors.onSurface, textDecorationLine: r.cancelled ? "line-through" : "none" }} />
              <TtVoie r={r} />
            </View>
          ))}
        </Col>
      );
    // Grand et plus : deux lignes par train, autant de trains que la hauteur en permet
    const top = wide ? 52 : 34;
    const n = Math.max(2, Math.min(rows.length, 8, Math.floor((H - top - 12) / 32)));
    const DX = wide ? 54 : TT_TIME;
    return (
      <Col pad={10}>
        {head(tt.name)}
        {wide ? (
          <View style={{ flexDirection: "row", marginTop: 8 }}>
            <Text allowFontScaling={false} style={[ttCol, { width: DX, color: colors.muted }]}>{t("HEURE")}</Text>
            <Text allowFontScaling={false} style={[ttCol, { flex: 1, color: colors.muted }]}>{t("DESTINATION")}</Text>
            <Text allowFontScaling={false} style={[ttCol, { width: TT_VOIE, textAlign: "right", color: colors.muted }]}>{t("VOIE")}</Text>
          </View>
        ) : null}
        <View style={{ flex: 1, marginTop: wide ? 2 : 6 }}>
          {rows.slice(0, n).map((r, i) => {
            const late = !r.cancelled && r.delay > 0;
            const tl = trainLine(r.type);
            const state = r.cancelled ? t("Supprimé") : late ? `+${r.delay} min · ${addMinutes(r.time, r.delay)}` : t("À l’heure");
            return (
              <View key={`${r.time}-${i}`} style={[{ flex: 1, maxHeight: 44, flexDirection: "row", alignItems: "center" }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
                <Text allowFontScaling={false} style={{ width: DX, alignSelf: "flex-start", marginTop: 5, fontFamily: fonts.bold, fontSize: fs.small, fontVariant: ["tabular-nums"], color: colors.onSurface, textDecorationLine: r.cancelled ? "line-through" : "none" }}>{r.time}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <FitText fixed text={wide ? r.dest : shortName(r.dest)} short={[shortName(r.dest)]} style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: colors.onSurface }} />
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 }}>
                    {tl ? <Badge line={tl} size={12} /> : r.type ? <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: fs.micro, color: colors.muted }}>{r.type}</Text> : null}
                    <Text allowFontScaling={false} numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.regular, fontSize: fs.micro, color: r.cancelled ? colors.error : late ? orange : green }}>{state}</Text>
                  </View>
                </View>
                <TtVoie r={r} />
              </View>
            );
          })}
        </View>
      </Col>
    );
  }
  // ---- sans gare : les passages de la station (A5)
  const rows = tt.rows;
  if (size === 0) {
    const r = rows[0];
    return (
      <Col>
        {head()}
        <Fill />
        <Big text={r.minutes[0] >= FAR_MIN ? clockIn(r.minutes[0]) : `${r.minutes[0]}`} unit={r.minutes[0] >= FAR_MIN ? undefined : "min"} size={22} />
        <Foot text={r.destination} />
      </Col>
    );
  }
  const n = size === 1 ? 1 : Math.max(2, Math.min(rows.length, 8, Math.floor((H - 40) / 38)));
  return (
    <Col pad={10}>
      {head(tt.name)}
      {size === 1 ? <Fill /> : null}
      <View style={size === 1 ? undefined : { flex: 1, marginTop: 6 }}>
        {rows.slice(0, n).map((r, i) => (
          <View key={`${r.line.id}-${r.destination}-${i}`} style={[{ flexDirection: "row", alignItems: "center", gap: 6 }, size > 1 && { flex: 1 }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
            <Badge line={r.line} size={16} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <FitText fixed min={0.75} text={r.destination} short={[shortName(r.destination)]} style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: colors.onSurface }} />
              {size > 1 ? (
                <Text allowFontScaling={false} numberOfLines={1} style={{ fontFamily: fonts.regular, fontSize: fs.micro, color: colors.muted }}>
                  <Text style={{ fontFamily: fonts.bold, color: green }}>{whenText(r.minutes[0])}</Text>
                  {r.minutes.length > 1 ? `  ${t("puis")} ${r.minutes.slice(1, 3).map((x) => (x >= FAR_MIN ? clockIn(x) : x)).join(" · ")}` : ""}
                </Text>
              ) : null}
            </View>
            {size === 1 ? <Big text={`${r.minutes[0]}`} unit="min" size={18} /> : null}
          </View>
        ))}
      </View>
    </Col>
  );
}
const ttCol = { fontFamily: fonts.medium, fontSize: fs.micro, letterSpacing: 0.3 } as const;

export function ShortcutTile({ k, size, d, title }: { k: ShortcutKey; size: number; d: TileData; title: string }) {
  const { colors } = useTheme();
  const small = size === 0;
  const first = d.first;
  switch (k) {
    case "timetables":
      return <TimetablesTile size={size} d={d} />;
    case "alerts": {
      const b = badOf(d);
      const lines = uniqLines(d);
      const ans = b.color ?? C.green;
      const labC = b.color ?? C.red;
      const shortWord = !b.hits.length ? t("Normal") : b.level >= 3 ? t("Coupé") : t("Perturbé");
      if (size === 0)
        return (
          <Col>
            <Lab icon="triangle-alert" name={t("Trafic")} color={labC} small />
            <Fill />
            <Big text={shortWord} size={16} color={ans} />
            <View style={{ flexDirection: "row", gap: 2, marginTop: 3 }}>
              {lines.slice(0, 3).map((l) => (
                <Badge key={l.code} line={l} size={13} />
              ))}
            </View>
          </Col>
        );
      const hitCodes = [...new Set(b.hits.flatMap((a) => a.line_codes ?? []))].filter((c) => lines.some((l) => l.code === c));
      if (size === 1)
        return (
          <Wide art={<LinesMark lines={lines} bad={b.color} bg={tileBg(colors, false)} />}>
            <Lab icon="triangle-alert" name={t("Trafic")} color={labC} />
            <Fill />
            <BigFit short={b.hits.length ? undefined : ["Normal"]} text={b.hits.length ? `${hitCodes.slice(0, 2).join(", ")} ${shortWord.toLowerCase()}` : t("Tout roule")} size={19} color={ans} />
            <Foot text={b.hits.length ? `${t("le reste")} : ${t("normal")}` : t(lines.length > 1 ? `Tes ${lines.length} lignes` : "Ta ligne")} color={b.hits.length ? ans : undefined} bold={!!b.hits.length} />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon="triangle-alert" name={t("Trafic")} color={labC} />
          <View style={{ marginTop: 6 }}>
            <BigFit short={b.hits.length ? undefined : ["Normal"]} text={b.hits.length ? t(b.hits.length > 1 ? `${b.hits.length} soucis` : "1 souci") : t("Tout roule")} size={21} color={ans} />
          </View>
          <Fill />
          {lines.slice(0, 3).map((l, i) => {
            const a = b.hits.find((x) => (x.line_codes ?? []).includes(l.code));
            const c = !a ? C.green : (a.level ?? 1) >= 3 ? C.cut : C.orange;
            return (
              <Row key={l.code} first={i === 0}>
                <Badge line={l} size={16} />
                <View style={{ width: 7, height: 7, borderRadius: radii.round, backgroundColor: c }} />
                <FitText text={a ? (a.tiny ?? a.title) : "Normal"} style={{ flex: 1, minWidth: 0, fontFamily: fonts.semibold, fontSize: fs.small, color: c }} />
              </Row>
            );
          })}
        </Col>
      );
    }
    case "leave": {
      const left = first?.leave;
      if (!first || left == null)
        return (
          <Col>
            <Lab icon="bell-ring" name={small ? t("Partir") : t("Me prévenir")} color={C.orange} small={small} />
            <Fill />
            <Big text={t("Me prévenir")} size={small ? 13 : 18} />
            <Foot text={title} color={C.orangeText} bold />
          </Col>
        );
      const m = Math.max(0, left);
      const at = hmIn(m);
      if (size === 0)
        return (
          <Col>
            <Lab icon="bell-ring" name={t("Partir")} color={C.orange} small />
            <Fill />
            <Big text={at} size={22} />
            <Foot text={m <= 0 ? t("maintenant") : `${t("dans")} ${m} min`} color={C.orangeText} bold />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={<Ring minutes={m} />}>
            <Lab icon="bell-ring" name={t("Me prévenir")} color={C.orange} />
            <Fill />
            <Big text={at} size={28} />
            <Foot text={m <= 0 ? t("Partez maintenant") : `${t("Partir dans")} ${m} min`} color={C.orangeText} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon="bell-ring" name={t("Me prévenir")} color={C.orange} />
          <View style={{ alignItems: "center", marginVertical: 4 }}>
            <Ring minutes={m} size={56} />
          </View>
          <Fill />
          <Big text={at} size={26} />
          <Foot text={m <= 0 ? t("Partez maintenant") : `${t("Partir dans")} ${m} min`} color={C.orangeText} bold />
          <Foot text={`${t("Ligne")} ${first.line.code} · ${first.station}${first.walk_total ? ` · ${first.walk_total} min ${t("à pied")}` : ""}`} />
        </Col>
      );
    }
    case "map": {
      if (size === 0 || !d.mapAt)
        return (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 5 }}>
            <MapArt />
            <Text allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: C.greenMap }}>{t("Carte")}</Text>
          </View>
        );
      return (
        <View style={{ flex: 1 }}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <MapSnapshot at={d.mapAt} height={Math.round(size >= 2 ? 2 * (d.cell ?? 80) + 10 : (d.cell ?? 80))} />
          </View>
          <View style={[st.glass]}>
            <Lab icon="map" name={t("Carte")} color={C.greenMap} />
          </View>
          {d.mapLabel && size >= 2 ? (
            <View style={st.place}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: ink.black }}>{d.mapLabel}</Text>
            </View>
          ) : null}
        </View>
      );
    }
    case "home": {
      const h = d.home;
      const name = d.homeName ?? t("maison");
      if (!h)
        return (
          <Col>
            <Lab icon="house" name={t("Rentrer")} color={C.blue} small={small} />
            <Fill />
            <Big text={t("Rentrer")} size={small ? 15 : 20} />
            <Foot text={name} />
          </Col>
        );
      const arr = hmIn(h.min);
      if (size === 0)
        return (
          <Col>
            <Lab icon="house" name={t("Rentrer")} color={C.blue} small />
            <Fill />
            <Big text={`${h.min}`} unit="min" size={22} />
            <Foot text={name} />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={<HouseArt size={40} />}>
            <Lab icon="house" name={t("Rentrer")} color={C.blue} />
            <Fill />
            <Big text={`${h.min}`} unit="min" size={26} />
            <Foot text={`${t("arrivée")} ${arr}`} color={C.blue} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Lab icon="house" name={t("Rentrer")} color={C.blue} />
            <View style={{ marginLeft: "auto" }}>
              <HouseArt size={32} />
            </View>
          </View>
          <Fill />
          <Big text={`${h.min}`} unit="min" size={30} />
          <Foot text={`${t("Arrivée à la maison")} ${arr}`} color={C.blue} bold />
          {h.lines?.length ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8 }}>
              <Lucide name="footprints" size={11} color={colors.muted} />
              {h.lines.slice(0, 3).map((l, i) => (
                <React.Fragment key={i}>
                  <Text style={{ fontSize: fs.micro, color: colors.muted }}>›</Text>
                  <Badge line={l} size={15} />
                </React.Fragment>
              ))}
              <Text style={{ fontSize: fs.micro, color: colors.muted }}>›</Text>
              <Lucide name="footprints" size={11} color={colors.muted} />
            </View>
          ) : null}
        </Col>
      );
    }
    case "weather": {
      const w = d.weather;
      if (!w)
        return (
          <Col>
            <Lab icon="cloud-sun" name={t("Météo")} color={C.blue} small={small} />
            <Fill />
            <Foot text={t("Pas encore de météo")} />
          </Col>
        );
      const temp = `${Math.round(w.temperature)}°`;
      const codes = (w.hourly ?? []).slice(0, 8).map((x) => x.weather_code);
      const rain = w.precip ?? t("Pas de pluie");
      if (size === 0)
        return (
          <Col>
            <Lab icon={weatherIcon(w.weather_code)} name={t("Météo")} color={C.blue} small />
            <Fill />
            {codes.length ? <RainBars codes={codes.slice(0, 7)} width={56} height={13} /> : null}
            <Big text={temp} size={22} />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={codes.length ? <RainBars codes={codes} width={50} height={34} /> : null}>
            <Lab icon={weatherIcon(w.weather_code)} name={t("Météo")} color={C.blue} />
            <Fill />
            <Big text={temp} size={26} />
            <Foot text={t(rain)} color={C.blue} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon={weatherIcon(w.weather_code)} name={t("Météo")} color={C.blue} />
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 6 }}>
            <Big text={temp} size={30} />
            {w.day ? <Text style={{ fontFamily: fonts.regular, fontSize: fs.micro, color: colors.muted }}>{`${Math.round(w.day.min)}° / ${Math.round(w.day.max)}°`}</Text> : null}
          </View>
          <Foot text={t(rain)} color={C.blue} bold />
          <Fill />
          <View style={{ flexDirection: "row" }}>
            {(w.hourly ?? []).slice(0, 4).map((x, i) => (
              <View key={i} style={{ flex: 1, alignItems: "center", gap: 3 }}>
                <Text style={{ fontFamily: fonts.regular, fontSize: fs.micro, color: colors.muted }}>{i === 0 ? t("Maint.") : (x.label ?? "")}</Text>
                <Lucide name={weatherIcon(x.weather_code) as any} size={17} color={C.blue} />
                <Text style={{ fontFamily: fonts.semibold, fontSize: fs.small, color: colors.onSurface }}>{`${Math.round(x.temperature)}°`}</Text>
              </View>
            ))}
          </View>
        </Col>
      );
    }
    case "velib": {
      const list = d.velib ?? [];
      const v = list[0];
      if (!v)
        return (
          <Col>
            <Lab icon="bike" name="Vélib’" color={C.greenMap} small={small} />
            <Fill />
            <Foot text={t("Vélos et places libres")} />
          </Col>
        );
      if (size === 0)
        return (
          <Col>
            <Lab icon="bike" name="Vélib’" color={C.greenMap} small />
            <Fill />
            <Big text={`${v.bikes}`} unit={t(v.bikes > 1 ? "vélos" : "vélo")} size={22} />
            <Foot text={`${t("à")} ${v.m} m`} />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={<BikesArt bikes={v.bikes} docks={v.docks} />}>
            <Lab icon="bike" name="Vélib’" color={C.greenMap} />
            <Fill />
            <Big text={`${v.bikes} ${t(v.bikes > 1 ? "vélos" : "vélo")}`} size={24} />
            <Foot text={`${t("et")} ${v.docks} ${t(v.docks > 1 ? "places" : "place")} · ${t("à")} ${v.m} m`} color={C.greenMap} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon="bike" name={t("Vélib’ autour")} color={C.greenMap} />
          <Fill />
          {list.slice(0, 3).map((x, i) => (
            <View key={x.name + i} style={[{ paddingVertical: 4 }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.semibold, fontSize: fs.small, color: colors.onSurface }}>{x.name}</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: fs.small, color: C.greenMap }}>{x.bikes}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: fs.micro, color: colors.muted }}>{` · ${x.docks} pl.`}</Text>
              </View>
              <View style={{ height: 6, borderRadius: radii.round, overflow: "hidden", backgroundColor: "#D9F2DF", marginTop: 3 }}>
                <View style={{ width: `${Math.round((100 * x.bikes) / Math.max(1, x.bikes + x.docks))}%` as any, height: 6, backgroundColor: ink.green }} />
              </View>
            </View>
          ))}
        </Col>
      );
    }
    case "lastmetro": {
      const lm = d.lastMetro;
      const lines = uniqLines(d);
      const at = lm?.at ?? "–";
      if (size === 0)
        return (
          <Col>
            <Lab icon="moon" name={t("Dernier")} color={C.indigo} small />
            <Fill />
            <Big text={at} size={22} />
            <Foot text={first ? `${t("ligne")} ${first.line.code}` : t("ce soir")} />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={<MoonArt size={38} />}>
            <Lab icon="moon" name={t("Dernier métro")} color={C.indigo} />
            <Fill />
            <Big text={at} size={26} />
            <Foot text={first ? `${t("Ligne")} ${first.line.code} · ${first.station}` : t("Ce soir")} color={C.indigo} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Lab icon="moon" name={t("Dernier métro")} color={C.indigo} />
            <View style={{ marginLeft: "auto" }}>
              <MoonArt size={30} />
            </View>
          </View>
          <Fill />
          <Big text={at} size={30} />
          {lines.length ? (
            <View style={{ flexDirection: "row", gap: 3, marginTop: 6 }}>
              {lines.slice(0, 4).map((l) => (
                <Badge key={l.code} line={l} size={16} />
              ))}
            </View>
          ) : null}
          <Foot text={lm?.on ? t("Rappel 30 min avant ✓") : t("Toucher : rappel 30 min avant")} color={C.indigo} bold />
        </Col>
      );
    }
    case "walk": {
      const ws = (() => {
        const seen = new Set<string>();
        return d.entries.filter((e) => e.walk_total > 0 && !seen.has(e.station) && (seen.add(e.station), true));
      })();
      const w0 = ws[0];
      if (!w0)
        return (
          <Col>
            <Lab icon="footprints" name={small ? t("Marche") : t("Temps de marche")} color={C.purple} small={small} />
            <Fill />
            <Foot text={t("Mesuré pour de vrai")} />
          </Col>
        );
      if (size === 0)
        return (
          <Col>
            <Lab icon="footprints" name={t("Marche")} color={C.purple} small />
            <Fill />
            <Big text={`${w0.walk_total}`} unit="min" size={22} />
            <Foot text={t("au quai")} />
          </Col>
        );
      if (size === 1)
        return (
          <Wide art={<StepsArt size={36} />}>
            <Lab icon="footprints" name={t("Marche")} color={C.purple} />
            <Fill />
            <Big text={`${w0.walk_total}`} unit="min" size={26} />
            <Foot text={`${t("jusqu’à")} ${w0.station}`} color={C.purple} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon="footprints" name={t("Temps de marche")} color={C.purple} />
          <Fill />
          {ws.slice(0, 3).map((e, i) => (
            <Row key={e.station} first={i === 0}>
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.semibold, fontSize: fs.small, color: colors.onSurface }}>{e.station}</Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: fs.text, color: colors.onSurface }}>{`${e.walk_total} min`}</Text>
              {d.walkStation && d.walkStation === e.station ? <Text style={{ fontFamily: fonts.regular, fontSize: fs.micro, color: C.purple }}>{t("mesuré")}</Text> : null}
            </Row>
          ))}
        </Col>
      );
    }
    case "share": {
      const tr = d.trip;
      const head = tr ? t("En direct") : t("Pas de trajet");
      if (size === 0)
        return (
          <Col>
            <Lab icon="share-2" name={t("Partage")} color={C.indigo} small />
            <Fill />
            <Big text={tr ? tr.arr : "–"} size={20} />
            <Foot text={tr ? t("en direct") : t("pendant un trajet")} color={tr ? C.indigo : undefined} bold={!!tr} />
          </Col>
        );
      const badges = tr?.lines?.length ? (
        <View style={{ flexDirection: "row", gap: 3 }}>
          {tr.lines.slice(0, 3).map((l, i) => (
            <Badge key={i} line={l} size={20} />
          ))}
        </View>
      ) : null;
      if (size === 1)
        return (
          <Wide art={badges}>
            <Lab icon="share-2" name={t("Partager")} color={C.indigo} />
            <Fill />
            <Big text={head} size={18} />
            <Foot text={tr ? `${t("Arrivée")} ${tr.arr}` : t("Un lien en direct pour un proche")} color={C.indigo} bold />
          </Wide>
        );
      return (
        <Col pad={10}>
          <Lab icon="share-2" name={t("Partager mon trajet")} color={C.indigo} />
          <Fill />
          <Big text={head} size={18} />
          <Foot text={tr ? `${t("Arrivée")} ${tr.arr}` : t("Un lien en direct pour un proche")} />
          {badges ? <View style={{ marginTop: 6 }}>{badges}</View> : null}
          <View style={st.btn}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white }}>{tr ? t("Envoyer le lien") : t("Choisir un trajet")}</Text>
          </View>
        </Col>
      );
    }
    case "widgets": {
      const n = d.widgets ?? 0;
      const mini = (
        <View style={{ flexDirection: "row", gap: 5 }}>
          <View style={[st.mini, { width: 30 }]}>
            <Text style={st.miniT}>{first?.minutes != null ? `${first.minutes}′` : "6′"}</Text>
          </View>
          <View style={[st.mini, { width: 64, flexDirection: "row", gap: 4, paddingHorizontal: 6 }]}>
            {first ? <Badge line={first.line} size={13} /> : null}
            <Text style={st.miniT}>{first ? nextMins(first).slice(0, 2).map((x) => `${x}′`).join(" ") : "6′ 12′"}</Text>
          </View>
        </View>
      );
      if (size === 0)
        return (
          <Col>
            <Lab icon="layout-dashboard" name={t("Widgets")} color={C.indigo} small />
            <Fill />
            <Big text={`${n}`} size={24} />
            <Foot text={t(n > 1 ? "widgets" : "widget")} />
          </Col>
        );
      if (size === 1)
        return (
          <Col pad={10}>
            <Lab icon="layout-dashboard" name={t("Widgets")} color={C.indigo} />
            <Fill />
            {mini}
            <Foot text={t(`${n} sur l’écran du téléphone`)} />
          </Col>
        );
      return (
        <Col pad={10}>
          <Lab icon="layout-dashboard" name={t("Widgets")} color={C.indigo} />
          <View style={{ marginTop: 10 }}>{mini}</View>
          <View style={[st.mini, { width: 98, marginTop: 6, flexDirection: "row", gap: 4, paddingHorizontal: 7, justifyContent: "flex-start" }]}>
            <Lucide name="triangle-alert" size={12} color={ink.green} />
            <Text style={[st.miniT, { fontSize: fs.micro }]}>{t("Tout roule")}</Text>
          </View>
          <Fill />
          <Foot text={t(`${n} widgets · touchez pour en créer`)} color={C.indigo} bold />
        </Col>
      );
    }
  }
  return null;
}

/** le fond gris clair d'une case, dans le cadre blanc */
export const tileBg = (colors: { surfaceSecondary: string }, dark: boolean) => (dark ? "rgba(255,255,255,0.08)" : ink.paleGray);

const st = StyleSheet.create({
  glass: { position: "absolute", left: 8, top: 8, backgroundColor: "rgba(255,255,255,0.92)", borderRadius: radii.chip, paddingVertical: 3, paddingLeft: 6, paddingRight: 8 },
  place: { position: "absolute", left: 8, bottom: 8, backgroundColor: ink.white, borderRadius: radii.chip, paddingVertical: 3, paddingHorizontal: 8 },
  btn: { marginTop: 8, backgroundColor: ink.indigo, borderRadius: radii.chip, paddingVertical: 8, alignItems: "center" },
  mini: { height: 30, borderRadius: 8, backgroundColor: ink.white, alignItems: "center", justifyContent: "center", shadowColor: ink.black, shadowOpacity: 0.1, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  miniT: { fontFamily: fonts.bold, fontSize: fs.small, color: ink.night },
});
