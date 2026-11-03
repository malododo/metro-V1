import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

import { DashboardView, GRID_COLS, GRID_ROWS, MODE_WORD, ResolvedWidget, TransitMode, Widget, WIDGET_META } from "@/src/api";
import { LineBadge } from "@/src/components/ui";
import { EinkWidget, TransitBoard, VelibBody } from "@/src/components/EinkWidget";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export type EditorProps = {
  layout: Widget[];
  selectedId: string | null;
  scale: number;
  onSelect: (id: string) => void;
  onAdd: (x: number, y: number) => void;
  onDrop: (id: string, x: number, y: number) => void;
};

const ICON: Record<string, any> = {
  sun: "sun",
  "cloud-sun": "cloud-sun",
  cloud: "cloud",
  fog: "cloud-fog",
  rain: "cloud-rain",
  snow: "cloud-snow",
  storm: "cloud-lightning",
};

export function occupant(layout: Widget[], x: number, y: number) {
  return layout.find((w) => x >= w.x && x < w.x + w.w && y >= w.y && y < w.y + w.h) ?? null;
}

export function EinkGrid({
  view,
  editor,
  width,
  height,
}: {
  view?: DashboardView;
  editor?: EditorProps;
  width: number;
  height: number;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const resolved = view?.widgets ?? [];
  const byId: Record<string, ResolvedWidget> = Object.fromEntries(resolved.map((w) => [w.id, w]));

  const items: ResolvedWidget[] = editor
    ? editor.layout.map((l) => {
        const r = byId[l.id];
        return { ...l, hidden: r?.hidden ?? false, data: r && r.type === l.type ? r.data : null };
      })
    : resolved.filter((w) => !w.hidden);

  const banner = view?.alert_banner ?? null;
  // Same proportions as the original screen: header, two roomy rows, a quiet footer line
  const PX = 16;
  const PY = 12;
  const GAP = 12;
  const BANNER_H = banner ? 20 : 0;
  const gw = width - 2 * PX;
  const gh = height - 2 * PY - BANNER_H;
  const colW = (gw - GAP) / GRID_COLS;
  const ROW_F = [0.25, 0.3, 0.3, 0.15];
  const rowTop = (y: number) => PY + ROW_F.slice(0, y).reduce((a, b) => a + b, 0) * gh;
  const rect = (x: number, y: number, w: number, h: number) => ({
    left: PX + x * (colW + GAP),
    top: rowTop(y),
    width: w * colW + (w - 1) * GAP,
    height: ROW_F.slice(y, y + h).reduce((a, b) => a + b, 0) * gh,
  });
  const cw = colW + GAP;
  const ch = gh / GRID_ROWS;
  const footerLine =
    !editor && items.some((w) => w.y === 3) && !items.some((w) => w.y < 3 && w.y + w.h > 3);

  return (
    <View style={{ width, height }} testID="eink-grid">
      {editor
        ? Array.from({ length: GRID_COLS * GRID_ROWS }).map((_, i) => {
            const x = i % GRID_COLS;
            const y = Math.floor(i / GRID_COLS);
            if (occupant(editor.layout, x, y)) return null;
            return (
              <Pressable
                key={i}
                testID={`editor-cell-${x}-${y}`}
                onPress={() => editor.onAdd(x, y)}
                style={[s.cell, rect(x, y, 1, 1)]}
              >
                <View style={s.empty}>
                  <Lucide name="plus" size={14} color={colors.muted} />
                </View>
              </Pressable>
            );
          })
        : null}

      {footerLine ? <View style={[s.footerLine, { left: PX, right: PX, top: rowTop(3) + 2 }]} /> : null}

      {items.map((w) => {
        const box = (
          <View
            testID={`eink-widget-${w.id}`}
            style={[s.inner, editor && { paddingHorizontal: 3 }, { opacity: editor && w.hidden ? 0.35 : 1 }]}
          >
            <EinkWidget w={w} alignRight={w.x === 1 && w.w === 1} />
          </View>
        );
        const pos = rect(w.x, w.y, w.w, w.h);
        return editor ? (
          <Draggable
            key={w.id}
            w={w}
            pos={pos}
            cw={cw}
            ch={ch}
            scale={editor.scale}
            selected={w.id === editor.selectedId}
            onSelect={editor.onSelect}
            onDrop={editor.onDrop}
          >
            {box}
          </Draggable>
        ) : (
          <View key={w.id} style={[s.box, pos]}>
            {box}
          </View>
        );
      })}

      {banner ? (
        <View style={s.banner} testID="eink-alert-banner">
          <Lucide name="triangle-alert" size={10} color={colors.einkBg} />
          <Text style={s.bannerText} numberOfLines={1}>
            {banner.kind === "travaux" ? "Travaux" : "Perturbation"} · {banner.text}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Draggable({
  w,
  pos,
  cw,
  ch,
  scale,
  selected,
  onSelect,
  onDrop,
  children,
}: {
  w: Widget;
  pos: { left: number; top: number; width: number; height: number };
  cw: number;
  ch: number;
  scale: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onDrop: (id: string, x: number, y: number) => void;
  children: React.ReactNode;
}) {
  const s = useStyles();
  const [d, setD] = React.useState({ x: 0, y: 0, active: false });
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activateAfterLongPress(250)
    .onStart(() => {
      setD({ x: 0, y: 0, active: true });
    })
    .onUpdate((e) => setD({ x: e.translationX / scale, y: e.translationY / scale, active: true }))
    .onEnd((e) => {
      const nx = Math.round(w.x + e.translationX / scale / cw);
      const ny = Math.round(w.y + e.translationY / scale / ch);
      if (nx !== w.x || ny !== w.y) onDrop(w.id, nx, ny);
    })
    .onFinalize(() => setD({ x: 0, y: 0, active: false }));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(() => onSelect(w.id));
  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <View
        testID={`editor-widget-${w.id}`}
        style={[
          s.box,
          pos,
          s.editBox,
          selected && s.selectedBox,
          d.active && s.dragging,
          { transform: [{ translateX: d.x }, { translateY: d.y }] },
        ]}
      >
        {children}
      </View>
    </GestureDetector>
  );
}

function WidgetBody({ w, cw, ch }: { w: ResolvedWidget; cw: number; ch: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const d = w.data;
  const tall = w.h >= 2;
  const wide = w.w === 2;
  const ink = colors.einkInk;

  if (!d) {
    return (
      <View style={s.placeholder}>
        <Lucide name={WIDGET_META[w.type].icon} size={14} color={ink} />
        <Text style={s.label}>{WIDGET_META[w.type].label}</Text>
      </View>
    );
  }

  switch (w.type) {
    case "transit":
      return <TransitBoard entries={d.entries ?? []} />;
    case "velib":
      return <VelibBody d={d} />;
    case "station":
      return (
        <View style={{ gap: 3 }}>
          <View style={s.rowC}>
            {d.line ? <LineBadge line={d.line} mono /> : null}
            <Text style={[s.strong, { fontSize: tall ? 20 : wide ? 15 : 13, flex: 1 }]} numberOfLines={1}>
              {d.station ?? "—"}
            </Text>
          </View>
          <Text style={s.small} numberOfLines={tall ? 2 : 1}>
            {d.direction ? `→ ${d.direction}` : "↔ Les deux directions"}
          </Text>
        </View>
      );
    case "next":
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={s.label}>Prochain {MODE_WORD[(d.mode as TransitMode) ?? "metro"]}</Text>
          {tall ? (
            <>
              <Text style={[s.huge, { fontSize: 50, lineHeight: 56 }]} testID="eink-next-minutes">
                {d.minutes ?? "—"} min
              </Text>
              <Text style={s.medium}>à {d.time ?? "—"}</Text>
            </>
          ) : (
            <View style={[s.rowC, { justifyContent: "space-between" }]}>
              <Text style={[s.huge, { fontSize: 26, lineHeight: 30 }]} testID="eink-next-minutes">
                {d.minutes ?? "—"} min
              </Text>
              <Text style={s.medium}>{d.time ?? ""}</Text>
            </View>
          )}
        </View>
      );
    case "leave":
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={s.label}>{d.minutes === 0 ? "Départ" : "Partir dans"}</Text>
          <Text style={[s.huge, { fontSize: tall ? 40 : 22, lineHeight: tall ? 46 : 27 }]} testID="eink-leave-in">
            {d.minutes == null ? "—" : d.minutes === 0 ? "Maintenant" : `${d.minutes} min`}
          </Text>
        </View>
      );
    case "following":
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={s.label}>Puis</Text>
          <Text
            style={[s.strong, { fontSize: wide ? 18 : (d.times?.length ?? 0) > 3 ? 12 : 14 }]}
            numberOfLines={tall ? 3 : 2}
            testID="eink-following"
          >
            {d.times?.length ? d.times.join("  ·  ") : "—"}
          </Text>
        </View>
      );
    case "clock":
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={[s.huge, { fontSize: tall ? 46 : 22, lineHeight: tall ? 52 : 25 }]} testID="eink-clock">
            {d.time}
          </Text>
          <Text style={s.small} numberOfLines={1}>
            {d.city}
            {d.show_date ? ` · ${d.date}` : ""}
          </Text>
        </View>
      );
    case "weather":
      return <WeatherBody d={d} w={w} cw={cw} />;
    case "alerts": {
      const items = d.items ?? [];
      if (!items.length)
        return (
          <View style={{ flex: 1, justifyContent: "center", gap: 2 }}>
            <View style={s.rowC}>
              <Lucide name="circle-check" size={13} color={ink} />
              <Text style={[s.strong, { fontSize: 13 }]}>Trafic normal</Text>
            </View>
            <Text style={s.small}>{d.scope === "station" ? "Lignes de la station" : "Sur votre ligne"}</Text>
          </View>
        );
      const a = items[0];
      return (
        <View style={{ flex: 1, gap: 2 }} testID="eink-alerts">
          <View style={s.rowC}>
            <Lucide name="triangle-alert" size={12} color={ink} />
            <Text style={[s.strong, { fontSize: 11, flex: 1 }]} numberOfLines={1}>
              {a.kind === "travaux" ? "Travaux" : "Perturbation"}
              {a.line_codes?.length ? ` · M${a.line_codes.join(", M")}` : ""}
              {items.length > 1 ? ` (+${items.length - 1})` : ""}
            </Text>
          </View>
          <Text style={s.small} numberOfLines={tall ? 6 : 2}>
            {a.text}
          </Text>
        </View>
      );
    }
    case "text":
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={[s.strong, { fontSize: tall ? 20 : 14, lineHeight: tall ? 25 : 18 }]} numberOfLines={tall ? 4 : 2}>
            {d.text || "Texte"}
          </Text>
        </View>
      );
  }
  return null;
}

function Chunk({ label, icon, temp, vertical }: { label?: string; icon?: string; temp: string; vertical?: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={vertical ? s.chunkV : s.rowC}>
      {label ? <Text style={s.tiny}>{label}</Text> : null}
      <Lucide name={ICON[icon ?? "sun"] ?? "sun"} size={13} color={colors.einkInk} />
      <Text style={[s.strong, { fontSize: 12 }]}>{temp}</Text>
    </View>
  );
}

function WeatherBody({ d, w, cw }: { d: any; w: ResolvedWidget; cw: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const wx = d.weather;
  const tall = w.h === 2;
  if (!wx)
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Text style={s.label}>{d.city}</Text>
        <Text style={s.medium}>Météo indisponible</Text>
      </View>
    );
  let body: React.ReactNode;
  if (d.mode === "day" && wx.day)
    body = (
      <View style={s.rowC}>
        <Lucide name={ICON[wx.day.icon] ?? "sun"} size={tall ? 30 : 18} color={colors.einkInk} />
        <Text style={[s.huge, { fontSize: tall ? 30 : 18 }]}>
          {wx.day.min}° / {wx.day.max}°
        </Text>
      </View>
    );
  else if (d.mode === "halves" && wx.halves?.length)
    body = (
      <View style={[s.rowC, { gap: 10 }]}>
        {wx.halves.map((h: any, i: number) => (
          <Chunk key={i} label={i === 0 ? "Matin" : "Ap.-midi"} icon={h.icon} temp={`${h.temperature}°`} vertical={tall} />
        ))}
      </View>
    );
  else if (d.mode === "hourly" && wx.hourly?.length) {
    const n = tall ? Math.max(2, Math.floor((w.w * cw - 14) / 40)) : Math.max(2, Math.floor((w.w * cw - 14) / 56));
    body = (
      <View style={[s.rowC, { justifyContent: "space-between" }]}>
        {wx.hourly.slice(0, n).map((h: any, i: number) => (
          <Chunk key={i} label={h.label} icon={h.icon} temp={`${h.temperature}°`} vertical={tall} />
        ))}
      </View>
    );
  } else
    body = (
      <View style={s.rowC}>
        <Lucide name={ICON[wx.icon] ?? "sun"} size={tall ? 36 : 20} color={colors.einkInk} />
        <Text style={[s.huge, { fontSize: tall ? 40 : 22, lineHeight: tall ? 46 : 24 }]}>{wx.temperature}°</Text>
      </View>
    );
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: 2 }} testID="eink-weather">
      <Text style={s.label} numberOfLines={1}>
        {d.city}
      </Text>
      {body}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { position: "absolute", overflow: "hidden" },
  footerLine: { position: "absolute", height: 1, backgroundColor: c.einkInk },
  inner: { flex: 1 },
  editBox: { borderRadius: 6, borderWidth: 1, borderColor: c.surfaceTertiary, backgroundColor: c.einkBg },
  selectedBox: { borderWidth: 2, borderColor: c.brandPrimary },
  dragging: { opacity: 0.85, shadowColor: c.shadow, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },
  placeholder: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2 },
  rowC: { flexDirection: "row", alignItems: "center", gap: 5 },
  chunkV: { alignItems: "center", gap: 1 },
  label: { fontFamily: fonts.regular, fontSize: 10, color: c.einkInk },
  tiny: { fontFamily: fonts.regular, fontSize: 9, color: c.einkInk },
  small: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 13, color: c.einkInk },
  medium: { fontFamily: fonts.semibold, fontSize: 13, color: c.einkInk },
  strong: { fontFamily: fonts.semibold, color: c.einkInk },
  huge: { fontFamily: fonts.bold, letterSpacing: -1, color: c.einkInk },
  banner: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 20,
    backgroundColor: c.einkInk,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  bannerText: { flex: 1, fontFamily: fonts.medium, fontSize: 10, color: c.einkBg },
  cell: { position: "absolute", padding: 3 },
  empty: {
    flex: 1,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: c.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  selected: { position: "absolute", left: 1, top: 1, borderWidth: 2, borderColor: c.brandPrimary, borderRadius: 4 },
}));
