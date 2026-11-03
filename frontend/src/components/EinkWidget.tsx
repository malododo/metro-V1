// Aperçu d'un widget sur l'écran e-ink. Chaque widget s'adapte au format de sa case, comme sur l'objet
// (widgets_minimal.h) : bandeau (une ligne), petit, large, haut, grand. Peu de texte : l'essentiel, en grand.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import { MODE_WORD, ResolvedWidget, TransitEntry, TransitMode, WIDGET_META, WidgetFormat } from "@/src/api";
import { SevenSegTime } from "@/src/components/EinkClock";
import { LineBadge } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const ICON: Record<string, any> = {
  sun: "sun",
  "cloud-sun": "cloud-sun",
  cloud: "cloud",
  fog: "cloud-fog",
  rain: "cloud-rain",
  snow: "cloud-snow",
  storm: "cloud-lightning",
};

function leaveText(m?: number | null) {
  if (m == null) return "";
  return m <= 0 ? "Partez maintenant" : `Partir dans ${m} min`;
}

const okEntry = (e: TransitEntry) => e.state === "ok" && e.minutes != null;
const caption = (e: TransitEntry) => (!okEntry(e) ? "Aucun départ" : e.leave != null ? leaveText(e.leave) : (e.time ?? ""));

export function EinkWidget({ w, fmt, alignRight, compact }: { w: ResolvedWidget; fmt: WidgetFormat; alignRight?: boolean; compact?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const d = w.data;
  if (!d)
    return (
      <View style={s.center}>
        <Lucide name={WIDGET_META[w.type].icon} size={14} color={colors.einkInk} />
        <Text style={s.small}>{WIDGET_META[w.type].label}</Text>
      </View>
    );
  switch (w.type) {
    case "transit":
      return <TransitFmt entries={d.entries ?? []} fmt={fmt} compact={compact} />;
    case "next": {
      const mode = (d.line?.mode ?? d.mode ?? "metro") as TransitMode;
      const cap = d.minutes == null ? "Aucun départ" : d.leave != null ? leaveText(d.leave) : (d.time ?? "");
      if (fmt === "strip")
        return (
          <View style={s.strip}>
            {d.line ? <LineBadge line={d.line} mono /> : null}
            <Text style={s.stripText} numberOfLines={1}>
              {d.minutes != null ? `${d.minutes} min · ${cap}` : cap}
            </Text>
          </View>
        );
      return <StopBox fmt={fmt} line={d.line} title={`Prochain ${MODE_WORD[mode]}`} minutes={d.minutes} caption={cap} following={fmt === "large" ? d.following : undefined} />;
    }
    case "clock":
      return <ClockFmt d={d} fmt={fmt} />;
    case "weather":
      return <WeatherFmt d={d} fmt={fmt} alignRight={alignRight} />;
    case "alerts": {
      const a = d.items?.[0];
      const head = a ? `${a.kind === "travaux" ? "Travaux" : "Perturbation"}${a.line_labels?.length ? ` · ${a.line_labels[0]}` : ""}` : "Trafic normal";
      if (fmt === "strip")
        return (
          <View style={s.strip} testID="eink-alerts">
            {a ? <Lucide name="triangle-alert" size={11} color={colors.einkInk} /> : null}
            <Text style={a ? s.small : s.small} numberOfLines={1}>
              {a ? `${head} · ${a.text}` : head}
            </Text>
          </View>
        );
      return (
        <View style={{ flex: 1, gap: 3 }} testID="eink-alerts">
          <Text style={s.title} numberOfLines={1}>
            {head}
          </Text>
          {a ? (
            <Text style={s.small} numberOfLines={fmt === "small" || fmt === "wide" ? 3 : 9}>
              {a.text}
            </Text>
          ) : null}
        </View>
      );
    }
    case "velib":
      return <VelibFmt d={d} fmt={fmt} />;
    case "text":
      return (
        <View style={{ flex: 1, justifyContent: fmt === "strip" ? "flex-end" : "center" }}>
          <Text style={fmt === "strip" ? s.stripText : [s.title, { fontSize: fmt === "large" ? 18 : 13, lineHeight: fmt === "large" ? 24 : 17 }]} numberOfLines={fmt === "strip" ? 1 : 5}>
            {d.text}
          </Text>
        </View>
      );
    default: {
      // anciens widgets (station, départ, départs suivants) : une ligne claire
      const t = w.type === "station" ? d.station : w.type === "leave" ? leaveText(d.minutes) : `Puis ${(d.times ?? []).join(" · ")}`;
      return (
        <View style={[s.strip, fmt !== "strip" && { alignItems: "center" }]}>
          {w.type === "station" && d.line ? <LineBadge line={d.line} mono /> : null}
          <Text style={fmt === "strip" ? s.stripText : s.title} numberOfLines={1}>
            {t}
          </Text>
        </View>
      );
    }
  }
}

// Un arrêt dans une case : pastille + nom en haut, minutes en grand, une info discrète
function StopBox({ fmt, line, title, minutes, caption: cap, following }: {
  fmt: WidgetFormat;
  line?: any;
  title: string;
  minutes?: number | null;
  caption: string;
  following?: string[];
}) {
  const s = useStyles();
  const big = fmt === "large" ? 52 : fmt === "tall" ? 34 : 24;
  const roomy = fmt === "large" || fmt === "tall";
  return (
    <View style={{ flex: 1, justifyContent: roomy ? "space-around" : "center", gap: roomy ? 0 : 6 }}>
      <View style={s.row}>
        {line ? <LineBadge line={line} mono /> : null}
        <Text style={[s.title, !roomy && { fontSize: 10 }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={roomy ? undefined : [s.row, { alignItems: "flex-end", justifyContent: "space-between" }]}>
        <Text style={[s.huge, { fontSize: big, lineHeight: big + 4 }]} numberOfLines={1}>
          {minutes ?? "–"}
          {minutes != null ? <Text style={[s.unit, !roomy && { fontSize: 10 }]}> min</Text> : null}
        </Text>
        <Text style={[s.small, roomy ? null : { marginBottom: 3, flexShrink: 1 }]} numberOfLines={1}>
          {cap}
          {following?.length ? `   ·   puis ${following.join(", ")}` : ""}
        </Text>
      </View>
    </View>
  );
}

function TransitFmt({ entries, fmt, compact }: { entries: TransitEntry[]; fmt: WidgetFormat; compact?: boolean }) {
  const s = useStyles();
  if (!entries.length)
    return (
      <View style={s.center}>
        <Text style={s.small}>Aucun transport choisi</Text>
      </View>
    );
  if (fmt === "large") return <TransitBoard entries={entries} compact={compact} />;
  if (fmt === "strip")
    return (
      <View style={[s.strip, { gap: 14 }]}>
        {entries.slice(0, 2).map((e) => (
          <View key={e.id} style={s.row}>
            <LineBadge line={e.line} mono />
            <Text style={s.stripText}>{okEntry(e) ? `${e.minutes} min` : "–"}</Text>
          </View>
        ))}
      </View>
    );
  const k = fmt === "small" ? 1 : Math.min(entries.length, 3);
  return (
    <View style={{ flex: 1, flexDirection: fmt === "wide" ? "row" : "column", gap: 10 }}>
      {entries.slice(0, k).map((e) => (
        <View key={e.id} style={{ flex: 1 }}>
          <StopBox fmt={fmt === "tall" && k > 1 ? "small" : fmt} line={e.line} title={e.station} minutes={okEntry(e) ? e.minutes : null} caption={caption(e)} />
        </View>
      ))}
    </View>
  );
}

function ClockFmt({ d, fmt }: { d: any; fmt: WidgetFormat }) {
  const s = useStyles();
  const sub = [d.city && d.city !== "Paris" ? d.city : "", d.show_date ? d.date : ""].filter(Boolean).join(" · ");
  if (fmt === "strip")
    return (
      <View style={s.strip}>
        <Text style={s.stripText} numberOfLines={1}>
          {d.time}
          {sub ? <Text style={s.small}>  {sub}</Text> : null}
        </Text>
      </View>
    );
  if (fmt === "large") {
    const [hh, mm] = String(d.time ?? "0:00").split(":").map(Number);
    return (
      <View style={[s.center, { gap: 8 }]} testID="eink-clock">
        <SevenSegTime hour={hh} minute={mm} w={30} h={60} t={4.5} />
        {sub ? <Text style={s.small}>{sub}</Text> : null}
      </View>
    );
  }
  const big = fmt === "small" ? 24 : 32;
  return (
    <View style={[{ flex: 1, justifyContent: "center" }, fmt === "wide" && { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]} testID="eink-clock">
      <Text style={[s.huge, { fontSize: big, lineHeight: big + 4 }]}>{d.time}</Text>
      {sub ? <Text style={s.small}>{sub}</Text> : null}
    </View>
  );
}

function WeatherFmt({ d, fmt, alignRight }: { d: any; fmt: WidgetFormat; alignRight?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const wx = d.weather;
  if (!wx) return null;
  const items: { label?: string; icon: string; t: string }[] =
    d.mode === "day" && wx.day
      ? [{ icon: wx.day.icon, t: `${wx.day.min}° / ${wx.day.max}°` }]
      : d.mode === "halves" && wx.halves?.length
        ? wx.halves.map((h: any, i: number) => ({ label: i === 0 ? "Matin" : "Ap.-midi", icon: h.icon, t: `${h.temperature}°` }))
        : d.mode === "hourly" && wx.hourly?.length
          ? wx.hourly.map((h: any) => ({ label: h.label, icon: h.icon, t: `${h.temperature}°` }))
          : [];
  const Line = ({ max }: { max: number }) => (
    <View style={[s.row, { gap: 10 }]}>
      {items.slice(0, max).map((it, i) => (
        <View key={i} style={s.row}>
          {it.label ? <Text style={s.small}>{it.label}</Text> : null}
          <Lucide name={ICON[it.icon] ?? "sun"} size={12} color={colors.einkInk} />
          <Text style={s.stripText}>{it.t}</Text>
        </View>
      ))}
    </View>
  );
  if (fmt === "strip")
    return (
      <View style={[s.strip, alignRight && { justifyContent: "flex-end" }]} testID="eink-weather">
        {items.length ? <Line max={3} /> : (
          <>
            <Lucide name={ICON[wx.icon] ?? "sun"} size={12} color={colors.einkInk} />
            <Text style={s.stripText}>{wx.temperature}°</Text>
          </>
        )}
      </View>
    );
  const big = fmt === "small" ? 24 : 34;
  const day = wx.day ? `${wx.day.min}° / ${wx.day.max}°` : "";
  return (
    <View style={[{ flex: 1, justifyContent: "center", gap: 4 }, fmt === "wide" && { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]} testID="eink-weather">
      <View style={s.row}>
        <Lucide name={ICON[wx.icon] ?? "sun"} size={fmt === "small" ? 18 : 24} color={colors.einkInk} />
        <Text style={[s.huge, { fontSize: big, lineHeight: big + 4 }]}>{wx.temperature}°</Text>
      </View>
      {fmt === "small" ? null : items.length ? <Line max={fmt === "large" ? 5 : fmt === "wide" ? 3 : 2} /> : day ? <Text style={s.small}>{day}</Text> : null}
    </View>
  );
}

function VelibFmt({ d, fmt }: { d: any; fmt: WidgetFormat }) {
  const s = useStyles();
  const st = d?.station;
  if (!st) return <Text style={s.small}>Vélib’ : choisissez une station</Text>;
  if (fmt === "strip")
    return (
      <View style={s.strip}>
        <Text style={s.stripText} numberOfLines={1}>
          Vélib’ {st.mechanical} vélos · {st.ebike} élec.
        </Text>
      </View>
    );
  if (!st.ok) return <Text style={s.title}>Station fermée</Text>;
  const big = fmt === "small" ? 24 : 32;
  return (
    <View style={{ flex: 1, justifyContent: "space-between" }} testID="eink-velib">
      <Text style={s.small} numberOfLines={1}>
        {st.name}
      </Text>
      <View style={fmt === "wide" ? [s.row, { justifyContent: "space-between", alignItems: "flex-end" }] : undefined}>
        <Text style={[s.huge, { fontSize: big, lineHeight: big + 4 }]}>
          {st.mechanical + st.ebike}
          <Text style={s.unit}> vélos</Text>
        </Text>
        {fmt === "small" ? null : (
          <Text style={s.small}>
            {st.ebike} élec. · {st.docks} places
          </Text>
        )}
      </View>
    </View>
  );
}

// Ligne + station + direction, discrètes (en-tête d'un transport)
function StopHead({ e }: { e: TransitEntry }) {
  const s = useStyles();
  return (
    <View style={{ gap: 1 }}>
      <View style={s.row}>
        <LineBadge line={e.line} mono />
        <Text style={s.tTitle} numberOfLines={1}>
          {e.station}
        </Text>
      </View>
      <Text style={s.direction} numberOfLines={1}>
        {e.direction ? `→ ${e.direction}` : "Les deux directions"}
      </Text>
    </View>
  );
}

function following(e: TransitEntry) {
  return e.following?.length ? `${e.time ?? ""}  ·  puis ${e.following.join(", ")}` : (e.time ?? "");
}

// Grande case : 1 transport en très grand, 2 côte à côte, 3 l'un sous l'autre
// compact : case d'une demi-hauteur d'écran, l'essentiel seulement
export function TransitBoard({ entries, compact }: { entries: TransitEntry[]; compact?: boolean }) {
  const s = useStyles();
  if (!entries.length)
    return (
      <View style={s.center}>
        <Text style={s.small}>Aucun transport choisi</Text>
      </View>
    );
  if (entries.length === 1) {
    const e = entries[0];
    const ok = okEntry(e);
    return (
      <View style={{ flex: 1, justifyContent: "space-between" }} testID="eink-transit-one">
        <StopHead e={e} />
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: compact ? 2 : 14 }}>
          <Text style={[s.oneBig, compact && { fontSize: 40, lineHeight: 44 }]} testID={`eink-transit-minutes-${e.id}`}>
            {ok ? e.minutes : "–"}
            {ok ? <Text style={s.value20}> min</Text> : null}
          </Text>
          {ok ? (
            <View style={{ alignItems: "flex-end", gap: 4, flexShrink: 1, marginBottom: 6 }}>
              {e.leave != null ? <Text style={s.value20}>{leaveText(e.leave)}</Text> : null}
              <Text style={s.then} numberOfLines={1}>
                {following(e)}
              </Text>
            </View>
          ) : (
            <Text style={s.then}>Aucun départ pour le moment</Text>
          )}
        </View>
      </View>
    );
  }
  if (entries.length === 2)
    return (
      <View style={{ flex: 1, flexDirection: "row", gap: 24 }} testID="eink-transit-two">
        {entries.map((e) => {
          const ok = okEntry(e);
          return (
            <View key={e.id} style={{ flex: 1, justifyContent: "space-between", paddingBottom: compact ? 0 : 6 }}>
              {compact ? (
                <View style={s.row}>
                  <LineBadge line={e.line} mono />
                  <Text style={s.tTitle} numberOfLines={1}>
                    {e.station}
                  </Text>
                </View>
              ) : (
                <StopHead e={e} />
              )}
              <View>
                <Text style={[s.twoBig, compact && { fontSize: 28, lineHeight: 32 }]} testID={`eink-transit-minutes-${e.id}`}>
                  {ok ? e.minutes : "–"}
                  {ok ? <Text style={s.foot}> min</Text> : null}
                </Text>
                <Text style={s.small} numberOfLines={1}>
                  {caption(e)}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    );
  return (
    <View style={{ flex: 1, justifyContent: "space-evenly" }} testID="eink-transit">
      {entries.map((e) => {
        const ok = okEntry(e);
        return (
          <View key={e.id} style={s.tRow} testID={`eink-transit-${e.id}`}>
            <LineBadge line={e.line} mono />
            <View style={{ flex: 1 }}>
              <Text style={s.tTitle} numberOfLines={1}>
                {e.station}
              </Text>
              <Text style={s.direction} numberOfLines={1}>
                {e.direction ? `→ ${e.direction}` : "Les deux directions"}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={s.tBig} testID={`eink-transit-minutes-${e.id}`}>
                {ok ? e.minutes : "–"}
                {ok ? <Text style={s.small}> min</Text> : null}
              </Text>
              <Text style={s.small} numberOfLines={1}>
                {caption(e)}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  strip: { flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 6, paddingBottom: 1 },
  stripText: { fontFamily: fonts.semibold, fontSize: 13, color: c.einkInk },
  small: { fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 14, color: c.einkInk },
  title: { fontFamily: fonts.semibold, fontSize: 13, color: c.einkInk, flexShrink: 1 },
  unit: { fontFamily: fonts.semibold, fontSize: 13, letterSpacing: 0, color: c.einkInk },
  foot: { fontFamily: fonts.semibold, fontSize: 14, color: c.einkInk },
  tRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  tTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.einkInk },
  oneBig: { fontFamily: fonts.bold, fontSize: 64, lineHeight: 68, letterSpacing: -2, color: c.einkInk },
  twoBig: { fontFamily: fonts.bold, fontSize: 40, lineHeight: 44, letterSpacing: -1.5, color: c.einkInk },
  tBig: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 32, letterSpacing: -1, color: c.einkInk },
  direction: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.einkInk },
  huge: { fontFamily: fonts.bold, letterSpacing: -1, color: c.einkInk },
  value20: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 25, color: c.einkInk },
  then: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 22, color: c.einkInk },
}));
