// 10.0 : « Créer un widget » (Téléphone › Widgets, maquette QH10-03). On écrit ce qu'on veut voir (« mon métro du
// matin et la météo de la salle de sport »), l'appli montre ce qu'elle a compris en pastilles et l'aperçu du widget
// « Composé » (le même dessin que sur l'écran d'accueil), puis « Ajouter à l'écran d'accueil » : la phrase est
// enregistrée sur le téléphone, et le lanceur pose le widget s'il sait le faire ; sinon une phrase dit comment le
// poser (le prochain widget « Composé » posé prend cette phrase). On peut en créer plusieurs.
// ?id=… : modifier une phrase déjà créée (le widget posé qui la montre suit) ou la supprimer.
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { useQuery } from "@tanstack/react-query";

import { CITIES, ExtraStop, homeAddress, Line, MODE_LABEL, SearchStation, searchAddress, searchStations, TransitMode, searchRefetch } from "@/src/api";
import { StationSheet } from "@/src/components/StationSheet";
import { Group, Row, SubPage, useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { LineBadge, PrimaryButton } from "@/src/components/ui";
import { describeWidget, parseLineQuery, WIDGET_MAX_CELLS, type WidgetChip, type WidgetRecipe, type WidgetUnderstanding } from "@/src/describe";
import { getLang, t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { drawAll, pinPhoneWidget, spotsFor, widgetData, withMeeting } from "@/src/widget";
import { WidgetPreview } from "@/src/widget/Preview";
import { DEFAULT_PREFS, deleteRecipe, loadPrefs, loadRecipes, newRecipeId, saveRecipe, type WidgetPrefs } from "@/src/widget/prefs";
import { ComposeWidget, type WidgetData } from "@/src/widget/QuaiWidget";
import type { SpotWeather } from "@/src/widget/weather";
import { haptic } from "@/src/a11y";

// des exemples à toucher ; hors français, en anglais : la lecture de la phrase (src/describe.ts) comprend le français
// et l'anglais, pas encore les autres langues
const EXAMPLES: Record<"fr" | "en", string[]> = {
  fr: ["mon métro du matin et la météo de la salle de sport", "le 12, l’agenda et l’info trafic", "mon trajet et les anniversaires"],
  en: ["my morning metro and the weather at the gym", "the 12, my calendar and traffic info", "my route and birthdays"],
};
const CHIP_ICON: Record<WidgetChip["kind"], string> = { line: "train-front", moment: "clock", days: "calendar-days", weather: "cloud-sun", agenda: "calendar", alerts: "triangle-alert", birthday: "cake", big: "layout-dashboard", dark: "moon" };

type Done = "pinned" | "manual" | "saved" | null;
// guillemets et deux-points de la langue de l'appli (« … » : en français, “…”: en anglais, 「…」 en japonais…)
const quote = (x: string) => (getLang() === "fr" ? `«\u00a0${x}\u00a0»` : getLang() === "ja" ? `「${x}」` : `“${x}”`);
const colon = () => (getLang() === "fr" ? " : " : getLang() === "ja" || getLang() === "zh" ? "：" : ": ");

// V11 (D14 · D01, maquette « wid-c2-creer ») : aussi l'onglet « Créer » de la page Widgets (embedded : sans sa barre,
// posé dans la page) ; seule, la page /widget-creer sert à modifier un widget déjà créé (?id=…).
export default function WidgetCreer({ embedded = false, onCreated }: { embedded?: boolean; onCreated?: () => void } = {}) {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [text, setText] = useState("");
  const [u, setU] = useState<WidgetUnderstanding | null>(null); // ce que l'appli a compris de la phrase
  const [spots, setSpots] = useState<Record<string, SpotWeather | null>>({}); // la météo des lieux de la phrase
  const [done, setDone] = useState<Done>(null);
  const [editing, setEditing] = useState<WidgetRecipe | null>(null);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<WidgetData | null>(null); // vos départs, avec le rendez-vous de l'agenda du téléphone
  const [prefs, setPrefs] = useState<WidgetPrefs>(DEFAULT_PREFS);
  const [pickSt, setPickSt] = useState<SearchStation | null>(null); // V11 suite, point 9 : la gare choisie, puis sa ligne

  // modifier une phrase déjà créée
  useEffect(() => {
    loadPrefs().then(setPrefs).catch(() => undefined);
    if (!params.id) return;
    loadRecipes()
      .then((st) => {
        const r = st.list.find((x) => x.id === params.id);
        if (r) {
          setEditing(r);
          setText(r.text);
        }
      })
      .catch(() => undefined);
  }, [params.id]);

  useEffect(() => {
    if (!m.v) return;
    let live = true;
    withMeeting(widgetData(m.v))
      .then((d) => live && setData(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [m.v]);

  // la phrase est relue un instant après la dernière lettre (même lecture que « Décrire une case » de l'écran)
  const device = m.device;
  const profile = m.profile;
  useEffect(() => {
    const q = text.trim();
    setDone(null);
    if (!q) {
      setU(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      describeWidget(
        q,
        {
          places: device?.places ?? [],
          extras: (profile?.extras ?? []) as ExtraStop[],
          main: profile ? { station: profile.station, line: profile.line, place_id: profile.place_id ?? null } : null,
          cities: CITIES,
        },
        async (city) => {
          const res = await searchAddress(city).catch(() => []);
          const a = res.find((x) => x.kind === "city") ?? res[0];
          return a ? { lat: a.lat, lon: a.lon, name: a.kind === "city" ? a.label : a.city || a.label } : null;
        },
      )
        .then((r) => {
          if (!live) return;
          setU(r);
          spotsFor([{ id: "apercu", text: q, parts: r.parts, created: 0 }])
            .then((sp) => live && setSpots(sp))
            .catch(() => undefined);
        })
        .catch(() => undefined);
    }, 380);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, device, profile]);

  const recipe: WidgetRecipe | null = u?.parts.length ? { id: editing?.id ?? "apercu", text: text.trim(), parts: u.parts, created: editing?.created ?? 0, big: u.big || undefined, dark: u.dark || undefined } : null;
  const back = recipe?.parts.some((p) => p.kind === "transit" && !!p.back && !!(p.hours || p.days?.length));
  // l'aperçu : un widget 4 × 2 à la largeur de la page, dans l'apparence des widgets (Téléphone › Widgets)
  const pw = Math.min(width, 520) - 32 - 32;
  const ph = Math.round(pw * 0.47);
  // « sur fond noir » dans la phrase : l'aperçu passe en noir tout de suite, comme le widget sur le téléphone
  const dark = !!recipe?.dark || prefs.theme === "dark" || (prefs.theme === "auto" && scheme === "dark");
  const d = data ?? (m.v ? widgetData(m.v) : null);
  const preview = useMemo(
    () => (recipe && d ? ComposeWidget({ d, w: pw, h: ph, dark, prefs, recipe, spots }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(recipe), d, pw, ph, dark, prefs, spots],
  );

  const add = async () => {
    if (!recipe || busy) return;
    setBusy(true);
    try {
      const r: WidgetRecipe = { ...recipe, id: editing?.id ?? newRecipeId(), created: editing?.created ?? Date.now() };
      await saveRecipe(r, !editing);
      haptic("success");
      if (editing) {
        setEditing(r);
        await drawAll().catch(() => undefined);
        setDone("saved");
      } else {
        setDone((await pinPhoneWidget("QuaiCompose")) ? "pinned" : "manual");
        onCreated?.();
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    await deleteRecipe(editing.id);
    await drawAll().catch(() => undefined);
    router.back();
  };

  const again = () => {
    setText("");
    setU(null);
    setDone(null);
    setEditing(null);
  };

  const notes: string[] = [];
  if (u?.noStop) notes.push(t("Choisissez d’abord un trajet dans « Mes lieux »."));
  if (u?.missed.length) notes.push(`${t("Pas compris")}${colon()}${u.missed.map(quote).join(", ")}`);
  if (u?.notInWidget.length) notes.push(`${t("Pas dans un widget")}${colon()}${u.notInWidget.map(quote).join(", ")}`);
  if (u?.tooMany.length) notes.push(`${t(`${WIDGET_MAX_CELLS} cases au plus`)}${colon()}${u.tooMany.map(quote).join(", ")}`);

  return (
    <SubPage title={editing ? "Modifier le widget" : "Créer un widget"} back="Widgets" testID="widget-creer-page">
      <Text style={[s.head, { marginTop: embedded ? 18 : 8 }]}>{t("Ce que vous voulez voir")}</Text>
      <View style={[s.field, { backgroundColor: g.card }]}>
        <TextInput
          testID="widget-creer-texte"
          value={text}
          onChangeText={setText}
          placeholder="Décrivez votre widget avec vos mots"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={160}
          style={[s.input, { color: colors.onSurface }]}
        />
        {text ? (
          <Pressable testID="widget-creer-effacer" onPress={again} hitSlop={10} style={s.clear}>
            <Lucide name="circle-x" size={18} color={colors.border} />
          </Pressable>
        ) : null}
      </View>

      {!text.trim() ? (
        <View style={{ marginTop: 18 }}>
          <Text style={s.head}>{t("Par exemple")}</Text>
          <View style={{ gap: 8 }}>
            {EXAMPLES[getLang() === "fr" ? "fr" : "en"].map((x, i) => (
              <Pressable key={x} testID={`widget-creer-exemple-${i}`} onPress={() => setText(x)} style={({ pressed }) => [s.example, { backgroundColor: g.card }, pressed && { opacity: 0.6 }]}>
                <Lucide name="sparkles" size={16} color={colors.brandPrimary} />
                <Text style={s.exampleText} numberOfLines={2}>
                  {quote(x)}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.note}>{t("Une ligne (« le 12 », « mon métro du matin »), la météo d’un lieu, l’agenda, l’info trafic ou les anniversaires : trois au plus.")}</Text>
        </View>
      ) : null}

      {u ? (
        <View style={{ marginTop: 14 }} testID="widget-creer-compris">
          {u.chips.length ? (
            <View style={s.chips}>
              {u.chips.map((c, i) => (
                <View key={`${c.kind}-${i}`} style={[s.chip, { backgroundColor: colors.brandHalo }]} testID={`widget-creer-pastille-${i}`}>
                  {c.kind === "line" && c.line ? (
                    <View style={{ transform: [{ scale: 0.82 }], marginLeft: -4, marginRight: -2 }}>
                      <LineBadge line={{ id: c.line.code, code: c.line.code, color: c.line.color, text_color: c.line.text_color, mode: c.line.mode as any }} />
                    </View>
                  ) : (
                    <Lucide name={CHIP_ICON[c.kind] as any} size={15} color={colors.brandPrimary} />
                  )}
                  <Text style={[s.chipText, { color: colors.brandPrimary }]} numberOfLines={1}>
                    {t(c.label)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={s.note}>{t("Rien de reconnu. Essayez avec « mon métro », « la météo », « l’agenda », « le 13 » ou « le matin ».")}</Text>
          )}
          {notes.map((n, i) => (
            <Text key={i} style={s.note}>
              {n}
            </Text>
          ))}
          {/* V11 suite, point 9 : une ligne ou une gare qu'on ne suit pas : cherchée dans tout le réseau, on choisit */}
          {u.ask.map((q) => (
            <AskCard key={q} q={q} onPick={(st) => setPickSt(st)} />
          ))}
        </View>
      ) : null}
      <StationSheet
        station={pickSt}
        place={(() => {
          const pl = device?.places?.find((x) => x.icon === "house") ?? device?.places?.[0];
          const a = pl?.address ?? homeAddress(device);
          return a ? { id: pl?.id ?? "home", lat: a.lat, lon: a.lon } : null;
        })()}
        onClose={() => setPickSt(null)}
      />

      {preview ? <Text style={[s.head, { marginTop: 22 }]}>{t("Aperçu")}</Text> : null}
      {preview ? (
        <View style={[s.well, { backgroundColor: scheme === "dark" ? ink.nightCard : "#E4E4EB" }]} testID="widget-creer-apercu">
          <WidgetPreview el={preview} w={pw} h={ph} />
        </View>
      ) : null}

      {recipe ? (
        done ? (
          <View style={[s.done, { backgroundColor: g.card }]} testID={`widget-creer-fait-${done}`}>
            <View style={s.doneHead}>
              <Lucide name={done === "manual" ? "hand" : "circle-check"} size={20} color={colors.brandPrimary} />
              <Text style={s.doneTitle}>{t(done === "pinned" ? "Confirmez sur l’écran d’accueil" : done === "saved" ? "C’est enregistré" : "Votre widget est prêt")}</Text>
            </View>
            <Text style={s.doneText}>
              {t(
                done === "pinned"
                  ? "Le widget « Composé » montrera cette phrase. Vous pouvez en créer d’autres."
                  : done === "saved"
                    ? "Le widget posé qui montre cette phrase se met à jour."
                    : "Pour le poser : appui long sur l’écran d’accueil › Widgets › OptiGo › « Composé ». Il montrera cette phrase.",
              )}
            </Text>
            {done !== "saved" ? (
              <Pressable testID="widget-creer-encore" onPress={again} hitSlop={6}>
                <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Créer un autre widget")}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={{ marginTop: 22 }}>
            <PrimaryButton testID="widget-creer-ajouter" label={editing ? "Enregistrer" : "Ajouter à l’écran d’accueil"} onPress={add} loading={busy} disabled={!!u?.ask.length} />
            <Text style={[s.note, { textAlign: "center" }]}>
              {t(back ? "En dehors de ces heures, le widget montre tout seul votre retour." : "Vous pourrez en créer d’autres : chaque widget garde sa phrase.")}
            </Text>
          </View>
        )
      ) : null}

      {editing ? (
        <Group>
          <Row testID="widget-creer-supprimer" icon="trash-2" tint={ink.red} label="Supprimer ce widget" danger chevron={false} onPress={remove} />
        </Group>
      ) : null}
      {embedded ? null : <View style={{ height: 40 }} />}
    </SubPage>
  );
}

// V11 suite, point 9 : « RER A Cergy » n'est pas dans vos lignes : les gares trouvées dans tout le réseau (celles où passe
// la ligne nommée d'abord) ; on en touche une, puis on choisit la ligne et le sens (ajoutés à vos lignes). Plusieurs
// réponses : on demande ; aucune : on le dit, et le bouton reste gris.
function AskCard({ q, onPick }: { q: string; onPick: (st: SearchStation) => void }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const p = parseLineQuery(q);
  const near = homeAddress(m.device);
  const term = p.place || q;
  const res = useQuery({
    queryKey: ["widget-ask", term, near?.lat ?? 0],
    enabled: term.length >= 2,
    queryFn: () => searchStations(term, near?.lat, near?.lon), refetchInterval: searchRefetch,
    staleTime: 60000,
  });
  const fits = (l: Line) => !!p.code && l.code.toUpperCase() === p.code && (!p.mode || l.mode === p.mode || (p.mode === "rer" && l.mode === "train"));
  const all = res.data?.stations ?? [];
  const withLine = p.code ? all.filter((x) => (x.lines ?? []).some(fits)) : all;
  const list = (withLine.length ? withLine : all).slice(0, 5);
  const cap = (x: string) => x.replace(/(^|[\s-])([a-zà-ÿ])/g, (_m, a: string, b: string) => a + b.toUpperCase());
  const label = `${p.mode ? `${t(MODE_LABEL[(p.mode === "train" ? "train" : p.mode) as TransitMode] ?? p.mode)} ` : p.code ? `${t("Ligne")} ` : ""}${p.code ?? ""}${p.place ? ` · ${cap(p.place)}` : ""}`.trim();
  return (
    <View style={[s.ask, { backgroundColor: g.card }]} testID="widget-creer-demande">
      <Text style={s.askTitle}>{`${quote(label || q)} ${t("n’est pas dans vos lignes.")}`}</Text>
      {res.isLoading ? (
        <Text style={s.note}>{t("Recherche…")}</Text>
      ) : list.length ? (
        <>
          <Text style={[s.note, { marginTop: 2 }]}>{t(list.length > 1 ? "Laquelle ? Touchez la gare, puis choisissez la ligne et le sens." : "Touchez la gare, puis choisissez la ligne et le sens.")}</Text>
          {p.code && !withLine.length ? <Text style={s.note}>{t("Cette ligne ne passe par aucune de ces gares.")}</Text> : null}
          {list.map((x) => (
            <Pressable key={x.id} testID={`widget-creer-gare-${x.id}`} onPress={() => (haptic("select"), onPick(x))} style={({ pressed }) => [s.askRow, pressed && { opacity: 0.6 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.askName} numberOfLines={1}>{x.name}</Text>
                {x.city ? <Text style={s.note2} numberOfLines={1}>{x.city}</Text> : null}
              </View>
              <View style={{ flexDirection: "row", gap: 4 }}>
                {(x.lines ?? [])
                  .filter((l) => !p.code || fits(l))
                  .slice(0, 3)
                  .map((l) => (
                    <View key={l.id} style={{ transform: [{ scale: 0.82 }] }}>
                      <LineBadge line={l} />
                    </View>
                  ))}
              </View>
              <Lucide name="chevron-right" size={17} color={colors.chevron} />
            </Pressable>
          ))}
        </>
      ) : (
        <Text style={s.note}>{t("Rien trouvé dans le réseau. Écrivez le nom de la gare, par exemple « RER A Cergy-le-Haut ».")}</Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  ask: { marginTop: 12, borderRadius: radii.card, paddingHorizontal: 16, paddingVertical: 12 },
  askTitle: { fontFamily: fonts.semibold, fontSize: fs.text, lineHeight: 21, color: c.onSurface },
  askRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, borderTopWidth: 0.5, borderTopColor: c.border, marginTop: 6 },
  askName: { fontFamily: fonts.medium, fontSize: fs.body, color: c.onSurface },
  note2: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  field: { marginTop: 0, borderRadius: radii.card, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 18, minHeight: 112 },
  input: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 23, padding: 0, paddingRight: 22, textAlignVertical: "top", minHeight: 70 },
  clear: { position: "absolute", top: 14, right: 14 },
  head: { marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { height: 34, borderRadius: radii.round, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.text, flexShrink: 1 },
  example: { borderRadius: radii.tile, paddingHorizontal: 14, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  exampleText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 21, color: c.onSurface },
  note: { marginTop: 10, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  well: { marginTop: 0, borderRadius: radii.card, padding: 16, alignItems: "center" },
  done: { marginTop: 22, borderRadius: radii.card, padding: 18, gap: 8 },
  doneHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  doneTitle: { flex: 1, fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  doneText: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  link: { marginTop: 4, fontFamily: fonts.semibold, fontSize: fs.body },
}));
