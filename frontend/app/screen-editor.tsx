// Réglages › Transport › Sur mesure : un modèle complet en un geste (Minimal, Transport, Info trafic…),
// ou une disposition puis ce que montre chaque case. Chaque widget s'adapte tout seul à sa case.
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Share, Text, TextInput, View } from "react-native";

import {
  api,
  City,
  DashboardView,
  ExtraStop,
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
  WidgetType,
} from "@/src/api";
import { CitySheet } from "@/src/components/CitySheet";
import { slotOrder } from "@/src/components/EinkGrid";
import { EinkPreview } from "@/src/components/EinkPreview";
import { IconSheet, IconTile } from "@/src/components/IconGrid";
import { Group, Row, SubPage, ToggleRow, useGrouped } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { Segmented } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const FILL: WidgetType[] = ["transit", "clock", "weather", "alerts", "velib", "text"];
const defaults = (t: WidgetType): Record<string, any> =>
  t === "weather" ? { mode: "now" } : t === "next" ? { stop: MAIN_STOP_ID } : t === "text" ? { text: "Bonne journée !" } : {};
const newId = (t: string) => `${t}-${Math.random().toString(36).slice(2, 8)}`;

// Format d'une case, en mots
function sizeLabel(w: Widget) {
  if (w.w === 2 && w.h >= 3) return "grande";
  if (w.h === 1 && w.y === 3) return "bandeau";
  if (w.w === 2) return w.h >= 2 ? "demi-écran" : "large";
  return w.h >= 3 ? "colonne" : w.h === 2 ? "moyenne" : "petite";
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
              left: P + (x * (W - 2 * P)) / 2 + (x ? 1.5 : 0),
              top: P + sum(0, y) * (H - 2 * P) + (y ? 1.5 : 0),
              width: (w * (W - 2 * P)) / 2 - (w === 1 ? 1.5 : 0),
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
  const [sheet, setSheet] = useState<null | "type" | "stop" | "velib" | "weather" | "city">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [importCode, setImportCode] = useState("");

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
      const r = await api<{ code: string }>("/layouts", { method: "POST", body: JSON.stringify({ widgets: layout }) });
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
        return <Row testID="widget-stop-row" label="Transport" value={stopLabel(w.settings.stop)} onPress={() => (setSel(w.id), setSheet("stop"))} />;
      case "velib":
        return <Row testID="widget-velib-row" label="Station" value={w.settings.name || "La plus proche"} onPress={() => (setSel(w.id), setSheet("velib"))} />;
      case "weather":
        return (
          <Row
            testID="widget-weather-mode-row"
            label="Affichage"
            value={WEATHER_MODE_LABEL[(w.settings.mode ?? "now") as WeatherMode]}
            onPress={() => (setSel(w.id), setSheet("weather"))}
          />
        );
      case "clock":
        return [
          <Row key="city" testID="widget-city-row" label="Ville" value={w.settings.city ?? "Ici"} onPress={() => (setSel(w.id), setSheet("city"))} />,
          <ToggleRow key="date" label="Date" value={!!w.settings.show_date} onChange={(v) => setSetting(w.id, { show_date: v })} testID={`widget-date-${w.id}`} />,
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
      case "transit":
        return <Row label="Ordre et choix" sub="Réglages › Transport › Mes transports" chevron={false} />;
      case "agenda":
        return <Row testID="widget-agenda-row" label="Agenda du téléphone" sub="Calendriers et rappels" onPress={() => router.push("/reglages/agenda")} />;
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
        <EinkPreview view={dash.data} fallback={{}} editor={{ selected: sel }} />
        {msg ? <Text style={s.msg}>{msg}</Text> : null}
      </View>

      {layoutKey === "weekend" ? (
        <Group footer="Coupé : le week-end, l’écran garde la disposition de la semaine.">
          <ToggleRow
            testID="weekend-enabled-toggle"
            label="Disposition propre au week-end"
            value={!!profile?.weekend_enabled}
            onChange={(v) => updateDevice({ profile_key: profileKey, profile: { weekend_enabled: v } }).catch(() => setMsg("Enregistrement impossible"))}
          />
        </Group>
      ) : null}

      <Text style={s.groupTitle}>Modèles</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 4 }}>
        {SCREEN_PRESETS.map((p) => (
          <IconTile key={p.id} testID={`preset-${p.id}`} icon={p.icon} label={p.label} tint={p.tint} on={presetOn === p.id} onPress={() => applyPreset(p)} />
        ))}
      </ScrollView>

      <Text style={s.groupTitle}>Disposition</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 4 }}>
        {LAYOUTS.map((t) => (
          <Thumb key={t.id} t={t} on={current?.id === t.id} onPress={() => (setPresetOn(null), applyTemplate(t))} />
        ))}
      </ScrollView>
      {!current && layout ? <Text style={s.footer}>Disposition personnalisée. Choisissez un modèle pour repartir sur une base simple.</Text> : null}

      {ordered.map((w, i) => (
        <Group key={w.id} title={`Case ${i + 1} · ${sizeLabel(w)}`}>
          <Row
            testID={`slot-${i + 1}`}
            icon={WIDGET_META[w.type].icon}
            tint={WIDGET_META[w.type].tint}
            label={WIDGET_META[w.type].label}
            value="Changer"
            onPress={() => (setSel(w.id), setSheet("type"))}
          />
          {settingRows(w)}
        </Group>
      ))}

      <Group title="Partager">
        <Row testID="share-layout" label="Envoyer cette disposition" onPress={shareLayout} />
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
          sub="1, 2 ou 3 transports, réglés dans la page Transport"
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
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  msg: { fontFamily: fonts.medium, fontSize: 14, color: c.error, textAlign: "center" },
  thumbWrap: { width: 72, alignItems: "center", gap: 6 },
  thumb: { width: 70, height: 44, borderRadius: 10, borderWidth: 2, padding: 0 },
  thumbLabel: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 13, color: c.muted, textAlign: "center" },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  input: { flex: 1, minHeight: 40, borderRadius: 10, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  go: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onBrandPrimary },
}));
