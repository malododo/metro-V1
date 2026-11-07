// Widgets Android « Quai d'heure ». Les heures de départ sont écrites en heures (« 7:12 ») : elles restent justes
// même si Android ne redessine un widget que toutes les 30 min.
//  · QuaiDheure (4 × 2) : le prochain départ, les suivants, l'heure à laquelle partir et le prochain rendez-vous
//  · QuaiDepart (2 × 2) : le prochain départ seul, en très grand
//  · QuaiJournee (4 × 2) : la journée — météo, rendez-vous et anniversaire
//  · QuaiTrafic (4 × 1) : l'état de vos lignes
//  · QuaiPartir (2 × 2) : l'heure à laquelle partir (temps de marche compris)        — téléphone seulement
//  · QuaiLignes (4 × 2) : jusqu'à 3 lignes, chacune avec ses deux prochains passages — téléphone seulement
//  · QuaiReveil (2 × 1) : le prochain réveil de l'écran                               — téléphone seulement
import { FlexWidget, TextWidget } from "react-native-android-widget";

export type WidgetLine = { code: string; color: string; text_color: string };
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
};

const INK = "#000000";
const MUTED = "#8A8A8E";
const CARD = "#FFFFFF";
const PINK = "#FF2D55";
const ORANGE = "#FF9500";
const GREEN = "#34C759";
const hex = (c?: string) => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? (c as `#${string}`) : ("#1C1C1E" as const));
const card = { height: "match_parent", width: "match_parent", backgroundColor: CARD, borderRadius: 22, padding: 16 } as const;

function Badge({ line, size = 13 }: { line: WidgetLine; size?: number }) {
  return (
    <FlexWidget style={{ backgroundColor: hex(line.color), borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2 }}>
      <TextWidget text={line.code} style={{ fontSize: size, color: hex(line.text_color), fontWeight: "700" }} />
    </FlexWidget>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, justifyContent: "center" }}>
      <TextWidget text="Quai d’heure" style={{ fontSize: 15, color: INK, fontWeight: "600" }} />
      <TextWidget text={text} style={{ fontSize: 13, color: MUTED, marginTop: 4 }} maxLines={3} />
    </FlexWidget>
  );
}

export function QuaiWidget({ d }: { d: WidgetData }) {
  if (d.empty) return <Empty text={d.empty} />;
  const [first, ...rest] = d.times;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, flexDirection: "column", justifyContent: "space-between" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        {d.line ? (
          <FlexWidget style={{ marginRight: 8 }}>
            <Badge line={d.line} />
          </FlexWidget>
        ) : null}
        <FlexWidget style={{ flex: 1 }}>
          <TextWidget text={d.station ?? ""} style={{ fontSize: 14, color: INK, fontWeight: "600" }} maxLines={1} truncate="END" />
          {d.direction ? <TextWidget text={`→ ${d.direction}`} style={{ fontSize: 12, color: MUTED }} maxLines={1} truncate="END" /> : null}
        </FlexWidget>
        {d.updated ? <TextWidget text={d.updated} style={{ fontSize: 11, color: MUTED }} /> : null}
      </FlexWidget>

      <FlexWidget style={{ flexDirection: "row", alignItems: "flex-end" }}>
        <TextWidget text={first ?? "—"} style={{ fontSize: 40, color: INK, fontWeight: "700" }} />
        <TextWidget text={rest.slice(0, 3).join("   ")} style={{ fontSize: 17, color: MUTED, marginLeft: 12, marginBottom: 6 }} maxLines={1} />
      </FlexWidget>

      <TextWidget text={[d.leave, d.note].filter(Boolean).join("  ·  ")} style={{ fontSize: 12, color: MUTED }} maxLines={1} truncate="END" />
    </FlexWidget>
  );
}

// 2 × 2 : le prochain départ, en très grand
export function DepartWidget({ d }: { d: WidgetData }) {
  if (d.empty) return <Empty text={d.empty} />;
  const [first, second] = d.times;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, flexDirection: "column", justifyContent: "space-between" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        {d.line ? <Badge line={d.line} /> : null}
        <TextWidget text={d.direction ? `→ ${d.direction}` : (d.station ?? "")} style={{ fontSize: 12, color: MUTED, marginLeft: d.line ? 6 : 0 }} maxLines={1} truncate="END" />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "column" }}>
        <TextWidget text={first ?? "—"} style={{ fontSize: 44, color: INK, fontWeight: "700" }} />
        <TextWidget text={second ? `puis ${second}` : " "} style={{ fontSize: 14, color: MUTED }} />
      </FlexWidget>
      <TextWidget text={d.leave ?? d.station ?? ""} style={{ fontSize: 12, color: d.leave ? INK : MUTED, fontWeight: d.leave ? "600" : "400" }} maxLines={1} truncate="END" />
    </FlexWidget>
  );
}

// 4 × 2 : la journée
export function JourneeWidget({ d }: { d: WidgetData }) {
  const events = d.events ?? [];
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, flexDirection: "column", justifyContent: "space-between" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        <TextWidget text={d.day ?? "Aujourd’hui"} style={{ fontSize: 15, color: INK, fontWeight: "700" }} maxLines={1} />
        <FlexWidget style={{ flex: 1 }} />
        {d.weather ? <TextWidget text={d.weather} style={{ fontSize: 13, color: MUTED }} maxLines={1} /> : null}
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "column", width: "match_parent" }}>
        {events.length ? (
          events.slice(0, d.birthday ? 2 : 3).map((e, i) => (
            <FlexWidget key={i} style={{ flexDirection: "row", alignItems: "center", marginTop: i ? 4 : 0, width: "match_parent" }}>
              <FlexWidget style={{ width: 3, height: 16, borderRadius: 2, backgroundColor: PINK, marginRight: 8 }} />
              <TextWidget text={e.time || "Journée"} style={{ fontSize: 13, color: MUTED, fontWeight: "600" }} />
              <TextWidget text={`  ${e.title}`} style={{ fontSize: 14, color: INK }} maxLines={1} truncate="END" />
            </FlexWidget>
          ))
        ) : (
          <TextWidget text="Rien de prévu aujourd’hui" style={{ fontSize: 14, color: MUTED }} />
        )}
      </FlexWidget>
      {d.birthday ? (
        <TextWidget text={`🎂  ${d.birthday}`} style={{ fontSize: 13, color: PINK, fontWeight: "600" }} maxLines={1} truncate="END" />
      ) : (
        <TextWidget text={d.updated ? `Mis à jour à ${d.updated}` : " "} style={{ fontSize: 11, color: MUTED }} />
      )}
    </FlexWidget>
  );
}

// 4 × 1 : l'état de vos lignes
export function TraficWidget({ d }: { d: WidgetData }) {
  const lines = d.lines ?? [];
  if (!lines.length) return <Empty text={d.empty ?? "Choisissez vos lignes dans l’appli."} />;
  const bad = lines.filter((l) => !l.ok);
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, paddingVertical: 10, flexDirection: "row", alignItems: "center" }}>
      <FlexWidget style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: bad.length ? ORANGE : GREEN, marginRight: 10 }} />
      <FlexWidget style={{ flexDirection: "row", marginRight: 10 }}>
        {lines.slice(0, 3).map((l, i) => (
          <FlexWidget key={i} style={{ marginRight: 4 }}>
            <Badge line={l} size={12} />
          </FlexWidget>
        ))}
      </FlexWidget>
      <TextWidget
        text={bad.length ? bad.map((l) => `${l.code} : ${l.text}`).join(" · ") : "Trafic normal sur vos lignes"}
        style={{ fontSize: 13, color: bad.length ? INK : MUTED, fontWeight: bad.length ? "600" : "400" }}
        maxLines={2}
        truncate="END"
      />
    </FlexWidget>
  );
}

// 2 × 2 : quand partir (le téléphone sait où vous êtes et combien de temps il faut pour marcher)
export function PartirWidget({ d }: { d: WidgetData }) {
  if (d.empty) return <Empty text={d.empty} />;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, flexDirection: "column", justifyContent: "space-between" }}>
      <TextWidget text="Partez à" style={{ fontSize: 13, color: MUTED, fontWeight: "600" }} />
      <TextWidget text={d.leaveAt ?? d.times[0] ?? "—"} style={{ fontSize: 42, color: INK, fontWeight: "700" }} />
      <FlexWidget style={{ flexDirection: "row", alignItems: "center", width: "match_parent" }}>
        {d.line ? <Badge line={d.line} size={12} /> : null}
        <TextWidget
          text={`${d.line ? "  " : ""}${d.times[0] ? `départ ${d.times[0]}` : ""}${d.walk ? ` · ${d.walk} min à pied` : ""}`}
          style={{ fontSize: 12, color: MUTED }}
          maxLines={1}
          truncate="END"
        />
      </FlexWidget>
    </FlexWidget>
  );
}

// 4 × 2 : mes lignes, chacune avec ses prochains passages
export function LignesWidget({ d }: { d: WidgetData }) {
  const rows = (d.multi ?? []).slice(0, 3);
  if (!rows.length) return <Empty text={d.empty ?? "Choisissez vos lignes dans l’appli."} />;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, paddingVertical: 12, flexDirection: "column", justifyContent: "space-around" }}>
      {rows.map((r, i) => (
        <FlexWidget key={i} style={{ flexDirection: "row", alignItems: "center", width: "match_parent" }}>
          <Badge line={r.line} size={12} />
          <FlexWidget style={{ flex: 1, marginLeft: 8 }}>
            <TextWidget text={r.station} style={{ fontSize: 13, color: INK, fontWeight: "600" }} maxLines={1} truncate="END" />
            <TextWidget text={r.direction ? `→ ${r.direction}` : "les deux sens"} style={{ fontSize: 11, color: MUTED }} maxLines={1} truncate="END" />
          </FlexWidget>
          <TextWidget text={r.times.slice(0, 2).join("  ") || "—"} style={{ fontSize: 17, color: INK, fontWeight: "700" }} />
        </FlexWidget>
      ))}
    </FlexWidget>
  );
}

// 2 × 1 : le prochain réveil de l'écran
export function ReveilWidget({ d }: { d: WidgetData }) {
  const a = d.alarm;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ ...card, paddingVertical: 10, flexDirection: "row", alignItems: "center" }}>
      <TextWidget text="⏰" style={{ fontSize: 22, marginRight: 10 }} />
      <FlexWidget style={{ flex: 1 }}>
        <TextWidget text={a ? a.time : "Aucun réveil"} style={{ fontSize: a ? 26 : 15, color: INK, fontWeight: "700" }} />
        <TextWidget text={a ? `${a.when}${a.label ? ` · ${a.label}` : ""}` : "Réglez-le dans l’appli"} style={{ fontSize: 12, color: MUTED }} maxLines={1} truncate="END" />
      </FlexWidget>
    </FlexWidget>
  );
}

export const WIDGETS: Record<string, (p: { d: WidgetData }) => any> = {
  QuaiPartir: PartirWidget,
  QuaiLignes: LignesWidget,
  QuaiReveil: ReveilWidget,
  QuaiDheure: QuaiWidget,
  QuaiDepart: DepartWidget,
  QuaiJournee: JourneeWidget,
  QuaiTrafic: TraficWidget,
};
