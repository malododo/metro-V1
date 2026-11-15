// 10.0 : les réglages communs des widgets du téléphone (apparence, minutes ou heures, ce que fait un toucher) et les
// widgets « Composé » décrits avec ses mots (leur phrase, ce qui en a été compris, et quel widget posé montre lequel).
// Tout reste sur le téléphone (stockage local) : l'appli et la tâche des widgets (appli fermée) lisent les mêmes clés.
import type { WidgetPart, WidgetRecipe } from "@/src/describe";
import { storage } from "@/src/utils/storage";

export type WidgetTheme = "auto" | "light" | "dark";
export type WidgetUnits = "min" | "time";
export type WidgetTap = "app" | "refresh" | "route";
export type WidgetPrefs = {
  theme: WidgetTheme; // « Comme le téléphone » : Android choisit le clair ou le sombre tout seul
  units: WidgetUnits; // « 4 min » (juste à la mise à jour) ou « 8:42 » (toujours juste)
  tap: WidgetTap; // ouvrir l'appli, mettre le widget à jour, ou ouvrir l'itinéraire
  linesDark: boolean; // « Mes lignes » toujours en sombre (la maquette), même si les autres suivent le téléphone
};
export const DEFAULT_PREFS: WidgetPrefs = { theme: "auto", units: "min", tap: "app", linesDark: true };

const PREFS_KEY = "widget_prefs";
const RECIPES_KEY = "widget_recipes";

function parse<T>(raw: unknown, fallback: T): T {
  try {
    return raw ? { ...fallback, ...(JSON.parse(String(raw)) as T) } : fallback;
  } catch {
    return fallback;
  }
}

export async function loadPrefs(): Promise<WidgetPrefs> {
  const p = parse<WidgetPrefs>(await storage.getItem(PREFS_KEY, ""), DEFAULT_PREFS);
  return {
    theme: ["auto", "light", "dark"].includes(p.theme) ? p.theme : "auto",
    units: p.units === "time" ? "time" : "min",
    tap: ["app", "refresh", "route"].includes(p.tap) ? p.tap : "app",
    linesDark: p.linesDark !== false,
  };
}
export async function savePrefs(p: WidgetPrefs) {
  await storage.setItem(PREFS_KEY, JSON.stringify(p));
}

// ---- les widgets « Composé »
export type RecipeStore = {
  list: WidgetRecipe[];
  byWidget: Record<string, string>; // id du widget Android posé → id de sa phrase
  pending: string | null; // la phrase qui attend d'être posée (« Ajouter à l'écran d'accueil »)
};
const EMPTY: RecipeStore = { list: [], byWidget: {}, pending: null };

export async function loadRecipes(): Promise<RecipeStore> {
  const s = parse<RecipeStore>(await storage.getItem(RECIPES_KEY, ""), EMPTY);
  return { list: Array.isArray(s.list) ? s.list.filter((r) => r && r.id && Array.isArray(r.parts)) : [], byWidget: s.byWidget ?? {}, pending: s.pending ?? null };
}
async function saveRecipes(s: RecipeStore) {
  await storage.setItem(RECIPES_KEY, JSON.stringify(s));
}

export const newRecipeId = () => `w${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/** Enregistre une phrase (nouvelle, ou modifiée si l'id existe) ; `pending` : c'est elle que le prochain widget posé montrera. */
export async function saveRecipe(r: WidgetRecipe, pending = true): Promise<RecipeStore> {
  const s = await loadRecipes();
  const list = s.list.some((x) => x.id === r.id) ? s.list.map((x) => (x.id === r.id ? r : x)) : [...s.list, r];
  const out = { ...s, list: list.slice(-12), pending: pending ? r.id : s.pending };
  await saveRecipes(out);
  return out;
}

export async function deleteRecipe(id: string): Promise<RecipeStore> {
  const s = await loadRecipes();
  const byWidget = Object.fromEntries(Object.entries(s.byWidget).filter(([, v]) => v !== id));
  const out = { list: s.list.filter((x) => x.id !== id), byWidget, pending: s.pending === id ? null : s.pending };
  await saveRecipes(out);
  return out;
}

/** La phrase d'un widget « Composé » posé ; un nouveau widget prend celle qui attend, sinon la dernière créée. */
export async function recipeFor(widgetId: number, adopt = false): Promise<WidgetRecipe | null> {
  const s = await loadRecipes();
  const key = String(widgetId);
  let id = s.byWidget[key];
  if ((!id || !s.list.some((x) => x.id === id)) && adopt) {
    id = s.pending && s.list.some((x) => x.id === s.pending) ? s.pending : s.list[s.list.length - 1]?.id;
    if (id) await saveRecipes({ ...s, byWidget: { ...s.byWidget, [key]: id }, pending: s.pending === id ? null : s.pending });
  }
  return s.list.find((x) => x.id === id) ?? null;
}

/** Montrer une autre phrase sur un widget déjà posé (page Widgets). */
export async function assignRecipe(widgetId: number, recipeId: string) {
  const s = await loadRecipes();
  await saveRecipes({ ...s, byWidget: { ...s.byWidget, [String(widgetId)]: recipeId } });
}

export async function forgetWidget(widgetId: number) {
  const s = await loadRecipes();
  if (!(String(widgetId) in s.byWidget)) return;
  const byWidget = { ...s.byWidget };
  delete byWidget[String(widgetId)];
  await saveRecipes({ ...s, byWidget });
}

/** Les lieux dont un widget « Composé » montre la météo (pour les tenir à jour). */
export function weatherSpots(list: WidgetRecipe[]): { lat: number; lon: number }[] {
  const out: { lat: number; lon: number }[] = [];
  for (const r of list)
    for (const p of r.parts as WidgetPart[])
      if (p.kind === "weather" && p.lat != null && p.lon != null && !out.some((o) => o.lat === p.lat && o.lon === p.lon)) out.push({ lat: p.lat, lon: p.lon });
  return out;
}
