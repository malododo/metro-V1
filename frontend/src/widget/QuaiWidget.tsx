"use no memo";
// Widgets Android « OptiGo » — 10.0 : le prototype de Malo, épuré (maquettes QH10-03 et QH10-09).
// La très grande minute, « Partez à 8:42 », la pastille de la ligne à sa vraie couleur, et aucune autre couleur :
// le point devant « Partez à » prend lui aussi la couleur de la ligne, l'alerte est un bandeau noir. Clair et sombre :
// Android choisit selon le téléphone (« Comme le téléphone »), ou l'apparence est forcée dans Téléphone › Widgets.
// Les minutes sont recomptées à chaque dessin à partir des heures de passage (« epochs » du serveur) : un widget
// redessiné plus tard reste juste. Un widget ne se redessine pas tout seul chaque minute : l'heure de mise à jour est
// écrite en haut à droite, et on peut choisir d'afficher les heures (« 8:42 », toujours justes) au lieu des minutes.
// Les noms Android ne changent pas (les widgets déjà posés continuent de marcher) :
//  · QuaiDepart (2 × 2)  : petit — la ligne, la très grande minute, « Partez à » ou les suivants
//  · QuaiDheure (4 × 2)  : moyen — la ligne et sa direction, la minute et les suivantes, « Partez à »
//  · QuaiJournee (4 × 3) : grand « journée » — la date et la météo, l'alerte en bandeau noir, trois lignes, le
//                          prochain rendez-vous avec « partir à » ; plus petit (4 × 2, déjà posés), il garde ce qui tient
//  · QuaiLignes (2 × 2)  : « Mes lignes », sombre et compact ; plus large (4 × 2, déjà posés), avec les stations
//  · QuaiPartir (2 × 2)  : l'heure à laquelle partir
//  · QuaiTrafic (4 × 1)  : l'état de vos lignes
//  · QuaiReveil (2 × 1)  : le prochain réveil de l'objet
//  · QuaiCompose (4 × 2) : 10.0, le widget décrit avec vos mots (« mon métro du matin et la météo de la salle ») ;
//                          en 2 × 2, ses cases s'empilent
// Contraintes de la bibliothèque (react-native-android-widget) : seulement FlexWidget, TextWidget et SvgWidget ; pas de
// fragments (<>…</>), pas de crochets (hooks), un composant ne renvoie jamais null, pas de texte nu hors TextWidget.
import { FlexWidget, SvgWidget, TextWidget } from "react-native-android-widget";
import type { WidgetRepresentation } from "react-native-android-widget";

import { activeStop, type TransitPart, type WidgetRecipe } from "@/src/describe";
import { locale, t } from "@/src/i18n";
import { iconSvg, weatherIcon, type WIcon } from "./icons";
import { DEFAULT_PREFS, type WidgetPrefs } from "./prefs";
import type { SpotWeather } from "./weather";

export type WidgetLine = { code: string; color: string; text_color: string; mode?: string };
// 10.0 : un arrêt, avec les heures de passage (ms) et le temps pour y aller (min ; null si la marche n'est pas comptée)
export type WidgetStop = { id: string; line: WidgetLine; station: string; direction: string | null; deps: number[]; walk: number | null; hidden?: boolean };
export type WidgetData = {
  line?: WidgetLine | null;
  station?: string;
  direction?: string | null;
  times: string[]; // « 6:12 », « 6:15 »…
  leave?: string | null; // « Partir à 6:04 »
  note?: string | null; // anniversaire ou prochain rendez-vous
  updated?: string; // « 6:05 »
  empty?: string | null;
  // widget Journée
  day?: string; // « Mardi 3 novembre »
  weather?: string | null; // « 12° · 8° / 15° »
  events?: { time: string; title: string }[];
  birthday?: string | null;
  // widget Trafic
  lines?: (WidgetLine & { ok: boolean; text: string })[];
  // widget Partir
  leaveAt?: string | null; // « 8:27 »
  walk?: number | null; // minutes à pied
  // widget Lignes
  multi?: { line: WidgetLine; station: string; direction: string | null; times: string[] }[];
  // widget Réveil
  alarm?: { time: string; when: string; label: string } | null;
  // 10.0
  at?: number; // quand ces données ont été reçues (ms)
  stops?: WidgetStop[]; // vos départs, dans l'ordre de « Mes départs » (le principal d'abord)
  alert?: { label: string; text: string; level: number; codes: string[] } | null; // la perturbation à dire en bandeau
  wx?: { temp: number; code: number; night: boolean; precip: string | null } | null; // la météo de chez vous
  meeting?: { at: number; title: string; leaveAt: number | null; line: WidgetLine | null } | null; // agenda du téléphone
  birthdayName?: string | null;
};
export type WProps = {
  d: WidgetData;
  now?: number;
  w?: number; // taille du widget (dp)
  h?: number;
  dark?: boolean;
  prefs?: WidgetPrefs;
  recipe?: WidgetRecipe | null; // widget « Composé »
  spots?: Record<string, SpotWeather | null>; // météo des lieux du widget « Composé » (« lat,lon » → météo)
};

type Hex = `#${string}`;
type Pal = { bg: Hex; ink: Hex; muted: Hex; hair: Hex; bannerBg: Hex; bannerInk: Hex };
// le bandeau d'alerte est noir dans les deux apparences (en sombre, sur le gris du widget)
const LIGHT: Pal = { bg: "#FFFFFF", ink: "#000000", muted: "#8A8A8E", hair: "#E5E5EA", bannerBg: "#000000", bannerInk: "#FFFFFF" };
const DARK: Pal = { bg: "#1C1C1E", ink: "#FFFFFF", muted: "#98989F", hair: "#38383A", bannerBg: "#000000", bannerInk: "#FFFFFF" };
export const widgetPalette = (dark: boolean) => (dark ? DARK : LIGHT);
const hex = (c?: string | null, f: Hex = "#1C1C1E"): Hex => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? (c as Hex) : f);

export const hm = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const mins = (ms: number, now: number) => Math.max(0, Math.floor((ms - now) / 60000));

/** Les prochains passages d'un arrêt à l'instant `now`, ceux qu'on peut encore attraper à pied, et l'heure pour partir. */
export function upcoming(s: WidgetStop, now: number): { deps: number[]; leaveAt: number | null } {
  const future = s.deps.filter((x) => x > now - 30000);
  const walkMs = (s.walk ?? 0) * 60000;
  const reach = s.walk ? future.filter((x) => x - now >= walkMs) : future;
  const deps = reach.length ? reach : future.slice(-1);
  return { deps, leaveAt: deps[0] != null && s.walk ? deps[0] - walkMs : null };
}

// ce que fait un toucher (le même sur le clair et le sombre : Android branche les touchers sur le clair)
function tapOf(prefs: WidgetPrefs): { clickAction: string; clickActionData?: Record<string, unknown> } {
  if (prefs.tap === "refresh") return { clickAction: "REFRESH" };
  if (prefs.tap === "route") return { clickAction: "OPEN_URI", clickActionData: { uri: "frontend://itineraire" } };
  return { clickAction: "OPEN_APP" };
}

function T({ s, size, color, weight = "400", lines = 1, style }: { s: string; size: number; color: Hex; weight?: "400" | "500" | "600" | "700" | "800"; lines?: number; style?: Record<string, any> }) {
  return <TextWidget text={s} allowFontScaling={false} maxLines={lines} truncate="END" style={{ fontSize: size, color, fontWeight: weight, ...(style ?? {}) }} />;
}

function Icon({ name, color, size }: { name: WIcon; color: Hex; size: number }) {
  return <SvgWidget svg={iconSvg(name, color, size)} style={{ width: size, height: size }} />;
}

/** La pastille de la ligne, à sa vraie couleur et à sa forme : rond (métro), carré arrondi (RER), rectangle (bus), barres (tram). */
export function Badge({ line, size = 22, p }: { line: WidgetLine; size?: number; p: Pal }) {
  const fs = Math.round(size * (line.code.length > 2 ? 0.5 : 0.6));
  if (line.mode === "tram")
    return (
      <FlexWidget style={{ height: size, paddingHorizontal: 4, borderTopWidth: 3, borderBottomWidth: 3, borderColor: hex(line.color), justifyContent: "center", alignItems: "center" }}>
        <T s={line.code} size={fs} color={p.ink} weight="700" />
      </FlexWidget>
    );
  const radius = line.mode === "rer" ? Math.round(size * 0.24) : line.mode === "bus" ? 3 : line.mode === "train" ? Math.round(size * 0.4) : size / 2;
  const fixed = (line.mode === "metro" || !line.mode) && line.code.length <= 2;
  return (
    <FlexWidget
      style={{
        height: size,
        ...(fixed ? { width: size } : { paddingHorizontal: Math.round(size * 0.3) }),
        borderRadius: radius,
        backgroundColor: hex(line.color),
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <T s={line.code} size={fs} color={hex(line.text_color, "#FFFFFF")} weight="700" />
    </FlexWidget>
  );
}

/** La très grande minute (« 4 min »), ou l'heure (« 8:42 ») si on l'a choisie ou si le passage est loin. */
function Big({ dep, now, units, size, p }: { dep: number | null; now: number; units: WidgetPrefs["units"]; size: number; p: Pal }) {
  if (dep == null) return <T s="—" size={Math.round(size * 0.8)} color={p.muted} weight="700" />;
  const m = mins(dep, now);
  if (units === "time" || m > 99) return <T s={hm(dep)} size={Math.round(size * 0.78)} color={p.ink} weight="700" style={{ letterSpacing: -1 }} />;
  return (
    <FlexWidget style={{ flexDirection: "row", alignItems: "flex-end" }}>
      <T s={String(m)} size={size} color={p.ink} weight="700" style={{ letterSpacing: -2 }} />
      <T s={t("min")} size={Math.round(size * 0.4)} color={p.ink} weight="600" style={{ marginLeft: 2 }} />
    </FlexWidget>
  );
}

/** « 12 · 19 » (minutes) ou « 8:46 · 8:52 » (heures) : les passages suivants. */
function nextText(deps: number[], now: number, units: WidgetPrefs["units"], n = 2) {
  return deps
    .slice(1, 1 + n)
    .map((x) => (units === "time" || mins(x, now) > 99 ? hm(x) : String(mins(x, now))))
    .join(" · ");
}

/** « Partez à 8:09 », précédé d'un point à la couleur de la ligne (la seule couleur du widget). */
function Go({ at, line, p, size = 15 }: { at: number; line: WidgetLine; p: Pal; size?: number }) {
  return (
    <FlexWidget style={{ flexDirection: "row", alignItems: "center" }}>
      <FlexWidget style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: hex(line.color), marginRight: 6 }} />
      <T s={`${t("Partez à")} ${hm(at)}`} size={size} color={p.ink} weight="600" />
    </FlexWidget>
  );
}

function Root({ p, prefs, children, label, pad = 16, center, top, tap }: { p: Pal; prefs: WidgetPrefs; children: any; label: string; pad?: number; center?: boolean; top?: boolean; tap?: { clickAction: string; clickActionData?: Record<string, unknown> } }) {
  // « space-between » de la bibliothèque compte aussi les enfants vides (null) : on les retire avant
  const kids = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <FlexWidget
      {...(tap ?? tapOf(prefs))}
      accessibilityLabel={label}
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: p.bg,
        borderRadius: 22,
        padding: pad,
        flexDirection: "column",
        justifyContent: center ? "center" : top ? "flex-start" : "space-between",
      }}
    >
      {kids}
    </FlexWidget>
  );
}

function Empty({ text, p, prefs, tap }: { text: string; p: Pal; prefs: WidgetPrefs; tap?: { clickAction: string; clickActionData?: Record<string, unknown> } }) {
  return (
    <Root p={p} prefs={prefs} label={text} center tap={tap}>
      <T s="OptiGo" size={15} color={p.ink} weight="600" />
      <T s={t(text)} size={13} color={p.muted} lines={3} style={{ marginTop: 4 }} />
    </Root>
  );
}

function ctx(props: WProps) {
  const prefs = props.prefs ?? DEFAULT_PREFS;
  const now = props.now ?? Date.now();
  return { prefs, now, p: widgetPalette(!!props.dark), w: props.w ?? 320, h: props.h ?? 170 };
}

/** Les arrêts, avec les données d'avant la 10.0 si l'appli n'a pas encore reçu les nouvelles (heures « 8:31 » seulement). */
function stopsOf(d: WidgetData, now: number, all = false): WidgetStop[] {
  if (d.stops?.length) return all ? d.stops : d.stops.filter((s) => !s.hidden);
  if (!d.line || !d.station) return [];
  const deps = d.times.map((x) => epochOf(x, now)).filter((x): x is number => x != null);
  return [{ id: "main", line: d.line, station: d.station, direction: d.direction ?? null, deps, walk: null }];
}

const updatedText = (d: WidgetData, now: number) => hm(d.at && now - d.at < 6 * 3600000 ? now : (d.at ?? now));

// ---------------------------------------------------------------- petit (2 × 2) : le prochain départ
export function DepartWidget(props: WProps) {
  const { prefs, now, p, h } = ctx(props);
  const d = props.d;
  const s = stopsOf(d, now)[0];
  if (d.empty || !s) return <Empty text={d.empty ?? "Choisissez votre trajet dans l’appli."} p={p} prefs={prefs} />;
  const u = upcoming(s, now);
  const nx = nextText(u.deps, now, prefs.units);
  const both = h >= 176 && u.leaveAt != null && !!nx;
  return (
    <Root p={p} prefs={prefs} label={a11y(s, u, now)} pad={14}>
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", width: "match_parent" }}>
        <Badge line={s.line} size={22} p={p} />
        <T s={s.station} size={14} color={p.ink} weight="600" style={{ marginLeft: 7 }} />
      </FlexWidget>
      <Big dep={u.deps[0] ?? null} now={now} units={prefs.units} size={52} p={p} />
      {u.leaveAt != null ? <Go at={u.leaveAt} line={s.line} p={p} size={13} /> : <T s={nx ? `${t("puis")} ${nx}` : s.direction ? `→ ${s.direction}` : " "} size={13} color={p.muted} />}
      {both ? <T s={`${t("puis")} ${nx}`} size={13} color={p.muted} /> : null}
    </Root>
  );
}

// ---------------------------------------------------------------- moyen (4 × 2) : le départ, la direction, partez à
export function QuaiWidget(props: WProps) {
  const { prefs, now, p } = ctx(props);
  const d = props.d;
  const s = stopsOf(d, now)[0];
  if (d.empty || !s) return <Empty text={d.empty ?? "Choisissez votre trajet dans l’appli."} p={p} prefs={prefs} />;
  const u = upcoming(s, now);
  const nx = nextText(u.deps, now, prefs.units);
  const meet = d.meeting && d.meeting.at > now ? `${hm(d.meeting.at)} ${d.meeting.title}` : null;
  return (
    <Root p={p} prefs={prefs} label={a11y(s, u, now)}>
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", width: "match_parent" }}>
        <Badge line={s.line} size={28} p={p} />
        <FlexWidget style={{ flex: 1, marginLeft: 10, flexDirection: "column" }}>
          <T s={s.station} size={16} color={p.ink} weight="600" />
          {s.direction ? <T s={`→ ${s.direction}`} size={13} color={p.muted} /> : null}
        </FlexWidget>
        <T s={updatedText(d, now)} size={13} color={p.muted} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "row", alignItems: "flex-end" }}>
        <Big dep={u.deps[0] ?? null} now={now} units={prefs.units} size={58} p={p} />
        {nx ? <T s={nx} size={24} color={p.muted} style={{ marginLeft: 16 }} /> : null}
      </FlexWidget>
      {u.leaveAt != null ? <Go at={u.leaveAt} line={s.line} p={p} /> : <T s={meet ?? d.birthday ?? " "} size={14} color={p.muted} />}
    </Root>
  );
}

// ---------------------------------------------------------------- grand « journée » (4 × 4 ; plus petit, ce qui tient)
function dayLabel(now: number) {
  try {
    return new Date(now).toLocaleDateString(locale(), { weekday: "long", day: "numeric" }).toUpperCase();
  } catch {
    return hm(now);
  }
}

function Banner({ text, p }: { text: string; p: Pal }) {
  return (
    <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center", backgroundColor: p.bannerBg, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 }}>
      <Icon name="alert" color={p.bannerInk} size={14} />
      <T s={text} size={14} color={p.bannerInk} weight="600" style={{ marginLeft: 7 }} />
    </FlexWidget>
  );
}

function LineRow({ s, now, prefs, p, wide }: { s: WidgetStop; now: number; prefs: WidgetPrefs; p: Pal; wide: boolean }) {
  const u = upcoming(s, now);
  const first = u.deps[0];
  const next = u.deps[1];
  const show = (x: number | undefined) => (x == null ? "—" : prefs.units === "time" || mins(x, now) > 99 ? hm(x) : String(mins(x, now)));
  return (
    <FlexWidget style={{ width: "match_parent", flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: 6 }}>
      <Badge line={s.line} size={24} p={p} />
      <FlexWidget style={{ flex: 1, marginLeft: 10, flexDirection: "column" }}>
        <T s={s.station} size={16} color={p.ink} />
        {wide && s.direction ? <T s={`→ ${s.direction}`} size={12} color={p.muted} /> : null}
      </FlexWidget>
      <T s={show(first)} size={20} color={p.ink} weight="700" style={{ textAlign: "right" }} />
      <FlexWidget style={{ width: prefs.units === "time" ? 52 : 36, flexDirection: "row", justifyContent: "flex-end" }}>
        <T s={next == null ? " " : show(next)} size={16} color={p.muted} />
      </FlexWidget>
    </FlexWidget>
  );
}

function meetingText(m: NonNullable<WidgetData["meeting"]>) {
  return m.leaveAt ? `${m.title} · ${t("partir à")} ${hm(m.leaveAt)}` : m.title;
}

export function JourneeWidget(props: WProps) {
  const { prefs, now, p, h } = ctx(props);
  const d = props.d;
  const stops = stopsOf(d, now).slice(0, 3);
  const meet = d.meeting && d.meeting.at > now ? d.meeting : null;
  const wx = d.wx ? `${d.wx.temp}°${d.wx.precip ? ` · ${t(d.wx.precip.charAt(0).toLowerCase() + d.wx.precip.slice(1))}` : ""}` : (d.weather ?? null);
  const alert = d.alert ?? null;
  const foot = meet ? 1 : d.birthdayName ? 1 : 0;
  // ce qui tient : marges 32, en-tête 20, bandeau 44, pied 26 ; une ligne 42 (58 avec sa direction, en 4 × 4)
  const wide = h >= 300;
  const room = h - 32 - 20 - (alert ? 44 : 0) - (foot ? 26 : 0);
  const n = Math.max(stops.length ? 1 : 0, Math.min(stops.length, Math.floor(room / (wide ? 58 : 42))));
  const rows = stops.slice(0, n);
  const events = (d.events ?? []).slice(0, Math.max(1, Math.floor(room / 26)));
  return (
    <Root p={p} prefs={prefs} label={`${dayLabel(now)}${wx ? `, ${wx}` : ""}`} top>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        <T s={dayLabel(now)} size={13} color={p.ink} weight="700" style={{ letterSpacing: 0.4 }} />
        <FlexWidget style={{ flex: 1 }} />
        {d.wx ? <Icon name={weatherIcon(d.wx.code, d.wx.night)} color={p.muted} size={15} /> : null}
        {wx ? <T s={wx} size={13} color={p.muted} style={{ marginLeft: 5 }} /> : null}
      </FlexWidget>
      {alert ? (
        <FlexWidget style={{ width: "match_parent", marginTop: 10 }}>
          <Banner text={`${alert.label} · ${t(alert.text)}`} p={p} />
        </FlexWidget>
      ) : null}
      {rows.length ? (
        // les lignes se partagent la hauteur qui reste (séparées d'un trait fin)
        <FlexWidget style={{ width: "match_parent", flex: 1, flexDirection: "column", flexGap: 1, flexGapColor: p.hair, marginTop: 4, marginBottom: foot ? 6 : 0 }}>
          {rows.map((s) => (
            <LineRow key={s.id} s={s} now={now} prefs={prefs} p={p} wide={wide} />
          ))}
        </FlexWidget>
      ) : events.length ? (
        <FlexWidget style={{ width: "match_parent", flexDirection: "column", marginTop: 10 }}>
          {events.map((e, i) => (
            <FlexWidget key={i} style={{ flexDirection: "row", alignItems: "flex-end", marginTop: i ? 6 : 0 }}>
              <T s={e.time || t("Journée")} size={15} color={p.ink} weight="700" />
              <T s={e.title} size={15} color={p.ink} style={{ marginLeft: 8 }} />
            </FlexWidget>
          ))}
        </FlexWidget>
      ) : (
        <T s={t("Rien de prévu aujourd’hui")} size={15} color={p.muted} style={{ marginTop: 10 }} />
      )}
      {foot && !rows.length ? <FlexWidget style={{ flex: 1 }} /> : null}
      {meet ? (
        <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "flex-end" }}>
          <T s={hm(meet.at)} size={14} color={p.ink} weight="700" />
          <FlexWidget style={{ flex: 1, marginLeft: 6 }}>
            <T s={meetingText(meet)} size={14} color={p.ink} />
          </FlexWidget>
        </FlexWidget>
      ) : d.birthdayName ? (
        <T s={t(`Anniversaire de ${d.birthdayName}`)} size={14} color={p.ink} weight="600" />
      ) : null}
    </Root>
  );
}

// ---------------------------------------------------------------- « Mes lignes » : sombre et compact
export function LignesWidget(props: WProps) {
  const prefs = props.prefs ?? DEFAULT_PREFS;
  const { now, w, h } = ctx(props);
  const p = widgetPalette(prefs.linesDark ? true : !!props.dark);
  const d = props.d;
  // une ligne : 38 (34 quand le widget est bas) ; trois au plus
  const tight = h < 150;
  const max = Math.max(1, Math.min(3, Math.floor((h - 24) / (tight ? 34 : 38))));
  const stops = stopsOf(d, now).slice(0, max);
  if (!stops.length) return <Empty text={d.empty ?? "Choisissez vos lignes dans l’appli."} p={p} prefs={prefs} />;
  const wide = w >= 230;
  const show = (x: number | undefined) => (x == null ? "—" : prefs.units === "time" || mins(x, now) > 99 ? hm(x) : String(mins(x, now)));
  return (
    <Root p={p} prefs={prefs} label={stops.map((s) => `${s.line.code} ${s.station} ${show(upcoming(s, now).deps[0])}`).join(", ")} pad={14} center>
      <FlexWidget style={{ width: "match_parent", flexDirection: "column", flexGap: 1, flexGapColor: p.hair }}>
        {stops.map((s) => {
          const u = upcoming(s, now);
          return (
            <FlexWidget key={s.id} style={{ width: "match_parent", flexDirection: "row", alignItems: "center", paddingVertical: tight ? 5 : 7 }}>
              <Badge line={s.line} size={24} p={p} />
              {wide ? (
                <FlexWidget style={{ flex: 1, marginLeft: 10, flexDirection: "column" }}>
                  <T s={s.station} size={14} color={p.ink} weight="600" />
                  <T s={s.direction ? `→ ${s.direction}` : t("les deux sens")} size={12} color={p.muted} />
                </FlexWidget>
              ) : (
                <FlexWidget style={{ flex: 1, marginLeft: 10, flexDirection: "row", alignItems: "flex-end" }}>
                  <T s={show(u.deps[0])} size={20} color={p.ink} weight="700" />
                </FlexWidget>
              )}
              {wide ? <T s={show(u.deps[0])} size={20} color={p.ink} weight="700" /> : null}
              <FlexWidget style={{ width: prefs.units === "time" ? 50 : 34, flexDirection: "row", justifyContent: "flex-end" }}>
                <T s={u.deps[1] == null ? " " : show(u.deps[1])} size={16} color={p.muted} />
              </FlexWidget>
            </FlexWidget>
          );
        })}
      </FlexWidget>
    </Root>
  );
}

// ---------------------------------------------------------------- quand partir (2 × 2)
export function PartirWidget(props: WProps) {
  const { prefs, now, p } = ctx(props);
  const d = props.d;
  const s = stopsOf(d, now)[0];
  if (d.empty || !s) return <Empty text={d.empty ?? "Choisissez votre trajet dans l’appli."} p={p} prefs={prefs} />;
  const u = upcoming(s, now);
  const at = u.leaveAt ?? u.deps[0] ?? null;
  return (
    <Root p={p} prefs={prefs} label={at ? `${t("Partez à")} ${hm(at)}` : s.station} pad={14}>
      <T s={(u.leaveAt != null ? t("Partez à") : t("Prochain départ")).toUpperCase()} size={12} color={p.muted} weight="600" style={{ letterSpacing: 0.5 }} />
      <T s={at ? hm(at) : "—"} size={44} color={p.ink} weight="700" style={{ letterSpacing: -1 }} />
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", width: "match_parent" }}>
        <Badge line={s.line} size={18} p={p} />
        <FlexWidget style={{ flex: 1, marginLeft: 6 }}>
          <T s={[u.deps[0] ? hm(u.deps[0]) : "", s.walk ? t(`${s.walk} min à pied`) : ""].filter(Boolean).join(" · ")} size={12} color={p.muted} />
        </FlexWidget>
      </FlexWidget>
    </Root>
  );
}

// ---------------------------------------------------------------- info trafic (4 × 1)
export function TraficWidget(props: WProps) {
  const { prefs, p } = ctx(props);
  const lines = props.d.lines ?? [];
  if (!lines.length) return <Empty text={props.d.empty ?? "Choisissez vos lignes dans l’appli."} p={p} prefs={prefs} />;
  const bad = lines.filter((l) => !l.ok);
  const text = bad.length ? bad.map((l) => `${l.code} : ${t(l.text)}`).join(" · ") : t("Trafic normal sur vos lignes");
  return (
    <FlexWidget
      {...tapOf(prefs)}
      accessibilityLabel={text}
      style={{ height: "match_parent", width: "match_parent", backgroundColor: p.bg, borderRadius: 22, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" }}
    >
      {lines.slice(0, 3).map((l, i) => (
        <FlexWidget key={i} style={{ marginRight: 5 }}>
          <Badge line={l} size={22} p={p} />
        </FlexWidget>
      ))}
      {bad.length ? (
        <FlexWidget style={{ marginLeft: 6, marginRight: 6 }}>
          <Icon name="alert" color={p.ink} size={15} />
        </FlexWidget>
      ) : null}
      <FlexWidget style={{ flex: 1, marginLeft: bad.length ? 0 : 6 }}>
        <T s={text} size={14} color={bad.length ? p.ink : p.muted} weight={bad.length ? "600" : "400"} lines={2} />
      </FlexWidget>
    </FlexWidget>
  );
}

// ---------------------------------------------------------------- réveil de l'objet (2 × 1)
export function ReveilWidget(props: WProps) {
  const { prefs, p, w } = ctx(props);
  const a = props.d.alarm;
  return (
    <FlexWidget
      {...tapOf(prefs)}
      accessibilityLabel={a ? `${t("Réveil")} ${a.time}` : t("Aucun réveil")}
      style={{ height: "match_parent", width: "match_parent", backgroundColor: p.bg, borderRadius: 22, paddingHorizontal: 16, flexDirection: "column", justifyContent: "center" }}
    >
      <T s={`${t("Réveil")}${a?.label && w >= 200 ? ` · ${a.label}` : ""}`.toUpperCase()} size={11} color={p.muted} weight="600" style={{ letterSpacing: 0.5 }} />
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "flex-end" }}>
        <T s={a ? a.time : t("Aucun réveil")} size={a ? 26 : 15} color={p.ink} weight="700" />
        {a && w >= 150 ? (
          <FlexWidget style={{ flex: 1, marginLeft: 6 }}>
            <T s={t(a.when)} size={12} color={p.muted} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
    </FlexWidget>
  );
}

// ---------------------------------------------------------------- « Composé » : le widget décrit avec vos mots
const spotKey = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
export { spotKey };

function Sep({ p, dense }: { p: Pal; dense: boolean }) {
  return <FlexWidget style={{ width: 1, height: 44, backgroundColor: p.hair, marginHorizontal: dense ? 10 : 14 }} />;
}

// une case : seule, elle prend toute la largeur ; à trois (« dense »), tout est un peu plus petit
type CellProps = { d: WidgetData; now: number; prefs: WidgetPrefs; p: Pal; solo: boolean; dense: boolean; stack?: boolean };

function TransitCell({ part, d, now, prefs, p, solo, dense, stack }: CellProps & { part: TransitPart }) {
  const all = stopsOf(d, now, true);
  const which = activeStop(part, new Date(now));
  const s = all.find((x) => x.id === which.stop) ?? all.find((x) => x.id === part.stop);
  if (!s) return <T s={part.station} size={14} color={p.muted} />;
  const u = upcoming(s, now);
  const nx = nextText(u.deps, now, prefs.units, 1);
  const go = part.leave && u.leaveAt != null;
  const sub = go ? `${t("Partez à")} ${hm(u.leaveAt as number)}` : dense || !nx ? s.station : `${t("puis")} ${nx} · ${s.station}`;
  return (
    <FlexWidget style={{ ...(stack ? { width: "match_parent" as const } : { flex: solo ? 1 : 3 }), flexDirection: "row", alignItems: "center" }}>
      <Badge line={s.line} size={dense ? 24 : 30} p={p} />
      <FlexWidget style={{ flex: 1, marginLeft: dense ? 8 : 10, flexDirection: "column" }}>
        <Big dep={u.deps[0] ?? null} now={now} units={prefs.units} size={dense ? 34 : 40} p={p} />
        <T s={sub} size={12} color={go ? p.ink : p.muted} weight={go ? "600" : "400"} />
      </FlexWidget>
    </FlexWidget>
  );
}

function WeatherCell({ part, d, spots, p }: CellProps & { part: Extract<WidgetRecipe["parts"][number], { kind: "weather" }>; spots: WProps["spots"] }) {
  const w = part.lat != null && part.lon != null ? (spots?.[spotKey(part.lat, part.lon)] ?? null) : d.wx ? { temp: d.wx.temp, code: d.wx.code, night: d.wx.night } : null;
  return (
    <FlexWidget style={{ flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
      <Icon name={weatherIcon(w?.code, w?.night)} color={p.ink} size={22} />
      <T s={w ? `${w.temp}°` : "—"} size={18} color={p.ink} weight="700" style={{ marginTop: 2 }} />
      <T s={part.place ?? t("Météo")} size={12} color={p.muted} />
    </FlexWidget>
  );
}

function AgendaCell({ d, now, p, solo }: CellProps) {
  const m = d.meeting && d.meeting.at > now ? d.meeting : null;
  return (
    <FlexWidget style={{ flex: solo ? 1 : 2, flexDirection: "column", justifyContent: "center" }}>
      <T s={m ? hm(m.at) : t("Agenda")} size={15} color={p.ink} weight="700" />
      <T s={m ? m.title : t("Rien de prévu")} size={13} color={m ? p.ink : p.muted} />
      {m?.leaveAt ? <T s={`${t("partir à")} ${hm(m.leaveAt)}`} size={12} color={p.muted} /> : null}
    </FlexWidget>
  );
}

function BirthdayCell({ d, p, solo }: CellProps) {
  return (
    <FlexWidget style={{ flex: solo ? 1 : 2, flexDirection: "column", justifyContent: "center" }}>
      <T s={t("Anniversaire")} size={12} color={p.muted} />
      <T s={d.birthdayName ?? t("Aucun aujourd’hui")} size={15} color={d.birthdayName ? p.ink : p.muted} weight="600" />
    </FlexWidget>
  );
}

/** En petit (2 × 2), les cases s'empilent : la première en grand, les autres sur une ligne chacune. */
function InlineCell({ part, d, now, p, spots }: { part: WidgetRecipe["parts"][number]; d: WidgetData; now: number; p: Pal; spots: WProps["spots"] }) {
  if (part.kind === "weather") {
    const w = part.lat != null && part.lon != null ? (spots?.[spotKey(part.lat, part.lon)] ?? null) : d.wx ? { temp: d.wx.temp, code: d.wx.code, night: d.wx.night } : null;
    return (
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        <Icon name={weatherIcon(w?.code, w?.night)} color={p.ink} size={16} />
        <T s={w ? `${w.temp}°` : "—"} size={15} color={p.ink} weight="700" style={{ marginLeft: 6 }} />
        <FlexWidget style={{ flex: 1, marginLeft: 6 }}>
          <T s={part.place ?? t("Météo")} size={12} color={p.muted} />
        </FlexWidget>
      </FlexWidget>
    );
  }
  if (part.kind === "agenda") {
    const m = d.meeting && d.meeting.at > now ? d.meeting : null;
    return (
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        <T s={m ? hm(m.at) : t("Agenda")} size={14} color={p.ink} weight="700" />
        <FlexWidget style={{ flex: 1, marginLeft: 6 }}>
          <T s={m ? m.title : t("Rien de prévu")} size={13} color={m ? p.ink : p.muted} />
        </FlexWidget>
      </FlexWidget>
    );
  }
  return (
    <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
      <T s={d.birthdayName ? t(`Anniversaire de ${d.birthdayName}`) : t("Aucun anniversaire")} size={13} color={d.birthdayName ? p.ink : p.muted} weight={d.birthdayName ? "600" : "400"} />
    </FlexWidget>
  );
}

export function ComposeWidget(props: WProps) {
  const { prefs, now, p, h, w } = ctx(props);
  const d = props.d;
  const r = props.recipe;
  if (!r || !r.parts.length) return <Empty text="Décrivez votre widget dans l’appli : Téléphone › Widgets › Créer un widget." p={p} prefs={prefs} tap={{ clickAction: "OPEN_URI", clickActionData: { uri: "frontend://widget-creer" } }} />;
  const cells = r.parts.filter((x) => x.kind !== "alerts");
  const wantsAlerts = r.parts.some((x) => x.kind === "alerts");
  // l'info trafic : un bandeau seulement quand une de vos lignes est perturbée
  const codes = new Set(stopsOf(d, now).map((s) => s.line.code));
  const alert = wantsAlerts && d.alert && (!d.alert.codes.length || d.alert.codes.some((c) => codes.has(c))) ? d.alert : null;
  const banner = !!alert && h >= 150;
  const solo = cells.length === 1;
  const dense = cells.length >= 3;
  const c: CellProps = { d, now, prefs, p, solo, dense };
  // V11 suite, point 10 : « en grand » — le premier départ en très gros, la météo en haut à droite, le reste en petit
  const firstTransit = cells.find((x): x is TransitPart => x.kind === "transit");
  if (r.big && firstTransit && w >= 250 && h >= 140) return <BigCompose part={firstTransit} recipe={r} spots={props.spots} c={c} alert={alert} />;
  if (w < 250 && cells.length > 1) {
    const [first, ...rest] = cells;
    return (
      <Root p={p} prefs={prefs} label={r.text} pad={14} center>
        {first.kind === "transit" ? <TransitCell part={first} {...c} solo dense stack /> : <InlineCell part={first} d={d} now={now} p={p} spots={props.spots} />}
        {rest.map((x, i) => (
          <FlexWidget key={`i${i}`} style={{ width: "match_parent", flexDirection: "column" }}>
            <FlexWidget style={{ width: "match_parent", height: 1, backgroundColor: p.hair, marginVertical: 9 }} />
            {x.kind === "transit" ? <TransitCell part={x} {...c} solo dense stack /> : <InlineCell part={x} d={d} now={now} p={p} spots={props.spots} />}
          </FlexWidget>
        ))}
      </Root>
    );
  }
  return (
    <Root p={p} prefs={prefs} label={r.text} center={!banner} top={banner}>
      {banner && alert ? <Banner text={`${alert.label} · ${t(alert.text)}`} p={p} /> : null}
      {banner ? <FlexWidget style={{ flex: 1 }} /> : null}
      {cells.length ? (
        <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
          {cells.flatMap((x, i) => {
            const cell =
              x.kind === "transit" ? (
                <TransitCell key={`c${i}`} part={x} {...c} />
              ) : x.kind === "weather" ? (
                <WeatherCell key={`c${i}`} part={x} spots={props.spots} {...c} />
              ) : x.kind === "agenda" ? (
                <AgendaCell key={`c${i}`} {...c} />
              ) : (
                <BirthdayCell key={`c${i}`} {...c} />
              );
            return i ? [<Sep key={`s${i}`} p={p} dense={dense} />, cell] : [cell];
          })}
        </FlexWidget>
      ) : (
        <T s={alert ? `${alert.label} · ${t(alert.text)}` : t("Trafic normal sur vos lignes")} size={15} color={alert ? p.ink : p.muted} weight={alert ? "600" : "400"} lines={2} />
      )}
      {banner ? <FlexWidget style={{ flex: 1 }} /> : null}
    </Root>
  );
}

function BigCompose({ part, recipe, spots, c, alert }: { part: TransitPart; recipe: WidgetRecipe; spots: WProps["spots"]; c: CellProps; alert: WidgetData["alert"] | null }) {
  const { d, now, prefs, p } = c;
  const all = stopsOf(d, now, true);
  const which = activeStop(part, new Date(now));
  const s = all.find((x) => x.id === which.stop) ?? all.find((x) => x.id === part.stop);
  const wxPart = recipe.parts.find((x): x is Extract<WidgetRecipe["parts"][number], { kind: "weather" }> => x.kind === "weather");
  const w = !wxPart ? null : wxPart.lat != null && wxPart.lon != null ? (spots?.[spotKey(wxPart.lat, wxPart.lon)] ?? null) : d.wx ? { temp: d.wx.temp, code: d.wx.code, night: d.wx.night } : null;
  const u = s ? upcoming(s, now) : { deps: [] as number[], leaveAt: null as number | null };
  const nx = u.deps[1] != null ? `${t("puis")} ${hm(u.deps[1])}` : "";
  const go = part.leave && u.leaveAt != null ? `${t("Partez à")} ${hm(u.leaveAt as number)}` : "";
  const precip = d.wx?.precip ?? null;
  const second = alert ? `${alert.label} · ${t(alert.text)}` : wxPart && wxPart.lat == null && precip ? t(precip) : (wxPart?.place ?? "");
  return (
    <Root p={p} prefs={prefs} label={recipe.text} pad={18}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        {s ? <Badge line={s.line} size={24} p={p} /> : null}
        <FlexWidget style={{ flex: 1, marginLeft: 8 }}>
          <T s={s?.station ?? part.station} size={16} color={p.ink} weight="700" />
        </FlexWidget>
        {wxPart ? (
          <FlexWidget style={{ flexDirection: "row", alignItems: "center" }}>
            <Icon name={weatherIcon(w?.code, w?.night)} color={p.ink} size={18} />
            <T s={w ? `${w.temp}°` : "—"} size={18} color={p.ink} weight="700" style={{ marginLeft: 5 }} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
      <FlexWidget style={{ flex: 1 }} />
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "flex-end" }}>
        <Big dep={u.deps[0] ?? null} now={now} units={prefs.units} size={52} p={p} />
        <FlexWidget style={{ flex: 1, flexDirection: "column", alignItems: "flex-end" }}>
          {go || nx ? <T s={go || nx} size={15} color={go ? p.ink : p.muted} weight={go ? "600" : "400"} /> : null}
          {second ? <T s={second} size={15} color={p.muted} /> : null}
        </FlexWidget>
      </FlexWidget>
    </Root>
  );
}

function a11y(s: WidgetStop, u: { deps: number[]; leaveAt: number | null }, now: number) {
  const first = u.deps[0];
  return [`${s.line.code} ${s.station}`, first != null ? t(`Dans ${mins(first, now)} min`) : "", u.leaveAt != null ? `${t("Partez à")} ${hm(u.leaveAt)}` : ""].filter(Boolean).join(", ");
}

// « 8:12 » → l'heure exacte (aujourd'hui, ou demain si elle vient de passer depuis plus de 2 h : passage après minuit)
export function epochOf(s: string, at = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
  if (!m) return null;
  const d = new Date(at);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < at - 2 * 3600000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export const WIDGETS: Record<string, (p: WProps) => any> = {
  QuaiPartir: PartirWidget,
  QuaiLignes: LignesWidget,
  QuaiReveil: ReveilWidget,
  QuaiDheure: QuaiWidget,
  QuaiDepart: DepartWidget,
  QuaiJournee: JourneeWidget,
  QuaiTrafic: TraficWidget,
  QuaiCompose: ComposeWidget,
};

/** Le dessin à donner à Android : clair et sombre (il choisit selon le téléphone), ou une seule apparence. */
export function representation(name: string, props: Omit<WProps, "dark">): WidgetRepresentation {
  const W = WIDGETS[name] ?? QuaiWidget;
  const prefs = props.prefs ?? DEFAULT_PREFS;
  if (name === "QuaiLignes" && prefs.linesDark) return W({ ...props, dark: true });
  if (name === "QuaiCompose" && props.recipe?.dark) return W({ ...props, dark: true }); // « sur fond noir »
  if (prefs.theme === "light") return W({ ...props, dark: false });
  if (prefs.theme === "dark") return W({ ...props, dark: true });
  return { light: W({ ...props, dark: false }), dark: W({ ...props, dark: true }) };
}
