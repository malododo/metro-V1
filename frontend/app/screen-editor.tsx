// Réglages › Transport › Sur mesure (et l'écran Maison, avec ?screen=home) : l'écran comme l'écran d'accueil d'un téléphone. On touche une place libre
// (« + ») pour y poser une case, on touche une case pour la régler (ce qu'elle montre, sa taille, ses options),
// on la fait glisser pour la déplacer. Ou un modèle complet en un geste. Chaque case s'adapte à sa taille.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, useWindowDimensions, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import {
  api,
  CardStyle,
  CITIES,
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
  searchAddress,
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
import { EinkCase } from "@/src/components/EinkCanvas";
import { haptic, useScreenReader } from "@/src/a11y";
import { slotOrder } from "@/src/components/EinkGrid";
import { useGoogle } from "@/src/googleTasks";
import { Box, planLayout } from "@/src/gridLayout";
import { EinkPreview } from "@/src/components/EinkPreview";
import { IconSheet } from "@/src/components/IconGrid";
import { LayoutThumb } from "@/src/components/LayoutThumb";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { OptionSheet } from "@/src/components/OptionSheet";
import { MonthGrid, Sheet } from "@/src/components/Sheet";
import { PrimaryButton, Segmented } from "@/src/components/ui";
import { daysLabel, describeTiles, DescribeResult, hoursLabel, placeTiles } from "@/src/describe";
import { locale, t } from "@/src/i18n";
import { iosAlert } from "@/src/components/Dialog";
import { unlock1900 } from "@/src/secrets";
import { fonts, makeStyles, useTheme } from "@/src/theme";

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
// « de la salle de sport », « du travail », « de chez moi » : pour les exemples de phrases
const dePlace = (p: { name: string; icon: string }) => {
  const n = p.name.toLowerCase();
  if (p.icon === "house" && /^(domicile|maison|chez)/.test(n)) return "de chez moi";
  if (/^(travail|bureau|boulot|lycée|collège|parc|club)/.test(n)) return `du ${n}`;
  if (/^(salle|maison|école|ecole|fac|gym|piscine|crèche|creche)/.test(n)) return `de la ${n}`;
  return `de ${p.name}`;
};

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
  const [sheet, setSheet] = useState<null | "case" | "type" | "add" | "stop" | "velib" | "weather" | "city" | "countdown" | "compose">(null);
  // 9.0 : « une case décrite avec ses mots »
  const [desc, setDesc] = useState("");
  const [composed, setComposed] = useState<DescribeResult | null>(null);
  const [thinking, setThinking] = useState(false);
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [importCode, setImportCode] = useState("");
  const [tab, setTab] = useState<"cases" | "modeles">("cases");
  const { width: screenW } = useWindowDimensions();
  const modelW = (Math.min(screenW, 520) - 32 - 12) / 2; // deux modèles par rangée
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
      await updateDevice({ profile_key: profileKey, profile: { [field]: next } });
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
  // « Mon trajet du mardi et la météo de la salle de sport » → les cases, réglées (src/describe.ts)
  const compose = async (text: string) => {
    const q = text.trim();
    if (!q || thinking) return;
    // 10.0 (easter egg) : « 1900 » met l'objet à l'heure des premières entrées du métro
    if (q === "1900") {
      unlock1900();
      haptic("success");
      await updateDevice({ display_mode: "clock", clock_style: "nouveau" }).catch(() => undefined);
      iosAlert(t("Paris, 1900"), t("L’objet prend l’heure des premières entrées du métro. Le cadran reste dans Horloge, à la fin de la liste."));
      return;
    }
    setThinking(true);
    try {
      const r = await describeTiles(
        q,
        { places: device?.places ?? [], extras: (profile?.extras ?? []) as ExtraStop[], main: profile ? { station: profile.station, line: profile.line } : null, cities: CITIES },
        async (city) => {
          const res = await searchAddress(city).catch(() => []);
          const a = res.find((x) => x.kind === "city") ?? res[0];
          return a ? { lat: a.lat, lon: a.lon, name: a.kind === "city" ? a.label : a.city || a.label } : null;
        },
      );
      setComposed(r);
      setSel(null);
      setSheet("compose");
    } finally {
      setThinking(false);
    }
  };
  const composedSpots = composed ? placeTiles(layout ?? [], composed.tiles, GRID_COLS, GRID_ROWS) : [];
  const composedFits = !!composed?.tiles.length && composedSpots.every(Boolean);
  const applyComposed = (replace: boolean) => {
    if (!composed?.tiles.length) return;
    const base = replace ? [] : (layout ?? []);
    const spots = replace ? placeTiles([], composed.tiles, GRID_COLS, GRID_ROWS) : composedSpots;
    const add: Widget[] = [];
    composed.tiles.forEach((tl, i) => {
      const sp = spots[i];
      if (sp) add.push({ id: newId(tl.type), type: tl.type, ...sp, settings: { ...defaults(tl.type), ...tl.settings } });
    });
    setPresetOn(null);
    save([...base, ...add]);
    haptic("success");
    setSheet(null);
    setComposed(null);
    setDesc("");
  };
  // des exemples tirés de vos lieux et de vos lignes
  const examples = useMemo(() => {
    const places = device?.places ?? [];
    const other = places.find((p) => p.icon !== "house") ?? places[1];
    const ex = (profile?.extras ?? [])[0] as ExtraStop | undefined;
    return [
      `mon trajet du mardi et la météo ${other ? dePlace(other) : "heure par heure"}`,
      ex ? `le ${ex.line.code} le matin et l’info trafic` : "mes transports le matin et l’info trafic",
      "l’heure à Tokyo et la lune",
      "les anniversaires et l’agenda le week-end",
    ];
  }, [device?.places, profile?.extras]);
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
  const preview = useMemo(() => {
    if (!dash.data) return dash.data;
    if (!layout) return dash.data;
    const got = new Map<string, ResolvedWidget>((dash.data.widgets ?? []).map((w) => [w.id, w] as [string, ResolvedWidget]));
    return {
      ...dash.data,
      widgets: layout.map((w) => {
        const r = got.get(w.id);
        // une case masquée sur l'objet (Info trafic sans perturbation…) reste visible ici : sinon on croit la place
        // libre, et déplacer ou agrandir une autre case échoue sans raison apparente (« Une autre case est déjà là »)
        if (r && r.type === w.type) return { ...r, x: w.x, y: w.y, w: w.w, h: w.h, settings: w.settings, hidden: false, pending: !!r.hidden };
        return { ...w, hidden: false, data: null, pending: true };
      }),
    } as DashboardView;
  }, [dash.data, layout]);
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
      await Share.share({ message: `Mon écran Quai d’heure : code ${r.code}\n${link}` });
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
        return <Row icon="message-circle" tint={TINT.green} testID="widget-messages-row" label="Messages sur l’écran" sub={device?.messages_on ? "Reliés : qui vous écrit, et le dernier message" : "À relier dans Réglages › Messages"} onPress={() => (setSheet(null), router.push("/reglages/messages"))} />;
      case "mail":
        return <Row icon="mail" tint={TINT.blue} testID="widget-mail-row" label="Mails sur l’écran" sub={device?.mail_on ? "Reliés : l’expéditeur et l’objet des mails non lus" : "À relier dans Réglages › Mails"} onPress={() => (setSheet(null), router.push("/reglages/mails"))} />;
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
                        <Text style={[s.choreDayText, { color: on ? "#FFFFFF" : colors.muted }]}>{d}</Text>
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
          <Text style={s.homeLead}>{t("Le troisième écran : la maison, l’agenda, les mails… et un transport si vous voulez. Le bouton de l’objet y passe après l’horloge.")}</Text>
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
        <EinkPreview view={preview} fallback={{}} editor={{ selected: sel, ...grid }} />
        {/* V10, point 13 : la séparation de l'écran Maison, juste sous l'aperçu, en trois choix */}
        {isHome ? (
          <View style={{ gap: 8 }}>
            <Text style={s.sepHead}>{t("Séparation")}</Text>
            <Segmented
              testID="home-cards"
              value={HOME_SEPS.some((x) => x.value === (device?.home_cards ?? "cadre")) ? (device?.home_cards ?? "cadre") : ("" as CardStyle)}
              onChange={(v: CardStyle) => updateDevice({ home_cards: v }).catch(() => setMsg("Enregistrement impossible"))}
              options={HOME_SEPS.map((x) => ({ value: x.value, label: t(x.label) }))}
            />
          </View>
        ) : null}
        {/* 9.0 : décrire une case avec ses mots (plus sur l'écran Maison depuis la V10, point 13 : on range ses blocs soi-même) */}
        {!isHome ? (
        <>
        <View style={[s.describe, { backgroundColor: g.card }]} testID="describe">
          <Lucide name="sparkles" size={18} color={colors.brandPrimary} />
          <TextInput
            testID="describe-input"
            value={desc}
            onChangeText={setDesc}
            placeholder={t("Décrivez une case avec vos mots…")}
            placeholderTextColor={colors.muted}
            returnKeyType="go"
            onSubmitEditing={() => compose(desc)}
            style={s.describeInput}
          />
          {desc.trim() ? (
            <Pressable testID="describe-go" onPress={() => compose(desc)} hitSlop={8} style={[s.describeGo, { backgroundColor: colors.brandPrimary }]}>
              {thinking ? <ActivityIndicator size="small" color={colors.onBrandPrimary} /> : <Lucide name="arrow-up" size={18} color={colors.onBrandPrimary} />}
            </Pressable>
          ) : null}
        </View>
        {!desc.trim() ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }} testID="describe-examples">
            {examples.map((x, i) => (
              <Pressable key={x} testID={`describe-example-${i}`} onPress={() => (setDesc(x), compose(x))} style={({ pressed }) => [s.example, { backgroundColor: g.card, opacity: pressed ? 0.6 : 1 }]}>
                <Text style={s.exampleText} numberOfLines={1}>« {t(x)} »</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        </>
        ) : null}
        <View style={s.hintRow}>
          <Lucide name="hand" size={15} color={colors.muted} />
          <Text style={s.dragHint}>{t("Touchez « + » pour ajouter une case, une case pour la régler. Glissez-la pour la déplacer, tirez son coin pour l’agrandir.")}</Text>
        </View>
        {msg ? <Text style={s.msg}>{t(msg)}</Text> : null}
      </View>

      {isHome ? (
        <Group footer="Coupé : le bouton passe seulement des transports à l’horloge. L’écran Maison peut aussi venir à heure fixe (Réglages › Programme des écrans).">
          <ToggleRow
            icon="house"
            tint={TINT.green}
            testID="home-enabled-toggle"
            label="Écran Maison sur l’objet"
            value={!!device?.home_enabled}
            onChange={(v) => updateDevice({ home_enabled: v }).catch(() => setMsg("Enregistrement impossible"))}
          />
        </Group>
      ) : null}
      {layoutKey === "weekend" ? (
        <Group footer="Coupé : le week-end, l’écran garde les cases de la semaine.">
          <ToggleRow icon="calendar-range" tint={TINT.purple}
            testID="weekend-enabled-toggle"
            label="Écran différent le week-end"
            value={!!profile?.weekend_enabled}
            onChange={(v) => updateDevice({ profile_key: profileKey, profile: { weekend_enabled: v } }).catch(() => setMsg("Enregistrement impossible"))}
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
        <Group footer="Chaque case s’adapte à sa taille : le texte se raccourcit, les chiffres rapetissent, rien ne déborde.">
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
            <Row testID="add-case" icon="plus" tint={TINT.blue} label="Ajouter une case" chevron={false} onPress={() => (setSel(null), setAddAt(null), setSheet("add"))} />
          ) : null}
        </Group>
      )}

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
          onPress={() => updateDevice({ profile_key: profileKey, profile: { [field]: null } }).then(() => {
            setLayout(null);
            dash.refetch();
          }).catch(() => setMsg("Enregistrement impossible"))}
        />
      </Group>

      {/* 9.0 : ce que la phrase a donné */}
      <Sheet visible={sheet === "compose" && !!composed} title={t("Votre description")} onClose={() => setSheet(null)} testID="compose-sheet">
        {composed ? (
          <>
            <Text style={s.composeQuote} numberOfLines={3}>« {desc.trim()} »</Text>
            {composed.tiles.length ? (
              <Group>
                {composed.tiles.map((tl, i) => {
                  const sp = composedSpots[i];
                  return (
                    <Row
                      key={`${tl.type}-${i}`}
                      testID={`compose-tile-${i}`}
                      icon={WIDGET_META[tl.type].icon}
                      tint={WIDGET_META[tl.type].tint}
                      label={WIDGET_META[tl.type].label}
                      sub={tl.details.length ? tl.details.map((d) => t(d)).join(" · ") : WIDGET_META[tl.type].desc}
                      value={sp ? `${sp.w} × ${sp.h}` : `${tl.w} × ${tl.h}`}
                      chevron={false}
                    />
                  );
                })}
              </Group>
            ) : (
              <Text style={s.desc}>{t("Rien de reconnu. Essayez avec « météo », « trajet », « le 13 », « agenda », « anniversaires », et « le mardi » ou « le matin ».")}</Text>
            )}
            {composed.missed.length ? <Text style={s.desc}>{`${t("Pas compris")} : « ${composed.missed.join(" », « ")} »`}</Text> : null}
            {composed.tiles.length ? (
              composedFits ? (
                <PrimaryButton testID="compose-add" label={t(composed.tiles.length > 1 ? "Ajouter ces cases" : "Ajouter cette case")} onPress={() => applyComposed(false)} />
              ) : (
                <>
                  <Text style={s.desc}>{t("Pas assez de place à côté de vos cases : elles peuvent remplacer tout l’écran.")}</Text>
                  <PrimaryButton testID="compose-replace" label={t("Remplacer l’écran")} onPress={() => applyComposed(true)} />
                </>
              )
            ) : null}
          </>
        ) : null}
      </Sheet>

      {/* Réglages d'une case : ce qu'elle montre, sa taille, ses options */}
      <Sheet visible={sheet === "case" && !!selW} title={selW ? `${t("Case")} ${ordered.indexOf(selW) + 1}` : ""} onClose={() => setSheet(null)} testID="case-sheet">
        {selW ? (
          <>
            {/* 8.0 : ce que la case montre, en une ligne (comme une ligne de réglage) ; on touche pour changer */}
            <Pressable
              testID="case-type"
              onPress={() => {
                setSheet("type");
              }}
              style={({ pressed }) => [s.typeRow, { backgroundColor: colors.surfaceSecondary }, pressed && { opacity: 0.7 }]}
            >
              <View style={[s.typeIcon, { backgroundColor: WIDGET_META[selW.type].tint }]}>
                <Lucide name={WIDGET_META[selW.type].icon} size={22} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.typeName} numberOfLines={1}>{t(WIDGET_META[selW.type].label)}</Text>
                <Text style={s.typeDesc} numberOfLines={2}>{t(WIDGET_META[selW.type].desc)}</Text>
              </View>
              <Text style={[s.typeChange, { color: colors.brandPrimary }]}>{t("Changer")}</Text>
            </Pressable>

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
            <Text style={s.footer}>{`${t("Taille")} : ${sizeLabel(selW)}. ${t("Elle se règle au doigt : tirez le coin de la case sur l’aperçu.")}`}</Text>
            {screenReader ? <SizeStrip w={selW.w} h={selW.h} tint={WIDGET_META[selW.type].tint} can={(w, h) => canSize(selW, w, h)} onPick={(w, h) => resize(selW, w, h)} /> : null}

            {(() => {
              const rows = settingRows(selW);
              return rows && (!Array.isArray(rows) || rows.length) ? <Group title="Contenu">{rows}</Group> : null;
            })()}
            {/* 9.0 : quand la case vient sur l'écran (« le mardi », « le matin ») */}
            <Group title="Quand l’afficher" footer="En dehors de ces jours et de ces heures, la case laisse sa place vide.">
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
                        style={[s.choreDay, { width: 34, height: 34, borderRadius: 17, backgroundColor: on ? colors.brandPrimary : colors.surfaceTertiary }]}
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
            <Group>
              <Row
                testID="case-remove"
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
  model: { borderRadius: 18, padding: 10, gap: 8, width: "48%" },
  modelLabelRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2 },
  modelLabel: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: c.onSurface },
  hintRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingHorizontal: 4 },
  dragHint: { flex: 1, fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  groupTitle: { marginTop: 22, paddingHorizontal: 16, paddingBottom: 8, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  footer: { paddingHorizontal: 16, paddingTop: 8, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  msg: { fontFamily: fonts.medium, fontSize: 14, color: c.error, textAlign: "center" },
  typeRow: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 18, padding: 12, paddingRight: 16 },
  typeIcon: { width: 46, height: 46, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  typeName: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  typeDesc: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  typeChange: { fontFamily: fonts.medium, fontSize: 15 },
  styles: { flexDirection: "row", gap: 10 },
  styleCard: { flex: 1, alignItems: "center", gap: 8, borderRadius: 16, borderWidth: 2, paddingTop: 8, paddingBottom: 9, paddingHorizontal: 4, backgroundColor: c.surface },
  styleName: { fontFamily: fonts.medium, fontSize: 14, color: c.onSurface },
  strip: { gap: 10, paddingVertical: 2, paddingRight: 8 },
  sizeCard: { width: MINI_W + 18, alignItems: "center", gap: 3, paddingTop: 9, paddingBottom: 8, borderRadius: 16, borderWidth: 2 },
  mini: { width: MINI_W, height: MINI_H, borderRadius: 6, borderWidth: 1, marginBottom: 4 },
  sizeName: { fontFamily: fonts.medium, fontSize: 11.5, color: c.muted, maxWidth: MINI_W + 10 },
  sizeDim: { fontFamily: fonts.regular, fontSize: 11, color: c.muted },
  desc: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, paddingHorizontal: 4 },
  sizeBox: { flexDirection: "row", alignItems: "center", gap: 16, borderRadius: 16, padding: 14, backgroundColor: c.surfaceSecondary },
  sizeHint: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted },
  sizeGrid: { gap: 4 },
  sizeRow: { flexDirection: "row", gap: 4 },
  sizeCell: { width: 30, height: 19, borderRadius: 5 },
  sizeCorner: { borderWidth: 2, borderColor: c.onBrandPrimary },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  describe: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderRadius: 24, paddingLeft: 16, paddingRight: 6 },
  describeInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface, paddingVertical: 10 },
  describeGo: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  example: { height: 34, borderRadius: 17, paddingHorizontal: 14, justifyContent: "center", maxWidth: 320 },
  exampleText: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  composeQuote: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, color: c.onSurface, paddingHorizontal: 4 },
  homeLead: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, paddingHorizontal: 4 },
  sepHead: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3, paddingHorizontal: 16, marginTop: 6 },
  choreRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  choreName: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  choreDays: { flexDirection: "row", gap: 6 },
  choreDay: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  choreDayText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  input: { flex: 1, minHeight: 40, borderRadius: 10, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  go: { height: 40, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onBrandPrimary },
}));
