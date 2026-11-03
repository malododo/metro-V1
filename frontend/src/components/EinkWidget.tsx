import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import { MODE_WORD, ResolvedWidget, TransitEntry, TransitMode, WIDGET_META } from "@/src/api";
import { LineBadge } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

// One clear typographic system (mirrors the original Figma e-ink screen):
// header = station row, hero = big minutes, middle = label + value, footer = one quiet line.
export type Variant = "header" | "hero" | "middle" | "tall" | "footer";

const ICON: Record<string, any> = {
  sun: "sun",
  "cloud-sun": "cloud-sun",
  cloud: "cloud",
  fog: "cloud-fog",
  rain: "cloud-rain",
  snow: "cloud-snow",
  storm: "cloud-lightning",
};

export function variantOf(w: ResolvedWidget): Variant {
  if (w.y === 3 && w.h === 1) return "footer";
  if (w.type === "station" && w.h === 1) return "header";
  if (w.type === "next" && w.h === 2) return "hero";
  return w.h === 2 ? "tall" : "middle";
}

export function EinkWidget({ w, alignRight }: { w: ResolvedWidget; alignRight?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ink = colors.einkInk;
  const d = w.data;
  const v = variantOf(w);
  const wide = w.w === 2;

  if (!d)
    return (
      <View style={s.center}>
        <Lucide name={WIDGET_META[w.type].icon} size={14} color={ink} />
        <Text style={s.label}>{WIDGET_META[w.type].label}</Text>
      </View>
    );

  // ---------- plusieurs transports : un tableau épuré (pastille, station, direction, minutes)
  if (w.type === "transit" && v !== "footer") return <TransitBoard entries={d.entries ?? []} />;
  if (w.type === "velib") return <View style={v === "footer" ? s.footer : { flex: 1 }}><VelibBody d={d} footer={v === "footer"} /></View>;

  // ---------- footer: one discreet line, aligned to its column edge
  if (v === "footer") {
    let content: React.ReactNode = null;
    if (w.type === "clock")
      content = (
        <Text style={s.foot} numberOfLines={1}>
          {d.time}
          {d.city && d.city !== "Paris" ? <Text style={s.footSoft}> {d.city}</Text> : null}
          {d.show_date ? <Text style={s.footSoft}> · {d.date}</Text> : null}
        </Text>
      );
    else if (w.type === "weather") content = <WeatherLine d={d} max={wide ? 6 : 3} />;
    else if (w.type === "next")
      content = <Text style={s.foot} numberOfLines={1}>{d.minutes != null ? `Prochain ${d.minutes} min · ${d.time}` : "Prochain —"}</Text>;
    else if (w.type === "leave")
      content = <Text style={s.foot} numberOfLines={1}>{leaveText(d.minutes)}</Text>;
    else if (w.type === "following")
      content = <Text style={s.foot} numberOfLines={1}>Puis {d.times?.length ? d.times.join(" · ") : "—"}</Text>;
    else if (w.type === "station")
      content = (
        <View style={s.row}>
          {d.line ? <LineBadge line={d.line} mono /> : null}
          <Text style={s.foot} numberOfLines={1}>{d.station}</Text>
        </View>
      );
    else if (w.type === "alerts")
      content = <Text style={s.footSoft} numberOfLines={1}>{d.items?.length ? `⚠ ${d.items[0].text}` : "Trafic normal"}</Text>;
    else if (w.type === "text") content = <Text style={s.foot} numberOfLines={1}>{d.text}</Text>;
    else if (w.type === "transit") {
      const e0: TransitEntry | undefined = d.entries?.[0];
      content = (
        <Text style={s.foot} numberOfLines={1}>
          {e0 ? `${e0.line.code}  ${e0.minutes != null ? `${e0.minutes} min` : "—"}` : "—"}
        </Text>
      );
    }
    return <View style={[s.footer, alignRight && { alignItems: "flex-end" }]}>{content}</View>;
  }

  // ---------- header: line + station, direction underneath
  if (w.type === "station")
    return (
      <View style={{ gap: 2 }}>
        <View style={s.row}>
          {d.line ? <LineBadge line={d.line} mono /> : null}
          <Text style={[s.stationName, !wide && { fontSize: 14 }]} numberOfLines={1}>
            {d.station ?? "—"}
          </Text>
        </View>
        <Text style={s.direction} numberOfLines={v === "tall" ? 2 : 1}>
          {d.direction ? `→ ${d.direction}` : "↔ Les deux directions"}
        </Text>
      </View>
    );

  // ---------- hero: the original big "next metro" block
  if (v === "hero") {
    const big = wide ? 48 : 38;
    return (
      <View style={{ flex: 1, justifyContent: "center" }} testID="eink-hero">
        <View style={[s.row, { justifyContent: "space-between", alignItems: "center" }]}>
          <Text style={[s.huge, { fontSize: big, lineHeight: big + 6 }]} testID="eink-next-minutes">
            {d.minutes ?? "—"} min
          </Text>
          {wide ? (
            <View style={{ gap: 2, alignItems: "flex-end" }}>
              <Text style={s.label}>Prochain {MODE_WORD[(d.mode as TransitMode) ?? "metro"]}</Text>
              <Text style={s.value20} testID="eink-next-time">{d.time ?? "—"}</Text>
            </View>
          ) : null}
        </View>
        {!wide ? (
          <View style={s.row}>
            {d.line ? <LineBadge line={d.line} mono /> : null}
            <Text style={s.label}>Prochain {MODE_WORD[(d.mode as TransitMode) ?? "metro"]} · {d.time ?? "—"}</Text>
          </View>
        ) : null}
        {d.leave !== undefined && d.leave !== null ? (
          <Text style={[s.value20, !wide && { fontSize: 16 }]} testID="eink-leave-in">
            {leaveText(d.leave)}
          </Text>
        ) : null}
        {wide && d.following?.length ? (
          <Text style={s.then} numberOfLines={1} testID="eink-following">
            Puis {d.following.join("   ·   ")}
          </Text>
        ) : null}
      </View>
    );
  }

  const tall = v === "tall";
  const valueSize = tall ? 44 : 26;
  const value = (t: string, id?: string) => (
    <Text style={[s.huge, { fontSize: valueSize, lineHeight: valueSize + 5 }]} numberOfLines={1} testID={id}>
      {t}
    </Text>
  );

  switch (w.type) {
    case "next":
      return (
        <View style={s.block}>
          <Text style={s.label}>Prochain {MODE_WORD[(d.mode as TransitMode) ?? "metro"]}{d.time ? ` · ${d.time}` : ""}</Text>
          {value(`${d.minutes ?? "—"} min`, "eink-next-minutes")}
        </View>
      );
    case "leave":
      return (
        <View style={s.block}>
          <Text style={s.label}>Partir dans</Text>
          {value(d.minutes == null ? "—" : d.minutes === 0 ? "Maintenant" : `${d.minutes} min`, "eink-leave-in")}
        </View>
      );
    case "following":
      return (
        <View style={s.block}>
          <Text style={s.label}>Puis</Text>
          <Text style={[s.value20, { fontSize: tall ? 22 : 17 }]} numberOfLines={tall ? 3 : 1} testID="eink-following">
            {d.times?.length ? d.times.join("  ·  ") : "—"}
          </Text>
        </View>
      );
    case "clock":
      return (
        <View style={s.block}>
          {value(d.time, "eink-clock")}
          <Text style={s.label} numberOfLines={1}>
            {d.city}
            {d.show_date ? ` · ${d.date}` : ""}
          </Text>
        </View>
      );
    case "weather": {
      const wx = d.weather;
      return (
        <View style={s.block} testID="eink-weather">
          <Text style={s.label} numberOfLines={1}>{d.city}</Text>
          {!wx ? (
            <Text style={s.value20}>—</Text>
          ) : d.mode === "now" || !d.mode ? (
            <View style={s.row}>
              <Lucide name={ICON[wx.icon] ?? "sun"} size={tall ? 34 : 20} color={ink} />
              {value(`${wx.temperature}°`)}
            </View>
          ) : (
            <WeatherLine d={d} max={tall ? (wide ? 6 : 3) : wide ? 4 : 2} big={wide} />
          )}
        </View>
      );
    }
    case "alerts": {
      const a = d.items?.[0];
      return (
        <View style={[s.block, { justifyContent: "flex-start" }]} testID="eink-alerts">
          <Text style={s.label}>
            {a ? `${a.kind === "travaux" ? "Travaux" : "Perturbation"}${a.line_codes?.length ? ` · M${a.line_codes.join(", M")}` : ""}` : "Info trafic"}
          </Text>
          <Text style={[s.then, { lineHeight: 15 }]} numberOfLines={tall ? 6 : 2}>
            {a ? a.text : "Trafic normal"}
          </Text>
        </View>
      );
    }
    case "text":
      return (
        <View style={s.block}>
          <Text style={[s.value20, { fontSize: tall ? 22 : 15, lineHeight: tall ? 28 : 19 }]} numberOfLines={tall ? 4 : 2}>
            {d.text}
          </Text>
        </View>
      );
  }
  return null;
}

export function VelibBody({ d, footer }: { d: any; footer?: boolean }) {
  const s = useStyles();
  const st = d?.station;
  if (!st) return <Text style={s.label}>Vélib’ · choisissez une station</Text>;
  const bikes = `${st.mechanical} vélos · ${st.ebike} élec.`;
  if (footer) return <Text style={s.foot} numberOfLines={1}>Vélib’ {bikes}</Text>;
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: 1 }} testID="eink-velib">
      <Text style={s.label} numberOfLines={1}>Vélib’ · {st.name}</Text>
      <Text style={[s.value20, { fontSize: 17 }]} numberOfLines={1}>{st.ok ? bikes : "Station fermée"}</Text>
      <Text style={s.label}>{st.docks} places libres</Text>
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

export function TransitBoard({ entries }: { entries: TransitEntry[] }) {
  const s = useStyles();
  if (!entries.length)
    return (
      <View style={s.center}>
        <Text style={s.label}>Aucun transport choisi</Text>
      </View>
    );
  // 1 transport : une seule information, en très grand
  if (entries.length === 1) {
    const e = entries[0];
    const ok = e.state === "ok" && e.minutes != null;
    return (
      <View style={{ flex: 1, justifyContent: "space-between" }} testID="eink-transit-one">
        <StopHead e={e} />
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 14 }}>
          <Text style={s.oneBig} testID={`eink-transit-minutes-${e.id}`}>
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
  // 2 transports : deux colonnes, rien d'autre
  if (entries.length === 2)
    return (
      <View style={{ flex: 1, flexDirection: "row", gap: 24 }} testID="eink-transit-two">
        {entries.map((e) => {
          const ok = e.state === "ok" && e.minutes != null;
          return (
            <View key={e.id} style={{ flex: 1, justifyContent: "space-between", paddingBottom: 6 }}>
              <StopHead e={e} />
              <View>
                <Text style={s.twoBig} testID={`eink-transit-minutes-${e.id}`}>
                  {ok ? e.minutes : "–"}
                  {ok ? <Text style={s.foot}> min</Text> : null}
                </Text>
                {ok && e.leave != null ? <Text style={s.foot}>{leaveText(e.leave)}</Text> : null}
                <Text style={s.label} numberOfLines={1}>
                  {ok ? following(e) : "Aucun départ"}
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
        const ok = e.state === "ok" && e.minutes != null;
        const caption = !ok ? "Aucun départ" : e.leave != null ? leaveText(e.leave) : (e.time ?? "");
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
                {ok ? <Text style={s.label}> min</Text> : null}
              </Text>
              <Text style={s.label} numberOfLines={1}>
                {caption}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function leaveText(m?: number | null) {
  if (m == null) return "Partir dans —";
  return m <= 0 ? "Partez maintenant" : `Partir dans ${m} min`;
}

function WeatherLine({ d, max, big }: { d: any; max: number; big?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const wx = d.weather;
  if (!wx) return <Text style={s.foot}>—</Text>;
  const size = big ? 16 : 14;
  const Item = ({ label, icon, t }: { label?: string; icon: string; t: string }) => (
    <View style={s.row}>
      {label ? <Text style={s.footSoft}>{label}</Text> : null}
      <Lucide name={ICON[icon] ?? "sun"} size={size} color={colors.einkInk} />
      <Text style={[s.foot, big && { fontSize: 16 }]}>{t}</Text>
    </View>
  );
  let items: React.ReactNode;
  if (d.mode === "day" && wx.day) items = <Item icon={wx.day.icon} t={`${wx.day.min}° / ${wx.day.max}°`} />;
  else if (d.mode === "halves" && wx.halves?.length)
    items = wx.halves.map((h: any, i: number) => <Item key={i} label={i === 0 ? "Matin" : "Ap.-midi"} icon={h.icon} t={`${h.temperature}°`} />);
  else if (d.mode === "hourly" && wx.hourly?.length)
    items = wx.hourly.slice(0, max).map((h: any, i: number) => <Item key={i} label={h.label} icon={h.icon} t={`${h.temperature}°`} />);
  else items = <Item icon={wx.icon} t={`${wx.temperature}°`} />;
  return <View style={[s.row, { gap: 10 }]}>{items}</View>;
}

const useStyles = makeStyles((c) => ({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  block: { flex: 1, justifyContent: "center", gap: 1 },
  footer: { flex: 1, justifyContent: "flex-end" },
  label: { fontFamily: fonts.regular, fontSize: 11, color: c.einkInk },
  foot: { fontFamily: fonts.semibold, fontSize: 14, color: c.einkInk },
  footSoft: { fontFamily: fonts.regular, fontSize: 12, color: c.einkInk },
  tRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  tTitle: { fontFamily: fonts.semibold, fontSize: 15, color: c.einkInk },
  oneBig: { fontFamily: fonts.bold, fontSize: 64, lineHeight: 68, letterSpacing: -2, color: c.einkInk },
  twoBig: { fontFamily: fonts.bold, fontSize: 40, lineHeight: 44, letterSpacing: -1.5, color: c.einkInk },
  tBig: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 32, letterSpacing: -1, color: c.einkInk },
  stationName: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: c.einkInk },
  direction: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.einkInk },
  huge: { fontFamily: fonts.bold, letterSpacing: -1.5, color: c.einkInk },
  value20: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 25, color: c.einkInk },
  then: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 22, color: c.einkInk },
}));
