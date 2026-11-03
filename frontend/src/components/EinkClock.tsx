// Aperçu des écrans horloge de l'objet (mêmes mises en page que esp32/metro_display/clock_alarm.h),
// dessinés uniquement avec des View : aucune dépendance graphique supplémentaire.
// Toutes les mesures sont dans l'espace de dessin de l'aperçu (345 × 207), mis à l'échelle par le parent.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import { Alarm, ClockOptions, ClockStyle, DAY_LETTERS, DEFAULT_CLOCK_OPTIONS } from "@/src/api";
import { fonts, makeStyles, useTheme } from "@/src/theme";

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

function alarmLine(a?: Alarm | null) {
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

function Digit({ n, w, h, t }: { n: number; w: number; h: number; t: number }) {
  const { colors } = useTheme();
  const on = SEG[n] ?? "";
  const g = Math.max(1, t / 5);
  const bar = { position: "absolute" as const, backgroundColor: colors.einkInk, borderRadius: t / 2 };
  const half = h / 2;
  return (
    <View style={{ width: w, height: h }}>
      {on.includes("a") ? <View style={[bar, { left: t / 2 + g, top: 0, width: w - t - 2 * g, height: t }]} /> : null}
      {on.includes("g") ? <View style={[bar, { left: t / 2 + g, top: half - t / 2, width: w - t - 2 * g, height: t }]} /> : null}
      {on.includes("d") ? <View style={[bar, { left: t / 2 + g, top: h - t, width: w - t - 2 * g, height: t }]} /> : null}
      {on.includes("f") ? <View style={[bar, { left: 0, top: t / 2 + g, width: t, height: half - t / 2 - 2 * g }]} /> : null}
      {on.includes("b") ? <View style={[bar, { left: w - t, top: t / 2 + g, width: t, height: half - t / 2 - 2 * g }]} /> : null}
      {on.includes("e") ? <View style={[bar, { left: 0, top: half + g, width: t, height: half - t / 2 - 2 * g }]} /> : null}
      {on.includes("c") ? <View style={[bar, { left: w - t, top: half + g, width: t, height: half - t / 2 - 2 * g }]} /> : null}
    </View>
  );
}

export function SevenSegTime({ hour, minute, w, h, t }: { hour: number; minute: number; w: number; h: number; t: number }) {
  const { colors } = useTheme();
  const gap = t <= 3 ? 9 : t + 3;
  const dot = { width: t, height: t, backgroundColor: colors.einkInk };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap }} accessibilityLabel={hm(hour, minute)}>
      <Digit n={Math.floor(hour / 10)} w={w} h={h} t={t} />
      <Digit n={hour % 10} w={w} h={h} t={t} />
      <View style={{ height: h, justifyContent: "space-evenly" }}>
        <View style={dot} />
        <View style={dot} />
      </View>
      <Digit n={Math.floor(minute / 10)} w={w} h={h} t={t} />
      <Digit n={minute % 10} w={w} h={h} t={t} />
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

export function AnalogDial({ hour, minute, r, ticks = "all" }: { hour: number; minute: number; r: number; ticks?: ClockOptions["ticks"] }) {
  const { colors } = useTheme();
  const ink = colors.einkInk;
  const size = 2 * r;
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
        const len = major ? r * 0.1 : mid ? r * 0.06 : 1.5;
        const w = major ? 3 : mid ? 2 : 1.5;
        return (
          <Rotated key={i} size={size} deg={i * 6}>
            <View style={{ position: "absolute", left: r - w / 2, top: 1, width: w, height: len, borderRadius: w / 2, backgroundColor: ink }} />
          </Rotated>
        );
      })}
      <Rotated size={size} deg={((hour % 12) + minute / 60) * 30}>
        <View style={hand(r * 0.52, 6, 7)} />
      </Rotated>
      <Rotated size={size} deg={minute * 6}>
        <View style={hand(r * 0.82, 4, 8)} />
      </Rotated>
      <View style={{ position: "absolute", left: r - 4.5, top: r - 4.5, width: 9, height: 9, borderRadius: 5, backgroundColor: ink }} />
      <View style={{ position: "absolute", left: r - 1.25, top: r - 1.25, width: 2.5, height: 2.5, borderRadius: 2, backgroundColor: colors.einkBg }} />
    </View>
  );
}

// ------------------------------------------------------------------ batterie (coin en haut à droite)
export function EinkBattery({ level }: { level: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const bars = Math.min(5, Math.round(Math.max(0, Math.min(100, level)) / 20));
  const low = level <= 20;
  return (
    <View style={s.battery} testID="eink-battery" accessibilityLabel={`Batterie ${level} %`}>
      {low ? <Text style={s.batteryText}>Batterie faible · {level} %</Text> : null}
      <View style={[s.batteryBody, { borderColor: colors.einkInk }]}>
        {Array.from({ length: bars }).map((_, i) => (
          <View key={i} style={[s.batteryBar, { backgroundColor: colors.einkInk }]} />
        ))}
      </View>
      <View style={[s.batteryTip, { backgroundColor: colors.einkInk }]} />
    </View>
  );
}

// ------------------------------------------------------------------ les 4 écrans horloge
export function EinkClockScreen({ style, data, options }: { style: ClockStyle; data: ClockData; options?: ClockOptions }) {
  const s = useStyles();
  const { colors } = useTheme();
  const o = { ...DEFAULT_CLOCK_OPTIONS, ...(options ?? {}) };
  const date = `${DAYS[data.weekday]} ${data.day} ${MONTHS[data.month]}`;
  const al = o.show_alarm ? alarmLine(data.alarm) : "";
  const wx = o.show_weather && data.weather?.now != null ? `${data.weather.now}°` : "";
  const info = [o.show_date ? date : "", wx].filter(Boolean).join("  ·  ");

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

  if (style === "analog")
    return (
      <View style={s.analog} testID="eink-clock-analog">
        <AnalogDial hour={data.hour} minute={data.minute} r={84} ticks={o.ticks} />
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
    const a = data.alarm;
    const on = !!a?.enabled && !!a.days.length;
    const shown = a?.adjusted?.time ?? a?.time ?? "07:00";
    const [ah, am] = shown.split(":").map(Number);
    return (
      <View style={s.fill} testID="eink-clock-alarm">
        <View style={{ alignItems: "center", marginTop: 6 }}>
          <SevenSegTime hour={data.hour} minute={data.minute} w={34} h={66} t={o.digits === "thin" ? 2 : 5} />
          {o.show_date ? <Text style={[s.small, { marginTop: 6 }]}>{date}</Text> : null}
        </View>
        <View style={s.alarmRow}>
          <View style={{ gap: 1 }}>
            <Text style={s.label}>Réveil</Text>
            <Text style={s.alarmTime}>{on ? hm(ah, am) : "Désactivé"}</Text>
            {on ? <Text style={s.label}>{countdown(a?.next_in_minutes)}{a?.adjusted ? " · avancé" : ""}</Text> : null}
            <View style={s.days}>
              {DAY_LETTERS.map((l, i) => (
                <View key={i} style={{ alignItems: "center", gap: 2 }}>
                  <Text style={s.dayLetter}>{l}</Text>
                  <View style={[s.dayDot, { borderColor: colors.einkInk }, on && a?.days.includes(i) ? { backgroundColor: colors.einkInk } : null]} />
                </View>
              ))}
            </View>
          </View>
          {data.weather ? (
            <View style={{ gap: 1 }}>
              <Text style={s.label}>Aujourd’hui</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Lucide name={ICON[data.weather.icon] ?? "sun"} size={14} color={colors.einkInk} />
                <Text style={s.alarmTime}>
                  {data.weather.min}° / {data.weather.max}°
                </Text>
              </View>
              {data.weather.now != null ? <Text style={s.label}>Maintenant {data.weather.now}°</Text> : null}
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <View style={[s.fill, { alignItems: "center", justifyContent: "center" }]} testID="eink-clock-digital">
      <SevenSegTime hour={data.hour} minute={data.minute} w={50} h={100} t={o.digits === "thin" ? 2.5 : 7} />
      {info ? <Text style={[s.dateBig, { marginTop: 14 }]}>{info}</Text> : null}
      {al ? <Text style={[s.small, { marginTop: 6 }]}>{al}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  fill: { flex: 1 },
  analog: { flex: 1, flexDirection: "row", alignItems: "center", gap: 24, paddingLeft: 4 },
  dayBig: { fontFamily: fonts.bold, fontSize: 18, color: c.einkInk },
  words: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -1, color: c.einkInk },
  dateBig: { fontFamily: fonts.regular, fontSize: 16, color: c.einkInk },
  small: { fontFamily: fonts.regular, fontSize: 11, color: c.einkInk },
  label: { fontFamily: fonts.regular, fontSize: 9, color: c.einkInk },
  alarmRow: { flexDirection: "row", justifyContent: "space-around", marginTop: 10 },
  alarmTime: { fontFamily: fonts.bold, fontSize: 16, color: c.einkInk },
  days: { flexDirection: "row", gap: 5, marginTop: 4 },
  dayLetter: { fontFamily: fonts.regular, fontSize: 8, color: c.einkInk },
  dayDot: { width: 5, height: 5, borderRadius: 3, borderWidth: 1 },
  battery: { position: "absolute", top: 4, right: 14, flexDirection: "row", alignItems: "center", gap: 4 },
  batteryText: { fontFamily: fonts.regular, fontSize: 8, color: c.einkInk },
  batteryBody: { width: 15, height: 7, borderWidth: 1, borderRadius: 1, flexDirection: "row", gap: 1, padding: 1 },
  batteryBar: { width: 1.6, height: "100%" },
  batteryTip: { width: 1.5, height: 3, marginLeft: -3 },
}));
