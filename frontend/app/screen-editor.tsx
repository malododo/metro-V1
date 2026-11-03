import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  api,
  City,
  DashboardView,
  GRID_COLS,
  GRID_ROWS,
  MAIN_STOP_ID,
  MODE_LABEL,
  STOP_WIDGETS,
  updateDevice,
  useDevice,
  WEATHER_MODE_LABEL,
  WeatherMode,
  Widget,
  WIDGET_META,
  WidgetType,
  ExtraStop,
  VelibStation,
} from "@/src/api";
import { CitySheet } from "@/src/components/CitySheet";
import { occupant } from "@/src/components/EinkGrid";
import { EinkPreview } from "@/src/components/EinkPreview";
import { OptionSheet } from "@/src/components/OptionSheet";
import { PressableScale, PrimaryButton, Segmented, StepNav, Toggle } from "@/src/components/ui";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const strip = (w: any): Widget => ({ id: w.id, type: w.type, x: w.x, y: w.y, w: w.w, h: w.h, settings: w.settings ?? {} });

function fits(layout: Widget[], c: Widget) {
  if (c.x < 0 || c.y < 0 || c.x + c.w > GRID_COLS || c.y + c.h > GRID_ROWS) return false;
  return !layout.some(
    (o) => o.id !== c.id && c.x < o.x + o.w && o.x < c.x + c.w && c.y < o.y + o.h && o.y < c.y + c.h,
  );
}

const DEFAULT_SETTINGS: Partial<Record<WidgetType, Record<string, any>>> = {
  clock: { city: "Paris", timezone: "Europe/Paris", show_date: false },
  weather: { mode: "now" },
  following: { count: 2 },
  alerts: { scope: "line" },
  text: { text: "Bonne journée !" },
  transit: { count: 3 },
  velib: {},
};

const SIZES = [
  { w: 1, h: 1, label: "1×1" },
  { w: 2, h: 1, label: "2×1" },
  { w: 1, h: 2, label: "1×2" },
  { w: 2, h: 2, label: "2×2" },
];

// Le widget Transports peut occuper 1 à 3 lignes (les autres : 1 ou 2)
const SIZES_TRANSIT = [
  { w: 2, h: 1, label: "2×1" },
  { w: 2, h: 2, label: "2×2" },
  { w: 2, h: 3, label: "2×3" },
];

type Preset = { id: string; label: string; icon: any; widgets: () => Widget[] };
const W = (id: string, type: WidgetType, x: number, y: number, w: number, h: number, settings: Record<string, any> = {}): Widget => ({
  id: `${id}-${Date.now().toString(36)}`,
  type,
  x,
  y,
  w,
  h,
  settings,
});
const PRESETS: Preset[] = [
  {
    id: "minimal",
    label: "Minimal",
    icon: "minus",
    widgets: () => [
      W("station", "station", 0, 0, 2, 1),
      W("next", "next", 0, 1, 2, 2),
      W("clock", "clock", 0, 3, 1, 1, { city: "Paris", timezone: "Europe/Paris" }),
      W("weather", "weather", 1, 3, 1, 1, { mode: "now" }),
    ],
  },
  {
    id: "transports",
    label: "Transports",
    icon: "list",
    widgets: () => [
      W("transit", "transit", 0, 0, 2, 3, { count: 3 }),
      W("clock", "clock", 0, 3, 1, 1, { city: "Paris", timezone: "Europe/Paris" }),
      W("weather", "weather", 1, 3, 1, 1, { mode: "now" }),
    ],
  },
  {
    id: "classic",
    label: "Classique",
    icon: "train-front",
    widgets: () => [
      W("station", "station", 0, 0, 2, 1),
      W("next", "next", 0, 1, 1, 2),
      W("leave", "leave", 1, 1, 1, 1),
      W("following", "following", 1, 2, 1, 1, { count: 2 }),
      W("clock", "clock", 0, 3, 1, 1, { city: "Paris", timezone: "Europe/Paris" }),
      W("weather", "weather", 1, 3, 1, 1, { mode: "now" }),
    ],
  },
  {
    id: "traffic",
    label: "Info trafic",
    icon: "triangle-alert",
    widgets: () => [
      W("station", "station", 0, 0, 2, 1),
      W("next", "next", 0, 1, 1, 1),
      W("leave", "leave", 1, 1, 1, 1),
      W("alerts", "alerts", 0, 2, 2, 2, { scope: "station" }),
    ],
  },
  {
    id: "travel",
    label: "Voyage · 3 villes",
    icon: "globe",
    widgets: () => [
      W("station", "station", 0, 0, 2, 1),
      W("next", "next", 0, 1, 1, 1),
      W("following", "following", 1, 1, 1, 1, { count: 2 }),
      W("clockny", "clock", 0, 2, 1, 1, { city: "New York", timezone: "America/New_York", lat: 40.7128, lon: -74.006 }),
      W("clockhk", "clock", 1, 2, 1, 1, { city: "Hong Kong", timezone: "Asia/Hong_Kong", lat: 22.3193, lon: 114.1694 }),
      W("clocktk", "clock", 0, 3, 1, 1, { city: "Tokyo", timezone: "Asia/Tokyo", lat: 35.6762, lon: 139.6503 }),
      W("weather", "weather", 1, 3, 1, 1, { mode: "now" }),
    ],
  },
  {
    id: "weekend",
    label: "Week-end",
    icon: "sun",
    widgets: () => [
      W("clock", "clock", 0, 0, 1, 2, { city: "Paris", timezone: "Europe/Paris", show_date: true }),
      W("weather", "weather", 1, 0, 1, 2, { mode: "halves" }),
      W("weatherh", "weather", 0, 2, 2, 1, { mode: "hourly" }),
      W("station", "station", 0, 3, 1, 1),
      W("next", "next", 1, 3, 1, 1),
    ],
  },
];

export default function ScreenEditor() {
  const s = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const [citySheet, setCitySheet] = useState(false);
  const [modeSheet, setModeSheet] = useState(false);
  const [stopSheet, setStopSheet] = useState(false);
  const [velibSheet, setVelibSheet] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState("");

  useEffect(() => {
    if (layout) return;
    const own = layoutKey === "weekend" ? (profile?.widgets_weekend ?? profile?.widgets) : profile?.widgets;
    if (own) setLayout(own.map(strip));
    else if (dash.data?.widgets && dash.data.layout === layoutKey) setLayout(dash.data.widgets.map(strip));
  }, [profile, dash.data, layout, layoutKey]);

  const switchLayout = (k: "week" | "weekend") => {
    if (k === layoutKey) return;
    setSelectedId(null);
    setLayout(null);
    setLayoutKey(k);
  };

  const sel = layout?.find((w) => w.id === selectedId) ?? null;
  useEffect(() => {
    if (sel?.type === "text") setText(sel.settings.text ?? "");
  }, [sel?.id, sel?.type, sel?.settings.text]);

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2200);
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

  // Text widget: save automatically shortly after typing stops
  useEffect(() => {
    if (!sel || sel.type !== "text" || text === (sel.settings.text ?? "")) return;
    const h = setTimeout(() => setSetting({ text }), 700);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const onAdd = (x: number, y: number) => {
    setSelectedId(null);
    setAddAt({ x, y });
  };

  const onDrop = (id: string, x: number, y: number) => {
    if (!layout) return;
    const w = layout.find((o) => o.id === id);
    if (!w) return;
    const cand = { ...w, x: Math.max(0, Math.min(GRID_COLS - w.w, x)), y: Math.max(0, Math.min(GRID_ROWS - w.h, y)) };
    if (cand.x === w.x && cand.y === w.y) return;
    if (!fits(layout, cand)) return setMsg("Pas assez de place ici");
    save(layout.map((o) => (o.id === id ? cand : o)));
  };

  const applyPreset = (p: Preset) => {
    setSelectedId(null);
    save(p.widgets());
  };

  // Arrêts disponibles pour un widget de transport : trajet principal + métros / RER / bus ajoutés
  const stopOptions = profile?.station && profile.line
    ? [
        { value: MAIN_STOP_ID, label: `${profile.line.code} · ${profile.station.name} (trajet principal)` },
        ...((profile.extras ?? []) as ExtraStop[]).map((x: ExtraStop) => ({ value: x.id, label: `${MODE_LABEL[x.line.mode ?? "metro"]} ${x.line.code} · ${x.station.name}` })),
      ]
    : [];
  const stopLabel = (id?: string) => stopOptions.find((o) => o.value === (id ?? MAIN_STOP_ID))?.label ?? "Trajet principal";
  const home = profile?.address ?? profile?.station;
  const velib = useQuery({
    queryKey: ["velib-nearby", home?.lat, home?.lon],
    enabled: velibSheet && !!home,
    queryFn: () => api<{ demo: boolean; stations: VelibStation[] }>(`/velib/nearby?lat=${home!.lat}&lon=${home!.lon}`),
  });

  const [shareCode, setShareCode] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importCode, setImportCode] = useState("");

  const shareLayout = async () => {
    if (!layout) return;
    try {
      const r = await api<{ code: string }>("/layouts", { method: "POST", body: JSON.stringify({ widgets: layout }) });
      setShareCode(r.code);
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
      setImportOpen(false);
      setImportCode("");
      setSelectedId(null);
      save(r.widgets.map((w) => ({ ...w, id: `${w.type}-${Math.random().toString(36).slice(2, 8)}` })));
    } catch {
      setMsg("Code introuvable");
    }
  };

  const addWidget = (type: WidgetType) => {
    if (!layout || !addAt) return;
    let cand: Widget = {
      id: `${type}-${Date.now().toString(36)}`,
      type,
      x: addAt.x,
      y: addAt.y,
      w: 1,
      h: 1,
      settings: { ...(DEFAULT_SETTINGS[type] ?? {}) },
    };
    if (type === "station" && fits(layout, { ...cand, x: 0, w: 2 })) cand = { ...cand, x: 0, w: 2 };
    if (type === "transit") {  // toujours pleine largeur ; on prend la plus grande hauteur disponible
      const tall = [3, 2, 1].map((h) => ({ ...cand, x: 0, w: 2, h })).find((c) => fits(layout, c));
      if (!tall) return setMsg("Pas assez de place pour ce widget");
      cand = tall;
    }
    setAddAt(null);
    setSelectedId(cand.id);
    save([...layout, cand]);
  };

  const patchSel = (patch: Partial<Widget>) => {
    if (!layout || !sel) return;
    const cand = { ...sel, ...patch };
    if (!fits(layout, cand)) return setMsg("Pas assez de place pour cette taille");
    save(layout.map((w) => (w.id === sel.id ? cand : w)));
  };

  const setSetting = (patch: Record<string, any>) => sel && patchSel({ settings: { ...sel.settings, ...patch } });

  const resize = (w: number, h: number) => {
    if (!layout || !sel) return;
    // a wide widget must start in the left column
    const x = w === 2 ? 0 : sel.x;
    const y = Math.min(sel.y, GRID_ROWS - h);
    patchSel({ w, h, x, y });
  };

  const remove = () => {
    if (!layout || !sel) return;
    setSelectedId(null);
    save(layout.filter((w) => w.id !== sel.id));
  };

  const reset = async () => {
    setSelectedId(null);
    try {
      await updateDevice({ profile_key: profileKey, profile: { [field]: null } });
      const r = await dash.refetch();
      if (r.data?.widgets) setLayout(r.data.widgets.map(strip));
    } catch {
      setMsg("Enregistrement impossible");
    }
  };

  const onCity = (c: City | null) => {
    setCitySheet(false);
    if (!sel) return;
    if (sel.type === "clock" && c) setSetting({ city: c.city, timezone: c.timezone, lat: c.lat, lon: c.lon });
    if (sel.type === "weather")
      setSetting(c ? { city: c.city, lat: c.lat, lon: c.lon } : { city: undefined, lat: undefined, lon: undefined });
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]} testID="screen-editor">
      <StepNav />
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.title}>Écran</Text>

        <Segmented
          testID="layout-switch"
          value={layoutKey}
          onChange={switchLayout}
          options={[
            { value: "week", label: "Semaine" },
            { value: "weekend", label: "Week-end" },
          ]}
        />
        {layoutKey === "weekend" ? (
          <View style={[s.card, s.row]}>
            <View style={{ flex: 1 }}>
              <Text style={s.rowLabel}>Écran différent le week-end</Text>
              <Text style={s.rowSub}>Samedi et dimanche</Text>
            </View>
            <Toggle
              testID="weekend-enabled-toggle"
              value={!!profile?.weekend_enabled}
              onChange={(v) => updateDevice({ profile_key: profileKey, profile: { weekend_enabled: v } }).catch(() => setMsg("Enregistrement impossible"))}
            />
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.presetRow}
          contentContainerStyle={s.presetContent}
          testID="preset-row"
        >
          {PRESETS.map((p) => (
            <PressableScale key={p.id} testID={`preset-${p.id}`} style={s.preset} onPress={() => applyPreset(p)}>
              <Lucide name={p.icon} size={14} color={colors.onSurface} />
              <Text style={s.presetText}>{p.label}</Text>
            </PressableScale>
          ))}
        </ScrollView>

        <Text style={s.desc}>Maintenez puis glissez un widget pour le déplacer. Touchez-le pour le modifier, ou touchez + pour en ajouter.</Text>

        <EinkPreview
          view={dash.data}
          fallback={{}}
          editor={layout ? { layout, selectedId, onSelect: setSelectedId, onAdd, onDrop } : undefined}
        />
        {msg ? (
          <Text style={s.msg} testID="editor-message">
            {msg}
          </Text>
        ) : null}

        {sel ? (
          <View style={{ gap: 8 }} testID="widget-panel">
            <View style={s.panelHead}>
              <View style={s.panelIcon}>
                <Lucide name={WIDGET_META[sel.type].icon} size={18} color={colors.brandPrimary} />
              </View>
              <Text style={s.panelTitle}>{WIDGET_META[sel.type].label}</Text>
              <PressableScale testID="widget-close-button" hitSlop={10} onPress={() => setSelectedId(null)}>
                <Lucide name="x" size={20} color={colors.muted} />
              </PressableScale>
            </View>

            <Text style={s.section}>Taille</Text>
            <View style={s.sizes}>
              {(sel.type === "transit" ? SIZES_TRANSIT : SIZES).map((z) => {
                const active = sel.w === z.w && sel.h === z.h;
                return (
                  <Pressable
                    key={z.label}
                    testID={`widget-size-${z.w}x${z.h}`}
                    onPress={() => resize(z.w, z.h)}
                    style={[s.size, active && s.sizeActive]}
                  >
                    <Text style={[s.sizeText, active && s.sizeTextActive]}>{z.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={s.actions}>
              <PressableScale testID="widget-delete-button" style={s.action} onPress={remove}>
                <Lucide name="trash-2" size={18} color={colors.error} />
                <Text style={[s.actionText, { color: colors.error }]}>Supprimer</Text>
              </PressableScale>
            </View>

            {sel.type === "clock" || sel.type === "weather" || sel.type === "following" || sel.type === "alerts" || sel.type === "text" ||
            sel.type === "velib" || (STOP_WIDGETS.includes(sel.type) && stopOptions.length > 1) ? (
              <Text style={s.section}>Réglages</Text>
            ) : null}
            <View style={s.card}>
              {STOP_WIDGETS.includes(sel.type) && stopOptions.length > 1 ? (
                <PressableScale testID="widget-stop-row" style={[s.row, s.divider]} onPress={() => setStopSheet(true)}>
                  <Text style={s.rowLabel}>Transport</Text>
                  <View style={s.rowRight}>
                    <Text style={s.rowValue} numberOfLines={1}>{stopLabel(sel.settings.stop)}</Text>
                    <Lucide name="chevron-right" size={16} color={colors.muted} />
                  </View>
                </PressableScale>
              ) : null}
              {sel.type === "velib" ? (
                <PressableScale testID="widget-velib-row" style={[s.row, s.divider]} onPress={() => setVelibSheet(true)}>
                  <Text style={s.rowLabel}>Station</Text>
                  <View style={s.rowRight}>
                    <Text style={s.rowValue} numberOfLines={1}>{sel.settings.name ?? "Choisir"}</Text>
                    <Lucide name="chevron-right" size={16} color={colors.muted} />
                  </View>
                </PressableScale>
              ) : null}
              {sel.type === "clock" ? (
                <>
                  <PressableScale testID="widget-city-row" style={[s.row, s.divider]} onPress={() => setCitySheet(true)}>
                    <Text style={s.rowLabel}>Ville</Text>
                    <View style={s.rowRight}>
                      <Text style={s.rowValue} numberOfLines={1}>{sel.settings.city ?? "Paris"}</Text>
                      <Lucide name="chevron-right" size={16} color={colors.muted} />
                    </View>
                  </PressableScale>
                  <View style={s.row}>
                    <Text style={s.rowLabel}>Afficher la date</Text>
                    <Toggle testID="widget-show-date-toggle" value={!!sel.settings.show_date} onChange={(v) => setSetting({ show_date: v })} />
                  </View>
                </>
              ) : null}
              {sel.type === "weather" ? (
                <>
                  <PressableScale testID="widget-city-row" style={[s.row, s.divider]} onPress={() => setCitySheet(true)}>
                    <Text style={s.rowLabel}>Lieu</Text>
                    <View style={s.rowRight}>
                      <Text style={s.rowValue} numberOfLines={1}>{sel.settings.city ?? "Mon adresse"}</Text>
                      <Lucide name="chevron-right" size={16} color={colors.muted} />
                    </View>
                  </PressableScale>
                  <PressableScale testID="widget-weather-mode-row" style={s.row} onPress={() => setModeSheet(true)}>
                    <Text style={s.rowLabel}>Affichage</Text>
                    <View style={s.rowRight}>
                      <Text style={s.rowValue} numberOfLines={1}>{WEATHER_MODE_LABEL[(sel.settings.mode ?? "now") as WeatherMode]}</Text>
                      <Lucide name="chevron-right" size={16} color={colors.muted} />
                    </View>
                  </PressableScale>
                </>
              ) : null}
              {sel.type === "following" ? (
                <View style={s.row}>
                  <Text style={s.rowLabel}>Nombre</Text>
                  <View style={s.pills}>
                    {[1, 2, 3, 4].map((n) => {
                      const active = (sel.settings.count ?? 2) === n;
                      return (
                        <Pressable key={n} testID={`widget-count-${n}`} onPress={() => setSetting({ count: n })} style={[s.pill, active && s.sizeActive]}>
                          <Text style={[s.sizeText, active && s.sizeTextActive]}>{n}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
              {sel.type === "alerts" ? (
                <View style={{ padding: 8 }}>
                  <Segmented
                    testID="widget-alerts-scope"
                    value={(sel.settings.scope ?? "line") as "line" | "station"}
                    onChange={(v) => setSetting({ scope: v })}
                    options={[
                      { value: "line", label: "Ma ligne" },
                      { value: "station", label: "Ma station" },
                    ]}
                  />
                </View>
              ) : null}
              {sel.type === "text" ? (
                <TextInput
                  testID="widget-text-input"
                  style={s.textInput}
                  value={text}
                  maxLength={120}
                  multiline
                  onChangeText={setText}
                  onBlur={() => text !== sel.settings.text && setSetting({ text })}
                  placeholder="Votre message"
                  placeholderTextColor={colors.muted}
                />
              ) : null}
            </View>
            {sel.type === "text" ? <Text style={s.hint}>{text.length}/120 · enregistré automatiquement</Text> : null}
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={s.hint}>
              Les interrupteurs Heure, Météo, Prochains départs et Temps de marche du tableau de bord masquent les widgets
              correspondants. Les travaux et perturbations de votre ligne s’affichent en bandeau si aucun widget Info trafic n’est placé.
            </Text>
            <PressableScale testID="editor-reset-button" style={s.resetBtn} onPress={reset}>
              <Lucide name="rotate-ccw" size={16} color={colors.brandPrimary} />
              <Text style={s.resetText}>Disposition par défaut</Text>
            </PressableScale>
            <View style={s.actions}>
              <PressableScale testID="share-layout-button" style={s.action} onPress={shareLayout}>
                <Lucide name="share" size={18} color={colors.onSurface} />
                <Text style={s.actionText}>Partager</Text>
              </PressableScale>
              <PressableScale testID="import-layout-button" style={s.action} onPress={() => setImportOpen(true)}>
                <Lucide name="download" size={18} color={colors.onSurface} />
                <Text style={s.actionText}>Importer</Text>
              </PressableScale>
            </View>
            {shareCode ? (
              <Text style={s.hint} testID="shared-layout-code">
                Code de la disposition : {shareCode}
              </Text>
            ) : null}
          </View>
        )}
      </KeyboardAwareScrollView>

      <Modal visible={!!addAt} transparent animationType="slide" onRequestClose={() => setAddAt(null)}>
        <Pressable style={s.backdrop} onPress={() => setAddAt(null)} testID="add-widget-backdrop">
          <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 16 }]} testID="add-widget-sheet">
            <View style={s.grabber} />
            <Text style={s.sheetTitle}>Ajouter un widget</Text>
            <View style={s.card}>
              {(Object.keys(WIDGET_META) as WidgetType[]).map((t, i, arr) => (
                <Pressable key={t} testID={`add-widget-${t}`} onPress={() => addWidget(t)} style={[s.row, i < arr.length - 1 && s.divider]}>
                  <Lucide name={WIDGET_META[t].icon} size={18} color={colors.onSurface} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowLabel}>{WIDGET_META[t].label}</Text>
                    <Text style={s.rowSub}>{WIDGET_META[t].desc}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={importOpen} transparent animationType="slide" onRequestClose={() => setImportOpen(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
          <Pressable style={s.backdrop} onPress={() => setImportOpen(false)} testID="import-layout-backdrop">
            <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 16 }]} testID="import-layout-sheet">
              <View style={s.grabber} />
              <Text style={s.sheetTitle}>Importer une disposition</Text>
              <Text style={s.desc}>Saisissez le code reçu. Il remplace la disposition affichée.</Text>
              {msg ? (
                <Text style={s.msg} testID="import-layout-error">
                  {msg}
                </Text>
              ) : null}
              <TextInput
                testID="import-layout-input"
                style={s.codeInput}
                value={importCode}
                onChangeText={setImportCode}
                autoCapitalize="characters"
                maxLength={6}
                placeholder="ABC123"
                placeholderTextColor={colors.muted}
              />
              <PrimaryButton testID="import-layout-confirm" label="Importer" onPress={importLayout} />
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <CitySheet
        visible={citySheet}
        title={sel?.type === "weather" ? "Météo de…" : "Heure de…"}
        allowHome={sel?.type === "weather"}
        onClose={() => setCitySheet(false)}
        onSelect={onCity}
      />
      <OptionSheet<string>
        testID="widget-stop-sheet"
        visible={stopSheet}
        title="Transport affiché par ce widget"
        value={(sel?.settings.stop as string) ?? MAIN_STOP_ID}
        options={stopOptions}
        onClose={() => setStopSheet(false)}
        onSelect={(id) => {
          setStopSheet(false);
          setSetting({ stop: id });
        }}
      />
      <OptionSheet<string>
        testID="widget-velib-sheet"
        visible={velibSheet}
        title={velib.isLoading ? "Recherche des stations…" : velib.data?.demo ? "Stations Vélib' (démo)" : "Stations Vélib' proches"}
        value={(sel?.settings.station_id as string) ?? ""}
        options={((velib.data?.stations ?? []) as VelibStation[]).map((v: VelibStation) => ({
          value: v.id,
          label: `${v.name} · ${v.walk_minutes ?? "?"} min à pied · ${v.mechanical + v.ebike} vélos`,
        }))}
        onClose={() => setVelibSheet(false)}
        onSelect={(id) => {
          setVelibSheet(false);
          const st = (velib.data?.stations as VelibStation[] | undefined)?.find((v: VelibStation) => v.id === id);
          setSetting({ station_id: id, name: st?.name ?? "" });
        }}
      />
      <OptionSheet<WeatherMode>
        testID="widget-weather-mode-sheet"
        visible={modeSheet}
        title="Météo affichée"
        value={(sel?.settings.mode ?? "now") as WeatherMode}
        options={(Object.keys(WEATHER_MODE_LABEL) as WeatherMode[]).map((m) => ({ value: m, label: WEATHER_MODE_LABEL[m] }))}
        onClose={() => setModeSheet(false)}
        onSelect={(m) => {
          setModeSheet(false);
          setSetting({ mode: m });
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.surface },
  content: { paddingHorizontal: 24, gap: 12 },
  title: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 41, letterSpacing: -1.1, color: c.onSurface },
  desc: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  msg: { fontFamily: fonts.medium, fontSize: 14, color: c.error, textAlign: "center" },
  panelHead: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  panelIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  panelTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface },
  section: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  sizes: { flexDirection: "row", gap: 6, padding: 3, borderRadius: 20, backgroundColor: c.surfaceSecondary },
  size: { flex: 1, height: 44, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  sizeActive: { backgroundColor: c.brandPrimary },
  sizeText: { fontFamily: fonts.regular, fontSize: 16, color: c.muted },
  sizeTextActive: { fontFamily: fonts.semibold, color: c.onBrandPrimary },
  actions: { flexDirection: "row", gap: 8 },
  action: {
    flex: 1,
    height: 48,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionActive: { backgroundColor: c.brandPrimary },
  actionText: { fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  card: { borderRadius: 20, backgroundColor: c.surfaceSecondary, overflow: "hidden" },
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 6, flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "space-between" },
  divider: { borderBottomWidth: 1, borderBottomColor: c.divider },
  rowLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, marginLeft: 12 },
  rowValue: { fontFamily: fonts.regular, fontSize: 17, color: c.muted, flexShrink: 1 },
  pills: { flexDirection: "row", gap: 6 },
  pill: { width: 44, height: 44, borderRadius: 14, backgroundColor: c.surface, alignItems: "center", justifyContent: "center" },
  textInput: { minHeight: 88, padding: 16, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface, textAlignVertical: "top" },
  hint: { paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  codeInput: {
    height: 56,
    borderRadius: 20,
    backgroundColor: c.surfaceSecondary,
    paddingHorizontal: 16,
    fontFamily: fonts.semibold,
    fontSize: 22,
    letterSpacing: 6,
    color: c.onSurface,
  },
  presetRow: { height: 56, flexGrow: 0, marginHorizontal: -24 },
  presetContent: { gap: 8, paddingHorizontal: 24, alignItems: "center" },
  preset: {
    height: 36,
    flexShrink: 0,
    paddingHorizontal: 14,
    borderRadius: 100,
    backgroundColor: c.surfaceSecondary,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  presetText: { fontFamily: fonts.medium, fontSize: 15, color: c.onSurface },
  resetBtn: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  resetText: { fontFamily: fonts.medium, fontSize: 16, color: c.brandPrimary },
  backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12, gap: 14 },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 100, backgroundColor: c.border },
  sheetTitle: { fontFamily: fonts.bold, fontSize: 24, letterSpacing: -0.6, color: c.onSurface },
}));
