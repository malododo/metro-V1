// Widget Android « Quai d'heure » : le prochain départ en heures (elles restent justes même si Android
// ne redessine le widget que toutes les 30 min), l'heure à laquelle partir, et le prochain rendez-vous.
import { FlexWidget, TextWidget } from "react-native-android-widget";

export type WidgetData = {
  line?: { code: string; color: string; text_color: string } | null;
  station?: string;
  direction?: string | null;
  times: string[]; // « 6:12 », « 6:15 »…
  leave?: string | null; // « Partir à 6:04 »
  note?: string | null; // anniversaire ou prochain rendez-vous
  updated?: string; // « 6:05 »
  empty?: string | null;
};

const INK = "#000000";
const MUTED = "#8A8A8E";
const hex = (c?: string) => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? (c as `#${string}`) : ("#1C1C1E" as const));

export function QuaiWidget({ d }: { d: WidgetData }) {
  if (d.empty) {
    return (
      <FlexWidget clickAction="OPEN_APP" style={{ height: "match_parent", width: "match_parent", backgroundColor: "#FFFFFF", borderRadius: 22, padding: 16, justifyContent: "center" }}>
        <TextWidget text="Quai d’heure" style={{ fontSize: 15, color: INK, fontWeight: "600" }} />
        <TextWidget text={d.empty} style={{ fontSize: 13, color: MUTED, marginTop: 4 }} maxLines={2} />
      </FlexWidget>
    );
  }
  const [first, ...rest] = d.times;
  return (
    <FlexWidget clickAction="OPEN_APP" style={{ height: "match_parent", width: "match_parent", backgroundColor: "#FFFFFF", borderRadius: 22, padding: 16, flexDirection: "column", justifyContent: "space-between" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center" }}>
        {d.line ? (
          <FlexWidget style={{ backgroundColor: hex(d.line.color), borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2, marginRight: 8 }}>
            <TextWidget text={d.line.code} style={{ fontSize: 13, color: hex(d.line.text_color), fontWeight: "700" }} />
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
