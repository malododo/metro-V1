// Aperçu des écrans horloge de l'objet (mêmes mises en page que esp32/metro_display/clock_alarm.h),
// dessinés uniquement avec des View : aucune dépendance graphique supplémentaire.
// Toutes les mesures sont dans l'espace de dessin de l'aperçu (345 × 207), mis à l'échelle par le parent.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";
import Svg, { Polygon } from "react-native-svg";

import { Alarm, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS } from "@/src/api";
import { inkFonts, makeStyles, useTheme } from "@/src/theme";

export const DESIGN_W = 345;
export const DESIGN_H = 207;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const ICON: Record<string, any> = { sun: "sun", "cloud-sun": "cloud-sun", cloud: "cloud", fog: "cloud-fog", rain: "cloud-rain", snow: "cloud-snow", storm: "cloud-lightning" };

export type ClockData = {
  hour: number;
  minute: number;
  weekday: number; // 0 = dimanche (Date.getDay)
  day: number;
  month: number; // 0-11
  alarm?: Alarm | null;
  weather?: { min: number; max: number; now?: number | null; icon: string } | null;
  sun?: { rise: string; set: string } | null;
  moon?: { index: number; illumination: number } | null;
  metro?: { code: string; minutes: number } | null; // V14 : « Prochain métro »
  events?: { m: number; t: string }[]; // V14 (La frise) : les rendez-vous du jour, en minutes depuis minuit
  station?: string | null; // V14 (Gare, famille 1900) : le nom de ta station
  year?: number; // V14 (Calendrier) : pour le numéro de la semaine
  fete?: string | null; // V14 (Calendrier) : la fête du jour (« Lucie »)
  rainHour?: string | null; // V14 (Chevet) : « Pluie vers 23h » dans l'heure
};

// Heure locale affichée par l'objet : on part de l'heure envoyée par le serveur (epoch + décalage) si on l'a
export function clockData(epoch?: number, utcOffset?: number, alarm?: Alarm | null, weather?: ClockData["weather"]): ClockData {
  const ms = epoch != null && utcOffset != null ? (epoch + utcOffset) * 1000 : Date.now() - new Date().getTimezoneOffset() * 60000;
  const d = new Date(ms);
  return {
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
    day: d.getUTCDate(),
    month: d.getUTCMonth(),
    year: d.getUTCFullYear(),
    alarm,
    weather,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

// L'heure en toutes lettres, arrondie aux 5 minutes (même règles que frenchTime() dans logic.h de l'objet)
export function frenchTime(hour: number, minute: number): [string, string] {
  const NUM = ["", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze"];
  let m5 = Math.floor((minute + 2) / 5) * 5;
  let h = hour;
  if (m5 === 60) {
    m5 = 0;
    h = (h + 1) % 24;
  }
  const before = m5 > 30;
  if (before) h = (h + 1) % 24;
  const hours = h === 0 ? "minuit" : h === 12 ? "midi" : `${NUM[h % 12]} heure${h % 12 === 1 ? "" : "s"}`;
  const k = before ? 60 - m5 : m5;
  const noon = h === 0 || h === 12;
  const mins =
    k === 0 ? "pile"
    : k === 15 ? (before ? "moins le quart" : "et quart")
    : k === 30 ? (noon ? "et demi" : "et demie")
    : `${before ? "moins " : ""}${["", "cinq", "dix", "", "vingt", "vingt-cinq"][k / 5]}`;
  return [hours, mins];
}
const hm = (h: number, m: number) => `${h}:${pad(m)}`;

export function alarmLine(a?: Alarm | null) {
  if (!a?.enabled || !a.days.length) return "";
  const [h, m] = a.time.split(":").map(Number);
  return `Réveil ${hm(h, m)}`;
}

export function countdown(minutes?: number | null) {
  if (minutes == null || minutes < 0) return "";
  if (minutes < 60) return `dans ${minutes} min`;
  if (minutes < 24 * 60) return `dans ${Math.floor(minutes / 60)} h ${pad(minutes % 60)}`;
  return `dans ${Math.floor(minutes / (24 * 60))} j`;
}

// ------------------------------------------------------------------ chiffres « sept segments »
const SEG: Record<number, string> = { 0: "abcdef", 1: "bc", 2: "abdeg", 3: "abcdg", 4: "bcfg", 5: "acdfg", 6: "acdefg", 7: "abc", 8: "abcdefg", 9: "abcdfg" };

function Digit({ n, w, h, t, ghost = false }: { n: number; w: number; h: number; t: number; ghost?: boolean }) {
  const { colors } = useTheme();
  const on = SEG[n] ?? "";
  const g = Math.max(1, t / 5);
  const bar = { position: "absolute" as const, backgroundColor: colors.einkInk, borderRadius: t / 2 };
  // V14 (Numérique · « Segments éteints ») : les segments éteints en contour fin, comme sur l'objet
  const off = { position: "absolute" as const, borderWidth: Math.max(1, t / 9), borderColor: colors.einkInk, borderRadius: t / 2 };
  const half = h / 2;
  const segs: [string, object][] = [
    ["a", { left: t / 2 + g, top: 0, width: w - t - 2 * g, height: t }],
    ["g", { left: t / 2 + g, top: half - t / 2, width: w - t - 2 * g, height: t }],
    ["d", { left: t / 2 + g, top: h - t, width: w - t - 2 * g, height: t }],
    ["f", { left: 0, top: t / 2 + g, width: t, height: half - t / 2 - 2 * g }],
    ["b", { left: w - t, top: t / 2 + g, width: t, height: half - t / 2 - 2 * g }],
    ["e", { left: 0, top: half + g, width: t, height: half - t / 2 - 2 * g }],
    ["c", { left: w - t, top: half + g, width: t, height: half - t / 2 - 2 * g }],
  ];
  return (
    <View style={{ width: w, height: h }}>
      {segs.map(([k, st]) => (on.includes(k) ? <View key={k} style={[bar, st]} /> : ghost && w > t ? <View key={k} style={[off, st]} /> : null))}
    </View>
  );
}

// Le « 1 » n'occupe que la largeur d'un trait (comme sur l'objet) : l'heure reste visuellement centrée.
export function SevenSegTime({ hour, minute, w, h, t, zero = true, sep = "colon", ghost = false }: { hour: number; minute: number; w: number; h: number; t: number; zero?: boolean; sep?: "colon" | "dot" | "none"; ghost?: boolean }) {
  const { colors } = useTheme();
  const gap = t <= 3 ? 9 : t + 3;
  const dot = { width: t, height: t, backgroundColor: colors.einkInk };
  const digits = [Math.floor(hour / 10), hour % 10, Math.floor(minute / 10), minute % 10];
  const first = !zero && hour < 10 ? 1 : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap }} accessibilityLabel={hm(hour, minute)}>
      {digits.map((d, i) =>
        i < first ? null : (
          <React.Fragment key={i}>
            {i === 2 ? (
              // 10.0 : le séparateur du cadran : deux points, un point au milieu, ou rien (la place reste)
              <View style={{ height: h, width: t, justifyContent: sep === "colon" ? "space-evenly" : "center" }}>
                {sep !== "none" ? <View style={dot} /> : null}
                {sep === "colon" ? <View style={dot} /> : null}
              </View>
            ) : null}
            <Digit n={d} w={d === 1 ? t : w} h={h} t={t} ghost={ghost} />
          </React.Fragment>
        ),
      )}
    </View>
  );
}

// ------------------------------------------------------------------ cadran à aiguilles
// Chaque aiguille / graduation est dans un calque de la taille du cadran, tourné autour de son centre.
function Rotated({ size, deg, children }: { size: number; deg: number; children: React.ReactNode }) {
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: size, height: size, transform: [{ rotate: `${deg}deg` }] }}>
      {children}
    </View>
  );
}

// V14 · Aiguilles (bâtons ou effilées) · Bord (ring : 0 simple, 1 épais, 2 aucun) · Guichet de la date (day)
// les aiguilles effilées (hand() de l'objet), en coordonnées du cadran
function taper(r: number, a: number, len: number, tail: number, w: number) {
  const s = Math.sin(a), co = -Math.cos(a), px = -co, py = s;
  const bx = r - s * tail, by = r - co * tail, tx = r + s * len, ty = r + co * len;
  const hw = w / 2, tw = w / 6;
  return `${bx + px * hw},${by + py * hw} ${bx - px * hw},${by - py * hw} ${tx - px * tw},${ty - py * tw} ${tx + px * tw},${ty + py * tw}`;
}
export function AnalogDial({ hour, minute, r, ticks = "all", numerals = "none", k = 1, batons = false, ring = 2, day = null }: {
  hour: number;
  minute: number;
  r: number;
  ticks?: ClockOptions["ticks"];
  numerals?: ClockOptions["numerals"];
  k?: number; // 10.0 : épaisseur des aiguilles (0,6 fine, 1, 1,5 grasse)
  batons?: boolean;
  ring?: number;
  day?: number | null;
}) {
  const { colors } = useTheme();
  const ink = colors.einkInk;
  const size = 2 * r;
  const f = r / 84; // dessiné pour un cadran de 84 px ; l'aperçu à l'échelle de l'écran (r = 196) agrandit tout
  const hand = (len: number, w: number, tail: number) => ({
    position: "absolute" as const,
    left: r - w / 2,
    top: r - len,
    width: w,
    height: len + tail,
    borderRadius: w / 2,
    backgroundColor: ink,
  });
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${hour} h ${pad(minute)}`}>
      {Array.from({ length: ticks === "none" ? 0 : 60 }).map((_, i) => {
        const major = i % 15 === 0;
        const mid = i % 5 === 0;
        if (ticks === "hours" && !mid) return null;
        const len = major ? r * 0.1 : mid ? r * 0.06 : 1.5 * f;
        const w = (major ? 3 : mid ? 2 : 1.5) * f;
        return (
          <Rotated key={i} size={size} deg={i * 6}>
            <View style={{ position: "absolute", left: r - w / 2, top: 1, width: w, height: len, borderRadius: w / 2, backgroundColor: ink }} />
          </Rotated>
        );
      })}
      {numerals === "none"
        ? null
        : Array.from({ length: 12 }).map((_, k) => {
            const n = k + 1;
            if (numerals === "quarters" && n % 3) return null;
            const rr = r - (ticks === "none" ? 13 : 22) * f;
            const a = (n * Math.PI) / 6;
            const big = n % 3 === 0;
            return (
              <Text
                key={n}
                style={{
                  position: "absolute",
                  width: 24 * f,
                  left: r + Math.sin(a) * rr - 12 * f,
                  top: r - Math.cos(a) * rr - (big ? 7.5 : 5.5) * f,
                  textAlign: "center",
                  fontFamily: big ? inkFonts.bold : inkFonts.regular,
                  fontSize: (big ? 11 : 8) * f,
                  lineHeight: (big ? 15 : 11) * f,
                  color: ink,
                }}
              >
                {n}
              </Text>
            );
          })}
      {ring < 2 ? <View style={{ position: "absolute", left: -(ring ? 7 : 3) * (r / 196), top: -(ring ? 7 : 3) * (r / 196), width: size + 2 * (ring ? 7 : 3) * (r / 196), height: size + 2 * (ring ? 7 : 3) * (r / 196), borderRadius: r + 10, borderWidth: (ring ? 6 : 2) * (r / 196), borderColor: ink }} /> : null}
      {day != null ? (
        <View style={{ position: "absolute", left: r + r * 0.58 - 22 * (r / 196), top: r - 16 * (r / 196), width: 44 * (r / 196), height: 32 * (r / 196), borderWidth: 2 * (r / 196), borderColor: ink, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: inkFonts.bold, fontSize: 18 * (r / 196), lineHeight: 22 * (r / 196), color: ink }}>{day}</Text>
        </View>
      ) : null}
      {batons ? (
        <>
          <Rotated size={size} deg={((hour % 12) + minute / 60) * 30}>
            <View style={{ position: "absolute", left: r - (12 * k * r) / 392, top: r - r * 0.52, width: (12 * k * r) / 196, height: r * 0.52 + (18 * r) / 196, backgroundColor: ink }} />
          </Rotated>
          <Rotated size={size} deg={minute * 6}>
            <View style={{ position: "absolute", left: r - (8 * k * r) / 392, top: r - r * 0.82, width: (8 * k * r) / 196, height: r * 0.82 + (22 * r) / 196, backgroundColor: ink }} />
          </Rotated>
        </>
      ) : (
        <Svg width={size} height={size} style={{ position: "absolute", left: 0, top: 0 }}>
          <Polygon points={taper(r, ((hour % 12) + minute / 60) * (Math.PI / 6), r * 0.52, (18 * r) / 196, (16 * k * r) / 196)} fill={ink} />
          <Polygon points={taper(r, minute * (Math.PI / 30), r * 0.82, (22 * r) / 196, (11 * k * r) / 196)} fill={ink} />
        </Svg>
      )}
      <View style={{ position: "absolute", left: r - 4.5 * f, top: r - 4.5 * f, width: 9 * f, height: 9 * f, borderRadius: 5 * f, backgroundColor: ink }} />
      <View style={{ position: "absolute", left: r - 1.25 * f, top: r - 1.25 * f, width: 2.5 * f, height: 2.5 * f, borderRadius: 2 * f, backgroundColor: colors.einkBg }} />
    </View>
  );
}

// ------------------------------------------------------------------ horloge de gare (comme drawAnalogClock(…, station) sur l'objet)
// Bâtons épais, aiguilles droites avec une petite queue, aucun chiffre. Dimensions de l'objet × r / 196.
function Baton({ size, deg, from, to, w, paper = false }: { size: number; deg: number; from: number; to: number; w: number; paper?: boolean }) {
  const { colors } = useTheme();
  const r = size / 2;
  return (
    <Rotated size={size} deg={deg}>
      <View style={{ position: "absolute", left: r - w / 2, top: r - to, width: w, height: to - from, backgroundColor: paper ? colors.einkBg : colors.einkInk }} />
    </Rotated>
  );
}

// V14 · Aiguilles (x0 : pleines, évidées) · Graduations (x1 : minutes, heures) · Chiffres (x2 : aucun, 12 3 6 9, tous) ·
// Bord (x3 : épais, fin, aucun) · Nom de ta station (x4, avec station)
export function StationDial({ hour, minute, r, k = 1, x = [0, 0, 0, 0, 0], station = null }: { hour: number; minute: number; r: number; k?: number; x?: number[]; station?: string | null }) {
  const { colors } = useTheme();
  const f = r / 196;
  const size = 2 * r;
  const ink = colors.einkInk;
  const ring = x[3] === 0 ? 6 : x[3] === 1 ? 2 : 0;
  const hollow = (deg: number, to: number, w: number) =>
    x[0] === 1 && w > 8 * f ? <Baton size={size} deg={deg} from={18 * f} to={to - 4 * f} w={w - 8 * f} paper /> : null;
  const hA = ((hour % 12) + minute / 60) * 30, mA = minute * 6;
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${hour} h ${pad(minute)}`}>
      {ring ? <View style={{ position: "absolute", left: -(3 + ring) * f, top: -(3 + ring) * f, width: size + 2 * (3 + ring) * f, height: size + 2 * (3 + ring) * f, borderRadius: r + 10, borderWidth: ring * f, borderColor: ink }} /> : null}
      {Array.from({ length: 60 }).map((_, i) =>
        i % 5 === 0 ? <Baton key={i} size={size} deg={i * 6} from={r - 44 * f} to={r - 4 * f} w={13 * f} /> : x[1] === 0 ? <Baton key={i} size={size} deg={i * 6} from={r - 16 * f} to={r - 4 * f} w={5 * f} /> : null,
      )}
      {x[2]
        ? Array.from({ length: 12 }, (_, i) => i + 1).map((n) => {
            if (x[2] === 1 && n % 3) return null;
            const a = (n * Math.PI) / 6, rr = r - 74 * f;
            return (
              <Text key={`n${n}`} style={{ position: "absolute", left: r + Math.sin(a) * rr - 20 * f, top: r - Math.cos(a) * rr - 15 * f, width: 40 * f, textAlign: "center", fontFamily: inkFonts.bold, fontSize: 26 * f, lineHeight: 30 * f, color: ink }}>
                {n}
              </Text>
            );
          })
        : null}
      {x[4] === 0 && station ? (
        <Text numberOfLines={1} style={{ position: "absolute", left: 0, width: size, top: r + r * 0.4 - 16 * f, textAlign: "center", fontFamily: inkFonts.bold, fontSize: 16 * f, lineHeight: 20 * f, color: ink }}>
          {station.toUpperCase()}
        </Text>
      ) : null}
      <Baton size={size} deg={hA} from={-36 * f} to={r * 0.62} w={24 * f * k} />
      <Baton size={size} deg={mA} from={-46 * f} to={r * 0.92} w={17 * f * k} />
      {hollow(hA, r * 0.62, 24 * f * k)}
      {hollow(mA, r * 0.92, 17 * f * k)}
      <View style={{ position: "absolute", left: r - 9 * f, top: r - 9 * f, width: 18 * f, height: 18 * f, borderRadius: 9 * f, backgroundColor: colors.einkInk }} />
    </View>
  );
}

// ------------------------------------------------------------------ 10.0 · Épuré (comme drawEpureClock sur l'objet)
// Un cercle de 3 px, un seul repère à midi, deux aiguilles droites aux bouts arrondis. Dimensions de l'objet × r / 200.
// V14 · Cercle (x0 : fin, épais, aucun) · Repère de midi (x1 : aucun, un trait, un point) · Aiguilles (x2 : fines,
// normales, épaisses ; remplace k) · Point au centre (x4)
export function EpureDial({ hour, minute, r, k = 1, x = null }: { hour: number; minute: number; r: number; k?: number; x?: number[] | null }) {
  if (x) k = x[2] === 0 ? 0.6 : x[2] === 2 ? 1.5 : 1;
  const { colors } = useTheme();
  const ink = colors.einkInk;
  const size = 2 * r;
  const wh = 14 * k * (r / 200), wm = 9 * k * (r / 200);
  const bar = (deg: number, len: number, w: number) => (
    <Rotated size={size} deg={deg}>
      <View style={{ position: "absolute", left: r - w / 2, top: r - len - w / 2, width: w, height: len + w, borderRadius: w / 2, backgroundColor: ink }} />
    </Rotated>
  );
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`${hour} h ${pad(minute)}`}>
      {!x || x[0] < 2 ? <View style={{ position: "absolute", left: 0, top: 0, width: size, height: size, borderRadius: r, borderWidth: (!x ? 3 : x[0] === 1 ? 6 : 2) * (r / 200), borderColor: ink }} /> : null}
      {!x || x[1] === 1 ? (
        <Rotated size={size} deg={0}>
          <View style={{ position: "absolute", left: r - 4 * (r / 200), top: 10 * (r / 200), width: 8 * (r / 200), height: 26 * (r / 200), backgroundColor: ink }} />
        </Rotated>
      ) : x[1] === 2 ? (
        <View style={{ position: "absolute", left: r - 7 * (r / 200), top: 15 * (r / 200), width: 14 * (r / 200), height: 14 * (r / 200), borderRadius: 7 * (r / 200), backgroundColor: ink }} />
      ) : null}
      {bar(((hour % 12) + minute / 60) * 30, r * 0.5, wh)}
      {bar(minute * 6, r * 0.8, wm)}
      {!x || x[4] === 0 ? (
        <View style={{ position: "absolute", left: r - (wh / 2 + 5), top: r - (wh / 2 + 5), width: wh + 10, height: wh + 10, borderRadius: wh / 2 + 5, backgroundColor: ink }} />
      ) : null}
    </View>
  );
}

// ------------------------------------------------------------------ palettes (comme drawFlipClock sur l'objet)
// Chaque chiffre sur sa plaque noire fendue en son milieu, deux points entre les heures et les minutes.
function FlipClock({ hour, minute, date, alarm }: { hour: number; minute: number; date?: string; alarm?: string }) {
  const { colors } = useTheme();
  const f = 345 / 800;
  const cw = 160 * f, ch = 228 * f, gap = 12 * f, mid = 44 * f;
  const dg = [Math.floor(hour / 10), hour % 10, Math.floor(minute / 10), minute % 10];
  const card = (n: number, i: number) => (
    <View key={i} style={{ width: cw, height: ch, borderRadius: 16 * f, backgroundColor: colors.einkInk, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
      <Text style={{ fontFamily: "Inter-Bold", fontSize: 80, lineHeight: 92, letterSpacing: -2, color: colors.einkBg, includeFontPadding: false }}>{n}</Text>
      <View style={{ position: "absolute", left: 0, right: 0, top: ch / 2 - 2 * f, height: 4 * f, backgroundColor: colors.einkBg }} />
      <View style={{ position: "absolute", left: -3 * f, top: ch / 2 - 9 * f, width: 6 * f, height: 18 * f, backgroundColor: colors.einkBg }} />
      <View style={{ position: "absolute", right: -3 * f, top: ch / 2 - 9 * f, width: 6 * f, height: 18 * f, backgroundColor: colors.einkBg }} />
    </View>
  );
  const dot = { width: 14 * f, height: 14 * f, borderRadius: 7 * f, backgroundColor: colors.einkInk };
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }} testID="eink-clock-flip">
      <View style={{ flexDirection: "row", alignItems: "center", gap }}>
        {card(dg[0], 0)}
        {card(dg[1], 1)}
        <View style={{ width: mid - 2 * gap, alignItems: "center", gap: 72 * f - 14 * f }}>
          <View style={dot} />
          <View style={dot} />
        </View>
        {card(dg[2], 2)}
        {card(dg[3], 3)}
      </View>
      {date ? <Text style={{ marginTop: 10, fontFamily: inkFonts.regular, fontSize: 16, color: colors.einkInk }}>{date}</Text> : null}
      {alarm ? <Text style={{ marginTop: 4, fontFamily: inkFonts.regular, fontSize: 11, color: colors.einkInk }}>{alarm}</Text> : null}
    </View>
  );
}

// ------------------------------------------------------------------ grille de lettres (même grille que logic.h)
export const GRID_ROWS = ["ILAESTBDEUX", "QUATRETROIS", "NEUFUNESEPT", "HUITSIXCINQ", "DIXMIDIONZE", "MINUITXEPLA", "HEURESMOINS", "LEETQUARTKO", "VINGT-CINQU", "ETDEMIEDIXP"];

// Mots allumés [ligne, colonne, longueur], dans l'ordre de lecture (comme gridWords() sur l'objet)
export function gridWords(hour: number, minute: number): [number, number, number][] {
  const out: [number, number, number][] = [[0, 0, 2], [0, 3, 3]];
  let m5 = Math.floor((minute + 2) / 5) * 5;
  let h = hour;
  if (m5 === 60) {
    m5 = 0;
    h = (h + 1) % 24;
  }
  const before = m5 > 30;
  if (before) h = (h + 1) % 24;
  const HOURS: [number, number, number][] = [[0, 0, 0], [2, 4, 3], [0, 7, 4], [1, 6, 5], [1, 0, 6], [3, 7, 4], [3, 4, 3], [2, 7, 4], [3, 0, 4], [2, 0, 4], [4, 0, 3], [4, 7, 4]];
  const noon = h === 0 || h === 12;
  if (h === 0) out.push([5, 0, 6]);
  else if (h === 12) out.push([4, 3, 4]);
  else {
    out.push(HOURS[h % 12], [6, 0, h % 12 === 1 ? 5 : 6]); // HEURE(S), d'un seul tenant
  }
  const k = before ? 60 - m5 : m5;
  if (before) out.push([6, 6, 5]);
  if (k === 15) out.push(before ? [7, 0, 2] : [7, 2, 2], [7, 4, 5]);
  else if (k === 30) out.push([9, 0, 2], [9, 2, noon ? 4 : 5]);
  else if (k === 5) out.push([8, 6, 4]);
  else if (k === 10) out.push([9, 7, 3]);
  else if (k === 20) out.push([8, 0, 5]);
  else if (k === 25) out.push([8, 0, 10]);
  return out;
}

function GridClock({ hour, minute }: { hour: number; minute: number }) {
  const { colors } = useTheme();
  const words = gridWords(hour, minute);
  const lit = new Set(words.flatMap(([r, c, n]) => Array.from({ length: n }, (_, i) => `${r}:${c + i}`)));
  const DX = 25.5, DY = 16.6, X0 = 30, Y0 = 13; // dans la zone utile de l'aperçu (comme l'objet : 60 × 39 px)
  return (
    <View style={{ flex: 1 }} testID="eink-clock-grid">
      {words.map(([r, c, n], i) => (
        <View
          key={i}
          style={{ position: "absolute", left: X0 + c * DX - 11, top: Y0 + r * DY - 7, width: (n - 1) * DX + 22, height: 14, borderRadius: 7, backgroundColor: colors.einkInk }}
        />
      ))}
      {GRID_ROWS.flatMap((row, r) =>
        row.split("").map((ch, c) => {
          const on = lit.has(`${r}:${c}`);
          return (
            <Text
              key={`${r}:${c}`}
              style={{
                position: "absolute",
                left: X0 + c * DX - 8,
                top: Y0 + r * DY - (on ? 6 : 5),
                width: 16,
                textAlign: "center",
                fontFamily: on ? inkFonts.bold : inkFonts.regular,
                fontSize: on ? 8.5 : 6.5,
                lineHeight: on ? 12 : 10,
                color: on ? colors.einkBg : colors.einkInk,
              }}
            >
              {ch}
            </Text>
          );
        }),
      )}
    </View>
  );
}

// ------------------------------------------------------------------ batterie (coin en haut à droite)
export type BatteryShape = "barres" | "jauge" | "chiffres" | "anneau";
// Icône de batterie, dans la forme choisie (même dessin que drawBattery de l'objet). k : échelle (1 = aperçu de l'écran)
export function BatteryIcon({ level, shape = "barres", percent, color, paper, k = 1 }: { level: number; shape?: BatteryShape; percent?: boolean; color: string; paper: string; k?: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  const bars = Math.min(5, Math.round(pct / 20));
  const label = percent && shape !== "chiffres" ? (
    <Text style={{ fontFamily: inkFonts.bold, fontSize: 6.5 * k, color, marginRight: 3 * k }}>{pct} %</Text>
  ) : null;
  if (shape === "anneau") {
    const r = 4.5 * k;
    const n = Math.round((pct / 100) * 24);
    return (
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {label}
        <View style={{ width: 2 * r + 2 * k, height: 2 * r + 2 * k }}>
          <View style={{ position: "absolute", left: k, top: k, width: 2 * r, height: 2 * r, borderRadius: r, borderWidth: 0.5 * k, borderColor: color }} />
          {Array.from({ length: n }).map((_, i) => {
            const a = (i / 24) * 2 * Math.PI - Math.PI / 2;
            return <View key={i} style={{ position: "absolute", left: r + k + Math.cos(a) * r * 0.78 - 0.9 * k, top: r + k + Math.sin(a) * r * 0.78 - 0.9 * k, width: 1.8 * k, height: 1.8 * k, borderRadius: k, backgroundColor: color }} />;
          })}
        </View>
      </View>
    );
  }
  if (shape === "chiffres")
    return (
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ width: 17 * k, height: 8.5 * k, borderRadius: 2.2 * k, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: inkFonts.bold, fontSize: 6 * k, color: paper, includeFontPadding: false }}>{pct}</Text>
        </View>
        <View style={{ width: 1.3 * k, height: 3 * k, backgroundColor: color, marginLeft: 0.3 * k }} />
      </View>
    );
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {label}
      <View style={{ width: 15 * k, height: 7 * k, borderWidth: k, borderRadius: k, borderColor: color, flexDirection: "row", gap: k, padding: k }}>
        {shape === "jauge" ? (
          <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color }} />
        ) : (
          Array.from({ length: bars }).map((_, i) => <View key={i} style={{ width: 1.6 * k, height: "100%", backgroundColor: color }} />)
        )}
      </View>
      <View style={{ width: 1.5 * k, height: 3 * k, marginLeft: 0, backgroundColor: color }} />
    </View>
  );
}

export function EinkBattery({ level, shape, percent }: { level: number; shape?: BatteryShape; percent?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.battery} testID="eink-battery" accessibilityLabel={`Batterie ${level} %`}>
      <BatteryIcon level={level} shape={shape} percent={percent} color={colors.einkInk} paper={colors.einkBg} />
    </View>
  );
}

// Phase de la lune, en haut à droite du calendrier (comme drawMoon de l'objet, en plus simple)
function Moon({ index, illumination }: { index: number; illumination: number }) {
  const { colors } = useTheme();
  const r = 9.5;
  const dark = index === 0 ? 1 : index === 4 ? 0 : 1 - illumination;
  const waxing = index < 4;
  return (
    <View style={{ position: "absolute", top: 18, right: 6, width: r * 2, height: r * 2, borderRadius: r, borderWidth: 1, borderColor: colors.einkInk, overflow: "hidden" }} testID="eink-moon">
      <View style={{ position: "absolute", top: 0, bottom: 0, [waxing ? "left" : "right"]: 0, width: `${Math.round(dark * 100)}%`, backgroundColor: colors.einkInk }} />
    </View>
  );
}

// ------------------------------------------------------------------ les 9 écrans horloge
export function EinkClockScreen({ style, data, options }: { style: ClockStyle; data: ClockData; options?: ClockOptions }) {
  const s = useStyles();
  const { colors } = useTheme();
  const o = { ...DEFAULT_CLOCK_OPTIONS, ...(options ?? {}) };
  const date = `${DAYS[data.weekday]} ${data.day} ${MONTHS[data.month]}`;
  const al = o.show_alarm ? alarmLine(data.alarm) : "";
  const wx = o.show_weather && data.weather?.now != null ? `${data.weather.now}°` : "";
  const sun = o.show_sun && data.sun ? `Soleil ${data.sun.rise} · ${data.sun.set}` : "";
  const info = [o.show_date ? date : "", wx, sun].filter(Boolean).join("  ·  ");

  if (style === "words") {
    const [hours, mins] = frenchTime(data.hour, data.minute);
    const foot = [info, al].filter(Boolean).join("  ·  ");
    return (
      <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]} testID="eink-clock-words">
        <Text style={s.small}>il est</Text>
        <Text style={s.words}>{hours}</Text>
        <Text style={s.words}>{mins}</Text>
        {foot ? <Text style={[s.small, { position: "absolute", bottom: 0 }]}>{foot}</Text> : null}
      </View>
    );
  }

  if (style === "grid") return <GridClock hour={data.hour} minute={data.minute} />;

  if (style === "calendar") {
    return (
      <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]} testID="eink-clock-calendar">
        <Text style={s.dateBig}>{DAYS[data.weekday][0].toUpperCase() + DAYS[data.weekday].slice(1)}</Text>
        <Text style={s.calDay}>{data.day}</Text>
        <Text style={s.dateBig}>{MONTHS[data.month]}</Text>
        <Text style={[s.calTime, { marginTop: 14 }]}>
          {data.hour}:{pad(data.minute)}
        </Text>
        {al ? <Text style={[s.small, { marginTop: 2 }]}>{al}</Text> : null}
        {o.show_moon !== false && data.moon ? <Moon index={data.moon.index} illumination={data.moon.illumination} /> : null}
      </View>
    );
  }

  if (style === "flip") return <FlipClock hour={data.hour} minute={data.minute} date={o.show_date ? date : undefined} alarm={al || undefined} />;

  const side = o.show_date || !!wx || !!al;
  if (style === "analog" || style === "station")
    return (
      <View style={[s.analog, !side && { justifyContent: "center", paddingLeft: 0 }]} testID={`eink-clock-${style}`}>
        {style === "station" ? <StationDial hour={data.hour} minute={data.minute} r={84} /> : <AnalogDial hour={data.hour} minute={data.minute} r={84} ticks={o.ticks} numerals={o.numerals} />}
        <View style={{ gap: 2 }}>
          {o.show_date ? (
            <>
              <Text style={s.dayBig}>{DAYS[data.weekday][0].toUpperCase() + DAYS[data.weekday].slice(1)}</Text>
              <Text style={s.dateBig}>
                {data.day} {MONTHS[data.month]}
              </Text>
            </>
          ) : null}
          {wx ? <Text style={[s.small, { marginTop: 8 }]}>{wx}</Text> : null}
          {al ? <Text style={[s.small, { marginTop: 8 }]}>{al}</Text> : null}
        </View>
      </View>
    );

  if (style === "alarm") {
    // Comme l'écran Transport : sous le trait, le réveil à gauche et la météo du jour à droite
    const a = data.alarm;
    const on = !!a?.enabled && !!a.days.length;
    const shown = a?.adjusted?.time ?? a?.time ?? "07:00";
    const [ah, am] = shown.split(":").map(Number);
    return (
      <View style={s.fill} testID="eink-clock-alarm">
        <View style={{ alignItems: "center", marginTop: 6 }}>
          <SevenSegTime hour={data.hour} minute={data.minute} w={34} h={66} t={o.digits === "thin" ? 2 : 5} zero={o.leading_zero} />
          <Text style={[s.small, { marginTop: 8 }]}>{date}</Text>
        </View>
        <View style={[s.chevetRule, { backgroundColor: colors.einkInk }]} />
        <View style={s.chevetFoot}>
          <Text style={s.chevetLabel}>
            {on ? (a?.adjusted ? "Réveil avancé " : "Réveil ") : "Pas de réveil"}
            {on ? <Text style={s.alarmTime}>{hm(ah, am)}</Text> : null}
          </Text>
          {data.weather ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Lucide name={ICON[data.weather.icon] ?? "sun"} size={13} color={colors.einkInk} />
              <Text style={s.alarmTime}>
                {data.weather.min}° / {data.weather.max}°
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  if (style === "classic")
    return (
      <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]} testID="eink-clock-classic">
        <Text style={s.classic}>
          {o.leading_zero ? pad(data.hour) : data.hour}:{pad(data.minute)}
        </Text>
        {info ? <Text style={[s.dateBig, { marginTop: 2 }]}>{info}</Text> : null}
        {al ? <Text style={[s.small, { marginTop: 6 }]}>{al}</Text> : null}
      </View>
    );

  return (
    <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]} testID="eink-clock-digital">
      <SevenSegTime hour={data.hour} minute={data.minute} w={50} h={100} t={o.digits === "thin" ? 2.5 : 7} zero={o.leading_zero} />
      {info ? <Text style={[s.dateBig, { marginTop: 14 }]}>{info}</Text> : null}
      {al ? <Text style={[s.small, { marginTop: 6 }]}>{al}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  fill: { flex: 1 },
  analog: { flex: 1, flexDirection: "row", alignItems: "center", gap: 24, paddingLeft: 4 },
  dayBig: { fontFamily: inkFonts.bold, fontSize: 18, color: c.einkInk },
  words: { fontFamily: inkFonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -1, color: c.einkInk },
  dateBig: { fontFamily: inkFonts.regular, fontSize: 16, color: c.einkInk },
  classic: { fontFamily: inkFonts.bold, fontSize: 104, lineHeight: 112, letterSpacing: -6, color: c.einkInk },
  calDay: { fontFamily: inkFonts.bold, fontSize: 52, lineHeight: 58, letterSpacing: -2, color: c.einkInk },
  chevetRule: { position: "absolute", left: 2, right: 2, bottom: 26, height: 1 },
  chevetFoot: { position: "absolute", left: 2, right: 2, bottom: 2, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  chevetLabel: { fontFamily: inkFonts.regular, fontSize: 11, color: c.einkInk },
  calTime: { fontFamily: inkFonts.bold, fontSize: 20, lineHeight: 24, color: c.einkInk },
  small: { fontFamily: inkFonts.regular, fontSize: 11, color: c.einkInk },
  alarmTime: { fontFamily: inkFonts.bold, fontSize: 16, color: c.einkInk },
  battery: { position: "absolute", top: 4, right: 14, flexDirection: "row", alignItems: "center", gap: 4 },
  batteryBody: { width: 15, height: 7, borderWidth: 1, borderRadius: 1, flexDirection: "row", gap: 1, padding: 1 },
  batteryBar: { width: 1.6, height: "100%" },
  batteryTip: { width: 1.5, height: 3, marginLeft: -3 },
}));
