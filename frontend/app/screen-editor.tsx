// Réglages › Transport › Sur mesure : un modèle complet en un geste (Minimal, Transport, Info trafic…),
// ou une disposition puis ce que montre chaque case. Chaque widget s'adapte tout seul à sa case.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Share, Text, TextInput, View } from "react-native";

import {
  api,
  City,
  DashboardView,
  ExtraStop,
  GRID_COLS,
  GRID_ROWS,
  LAYOUTS,
  LayoutTemplate,
  MAIN_STOP_ID,
  MODE_LABEL,
  PICKABLE,
  SCREEN_PRESETS,
  ScreenPreset,
  templateOf,
  updateDevice,
  useDevice,
  VelibStation,
  WEATHER_MODE_LABEL,
  WeatherMode,
  Widget,
  WIDGET_META,
  WIDGET_SIZES,
  WidgetType,
} from "@/src/api";
import { CitySheet } from "@/src/components/CitySheet";
import { slotOrder } from "@/src/components/EinkGrid";
import { EinkPreview } from "@/src/components/EinkPreview";
import { IconSheet, IconTile } from "@/src/components/IconGrid";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { PressableScale, Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const FILL: WidgetType[] = ["transit", "clock", "weather", "agenda", "alerts", "velib"];
const defaults = (t: WidgetType): Record<string, any> =>
  t === "weather" ? { mode: "now" } : t === "next" ? { stop: MAIN_STOP_ID } : t === "text" ? { text: "Bonne journée !" } : {};

// ---- grille 4 × 4 : place libre, tailles possibles, déplacements
const cellsOf = (w: { x: number; y: number; w: number; h: number }) => {
  const out: string[] = [];
  for (let x = w.x; x < w.x + w.w; x++) for (let y = w.y; y < w.y + w.h; y++) out.push(`${x},${y}`);
  return out;
};
function fits(all: Widget[], id: string | null, r: { x: number; y: number; w: number; h: number }) {
  if (r.x < 0 || r.y < 0 || r.x + r.w > GRID_COLS || r.y + r.h > GRID_ROWS) return false;
  const taken = new Set(all.filter((w) => w.id !== id).flatMap(cellsOf));
  return cellsOf(r).every((c) => !taken.has(c));
}
// Première place libre pour une case de cette taille (de haut en bas, de gauche à droite)
function freeSpot(all: Widget[], id: string | null, w: number, h: number) {
  for (let y = 0; y + h <= GRID_ROWS; y++) for (let x = 0; x + w <= GRID_COLS; x++) if (fits(all, id, { x, y, w, h })) return { x, y };
  return null;
}
// Combien de transports une case peut montrer lisiblement (même règle que le serveur)
const transitCap = (w: Widget) => (w.h >= 3 ? (w.w >= 3 ? 4 : 2) : w.h === 2 || w.w >= 3 ? 2 : 1);
// Peu de choix d'abord (les plus sobres) ; « Tous » montre le reste
const ESSENTIAL_PRESETS = ["minimal", "transport", "agenda", "calendrier", "douceur", "journee"];
const ESSENTIAL_LAYOUTS = ["one", "big_two", "halves", "four"];
const newId = (t: string) => `${t}-${Math.random().toString(36).slice(2, 8)}`;

// Taille d'une case, en mots : « Carrée · 2 × 2 »
function sizeLabel(w: Widget) {
  const named = WIDGET_SIZES.find((z) => z.w === w.w && z.h === w.h)?.label;
  return `${named ? `${named} · ` : ""}${w.w} × ${w.h}`;
}

// Vignette d'une disposition : les cases dessinées à l'échelle
function Thumb({ t, on, onPress }: { t: LayoutTemplate; on: boolean; onPress: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  const W = 64, H = 38, P = 3;
  const strip = t.slots.some(([, y, , h]) => y === 3 && h === 1) && !t.slots.some(([, y, , h]) => !(y === 3 && h === 1) && y + h > 3);
  const rows = strip ? [0.25, 0.3, 0.3, 0.15] : [0.25, 0.25, 0.25, 0.25];
  const sum = (a: number, b: number) => rows.slice(a, b).reduce((x, y) => x + y, 0);
  return (
    <Pressable testID={`layout-${t.id}`} onPress={onPress} style={s.thumbWrap}>
      <View style={[s.thumb, { backgroundColor: g.card, borderColor: on ? colors.brandPrimary : g.card }]}>
        {t.slots.map(([x, y, w, h], i) => (
          <View
            key={i}
            style={{
              position: "absolute",
              left: P + (x * (W - 2 * P)) / GRID_COLS + (x ? 1.5 : 0),
              top: P + sum(0, y) * (H - 2 * P) + (y ? 1.5 : 0),
              width: (w * (W - 2 * P)) / GRID_COLS - (x + w < GRID_COLS ? 1.5 : 0) - (x ? 1.5 : 0),
              height: sum(y, y + h) * (H - 2 * P) - 1.5,
              borderRadius: 3,
              backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary,
            }}
          />
        ))}
      </View>
      <Text style={[s.thumbLabel, on && { color: colors.brandPrimary }]} numberOfLines={2}>
        {t.label}
      </Text>
    </Pressable>
  );
}

export default function ScreenEditor() {
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  const { data: device } = useDevice();
  const profileKey = device?.active_profile ?? "home";
  const profile = device?.profiles[profileKey];
  const [layoutKey, setLayoutKey] = useState<"week" | "weekend">("week");
  const field = layoutKey === "weekend" ? "widgets_weekend" : "widgets";

  const dash = useQuery({
    queryKey: ["dashboard", device?.device_id, profileKey, layoutKey],
    enabled: !!device,
    queryFn: () => api<DashboardView>(`/dashboard/${device!.device_id}?profile=${profileKey}&layout=${layoutKey}`),
  });
  const [layout, setLayout] = useState<Widget[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "type" | "add" | "stop" | "velib" | "weather" | "city" | "countdown">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [importCode, setImportCode] = useState("");
  const [allModels, setAllModels] = useState(false);

  const strip = (w: any): Widget => ({ id: w.id, type: w.type, x: w.x, y: w.y, w: w.w, h: w.h, settings: w.settings ?? {} });
  useEffect(() => {
    if (layout) return;
    const own = layoutKey === "weekend" ? (profile?.widgets_weekend ?? profile?.widgets) : profile?.widgets;
    if (own) setLayout(own.map(strip));
    else if (dash.data?.widgets) setLayout(dash.data.widgets.map(strip));
  }, [profile, dash.data, layout, layoutKey]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const save = async (next: Widget[]) => {
    const prev = layout;
    setLayout(next);
    try {
      await updateDevice({ profile_key: profileKey, profile: { [field]: next } });
      dash.refetch();
    } catch {
      setLayout(prev);
      setMsg("Enregistrement impossible");
    }
  };
  const ordered = slotOrder(layout ?? []);
  const current = templateOf(layout);
  const selW = ordered.find((w) => w.id === sel) ?? null;
  const patch = (id: string, p: Partial<Widget>) => save((layout ?? []).map((w) => (w.id === id ? { ...w, ...p } : w)));
  // Taille : à la même place si elle tient, sinon à la première place libre
  const resize = (wd: Widget, w: number, h: number) => {
    const all = layout ?? [];
    const spot = fits(all, wd.id, { x: wd.x, y: wd.y, w, h }) ? { x: wd.x, y: wd.y } : freeSpot(all, wd.id, w, h);
    if (!spot) return setMsg("Pas assez de place : réduisez ou retirez une autre case");
    const next = all.map((x) => (x.id === wd.id ? { ...x, ...spot, w, h } : x));
    if (wd.type === "transit") {
      const nw = next.find((x) => x.id === wd.id)!;
      nw.settings = { ...nw.settings, count: Math.min(Number(nw.settings.count ?? 3), transitCap(nw)) };
    }
    save(next);
  };
  const move = (wd: Widget, dx: number, dy: number) => {
    const r = { x: wd.x + dx, y: wd.y + dy, w: wd.w, h: wd.h };
    if (fits(layout ?? [], wd.id, r)) patch(wd.id, { x: r.x, y: r.y });
  };
  const sizeOptions = (wd: Widget) =>
    WIDGET_SIZES.filter((z) => (z.w === wd.w && z.h === wd.h) || freeSpot(layout ?? [], wd.id, z.w, z.h)).map((z) => ({
      value: `${z.w}x${z.h}`,
      label: z.label,
      sub: `${z.w} × ${z.h}`,
    }));
  const addCase = (t: WidgetType) => {
    const all = layout ?? [];
    for (const [w, h] of [[2, 2], [2, 1], [1, 2], [1, 1]] as [number, number][]) {
      const spot = freeSpot(all, null, w, h);
      if (spot) return save([...all, { id: newId(t), type: t, ...spot, w, h, settings: defaults(t) }]);
    }
    setMsg("L’écran est plein : réduisez ou retirez une case");
  };
  const removeCase = (wd: Widget) => save((layout ?? []).filter((x) => x.id !== wd.id));
  // gestes sur l'aperçu : fonctions stables (l'aperçu est mémorisé), qui lisent toujours la disposition à jour
  const live = React.useRef({ layout, resize, save, setMsg, removeCase });
  live.current = { layout, resize, save, setMsg, removeCase };
  const grid = React.useMemo(
    () => ({
      onSelect: (id: string) => setSel(id),
      onMove: (id: string, x: number, y: number) => {
        const all = live.current.layout ?? [];
        const wd = all.find((w) => w.id === id);
        if (!wd) return;
        const r = { x, y, w: wd.w, h: wd.h };
        if (fits(all, id, r)) live.current.save(all.map((w) => (w.id === id ? { ...w, x, y } : w)));
        else live.current.setMsg("Une autre case est déjà là");
      },
      onRemove: (id: string) => {
        const wd = (live.current.layout ?? []).find((w) => w.id === id);
        if (wd) live.current.removeCase(wd);
        setSel(null);
      },
      onResize: (id: string, w: number, h: number) => {
        const all = live.current.layout ?? [];
        const wd = all.find((x) => x.id === id);
        if (!wd) return;
        if (fits(all, id, { x: wd.x, y: wd.y, w, h })) live.current.resize(wd, w, h);
        else live.current.setMsg("Pas assez de place de ce côté");
      },
    }),
    [],
  );
  const setSetting = (id: string, st: Record<string, any>) => {
    const w = layout?.find((x) => x.id === id);
    if (w) patch(id, { settings: { ...w.settings, ...st } });
  };

  // Nouvelle disposition : on garde le contenu des cases dans l'ordre, on complète avec des widgets utiles
  const applyTemplate = (t: LayoutTemplate) => {
    const prev = ordered;
    const used = new Set<WidgetType>();
    const next = t.slots.map(([x, y, w, h], i) => {
      const old = prev[i];
      const type = old?.type ?? FILL.find((f) => !used.has(f) && !prev.some((p) => p.type === f)) ?? "clock";
      used.add(type);
      return { id: old?.id ?? newId(type), type, x, y, w, h, settings: old?.settings ?? defaults(type) };
    });
    setSel(null);
    save(next);
  };

  // Modèle complet : la disposition et son contenu
  const [presetOn, setPresetOn] = useState<string | null>(null);
  const applyPreset = (p: ScreenPreset) => {
    setSel(null);
    setPresetOn(p.id);
    save(p.widgets());
  };

  const stopOptions =
    profile?.station && profile.line
      ? [
          { value: MAIN_STOP_ID, label: `${profile.line.code} · ${profile.station.name}` },
          ...((profile.extras ?? []) as ExtraStop[]).map((x: ExtraStop) => ({ value: x.id, label: `${MODE_LABEL[x.line.mode ?? "metro"]} ${x.line.code} · ${x.station.name}` })),
        ]
      : [];
  const stopLabel = (id?: string) => stopOptions.find((o) => o.value === (id ?? MAIN_STOP_ID))?.label ?? "Trajet principal";
  const home = profile?.address ?? profile?.station;
  const velib = useQuery({
    queryKey: ["velib", home?.lat, home?.lon],
    enabled: !!home && (sheet === "velib" || ordered.some((w) => w.type === "velib" && !w.settings.station_id)),
    queryFn: () => api<{ demo: boolean; stations: VelibStation[] }>(`/velib/nearby?lat=${home!.lat}&lon=${home!.lon}`),
  });
  // Vélib' sans station : on prend la plus proche
  useEffect(() => {
    const first = velib.data?.stations?.[0];
    const w = ordered.find((x) => x.type === "velib" && !x.settings.station_id);
    if (first && w) setSetting(w.id, { station_id: first.id, name: first.name });
  }, [velib.data, layout]);

  const shareLayout = async () => {
    if (!layout) return;
    try {
      const r = await api<{ code: string }>("/layouts", { method: "POST", body: JSON.stringify({ widgets: layout, grid_cols: GRID_COLS }) });
      const link = Linking.createURL("/import", { queryParams: { code: r.code } });
      await Share.share({ message: `Ma disposition d’écran Quai d’heure : code ${r.code}\n${link}` });
    } catch {
      setMsg("Partage impossible");
    }
  };
  const importLayout = async () => {
    const code = importCode.trim().toUpperCase();
    if (code.length !== 6) return setMsg("Le code contient 6 caractères");
    try {
      const r = await api<{ widgets: Widget[] }>(`/layouts/${code}`);
      setImportCode("");
      setSel(null);
      save(r.widgets.map((w) => ({ ...w, id: newId(w.type) })));
    } catch {
      setMsg("Code introuvable");
    }
  };

  const settingRows = (w: Widget) => {
    switch (w.type) {
      case "next":
        return [
          <Row icon="train-front" tint={TINT.blue} key="stop" testID="widget-stop-row" label="Transport" value={stopLabel(w.settings.stop)} onPress={() => (setSel(w.id), setSheet("stop"))} />,
          <ToggleRow icon="footprints" tint={TINT.green} key="leave" label="« Partir dans … »" value={w.settings.show_leave !== false} onChange={(v) => setSetting(w.id, { show_leave: v })} testID={`widget-leave-${w.id}`} />,
          ...(w.h >= 2 ? [<ToggleRow icon="list-ordered" tint={TINT.blue} key="then" label="Passages suivants" value={w.settings.show_then !== false} onChange={(v) => setSetting(w.id, { show_then: v })} testID={`widget-then-${w.id}`} />] : []),
        ];
      case "velib":
        return <Row icon="map-pin" tint={TINT.red} testID="widget-velib-row" label="Station" value={w.settings.name || "La plus proche"} onPress={() => (setSel(w.id), setSheet("velib"))} />;
      case "weather":
        return (
          <Row icon="cloud-sun" tint={TINT.indigo}
            testID="widget-weather-mode-row"
            label="Affichage"
            value={WEATHER_MODE_LABEL[(w.settings.mode ?? "now") as WeatherMode]}
            onPress={() => (setSel(w.id), setSheet("weather"))}
          />
        );
      case "clock":
        return [
          <Row icon="globe" tint={TINT.teal} key="city" testID="widget-city-row" label="Ville" value={w.settings.city ?? "Ici"} onPress={() => (setSel(w.id), setSheet("city"))} />,
          <ToggleRow icon="calendar" tint={TINT.red} key="date" label="Date" value={!!w.settings.show_date} onChange={(v) => setSetting(w.id, { show_date: v })} testID={`widget-date-${w.id}`} />,
        ];
      case "text":
        return (
          <View style={s.inputRow}>
            <TextInput
              testID={`widget-text-${w.id}`}
              defaultValue={w.settings.text ?? ""}
              maxLength={120}
              placeholder="Votre message"
              placeholderTextColor={colors.muted}
              style={[s.input, { backgroundColor: g.page }]}
              onEndEditing={(e: { nativeEvent: { text: string } }) => setSetting(w.id, { text: e.nativeEvent.text })}
            />
          </View>
        );
      case "transit": {
        const cap = transitCap(w);
        return [
          ...(cap > 1
            ? [
                <MenuRow icon="list" tint={TINT.blue}
                  key="count"
                  testID={`widget-count-${w.id}`}
                  label="Transports affichés"
                  value={Math.min(Number(w.settings.count ?? 3), cap)}
                  options={Array.from({ length: cap }, (_, i) => ({ value: i + 1, label: `${i + 1}` }))}
                  onChange={(n) => setSetting(w.id, { count: n })}
                />,
              ]
            : []),
          <Row icon="arrow-up-down" tint={TINT.gray} key="order" label="Ordre et choix" sub="Réglages › Transport › Mes transports" chevron={false} />,
        ];
      }
      case "agenda":
        return <Row icon="calendar-days" tint={TINT.pink} testID="widget-agenda-row" label="Agenda du téléphone" sub="Calendriers et rappels" onPress={() => router.push("/reglages/agenda")} />;
      case "countdown":
        return [
          <View key="title" style={s.inputRow}>
            <TextInput
              testID={`widget-countdown-title-${w.id}`}
              defaultValue={w.settings.title ?? ""}
              maxLength={30}
              placeholder="Vacances, mariage, concert…"
              placeholderTextColor={colors.muted}
              style={[s.input, { backgroundColor: g.page }]}
              onEndEditing={(e: { nativeEvent: { text: string } }) => setSetting(w.id, { title: e.nativeEvent.text.trim() })}
            />
          </View>,
          <Row
            key="date"
            icon="calendar"
            tint={TINT.red}
            testID={`widget-countdown-date-${w.id}`}
            label="Date"
            value={w.settings.date ? new Date(`${w.settings.date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "Choisir"}
            onPress={() => (setSel(w.id), setSheet("countdown"))}
          />,
          <ToggleRow key="yearly" icon="repeat" tint={TINT.purple} label="Chaque année" value={!!w.settings.yearly} onChange={(v) => setSetting(w.id, { yearly: v })} testID={`widget-countdown-yearly-${w.id}`} />,
        ];
      case "month":
        return <Row icon="calendar-days" tint={TINT.pink} key="month" label="Points sous les jours" sub="Rendez-vous de l’agenda et anniversaires" chevron={false} />;
      case "sky":
        return <Row icon="sunrise" tint={TINT.yellow} key="sky" label="Lever, coucher, lune" sub="Calculés pour l’adresse de Trajets" chevron={false} />;
      case "quote":
        return <Row icon="quote" tint={TINT.purple} key="quote" label="Une pensée par jour" sub="Courte, douce, change à minuit" chevron={false} />;
      case "air":
        return <Row icon="wind" tint={TINT.teal} key="air" label="Qualité de l’air et pollens" sub="Indice européen pour l’adresse de Trajets" chevron={false} />;
      case "holiday":
        return (
          <MenuRow
            key="zone"
            icon="map"
            tint={TINT.green}
            testID={`widget-holiday-zone-${w.id}`}
            label="Zone des vacances"
            value={String(w.settings.zone ?? "C")}
            options={[
              { value: "A", label: "Zone A", sub: "Lyon, Bordeaux, Grenoble…" },
              { value: "B", label: "Zone B", sub: "Lille, Nancy, Nice, Marseille…" },
              { value: "C", label: "Zone C", sub: "Paris, Créteil, Versailles, Toulouse…" },
            ]}
            onChange={(z) => setSetting(w.id, { zone: z })}
          />
        );
      case "todo": {
        const items: { t: string; done?: boolean }[] = w.settings.items ?? [];
        const save = (next: { t: string; done?: boolean }[]) => setSetting(w.id, { items: next.slice(0, 8) });
        return [
          ...items.map((it, i) => (
            <Row
              key={`todo-${i}`}
              testID={`widget-todo-${w.id}-${i}`}
              icon={it.done ? "square-check" : "square"}
              tint={it.done ? TINT.green : TINT.gray}
              label={it.t}
              chevron={false}
              onPress={() => save(items.map((x, k) => (k === i ? { ...x, done: !x.done } : x)))}
              right={
                <Pressable hitSlop={10} onPress={() => save(items.filter((_, k) => k !== i))} testID={`widget-todo-del-${w.id}-${i}`}>
                  <Lucide name="x" size={18} color={colors.muted} />
                </Pressable>
              }
            />
          )),
          items.length < 8 ? (
            <View key="todo-add" style={s.inputRow}>
              <TextInput
                testID={`widget-todo-add-${w.id}`}
                placeholder="Ajouter : pain, rendre le livre…"
                placeholderTextColor={colors.muted}
                maxLength={40}
                style={[s.input, { backgroundColor: g.page }]}
                onSubmitEditing={(e: { nativeEvent: { text: string } }) => {
                  const t = e.nativeEvent.text.trim();
                  if (t) save([...items, { t }]);
                }}
                blurOnSubmit={false}
              />
            </View>
          ) : null,
          <Row key="todo-hint" icon="info" tint={TINT.gray} label="Touchez une ligne pour la cocher" sub="Elle se barre sur l’écran" chevron={false} />,
        ];
      }
      default:
        return null;
    }
  };

  return (
    <SubPage title="Sur mesure" back="Transport" testID="screen-editor">
      <View style={{ marginTop: 14, gap: 12 }}>
        <Segmented
          testID="layout-switch"
          value={layoutKey}
          onChange={(k: "week" | "weekend") => {
            if (k === layoutKey) return;
            setSel(null);
            setLayout(null);
            setLayoutKey(k);
          }}
          options={[
            { value: "week", label: "Semaine" },
            { value: "weekend", label: "Week-end" },
          ]}
        />
        <EinkPreview view={dash.data} fallback={{}} editor={{ selected: sel, ...grid }} />
        <View style={s.hintRow}>
          <Text style={s.dragHint}>{t("Glissez une case pour la déplacer, tirez son coin pour l’agrandir, « − » pour la retirer.")}</Text>
          <PressableScale testID="editor-add" onPress={() => setSheet("add")} scaleTo={0.92} style={[s.fab, { backgroundColor: colors.brandPrimary }]} hitSlop={8}>
            <Lucide name="plus" size={17} color={colors.onBrandPrimary} />
            <Text style={[s.fabText, { color: colors.onBrandPrimary }]}>{t("Ajouter")}</Text>
          </PressableScale>
        </View>
        {msg ? <Text style={s.msg}>{msg}</Text> : null}
      </View>

      {layoutKey === "weekend" ? (
        <Group footer="Coupé : le week-end, l’écran garde la disposition de la semaine.">
          <ToggleRow icon="calendar-range" tint={TINT.purple}
            testID="weekend-enabled-toggle"
            label="Disposition propre au week-end"
            value={!!profile?.weekend_enabled}
            onChange={(v) => updateDevice({ profile_key: profileKey, profile: { weekend_enabled: v } }).catch(() => setMsg("Enregistrement impossible"))}
          />
        </Group>
      ) : null}

      <Text style={s.groupTitle}>Modèles</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 4 }}>
        {SCREEN_PRESETS.filter((p) => allModels || ESSENTIAL_PRESETS.includes(p.id) || presetOn === p.id).map((p) => (
          <IconTile key={p.id} testID={`preset-${p.id}`} icon={p.icon} label={p.label} tint={p.tint} on={presetOn === p.id} onPress={() => applyPreset(p)} />
        ))}
        <IconTile testID="preset-more" icon={allModels ? "chevrons-left" : "ellipsis"} label={allModels ? "Moins" : "Tous"} tint={TINT.gray} on={false} onPress={() => setAllModels(!allModels)} />
      </ScrollView>

      <Text style={s.groupTitle}>Disposition</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 4 }}>
        {LAYOUTS.filter((t) => allModels || ESSENTIAL_LAYOUTS.includes(t.id) || current?.id === t.id).map((t) => (
          <Thumb key={t.id} t={t} on={current?.id === t.id} onPress={() => (setPresetOn(null), applyTemplate(t))} />
        ))}
      </ScrollView>
      {!current && layout ? <Text style={s.footer}>Disposition personnalisée. Choisissez un modèle pour repartir sur une base simple.</Text> : null}

      {ordered.map((w, i) => (
        <Group key={w.id} title={`Case ${i + 1}`}>
          <Row
            testID={`slot-${i + 1}`}
            icon={WIDGET_META[w.type].icon}
            tint={WIDGET_META[w.type].tint}
            label={WIDGET_META[w.type].label}
            value="Changer"
            onPress={() => (setSel(w.id), setSheet("type"))}
          />
          <MenuRow icon="scaling" tint={TINT.gray}
            testID={`slot-size-${i + 1}`}
            label="Taille"
            value={`${w.w}x${w.h}`}
            valueLabel={sizeLabel(w)}
            options={sizeOptions(w)}
            onChange={(v) => {
              const [nw, nh] = String(v).split("x").map(Number);
              resize(w, nw, nh);
            }}
          />
          <Row icon="move" tint={TINT.gray}
            testID={`slot-move-${i + 1}`}
            label="Déplacer"
            right={
              <View style={s.arrows}>
                {([["arrow-left", -1, 0], ["arrow-up", 0, -1], ["arrow-down", 0, 1], ["arrow-right", 1, 0]] as [string, number, number][]).map(([ic, dx, dy]) => {
                  const can = fits(layout ?? [], w.id, { x: w.x + dx, y: w.y + dy, w: w.w, h: w.h });
                  return (
                    <Pressable key={ic} testID={`slot-${i + 1}-${ic}`} disabled={!can} onPress={() => move(w, dx, dy)} hitSlop={6} style={[s.arrow, { backgroundColor: g.page }, !can && { opacity: 0.3 }]}>
                      <Lucide name={ic as any} size={17} color={colors.brandPrimary} />
                    </Pressable>
                  );
                })}
              </View>
            }
          />
          {settingRows(w)}
          {ordered.length > 1 ? <Row testID={`slot-remove-${i + 1}`} label="Retirer cette case" danger chevron={false} onPress={() => removeCase(w)} /> : null}
        </Group>
      ))}
      <Group footer="Chaque case s’adapte à sa taille : le texte se raccourcit, les chiffres rapetissent, rien ne déborde.">
        <Row testID="add-case" icon="plus" tint={TINT.blue} label="Ajouter une case" chevron={false} onPress={() => (setSel(null), setSheet("add"))} />
      </Group>

      <Group title="Partager">
        <Row icon="share" tint={TINT.blue} testID="share-layout" label="Envoyer cette disposition" onPress={shareLayout} />
        <View style={s.inputRow}>
          <TextInput
            testID="import-layout-code"
            value={importCode}
            onChangeText={(t: string) => setImportCode(t.slice(0, 6))}
            autoCapitalize="characters"
            placeholder="Code reçu (6 caractères)"
            placeholderTextColor={colors.muted}
            style={[s.input, { flex: 1, backgroundColor: g.page }]}
            onSubmitEditing={importLayout}
          />
          <Pressable testID="import-layout-confirm" onPress={importLayout} style={[s.go, { opacity: importCode.length === 6 ? 1 : 0.4 }]}>
            <Text style={s.goText}>Importer</Text>
          </Pressable>
        </View>
      </Group>

      <Group>
        <Row
          testID="reset-layout"
          label="Revenir à l’affichage simple"
          sub="1 à 4 transports, réglés dans la page Transport"
          danger
          chevron={false}
          onPress={() => updateDevice({ profile_key: profileKey, profile: { [field]: null } }).then(() => {
            setLayout(null);
            dash.refetch();
          }).catch(() => setMsg("Enregistrement impossible"))}
        />
      </Group>

      <IconSheet<WidgetType>
        testID="widget-type-sheet"
        visible={sheet === "type"}
        title={`Case ${selW ? ordered.indexOf(selW) + 1 : ""}`}
        value={(selW?.type ?? "transit") as WidgetType}
        options={PICKABLE.map((t) => ({ value: t, label: WIDGET_META[t].label, icon: WIDGET_META[t].icon, tint: WIDGET_META[t].tint }))}
        onClose={() => setSheet(null)}
        onSelect={(t) => {
          setSheet(null);
          setPresetOn(null);
          if (selW && t !== selW.type) patch(selW.id, { type: t, settings: defaults(t) });
        }}
      />
      <IconSheet<WidgetType>
        testID="widget-add-sheet"
        visible={sheet === "add"}
        title="Nouvelle case"
        value={"" as WidgetType}
        options={PICKABLE.map((t) => ({ value: t, label: WIDGET_META[t].label, icon: WIDGET_META[t].icon, tint: WIDGET_META[t].tint }))}
        onClose={() => setSheet(null)}
        onSelect={(t) => {
          setSheet(null);
          setPresetOn(null);
          addCase(t);
        }}
      />
      <OptionSheet<string>
        testID="widget-stop-sheet"
        visible={sheet === "stop"}
        title="Quel transport ?"
        value={(selW?.settings.stop as string) ?? MAIN_STOP_ID}
        options={stopOptions}
        onClose={() => setSheet(null)}
        onSelect={(id) => {
          setSheet(null);
          if (selW) setSetting(selW.id, { stop: id });
        }}
      />
      <OptionSheet<string>
        testID="widget-velib-sheet"
        visible={sheet === "velib"}
        title={velib.isLoading ? "Recherche des stations…" : "Stations Vélib’ proches"}
        value={(selW?.settings.station_id as string) ?? ""}
        options={((velib.data?.stations ?? []) as VelibStation[]).map((v: VelibStation) => ({
          value: v.id,
          label: `${v.name} · ${v.walk_minutes ?? "?"} min à pied`,
        }))}
        onClose={() => setSheet(null)}
        onSelect={(id) => {
          setSheet(null);
          const st = (velib.data?.stations as VelibStation[] | undefined)?.find((v: VelibStation) => v.id === id);
          if (selW) setSetting(selW.id, { station_id: id, name: st?.name ?? "" });
        }}
      />
      <OptionSheet<WeatherMode>
        testID="widget-weather-mode-sheet"
        visible={sheet === "weather"}
        title="Météo affichée"
        value={(selW?.settings.mode ?? "now") as WeatherMode}
        options={(Object.keys(WEATHER_MODE_LABEL) as WeatherMode[]).map((m) => ({ value: m, label: WEATHER_MODE_LABEL[m] }))}
        onClose={() => setSheet(null)}
        onSelect={(m) => {
          setSheet(null);
          if (selW) setSetting(selW.id, { mode: m });
        }}
      />
      <Sheet visible={sheet === "countdown"} title="Date du compte à rebours" onClose={() => setSheet(null)} testID="widget-countdown-sheet">
        <MonthGrid
          testID="countdown-month"
          value={(selW?.settings.date as string) ?? null}
          min={new Date()}
          onChange={(d: string) => {
            setSheet(null);
            if (selW) setSetting(selW.id, { date: d });
          }}
        />
      </Sheet>
      <CitySheet
        visible={sheet === "city"}
        title="Heure de…"
        onClose={() => setSheet(null)}
        onSelect={(c: City | null) => {
          setSheet(null);
          if (selW && c) setSetting(selW.id, { city: c.city, timezone: c.timezone });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hintRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 },
  fab: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, height: 36, borderRadius: 18 },
  fabText: { fontFamily: fonts.semibold, fontSize: 15 },
  dragHint: { flex: 1, fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  msg: { fontFamily: fonts.medium, fontSize: 14, color: c.error, textAlign: "center" },
  thumbWrap: { width: 72, alignItems: "center", gap: 6 },
  thumb: { width: 70, height: 44, borderRadius: 10, borderWidth: 2, padding: 0 },
  thumbLabel: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 13, color: c.muted, textAlign: "center" },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  arrows: { flexDirection: "row", gap: 8 },
  arrow: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  input: { flex: 1, minHeight: 40, borderRadius: 10, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  go: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onBrandPrimary },
}));
