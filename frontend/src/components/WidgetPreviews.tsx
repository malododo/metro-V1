// Aperçus des widgets du téléphone, dessinés comme sur l'écran d'accueil (mêmes contenus que src/widget/QuaiWidget.tsx,
// à la vraie taille d'un widget de 2 ou 4 cases), avec vos données quand l'appli les a, sinon un exemple.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Text, View } from "react-native";

import type { WidgetData, WidgetLine } from "@/src/widget/QuaiWidget";
import { fonts } from "@/src/theme";

const INK = "#000000";
const MUTED = "#8A8A8E";
const PINK = "#FF2D55";
const ORANGE = "#FF9500";
const GREEN = "#34C759";
const hex = (c?: string) => (/^#[0-9a-fA-F]{6}$/.test(c ?? "") ? (c as string) : "#1C1C1E");

// Un exemple parlant quand l'appli n'a pas encore de départs
export const SAMPLE: WidgetData = {
  line: { code: "12", color: "#007852", text_color: "#FFFFFF" },
  station: "Abbesses",
  direction: "Mairie d’Issy",
  times: ["8:31", "8:34", "8:39", "8:45"],
  leave: "Partir à 8:27",
  note: "9:30 Réunion d’équipe",
  updated: "8:24",
  day: "Mardi 3 novembre",
  weather: "12° · 8° / 15°",
  events: [{ time: "9:30", title: "Réunion d’équipe" }, { time: "14:30", title: "Dentiste" }],
  birthday: "Anniversaire de Léa · 30 ans",
  lines: [
    { code: "12", color: "#007852", text_color: "#FFFFFF", ok: true, text: "normal" },
    { code: "2", color: "#003CA6", text_color: "#FFFFFF", ok: true, text: "normal" },
    { code: "A", color: "#E2231A", text_color: "#FFFFFF", ok: false, text: "travaux" },
  ],
  leaveAt: "8:27",
  walk: 4,
  multi: [
    { line: { code: "12", color: "#007852", text_color: "#FFFFFF" }, station: "Abbesses", direction: "Mairie d’Issy", times: ["8:31", "8:34"] },
    { line: { code: "2", color: "#003CA6", text_color: "#FFFFFF" }, station: "Pigalle", direction: "Nation", times: ["8:33", "8:38"] },
    { line: { code: "A", color: "#E2231A", text_color: "#FFFFFF" }, station: "Auber", direction: "Boissy", times: ["8:40", "8:52"] },
  ],
  alarm: { time: "7:00", when: "demain", label: "Semaine" },
};

// Les données de l'appli si elles sont utilisables, sinon l'exemple (champ par champ)
export function previewData(d: WidgetData | null): WidgetData {
  if (!d || d.empty || !d.times?.length) return { ...SAMPLE, ...(d?.alarm ? { alarm: d.alarm } : {}), ...(d?.day ? { day: d.day } : {}) };
  return {
    ...SAMPLE,
    ...d,
    events: d.events?.length ? d.events : SAMPLE.events,
    multi: d.multi?.length ? d.multi : SAMPLE.multi,
    lines: d.lines?.length ? d.lines : SAMPLE.lines,
    leaveAt: d.leaveAt ?? SAMPLE.leaveAt,
  };
}

function Badge({ line, size = 13 }: { line: WidgetLine; size?: number }) {
  return (
    <View style={{ backgroundColor: hex(line.color), borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2, minWidth: size + 12, alignItems: "center" }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: size, lineHeight: size + 4, color: hex(line.text_color) }}>{line.code}</Text>
    </View>
  );
}

const T = ({ s, size, color = INK, weight = "regular", style, lines = 1 }: { s: string; size: number; color?: string; weight?: "regular" | "medium" | "semibold" | "bold"; style?: any; lines?: number }) => (
  <Text numberOfLines={lines} style={[{ fontFamily: fonts[weight], fontSize: size, color, fontVariant: ["tabular-nums"] }, style]}>
    {s}
  </Text>
);

// Taille de police pour qu'un texte en gras tienne sur une largeur (chiffres à chasse fixe : ~0,62 em chacun)
const fitSize = (s: string, width: number, max: number) => Math.max(12, Math.min(max, Math.floor(width / (s.length * 0.62))));

const card = (w: number, h: number, dark = false) => ({
  width: w,
  height: h,
  borderRadius: 22,
  padding: 14,
  backgroundColor: dark ? "#111113" : "#FFFFFF",
  shadowColor: "#000",
  shadowOpacity: 0.12,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 4 },
  elevation: 4,
});

export function QuaiPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const [first, ...rest] = d.times;
  return (
    <View style={[card(w, h), { justifyContent: "space-between" }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {d.line ? <Badge line={d.line} /> : null}
        <View style={{ flex: 1 }}>
          <T s={d.station ?? ""} size={14} weight="semibold" />
          {d.direction ? <T s={`→ ${d.direction}`} size={12} color={MUTED} /> : null}
        </View>
        {d.updated ? <T s={d.updated} size={11} color={MUTED} /> : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
        <T s={first ?? "—"} size={40} weight="bold" style={{ lineHeight: 44 }} />
        <T s={rest.slice(0, 3).join("   ")} size={17} color={MUTED} style={{ marginBottom: 5, flex: 1 }} />
      </View>
      <T s={[d.leave, d.note].filter(Boolean).join("  ·  ")} size={12} color={MUTED} />
    </View>
  );
}

export function DepartPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const [first, second] = d.times;
  return (
    <View style={[card(w, h), { justifyContent: "space-between" }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {d.line ? <Badge line={d.line} /> : null}
        <T s={d.direction ? `→ ${d.direction}` : (d.station ?? "")} size={12} color={MUTED} style={{ flex: 1 }} />
      </View>
      <View>
        <T s={first ?? "—"} size={44} weight="bold" style={{ lineHeight: 48 }} />
        <T s={second ? `puis ${second}` : " "} size={14} color={MUTED} />
      </View>
      <T s={d.leave ?? d.station ?? ""} size={12} color={d.leave ? INK : MUTED} weight={d.leave ? "semibold" : "regular"} />
    </View>
  );
}

export function JourneePreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const events = d.events ?? [];
  return (
    <View style={[card(w, h), { justifyContent: "space-between" }]}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <T s={d.day ?? "Aujourd’hui"} size={15} weight="bold" style={{ flex: 1 }} />
        {d.weather ? <T s={d.weather} size={13} color={MUTED} /> : null}
      </View>
      <View style={{ gap: 4 }}>
        {events.slice(0, d.birthday ? 2 : 3).map((e, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ width: 3, height: 16, borderRadius: 2, backgroundColor: PINK, marginRight: 8 }} />
            <T s={e.time || "Journée"} size={13} color={MUTED} weight="semibold" />
            <T s={`  ${e.title}`} size={14} style={{ flex: 1 }} />
          </View>
        ))}
      </View>
      {d.birthday ? <T s={`🎂  ${d.birthday}`} size={13} color={PINK} weight="semibold" /> : <T s=" " size={11} />}
    </View>
  );
}

export function TraficPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const lines = d.lines ?? [];
  const bad = lines.filter((l) => !l.ok);
  return (
    <View style={[card(w, h), { paddingVertical: 10, flexDirection: "row", alignItems: "center" }]}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: bad.length ? ORANGE : GREEN, marginRight: 10 }} />
      <View style={{ flexDirection: "row", gap: 4, marginRight: 10 }}>
        {lines.slice(0, 3).map((l, i) => (
          <Badge key={i} line={l} size={12} />
        ))}
      </View>
      <T s={bad.length ? bad.map((l) => `${l.code} : ${l.text}`).join(" · ") : "Trafic normal sur vos lignes"} size={13} color={bad.length ? INK : MUTED} weight={bad.length ? "semibold" : "regular"} lines={2} style={{ flex: 1 }} />
    </View>
  );
}

export function PartirPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  return (
    <View style={[card(w, h), { justifyContent: "space-between" }]}>
      <T s="Partez à" size={13} color={MUTED} weight="semibold" />
      {/* l'heure tient toujours en entier : la police suit la largeur du widget */}
      <T s={d.leaveAt ?? d.times[0] ?? "—"} size={fitSize(d.leaveAt ?? d.times[0] ?? "—", w - 28, 42)} weight="bold" />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {d.line ? <Badge line={d.line} size={12} /> : null}
        <T s={`${d.times[0] ? `départ ${d.times[0]}` : ""}${d.walk ? ` · ${d.walk} min` : ""}`} size={12} color={MUTED} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

export function LignesPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const rows = (d.multi ?? []).slice(0, 3);
  return (
    <View style={[card(w, h), { paddingVertical: 12, justifyContent: "space-around" }]}>
      {rows.map((r, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center" }}>
          <Badge line={r.line} size={12} />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <T s={r.station} size={13} weight="semibold" />
            <T s={r.direction ? `→ ${r.direction}` : "les deux sens"} size={11} color={MUTED} />
          </View>
          <T s={r.times.slice(0, 2).join("  ") || "—"} size={17} weight="bold" />
        </View>
      ))}
    </View>
  );
}

export function ReveilPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  const a = d.alarm;
  return (
    <View style={[card(w, h), { paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 10 }]}>
      <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: ORANGE, alignItems: "center", justifyContent: "center" }}>
        <Lucide name="alarm-clock" size={19} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1 }}>
        <T s={a ? a.time : "Aucun réveil"} size={a ? fitSize(a.time, w - 28 - 44, 24) : 15} weight="bold" />
        <T s={a ? `${a.when}${a.label ? ` · ${a.label}` : ""}` : "Réglez-le dans l’appli"} size={12} color={MUTED} />
      </View>
    </View>
  );
}

// Compte à rebours (widget natif) : fond noir, les minutes qui défilent
export function CountdownPreview({ d, w, h }: { d: WidgetData; w: number; h: number }) {
  return (
    <View style={[card(w, h, true), { justifyContent: "center", gap: 2 }]}>
      <T s={`${d.line?.code ?? ""} · ${d.station ?? ""}`} size={13} color="rgba(255,255,255,0.7)" />
      <T s="4:32" size={fitSize("4:32", w - 28, 38)} color="#FFFFFF" weight="bold" />
      <T s={d.times[1] ? `puis ${d.times[1]}` : " "} size={13} color="rgba(255,255,255,0.7)" />
    </View>
  );
}

export type PhoneWidget = {
  name: string; // nom Android (ou classe du widget natif)
  label: string;
  sub: string;
  cols: 2 | 4;
  rows: 1 | 2;
  Draw: (p: { d: WidgetData; w: number; h: number }) => React.ReactElement;
};

export const PHONE_WIDGETS: PhoneWidget[] = [
  { name: "QuaiDheure", label: "Quai d’heure", sub: "Votre prochain départ, les suivants et l’heure à laquelle partir", cols: 4, rows: 2, Draw: QuaiPreview },
  { name: "QuaiDepart", label: "Prochain départ", sub: "Votre prochain départ, en très grand", cols: 2, rows: 2, Draw: DepartPreview },
  { name: "QuaiPartir", label: "Quand partir", sub: "L’heure à laquelle sortir, marche comprise", cols: 2, rows: 2, Draw: PartirPreview },
  { name: "expo.modules.appicon.CountdownWidget", label: "Compte à rebours", sub: "Les minutes avant votre métro défilent jusqu’à zéro", cols: 2, rows: 2, Draw: CountdownPreview },
  { name: "QuaiReveil", label: "Réveil de l’écran", sub: "Le prochain réveil de votre objet", cols: 2, rows: 1, Draw: ReveilPreview },
  { name: "QuaiLignes", label: "Mes lignes", sub: "Trois lignes, leurs deux prochains passages", cols: 4, rows: 2, Draw: LignesPreview },
  { name: "QuaiJournee", label: "Ma journée", sub: "Météo, rendez-vous et anniversaires du jour", cols: 4, rows: 2, Draw: JourneePreview },
  { name: "QuaiTrafic", label: "Info trafic", sub: "L’état de vos lignes", cols: 4, rows: 1, Draw: TraficPreview },
];

// Taille d'un widget sur l'écran d'accueil (4 colonnes) pour une largeur disponible
export function widgetSize(avail: number, cols: number, rows: number) {
  const gap = 14;
  const cell = (avail - 3 * gap) / 4;
  return { w: Math.round(cols * cell + (cols - 1) * gap), h: rows === 1 ? 76 : 168 };
}
