// Réglages › Transport › Sur mesure (et l'écran Maison, avec ?screen=home) : l'écran comme l'écran d'accueil d'un téléphone. On touche une place libre
// (« + ») pour y poser une case, on touche une case pour la régler (ce qu'elle montre, sa taille, ses options),
// on la fait glisser pour la déplacer. Ou un modèle complet en un geste. Chaque case s'adapte à sa taille.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Share, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, TextInput } from "@/src/components/TText";

import {
  api,
  CardStyle,
  City,
  DashboardView,
  ExtraStop,
  GRID_COLS,
  GRID_ROWS,
  HOME_PRESETS,
  MAIN_STOP_ID,
  MODE_LABEL,
  PICKABLE,
  ResolvedWidget,
  SCREEN_PRESETS,
  ScreenPreset,
  queueDevice,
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
import { EinkCase } from "@/src/components/EinkCanvas";
import { haptic, useScreenReader } from "@/src/a11y";
import { slotOrder } from "@/src/components/EinkGrid";
import { useGoogle } from "@/src/googleTasks";
import { Box, planLayout } from "@/src/gridLayout";
import { EinkPreview } from "@/src/components/EinkPreview";
import { IconSheet } from "@/src/components/IconGrid";
import { LayoutThumb } from "@/src/components/LayoutThumb";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped, AfterTransition } from "@/src/components/IosList";
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { EmptyScreen } from "@/src/components/LitPreview";
import { OptionSheet } from "@/src/components/OptionSheet";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { Segmented } from "@/src/components/ui";
import { daysLabel, hoursLabel } from "@/src/describe";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

const defaults = (t: WidgetType): Record<string, any> =>
  t === "weather" ? { mode: "now" } : t === "next" ? { stop: MAIN_STOP_ID } : t === "text" ? { text: "Bonne journée !" } : t === "chores" || t === "todo" ? { items: [] } : {};
const DAY_LETTERS = ["L", "M", "M", "J", "V", "S", "D"];
// V10, point 13 : l'écran Maison, quatre blocs au plus, et trois séparations à choisir sous l'aperçu
const MAX_HOME_BLOCKS = 4;
const HOME_SEPS: { value: CardStyle; label: string }[] = [
  { value: "filets", label: "Traits" },
  { value: "cadre", label: "Cadres" },
  { value: "aere", label: "Rien" },
];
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
const newId = (t: string) => `${t}-${Math.random().toString(36).slice(2, 8)}`;

// Taille d'une case, en mots : « Carrée · 2 × 2 »
function sizeLabel(w: Widget) {
  const named = WIDGET_SIZES.find((z) => z.w === w.w && z.h === w.h)?.label;
  return `${named ? `${t(named)} · ` : ""}${w.w} × ${w.h}`;
}

// V12 (point 16) : les trois tailles d'une case, en trois boutons
const CASE_SIZES = [
  { w: 2, h: 2, label: "Petite" },
  { w: 4, h: 2, label: "Demi-écran" },
  { w: 4, h: 4, label: "Grande" },
];
const HOURS_LABEL: Record<string, string> = { "5-12": "Le matin", "12-18": "L’après-midi", "17-23": "Le soir", "22-7": "La nuit" };

// Taille d'une case (8.0) : une rangée de miniatures de l'écran, la case dessinée à chaque taille possible, de la plus
// petite à la plus grande — on voit tout de suite ce que ça donne. Les tailles qui ne tiennent pas sont pâles.
// 10.0 : les trois styles d'une case de transport (fiche d'une case › Style), dessinés par l'objet (gCaseStyle)
const CASE_STYLES: { value: "compact" | "normal" | "detail"; label: string; sub: string }[] = [
  { value: "compact", label: "Compacte", sub: "La minute seule" },
  { value: "normal", label: "Normale", sub: "Avec « Partir dans »" },
  { value: "detail", label: "Détaillée", sub: "Passages suivants et marche" },
];
const MINI_W = 80, MINI_H = 50, MINI_PAD = 4, MINI_GAP = 2;
function SizeStrip({ w, h, tint, can, onPick }: { w: number; h: number; tint: string; can: (w: number, h: number) => boolean; onPick: (w: number, h: number) => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const ref = React.useRef<any>(null);
  const idx = WIDGET_SIZES.findIndex((z) => z.w === w && z.h === h);
  const CELL = MINI_W + 18 + 10; // largeur d'une miniature et de son espace
  React.useEffect(() => {
    const tm = setTimeout(() => ref.current?.scrollTo?.({ x: Math.max(0, idx * CELL - 90), animated: false }), 40);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cw = (MINI_W - 2 * MINI_PAD - 3 * MINI_GAP) / 4, ch = (MINI_H - 2 * MINI_PAD - 3 * MINI_GAP) / 4;
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} testID="size-picker">
      {WIDGET_SIZES.map((z) => {
        const on = z.w === w && z.h === h;
        const ok = on || can(z.w, z.h);
        return (
          <Pressable
            key={`${z.w}x${z.h}`}
            testID={`size-${z.w}x${z.h}`}
            disabled={!ok}
            onPress={() => {
              haptic("select");
              onPick(z.w, z.h);
            }}
            style={[s.sizeCard, { borderColor: on ? tint : "transparent", backgroundColor: colors.surfaceSecondary, opacity: ok ? 1 : 0.35 }]}
          >
            <View style={[s.mini, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {/* les 16 places de l'écran, pâles, et la case posée dessus */}
              {Array.from({ length: 16 }, (_, k) => (
                <View key={k} style={{ position: "absolute", left: MINI_PAD + (k % 4) * (cw + MINI_GAP), top: MINI_PAD + Math.floor(k / 4) * (ch + MINI_GAP), width: cw, height: ch, borderRadius: 2, backgroundColor: colors.surfaceTertiary }} />
              ))}
              <View style={{ position: "absolute", left: MINI_PAD, top: MINI_PAD, width: z.w * cw + (z.w - 1) * MINI_GAP, height: z.h * ch + (z.h - 1) * MINI_GAP, borderRadius: 3, backgroundColor: on ? tint : colors.muted }} />
            </View>
            <Text style={[s.sizeName, on && { color: colors.onSurface, fontFamily: fonts.semibold }]} numberOfLines={1}>{t(z.label)}</Text>
            <Text style={s.sizeDim}>{z.w} × {z.h}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export default function ScreenEditor() {
  const router = useRouter();
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  const insets = useSafeAreaInsets();
  const { data: device } = useDevice();
  const google = useGoogle();
  const profileKey = device?.active_profile ?? "home";
  const profile = device?.profiles[profileKey];
  const params = useLocalSearchParams<{ screen?: string }>();
  const isHome = params.screen === "home";
  const [layoutKey, setLayoutKey] = useState<"week" | "weekend" | "home">(isHome ? "home" : "week");
  const field = layoutKey === "home" ? "home_widgets" : layoutKey === "weekend" ? "widgets_weekend" : "widgets";

  const dash = useQuery({
    queryKey: ["dashboard", device?.device_id, profileKey, layoutKey],
    enabled: !!device,
    queryFn: () => api<DashboardView>(`/dashboard/${device!.device_id}?profile=${profileKey}${layoutKey === "home" ? "&screen=home" : `&layout=${layoutKey}`}`),
  });
  // la disposition modifiée ici (null : celle du profil, sinon celle que l'écran affiche par défaut)
  const [edited, setLayout] = useState<Widget[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "case" | "when" | "type" | "add" | "stop" | "velib" | "weather" | "city" | "countdown">(null);
  // 9.0 : « une case décrite avec ses mots »
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [importCode, setImportCode] = useState("");
  const [tab, setTab] = useState<"cases" | "modeles">("cases");
  const { width: screenW } = useWindowDimensions();
  const modelW = (Math.min(screenW, 520) - 32 - 12) / 2; // deux modèles par rangée
  const caseW = Math.floor(Math.min(screenW, 520) - 40 - 24); // la case en direct, dans le cadre en bois de la feuille
  const styleW = Math.floor((Math.min(screenW, 520) - 40 - 20) / 3 - 12); // trois aperçus de style dans la feuille
  const screenReader = useScreenReader();

  const strip = (w: any): Widget => ({ id: w.id, type: w.type, x: w.x, y: w.y, w: w.w, h: w.h, settings: w.settings ?? {} });
  const own = layoutKey === "home" ? profile?.home_widgets : layoutKey === "weekend" ? (profile?.widgets_weekend ?? profile?.widgets) : profile?.widgets;
  const presets = isHome ? HOME_PRESETS : SCREEN_PRESETS;
  const base = useMemo(() => (own ? own.map(strip) : dash.data?.widgets ? dash.data.widgets.map(strip) : null), [own, dash.data]);
  const layout = edited ?? base;
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const save = async (next: Widget[]) => {
    const prev = layout;
    setLayout(next);
    try {
      await queueDevice({ profile_key: profileKey, profile: { [field]: next } });
      dash.refetch();
    } catch {
      setLayout(prev);
      setMsg("Enregistrement impossible");
    }
  };
  const ordered = slotOrder(layout ?? []);
  const selW = ordered.find((w) => w.id === sel) ?? null;
  const patch = (id: string, p: Partial<Widget>) => save((layout ?? []).map((w) => (w.id === id ? { ...w, ...p } : w)));
  // Taille : à la même place (les autres cases s'écartent, comme quand on tire la poignée), sinon à la première
  // place libre ; le coin reste en haut à gauche, sauf contre le bord droit ou le bas
  const sizePlan = (wd: Widget, w: number, h: number): Box[] | null => {
    const all = (layout ?? []).map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
    const x = Math.min(wd.x, GRID_COLS - w), y = Math.min(wd.y, GRID_ROWS - h);
    const p = planLayout(all, wd.id, { x, y, w, h });
    if (p) return p;
    const f = freeSpot(layout ?? [], wd.id, w, h);
    return f ? all.map((b) => (b.id === wd.id ? { ...b, ...f, w, h } : b)) : null;
  };
  const resize = (wd: Widget, w: number, h: number) => {
    const p = sizePlan(wd, w, h);
    if (!p) return setMsg("Pas assez de place : réduisez ou retirez une autre case");
    grid.onCommit(p);
  };
  const canSize = (wd: Widget, w: number, h: number) => (w === wd.w && h === wd.h) || !!sizePlan(wd, w, h);
  // Ouvre les réglages d'une case (après la fermeture d'une autre feuille : on laisse finir son animation)
  const openCase = (id: string, delay = 0) => {
    setSel(id);
    if (delay) setTimeout(() => setSheet("case"), delay);
    else setSheet("case");
  };
  // Nouvelle case : à la place touchée (la plus grande taille qui y tient), sinon à la première place libre ;
  // ses réglages s'ouvrent aussitôt, inutile de la retoucher
  const addCase = (t: WidgetType, at: { x: number; y: number } | null) => {
    const all = layout ?? [];
    const sizes: [number, number][] = [[2, 2], [2, 1], [1, 2], [1, 1]];
    let spot: { x: number; y: number; w: number; h: number } | null = null;
    if (at)
      for (const [w, h] of sizes) {
        for (const [ox, oy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
          const r = { x: at.x + ox, y: at.y + oy, w, h };
          if (r.x + w > at.x && r.y + h > at.y && fits(all, null, r)) { spot = r; break; }
        }
        if (spot) break;
      }
    if (!spot)
      for (const [w, h] of sizes) {
        const f = freeSpot(all, null, w, h);
        if (f) { spot = { ...f, w, h }; break; }
      }
    if (!spot) return setMsg("L’écran est plein : réduisez ou retirez une case");
    const id = newId(t);
    save([...all, { id, type: t, ...spot, settings: defaults(t) }]);
    openCase(id, 380);
  };
  const removeCase = (wd: Widget) => save((layout ?? []).filter((x) => x.id !== wd.id));
  // gestes sur l'aperçu : fonctions stables (l'aperçu est mémorisé), qui lisent toujours la disposition à jour
  const live = React.useRef({ layout, save, setMsg, openCase });
  live.current = { layout, save, setMsg, openCase };
  const grid = React.useMemo(
    () => ({
      onSelect: (id: string) => setSel(id),
      // la case lâchée et celles qui se sont écartées : leur nouvelle place (et taille, si l'une a dû rapetisser)
      onCommit: (boxes: Box[]) => {
        const all = live.current.layout ?? [];
        const at = new Map(boxes.map((b) => [b.id, b]));
        const next = all.map((w) => {
          const b = at.get(w.id);
          if (!b) return w;
          const nw = { ...w, x: b.x, y: b.y, w: b.w, h: b.h };
          if (nw.type === "transit") nw.settings = { ...nw.settings, count: Math.min(Number(nw.settings.count ?? 3), transitCap(nw)) };
          return nw;
        });
        live.current.save(next);
      },
      onMessage: (m: string) => live.current.setMsg(m),
      onTap: (id: string) => live.current.openCase(id),
      onAdd: (x: number, y: number) => {
        // V10, point 13 : l'écran Maison a quatre blocs au plus
        if (isHome && (live.current.layout?.length ?? 0) >= MAX_HOME_BLOCKS) return live.current.setMsg("Quatre blocs au plus : retirez-en un pour en ajouter un autre.");
        setSel(null);
        setAddAt({ x, y });
        setSheet("add");
      },
    }),
    [],
  );
  const setSetting = (id: string, st: Record<string, any>) => {
    const w = layout?.find((x) => x.id === id);
    if (w) patch(id, { settings: { ...w.settings, ...st } });
  };
  // L'aperçu suit la disposition du téléphone tout de suite (le serveur renvoie ensuite le contenu des cases) :
  // une case déplacée ou agrandie bouge sous le doigt, une case nouvelle montre son icône le temps d'arriver
  // V11 suite, point 5 : la séparation de l'écran Maison change dans l'aperçu dès qu'on touche ; l'envoi se fait derrière
  const [cardsNow, setCardsNow] = useState<CardStyle | null>(null);
  useEffect(() => {
    if (cardsNow && dash.data?.cards === cardsNow) setCardsNow(null);
  }, [dash.data?.cards, cardsNow]);
  const preview = useMemo(() => {
    if (!dash.data) return dash.data;
    const base = isHome && cardsNow ? ({ ...dash.data, cards: cardsNow } as DashboardView) : dash.data;
    if (!layout) return base;
    const got = new Map<string, ResolvedWidget>((dash.data.widgets ?? []).map((w) => [w.id, w] as [string, ResolvedWidget]));
    return {
      ...base,
      widgets: layout.map((w) => {
        const r = got.get(w.id);
        // une case masquée sur l'objet (Info trafic sans perturbation…) reste visible ici : sinon on croit la place
        // libre, et déplacer ou agrandir une autre case échoue sans raison apparente (« Une autre case est déjà là »)
        if (r && r.type === w.type) return { ...r, x: w.x, y: w.y, w: w.w, h: w.h, settings: w.settings, hidden: false, pending: !!r.hidden };
        return { ...w, hidden: false, data: null, pending: true };
      }),
    } as DashboardView;
  }, [dash.data, layout, isHome, cardsNow]);
  // une feuille secondaire (station, météo…) se ferme : on revient aux réglages de la case
  const backToCase = () => setSheet(selW ? "case" : null);
  // le message sous l'aperçu s'efface tout seul
  useEffect(() => {
    if (!msg) return;
    const h = setTimeout(() => setMsg(null), 3500);
    return () => clearTimeout(h);
  }, [msg]);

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
      await Share.share({ message: `Mon écran OptiGo : code ${r.code}\n${link}` });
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

  // Une ligne sous le nom de la case : ce qu'elle montre déjà
  const caseSub = (w: Widget): string | undefined => {
    const base = caseSub0(w);
    const when = [daysLabel(w.settings?.days), hoursLabel(w.settings?.hours)].filter(Boolean).map((x) => t(x as string));
    return [base, ...when].filter(Boolean).join(" · ") || undefined;
  };
  const caseSub0 = (w: Widget): string | undefined => {
    const st = w.settings ?? {};
    if (w.type === "next") return stopLabel(st.stop);
    if (w.type === "weather") return [st.city, t(WEATHER_MODE_LABEL[(st.mode ?? "now") as WeatherMode])].filter(Boolean).join(" · ");
    if (w.type === "clock") return st.city ?? undefined;
    if (w.type === "velib") return st.name || undefined;
    if (w.type === "countdown") return st.title || undefined;
    if (w.type === "transit") return `${Math.min(Number(st.count ?? 3), transitCap(w))} ${t("transports")}`;
    return undefined;
  };
  // 10.0 : le petit ⚠ dans la case quand sa ligne est perturbée (barre d'info), qu'on peut couper case par case
  const warnRow = (w: Widget) => (
    <ToggleRow icon="triangle-alert" tint={TINT.orange} key="warn" label="Icône de perturbation" sub="Un petit ⚠ quand la ligne est perturbée" value={w.settings.warn !== false} onChange={(v) => setSetting(w.id, { warn: v })} testID={`widget-warn-${w.id}`} />
  );
  const settingRows = (w: Widget) => {
    switch (w.type) {
      case "next":
        return [
          <Row icon="train-front" tint={TINT.blue} key="stop" testID="widget-stop-row" label="Transport" value={stopLabel(w.settings.stop)} onPress={() => (setSel(w.id), setSheet("stop"))} />,
          ...(w.h >= 2 ? [<ToggleRow icon="list-ordered" tint={TINT.blue} key="then" label="Passages suivants" value={w.settings.show_then !== false} onChange={(v) => setSetting(w.id, { show_then: v })} testID={`widget-then-${w.id}`} />] : []),
          <ToggleRow icon="footprints" tint={TINT.purple} key="leave" label="Temps de marche" sub="« Partir dans 4 min »" value={w.settings.show_leave !== false} onChange={(v) => setSetting(w.id, { show_leave: v })} testID={`widget-leave-${w.id}`} />,
          warnRow(w),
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
          <Row icon="arrow-up-down" tint={TINT.teal} key="order" testID="widget-transit-order" label="Lignes et ordre" sub="Mes lieux" onPress={() => (setSheet(null), router.push("/departs"))} />,
          warnRow(w),
        ];
      }
      case "agenda":
        return <Row icon="calendar-days" tint={TINT.pink} testID="widget-agenda-row" label="Agenda du téléphone" sub="Calendriers et rappels" onPress={() => (setSheet(null), router.push("/reglages/agenda"))} />;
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
            value={w.settings.date ? new Date(`${w.settings.date}T12:00:00`).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" }) : "Choisir"}
            onPress={() => (setSel(w.id), setSheet("countdown"))}
          />,
          <ToggleRow key="yearly" icon="repeat" tint={TINT.purple} label="Chaque année" value={!!w.settings.yearly} onChange={(v) => setSetting(w.id, { yearly: v })} testID={`widget-countdown-yearly-${w.id}`} />,
        ];
      case "month":
        return <Row icon="calendar-days" tint={TINT.pink} key="month" label="Points sous les jours" sub="Rendez-vous de l’agenda et anniversaires" chevron={false} />;
      case "sky":
        return <Row icon="sunrise" tint={TINT.yellow} key="sky" label="Lever, coucher, lune" sub="Calculés pour votre premier lieu" chevron={false} />;
      case "quote":
        return <Row icon="quote" tint={TINT.purple} key="quote" label="Une pensée par jour" sub="Courte, douce, change à minuit" chevron={false} />;
      case "air":
        return <Row icon="wind" tint={TINT.teal} key="air" label="Qualité de l’air et pollens" sub="Indice européen pour votre premier lieu" chevron={false} />;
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
      case "messages":
        return <Row icon="message-circle" tint={TINT.green} testID="widget-messages-row" label="Messages sur l’écran" sub="Android ne laisse plus lire les messages du téléphone" onPress={() => (setSheet(null), router.push("/reglages/notifs"))} />;
      case "mail":
        return <Row icon="mail" tint={TINT.blue} testID="widget-mail-row" label="Mails sur l’écran" sub={device?.mail_on ? "Reliés : l’expéditeur et l’objet des mails non lus" : "À relier dans Réglages › Du téléphone"} onPress={() => (setSheet(null), router.push("/reglages/notifs"))} />;
      case "chores": {
        // Tâches de la maison : un nom et ses jours ; aujourd'hui en haut de la case, les prochaines dessous
        const items: { t: string; days: number[] }[] = w.settings.items ?? [];
        const saveC = (next: { t: string; days: number[] }[]) => setSetting(w.id, { items: next.slice(0, 12) });
        return [
          ...items.map((it, i) => (
            <View key={`ch-${i}`} style={s.choreRow} testID={`widget-chore-${w.id}-${i}`}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={s.choreName} numberOfLines={1}>{it.t}</Text>
                <View style={s.choreDays}>
                  {DAY_LETTERS.map((d, k) => {
                    const on = (it.days ?? []).includes(k);
                    return (
                      <Pressable
                        key={k}
                        hitSlop={4}
                        testID={`widget-chore-day-${i}-${k}`}
                        onPress={() => saveC(items.map((x, j) => (j === i ? { ...x, days: on ? x.days.filter((y) => y !== k) : [...(x.days ?? []), k].sort() } : x)))}
                        style={[s.choreDay, { backgroundColor: on ? TINT.green : colors.surfaceTertiary }]}
                      >
                        <Text style={[s.choreDayText, { color: on ? ink.white : colors.muted }]}>{d}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Pressable hitSlop={10} onPress={() => saveC(items.filter((_, k) => k !== i))} testID={`widget-chore-del-${w.id}-${i}`}>
                <Lucide name="x" size={18} color={colors.muted} />
              </Pressable>
            </View>
          )),
          items.length < 12 ? (
            <View key="ch-add" style={s.inputRow}>
              <TextInput
                testID={`widget-chore-add-${w.id}`}
                placeholder="Ajouter : sortir les poubelles, arroser…"
                placeholderTextColor={colors.muted}
                maxLength={40}
                style={[s.input, { backgroundColor: g.page }]}
                onSubmitEditing={(e: { nativeEvent: { text: string } }) => {
                  const tx = e.nativeEvent.text.trim();
                  if (tx) saveC([...items, { t: tx, days: [0, 1, 2, 3, 4, 5, 6] }]);
                }}
                blurOnSubmit={false}
              />
            </View>
          ) : null,
          <Row key="ch-hint" icon="info" tint={TINT.gray} label="Touchez les jours où revient chaque tâche" sub="Celles du jour en haut de la case, puis les prochaines" chevron={false} />,
        ];
      }
      case "todo": {
        const items: { t: string; done?: boolean }[] = w.settings.items ?? [];
        const save = (next: { t: string; done?: boolean }[]) => setSetting(w.id, { items: next.slice(0, 8) });
        const fromGoogle = w.settings.source === "google";
        const src = (
          <View key="todo-src" style={s.inputRow}>
            <Segmented
              testID={`widget-todo-source-${w.id}`}
              value={fromGoogle ? "google" : "app"}
              onChange={(v) => setSetting(w.id, { source: v })}
              options={[
                { value: "app", label: t("Dans l’appli") },
                { value: "google", label: "Google Tasks" },
              ]}
            />
          </View>
        );
        if (fromGoogle) {
          const lists = google.data?.lists ?? [];
          if (!google.data?.linked)
            return [src, <Row key="todo-g-link" icon="link" tint={TINT.orange} testID="widget-todo-google-link" label="Relier Google Tasks" sub="Puis choisissez la liste à afficher" onPress={() => (setSheet(null), router.push("/reglages/taches"))} />];
          return [
            src,
            ...lists.map((l) => (
              <Row
                key={`todo-l-${l.id}`}
                icon={w.settings.list === l.id ? "circle-check" : "circle"}
                tint={w.settings.list === l.id ? TINT.orange : TINT.gray}
                label={l.title || "Sans nom"}
                chevron={false}
                onPress={() => setSetting(w.id, { source: "google", list: l.id, title: (l.title || "À faire").slice(0, 24) })}
              />
            )),
            <Row key="todo-g-hint" icon="info" tint={TINT.gray} label="Cochez vos tâches dans Google Tasks" sub="L’écran relit la liste toutes les cinq minutes" chevron={false} />,
          ];
        }
        return [
          src,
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
    <SubPage title={isHome ? "Maison" : "Sur mesure"} back={isHome ? "Accueil" : "Transport"} testID="screen-editor">
      <View style={{ marginTop: 14, gap: 12 }}>
        {isHome ? (
          // V12 (point 15, « version simple ») : une phrase courte
          <Text style={s.homeLead}>{t("Le troisième écran : agenda, mails, maison.")}</Text>
        ) : (
          <Segmented
            testID="layout-switch"
            value={layoutKey as "week" | "weekend"}
            onChange={(k: "week" | "weekend") => {
              if (k === layoutKey) return;
              setSel(null);
              setLayout(null);
              setLayoutKey(k);
            }}
            options={[
              { value: "week", label: t("Semaine") },
              { value: "weekend", label: t("Week-end") },
            ]}
          />
        )}
        {/* V11 suite, point 3 : l'aperçu de Sur mesure dans le cadre en noyer, comme partout ailleurs */}
        {/* V12 (point 15) : l'écran Maison aussi dans son cadre en bois (l'aperçu se modifie tel quel, coins à tirer) */}
        {/* 9/12 (Malo : « l'entrée dans Maison n'est pas la même que pour Transport et Horloge ») : comme elles, le cadre
            est là pendant que la page glisse, l'écran vide à sa taille ; l'aperçu y apparaît en fondu à l'arrivée */}
        <WalnutFrame testID="editor-frame">
          <AfterTransition height={0} placeholder={<EmptyScreen />}>
            <EinkPreview view={preview} fallback={{}} editor={{ selected: sel, ...grid }} />
          </AfterTransition>
        </WalnutFrame>
        {isHome ? <Text style={s.homeTip} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{t("Touchez une case pour la régler, tirez son coin")}</Text> : null}
        {/* V11 suite, point 3 : « Décrivez une case avec vos mots » et ses exemples sont retirés (ne servaient pas) */}
        {/* V11 suite, point 3 : Sur mesure sans phrases d'aide ; l'écran Maison garde la sienne */}
        {msg ? <Text style={s.msg}>{t(msg)}</Text> : null}
      </View>

      {/* V11 (D23) : plus d’interrupteur « Écran Maison sur l’objet » : Maison est disponible d’origine */}
      {layoutKey === "weekend" ? (
        <Group footer="Coupé : le week-end, l’écran garde les cases de la semaine.">
          <ToggleRow icon="calendar-range" tint={TINT.purple}
            testID="weekend-enabled-toggle"
            label="Écran différent le week-end"
            value={!!profile?.weekend_enabled}
            onChange={(v) => queueDevice({ profile_key: profileKey, profile: { weekend_enabled: v } }).catch(() => setMsg("Enregistrement impossible"))}
          />
        </Group>
      ) : null}

      <View style={{ height: 22 }} />
      <Segmented
        testID="editor-tab"
        value={tab}
        onChange={(v: "cases" | "modeles") => setTab(v)}
        options={[
          { value: "cases", label: t("Mes cases") },
          { value: "modeles", label: t("Modèles") },
        ]}
      />
      {tab === "modeles" ? (
        <View style={s.models} testID="models">
          {presets.map((p) => {
            const on = presetOn === p.id;
            return (
              <Pressable
                key={p.id}
                testID={`preset-${p.id}`}
                onPress={() => {
                  applyPreset(p);
                  setTab("cases");
                  setMsg(null);
                }}
                style={({ pressed }: { pressed: boolean }) => [s.model, { backgroundColor: g.card, opacity: pressed ? 0.7 : 1 }]}
              >
                <LayoutThumb widgets={p.widgets()} width={modelW - 20} on={on} />
                <View style={s.modelLabelRow}>
                  <Lucide name={p.icon as any} size={14} color={p.tint} />
                  <Text style={s.modelLabel} numberOfLines={1}>{t(p.label)}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Group>
          {ordered.map((w, i) => (
            <Row
              key={w.id}
              testID={`slot-${i + 1}`}
              icon={WIDGET_META[w.type].icon}
              tint={WIDGET_META[w.type].tint}
              label={WIDGET_META[w.type].label}
              sub={caseSub(w)}
              value={`${w.w} × ${w.h}`}
              onPress={() => openCase(w.id)}
            />
          ))}
          {freeSpot(layout ?? [], null, 1, 1) ? (
            <Row testID="add-case" icon="plus" tint={TINT.green} label="Ajouter une case" chevron={false} onPress={() => (setSel(null), setAddAt(null), setSheet("add"))} />
          ) : null}
        </Group>
      )}

        {/* V12 (point 15) : la séparation de l'écran Maison (Traits, Cadres, Rien), sous la liste des cases */}
        {isHome ? (
          <View style={{ gap: 8, marginTop: 26 }}>
            <Text style={s.sepHead}>{t("Séparation")}</Text>
            <Segmented
              testID="home-cards"
              value={(() => {
                const cur = cardsNow ?? device?.home_cards ?? "cadre";
                return HOME_SEPS.some((x) => x.value === cur) ? cur : ("" as CardStyle);
              })()}
              onChange={(v: CardStyle) => {
                setCardsNow(v);
                queueDevice({ home_cards: v })
                  .then(() => dash.refetch())
                  .catch(() => (setCardsNow(null), setMsg("Enregistrement impossible")));
              }}
              options={HOME_SEPS.map((x) => ({ value: x.value, label: t(x.label) }))}
            />
          </View>
        ) : null}
      <Group title="Partager">
        <Row icon="share" tint={TINT.blue} testID="share-layout" label="Envoyer cet écran" onPress={shareLayout} />
        <View style={s.inputRow}>
          <TextInput
            testID="import-layout-code"
            value={importCode}
            onChangeText={(v: string) => setImportCode(v.slice(0, 6))}
            autoCapitalize="characters"
            placeholder={t("Code reçu (6 caractères)")}
            placeholderTextColor={colors.muted}
            style={[s.input, { flex: 1, backgroundColor: g.page }]}
            onSubmitEditing={importLayout}
          />
          <Pressable testID="import-layout-confirm" onPress={importLayout} style={[s.go, { opacity: importCode.length === 6 ? 1 : 0.4 }]}>
            <Text style={s.goText}>{t("Importer")}</Text>
          </Pressable>
        </View>
      </Group>

      <Group>
        <Row
          testID="reset-layout"
          label={isHome ? "Revenir à l’écran Maison de départ" : "Revenir à l’affichage simple"}
          sub={isHome ? "Agenda, météo, tâches et anniversaires" : "1 à 4 transports, réglés dans la page Transport"}
          danger
          chevron={false}
          onPress={() => queueDevice({ profile_key: profileKey, profile: { [field]: null } }).then(() => {
            setLayout(null);
            dash.refetch();
          }).catch(() => setMsg("Enregistrement impossible"))}
        />
      </Group>

      {/* Réglages d'une case : ce qu'elle montre, sa taille, ses options */}
      {/* V12 (point 16, maquette page 34, choix A) : le nom de la case et « Changer » en haut, la case elle-même en direct
          dans le cadre en bois, la taille en trois boutons, son contenu, « Afficher : Toujours » (les jours et les heures,
          pour les rares cases qui en ont besoin), puis « Retirer cette case » */}
      {/* V13 (point 14, idée 4 choisie) : pour l'écran Maison, la demi-feuille. Elle ne monte qu'à moitié ; au-dessus, l'écran
          Maison reste visible dans son cadre en noyer (la case réglée bordée de bleu, les autres en retrait) et change de
          taille en direct. En haut de la feuille : l'icône, le nom, la taille, « OK » ; puis les trois tailles en cartes
          dessinées, Contenu, Afficher, Changer de case ; « Retirer cette case » dans un groupe à part. */}
      <Sheet
        visible={sheet === "case" && !!selW}
        title={selW ? t(WIDGET_META[selW.type].label) : ""}
        half={isHome}
        above={
          isHome && selW ? (
            <View style={{ flex: 1, backgroundColor: g.page, paddingTop: insets.top + 12, paddingHorizontal: 16, justifyContent: "center" }} pointerEvents="box-none">
              <WalnutFrame testID="case-above">
                <EinkPreview view={preview} fallback={{}} editor={{ selected: sel, ...grid }} />
              </WalnutFrame>
              <Text style={[s.homeTip, { marginTop: 10 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                {t("Tirez le point bleu pour agrandir, ou choisissez dessous")}
              </Text>
            </View>
          ) : undefined
        }
        header={
          isHome && selW ? (
            <View style={s.halfHead}>
              <View style={[s.halfIcon, { backgroundColor: WIDGET_META[selW.type].tint }]}>
                <Lucide name={WIDGET_META[selW.type].icon} size={19} color={ink.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.halfTitle} numberOfLines={1}>{t(WIDGET_META[selW.type].label)}</Text>
                <Text style={s.halfSub} numberOfLines={1}>
                  {(() => {
                    const z = CASE_SIZES.find((x) => x.w === selW.w && x.h === selW.h);
                    return z ? `${t(z.label)} · ${z.w} × ${z.h}` : sizeLabel(selW);
                  })()}
                </Text>
              </View>
              <Pressable testID="case-ok" onPress={() => setSheet(null)} hitSlop={8} style={[s.halfOk, { backgroundColor: colors.brandPrimary }]}>
                <Text style={s.halfOkText}>{t("OK")}</Text>
              </Pressable>
            </View>
          ) : undefined
        }
        right={
          <Text testID="case-type" style={[s.typeChange, { color: colors.brandPrimary }]} onPress={() => setSheet("type")}>
            {t("Changer")}
          </Text>
        }
        onClose={() => setSheet(null)}
        testID="case-sheet"
      >
        {selW && isHome ? (
          <>
            <View style={s.halfSizes} accessibilityRole="radiogroup" testID="case-size">
              {CASE_SIZES.map((z) => {
                const on = selW.w === z.w && selW.h === z.h;
                const ok = on || canSize(selW, z.w, z.h);
                return (
                  <Pressable
                    key={z.label}
                    testID={`case-size-${z.w}x${z.h}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: !ok }}
                    disabled={!ok}
                    onPress={() => (haptic("select"), resize(selW, z.w, z.h))}
                    style={[s.halfSize, { backgroundColor: g.card, borderColor: on ? colors.brandPrimary : "transparent" }, !ok && { opacity: 0.35 }]}
                  >
                    {/* le petit écran, la case dessinée à cette taille */}
                    <View style={[s.miniScreen, { borderColor: on ? colors.brandPrimary : colors.muted }]}>
                      <View style={{ width: (z.w / GRID_COLS) * 33, height: (z.h / GRID_ROWS) * 17, borderRadius: 2, backgroundColor: on ? colors.brandPrimary : colors.muted }} />
                    </View>
                    <Text style={[s.sizeBtnName, on && { fontFamily: fonts.semibold, color: colors.brandPrimary }]} numberOfLines={1}>{t(z.label)}</Text>
                    <Text style={s.sizeBtnDim}>{`${z.w} × ${z.h}`}</Text>
                  </Pressable>
                );
              })}
            </View>
            {(() => {
              const rows = settingRows(selW);
              const list = rows ? (Array.isArray(rows) ? rows : [rows]) : [];
              const days: number[] | null = Array.isArray(selW.settings.days) ? selW.settings.days : null;
              const hours = Array.isArray(selW.settings.hours) ? selW.settings.hours.join("-") : null;
              const shown = [hours ? t(HOURS_LABEL[hours] ?? `${selW.settings.hours[0]} h – ${selW.settings.hours[1]} h`) : null, days ? days.map((k) => DAY_LETTERS[k]).join(" ") : null].filter(Boolean).join(" · ");
              return (
                <Group title={list.length ? "Contenu" : undefined}>
                  {[
                    ...list,
                    <Row key="case-when" testID="case-when" icon="clock" tint={TINT.gray} label="Afficher" value={shown || "Toujours"} onPress={() => setSheet("when")} />,
                    <Row key="case-type" testID="case-type" icon="arrow-left-right" tint={TINT.blue} label="Changer de case" onPress={() => setSheet("type")} />,
                  ]}
                </Group>
              );
            })()}
            <Group>
              <Row
                testID="case-remove"
                icon="trash-2"
                tint={TINT.red}
                label="Retirer cette case"
                danger
                chevron={false}
                onPress={() => {
                  removeCase(selW);
                  setSheet(null);
                  setSel(null);
                }}
              />
            </Group>
          </>
        ) : selW ? (
          <>
            {(() => {
              const got = preview?.widgets?.find((x) => x.id === selW.id);
              const data = got?.data && !(got as any).pending ? got : null;
              return (
                // une case haute (2 × 4, 4 × 4) garde une hauteur raisonnable : on la montre plus étroite, centrée
                <WalnutFrame testID="case-preview">
                  <View style={{ alignItems: "center" }}>
                    {data ? <EinkCase wd={data} style={(selW.settings.style ?? "normal") as any} width={Math.min(caseW, 190 / ((selW.h * 480) / (selW.w * 800)))} /> : <View style={{ width: caseW, height: caseW * 0.3 }} />}
                  </View>
                </WalnutFrame>
              );
            })()}
            <View style={[s.sizeSeg, { backgroundColor: colors.surfaceTertiary }]} accessibilityRole="radiogroup" testID="case-size">
              {CASE_SIZES.map((z) => {
                const on = selW.w === z.w && selW.h === z.h;
                const ok = canSize(selW, z.w, z.h);
                return (
                  <Pressable
                    key={z.label}
                    testID={`case-size-${z.w}x${z.h}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: !ok }}
                    disabled={!ok}
                    onPress={() => (haptic("select"), resize(selW, z.w, z.h))}
                    style={[s.sizeItem, on && [s.sizeOn, { backgroundColor: colors.surface }], !ok && { opacity: 0.35 }]}
                  >
                    <Text style={[s.sizeBtnName, on && { fontFamily: fonts.semibold }]}>{t(z.label)}</Text>
                    <Text style={s.sizeBtnDim}>{`${z.w} × ${z.h}`}</Text>
                  </Pressable>
                );
              })}
            </View>
            {/* 10.0 : « Style » (cases de transport) : trois aperçus de la case telle que l'objet la dessine. La taille ne
                se choisit plus ici : elle se règle au doigt sur l'aperçu (avec un lecteur d'écran, les miniatures restent). */}
            {selW.type === "transit" || selW.type === "next" ? (
              <>
                <Text style={s.groupTitle}>{t("Style")}</Text>
                <View style={s.styles} accessibilityRole="radiogroup">
                  {CASE_STYLES.map((st) => {
                    const on = (selW.settings.style ?? "normal") === st.value;
                    // l'aperçu : le premier arrêt de la case dans une case haute (2 × 2), dont on montre le début (le texte
                    // est à gauche) : assez grand pour voir la différence entre les trois styles
                    const got = preview?.widgets?.find((x) => x.id === selW.id);
                    const data = got?.data && !(got as any).pending
                      ? { ...got, w: 2, h: 2, data: got.type === "transit" ? { ...got.data, entries: (got.data.entries ?? []).slice(0, 1) } : got.data }
                      : null;
                    return (
                      <Pressable
                        key={st.value}
                        testID={`case-style-${st.value}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${t(st.label)}, ${t(st.sub)}`}
                        onPress={() => {
                          haptic("select");
                          setSetting(selW.id, { style: st.value === "normal" ? null : st.value });
                        }}
                        style={({ pressed }) => [s.styleCard, { borderColor: on ? colors.brandPrimary : colors.border, opacity: pressed ? 0.7 : 1 }]}
                      >
                        {data ? <EinkCase wd={data} style={st.value} width={styleW} cropW={250} /> : <View style={{ width: styleW, height: styleW * 0.62 }} />}
                        <Text style={[s.styleName, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]} numberOfLines={1}>{t(st.label)}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}
            {(() => {
              const rows = settingRows(selW);
              const list = rows ? (Array.isArray(rows) ? rows : [rows]) : [];
              const days: number[] | null = Array.isArray(selW.settings.days) ? selW.settings.days : null;
              const hours = Array.isArray(selW.settings.hours) ? selW.settings.hours.join("-") : null;
              const shown = [hours ? t(HOURS_LABEL[hours] ?? `${selW.settings.hours[0]} h – ${selW.settings.hours[1]} h`) : null, days ? days.map((k) => DAY_LETTERS[k]).join(" ") : null].filter(Boolean).join(" · ");
              return (
                <Group title={list.length ? "Contenu" : undefined}>
                  {[
                    ...list,
                    <Row key="case-when" testID="case-when" icon="clock" tint={TINT.gray} label="Afficher" value={shown || "Toujours"} onPress={() => setSheet("when")} />,
                  ]}
                </Group>
              );
            })()}
            <Text
              testID="case-remove"
              style={[s.caseRemove, { color: colors.error }]}
              onPress={() => {
                removeCase(selW);
                setSheet(null);
                setSel(null);
              }}
            >
              {t("Retirer cette case")}
            </Text>
          </>
        ) : null}
      </Sheet>
      {/* « Afficher » : les jours et les heures où la case vient sur l'écran (9.0), pour les rares cases qui en ont besoin */}
      <Sheet visible={sheet === "when" && !!selW} title={t("Afficher")} onClose={() => setSheet("case")} testID="case-when-sheet">
        {selW ? (
          <Group footer="En dehors de ces jours et de ces heures, la case laisse sa place vide.">
              <View style={s.choreRow} testID="case-days">
                <View style={[s.choreDays, { flex: 1, justifyContent: "space-between" }]}>
                  {DAY_LETTERS.map((d, k) => {
                    const days: number[] | null = Array.isArray(selW.settings.days) ? selW.settings.days : null;
                    const on = !days || days.includes(k);
                    return (
                      <Pressable
                        key={k}
                        hitSlop={4}
                        testID={`case-day-${k}`}
                        onPress={() => {
                          const cur = days ?? [0, 1, 2, 3, 4, 5, 6];
                          const next = on ? cur.filter((y) => y !== k) : [...cur, k].sort();
                          if (!next.length) return;
                          setSetting(selW.id, { days: next.length === 7 ? null : next });
                        }}
                        style={[s.choreDay, { width: 34, height: 34, borderRadius: radii.round, backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]}
                      >
                        <Text style={[s.choreDayText, { color: on ? colors.onBrandPrimary : colors.muted }]}>{d}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <MenuRow
                icon="clock"
                tint={TINT.orange}
                testID="case-hours"
                label="Heures"
                value={Array.isArray(selW.settings.hours) ? selW.settings.hours.join("-") : "all"}
                options={[
                  { value: "all", label: "Toute la journée" },
                  { value: "5-12", label: "Le matin", sub: "5 h – 12 h" },
                  { value: "12-18", label: "L’après-midi", sub: "12 h – 18 h" },
                  { value: "17-23", label: "Le soir", sub: "17 h – 23 h" },
                  { value: "22-7", label: "La nuit", sub: "22 h – 7 h" },
                ]}
                onChange={(v) => setSetting(selW.id, { hours: v === "all" ? null : String(v).split("-").map(Number) })}
              />
          </Group>
        ) : null}
      </Sheet>
      <IconSheet<WidgetType>
        testID="case-type-sheet"
        visible={sheet === "type" && !!selW}
        title={t("Ce que montre la case")}
        value={(selW?.type ?? "") as WidgetType}
        options={PICKABLE.map((ty) => ({ value: ty, label: t(WIDGET_META[ty].label), icon: WIDGET_META[ty].icon, tint: WIDGET_META[ty].tint }))}
        onClose={() => openCase(selW!.id, 0)}
        onSelect={(ty) => {
          if (selW && ty !== selW.type) {
            setPresetOn(null);
            patch(selW.id, { type: ty, settings: defaults(ty) });
          }
          setSheet(null);
          if (selW) openCase(selW.id, 280);
        }}
      />
      <IconSheet<WidgetType>
        testID="widget-add-sheet"
        visible={sheet === "add"}
        title={t("Nouvelle case")}
        value={"" as WidgetType}
        options={PICKABLE.map((ty) => ({ value: ty, label: t(WIDGET_META[ty].label), icon: WIDGET_META[ty].icon, tint: WIDGET_META[ty].tint }))}
        onClose={() => setSheet(null)}
        onSelect={(ty) => {
          setSheet(null);
          setPresetOn(null);
          addCase(ty, addAt);
          setAddAt(null);
        }}
      />
      <OptionSheet<string>
        testID="widget-stop-sheet"
        visible={sheet === "stop"}
        title="Quel transport ?"
        value={(selW?.settings.stop as string) ?? MAIN_STOP_ID}
        options={stopOptions}
        onClose={backToCase}
        onSelect={(id) => {
          backToCase();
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
        onClose={backToCase}
        onSelect={(id) => {
          backToCase();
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
        onClose={backToCase}
        onSelect={(m) => {
          backToCase();
          if (selW) setSetting(selW.id, { mode: m });
        }}
      />
      <Sheet visible={sheet === "countdown"} title={t("Date du compte à rebours")} onClose={backToCase} testID="widget-countdown-sheet">
        <MonthGrid
          testID="countdown-month"
          value={(selW?.settings.date as string) ?? null}
          min={new Date()}
          onChange={(d: string) => {
            backToCase();
            if (selW) setSetting(selW.id, { date: d });
          }}
        />
      </Sheet>
      <CitySheet
        visible={sheet === "city"}
        title="Heure de…"
        onClose={backToCase}
        onSelect={(c: City | null) => {
          backToCase();
          if (selW && c) setSetting(selW.id, { city: c.city, timezone: c.timezone });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  models: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 12 },
  model: { borderRadius: radii.tile, padding: 10, gap: 8, width: "48%" },
  modelLabelRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2 },
  modelLabel: { flex: 1, fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  hintRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingHorizontal: 4 },
  dragHint: { flex: 1, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted },
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  msg: { fontFamily: fonts.medium, fontSize: fs.text, color: c.error, textAlign: "center" },
  typeRow: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: radii.card, padding: 12, paddingRight: 16 },
  typeIcon: { width: 46, height: 46, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  typeName: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  typeDesc: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 17, color: c.muted },
  typeChange: { fontFamily: fonts.medium, fontSize: fs.text },
  styles: { flexDirection: "row", gap: 10 },
  styleCard: { flex: 1, alignItems: "center", gap: 8, borderRadius: radii.tile, borderWidth: 2, paddingTop: 8, paddingBottom: 9, paddingHorizontal: 4, backgroundColor: c.surface },
  styleName: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  strip: { gap: 10, paddingVertical: 2, paddingRight: 8 },
  sizeCard: { width: MINI_W + 18, alignItems: "center", gap: 3, paddingTop: 9, paddingBottom: 8, borderRadius: radii.tile, borderWidth: 2 },
  mini: { width: MINI_W, height: MINI_H, borderRadius: 6, borderWidth: 1, marginBottom: 4 },
  sizeName: { fontFamily: fonts.medium, fontSize: fs.micro, color: c.muted, maxWidth: MINI_W + 10 },
  sizeDim: { fontFamily: fonts.regular, fontSize: fs.micro, color: c.muted },
  sizeBox: { flexDirection: "row", alignItems: "center", gap: 16, borderRadius: radii.card, padding: 14, backgroundColor: c.surfaceSecondary },
  sizeHint: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 16, color: c.muted },
  sizeGrid: { gap: 4 },
  sizeRow: { flexDirection: "row", gap: 4 },
  sizeCell: { width: 30, height: 19, borderRadius: 5 },
  sizeCorner: { borderWidth: 2, borderColor: c.onBrandPrimary },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  homeLead: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, paddingHorizontal: 4 },
  sizeSeg: { flexDirection: "row", borderRadius: radii.chip, padding: 3, marginTop: 4 },
  sizeItem: { flex: 1, alignItems: "center", paddingVertical: 6, borderRadius: radii.chip },
  sizeOn: { shadowColor: ink.black, shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  sizeBtnName: { fontFamily: fonts.medium, fontSize: fs.text, color: c.onSurface },
  sizeBtnDim: { fontFamily: fonts.regular, fontSize: fs.micro, color: c.muted },
  caseRemove: { fontFamily: fonts.regular, fontSize: fs.body, paddingHorizontal: 16, paddingVertical: 12 },
  // V13 (point 14) : la demi-feuille de l'écran Maison
  halfHead: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  halfIcon: { width: 38, height: 38, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  halfTitle: { fontFamily: fonts.bold, fontSize: fs.heading, color: c.onSurface },
  halfSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  halfOk: { height: 32, borderRadius: radii.round, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  halfOkText: { fontFamily: fonts.semibold, fontSize: fs.text, color: ink.white },
  halfSizes: { flexDirection: "row", gap: 8 },
  halfSize: { flex: 1, alignItems: "center", paddingTop: 10, paddingBottom: 8, borderRadius: radii.tile, borderWidth: 2, gap: 2 },
  miniScreen: { width: 40, height: 24, borderRadius: 5, borderWidth: 1.5, padding: 2, marginBottom: 4 },
  homeTip: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, textAlign: "center", marginTop: -2 },
  sepHead: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, paddingHorizontal: 16, marginTop: 6 },
  choreRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  choreName: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  choreDays: { flexDirection: "row", gap: 6 },
  choreDay: { width: 28, height: 28, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  choreDayText: { fontFamily: fonts.semibold, fontSize: fs.small },
  input: { flex: 1, minHeight: 40, borderRadius: radii.chip, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  go: { height: 40, paddingHorizontal: 14, borderRadius: radii.chip, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onBrandPrimary },
}));
