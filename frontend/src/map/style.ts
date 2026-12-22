import { ICON_EXPR, POLE_EXPR } from "@/src/map/stationKind";
// Le style maison de la carte (10.0) : « Plans » (terre ivoire, eau bleu clair, parcs vert sauge, routes blanches
// hiérarchisées, bâtiments en 3D de près, noms nets à tous les zooms), « Transports » (fond effacé, lignes plus larges),
// « Satellite » (photos de l'IGN, en France) et « Sombre ». Le niveau de détail (Simple, Normal, Tout) et les
// interrupteurs (Métro, RER, Tram, Bus, Vélib') changent seulement des filtres et des visibilités.
//
// Le style est un objet MapLibre complet (spécification de style v8), calculé ici dans l'appli : la page de la carte le
// reçoit à sa création puis, à chaque changement, en compare chaque couche et ne change que ce qui diffère (pas de
// rechargement, pas de tuiles retéléchargées). Le même objet servira tel quel à la version native de MapLibre.
// Règle de MapLibre suivie partout : ["zoom"] n'apparaît qu'en tête d'un « interpolate » ou d'un « step » (les valeurs
// par objet, comme la classe d'une route, vont dans les paliers) ; « line-dasharray » n'est pas calculé par objet.
//
// Les données de fond : les tuiles vectorielles d'OpenFreeMap (schéma OpenMapTiles, OpenStreetMap), gratuites et sans
// clé ; les photos : la Géoplateforme de l'IGN (BD ORTHO, Licence Ouverte 2.0), sans clé, en France seulement.
// Zooms : ceux de MapLibre (tuiles de 512 px) = zoom de l'appli − 1.

export type MapType = "plans" | "transport" | "satellite" | "dark";
export type Detail = "simple" | "normal" | "all";
export type Show = { metro: boolean; rer: boolean; tram: boolean; bus: boolean; velib: boolean };
export type StyleOpts = { type: MapType; detail: Detail; show: Show; dark: boolean; lang: string; hide?: string[]; streets?: boolean; b3d?: boolean; only?: string[]; stopsOf?: string[] };
export type MapStyle = { version: 8; name: string; glyphs: string; light?: object; sources: Record<string, object>; layers: Layer[] };
// une couche MapLibre (forme libre : la spécification est vérifiée par MapLibre lui-même)
export type Layer = {
  id: string;
  type: string;
  source?: string;
  "source-layer"?: string;
  minzoom?: number;
  maxzoom?: number;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
};

export const MAP_TYPES: MapType[] = ["plans", "transport", "satellite", "dark"];
export const DETAILS: Detail[] = ["simple", "normal", "all"];
export const DEFAULT_SHOW: Show = { metro: true, rer: true, tram: true, bus: true, velib: false };

export const OMT_URL = "https://tiles.openfreemap.org/planet";
export const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const SAT_TILES =
  "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg";
// la France métropolitaine et la Corse (les photos de l'IGN ; ailleurs, le fond Plans reste dessous)
export const SAT_BOUNDS: [number, number, number, number] = [-5.6, 41.2, 9.9, 51.3];
const ESRI = (dark: boolean, part: "Base" | "Reference") =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${dark ? "Dark" : "Light"}_Gray_${part}/MapServer/tile/{z}/{y}/{x}`;

export const ATTRIBUTION: Record<"vector" | "satellite" | "raster", string> = {
  vector: "© OpenStreetMap · OpenMapTiles · OpenFreeMap · SNCF Réseau",
  satellite: "© IGN · © OpenStreetMap · OpenFreeMap",
  raster: "© Esri, HERE, Garmin, OpenStreetMap",
};

export function satelliteHere(lat: number, lon: number) {
  return lon >= SAT_BOUNDS[0] && lon <= SAT_BOUNDS[2] && lat >= SAT_BOUNDS[1] && lat <= SAT_BOUNDS[3];
}
// Vélib' : Paris et sa métropole
export function velibHere(lat: number, lon: number) {
  return Math.hypot((lat - 48.8566) * 111, (lon - 2.3522) * 73) < 40;
}
/** La carte est-elle sombre ? « Sombre », ou « Plans » / « Transports » quand l'appli est en sombre. */
export function isDarkMap(type: MapType, appDark: boolean) {
  return type === "dark" || (appDark && type !== "satellite");
}
/** Les modes des lignes dessinées (le RER emmène les trains de banlieue : Transilien, TER). */
export function lineModes(show: Show, detail: Detail): string[] {
  const out: string[] = [];
  if (show.metro) out.push("metro");
  if (show.rer) out.push("rer", "train");
  if (show.tram) out.push("tram");
  if (show.bus && detail === "all") out.push("bus");
  return out;
}

// ------------------------------------------------------------------ les couleurs
type Pal = {
  land: string; wood: string; park: string; pitch: string; sand: string; ice: string; hospital: string; school: string; industrial: string;
  water: string; aero: string; runway: string; bld: string; bldLine: string; bld3d: string;
  road: string; roadCase: string; major: string; majorCase: string; mw: string; mwCase: string; path: string; rail: string; boundary: string;
  label: string; labelMinor: string; roadLabel: string; waterLabel: string; parkLabel: string; halo: string;
  lineCase: string; stLabel: string; hubStroke: string; busFill: string; busStroke: string; busLabel: string; velib: string; velibOff: string;
  lineW: number; roadOpacity: number; poi: Record<string, string>;
  parkLine: string; waterLine: string; outline: number; roadW: number;
  /** 10.0 Cartoon : les arbres ronds dessinés dans les parcs (feuillage, contour) ; vide = pas d'arbres */
  tree: string; treeLine: string;
};

const POI_LIGHT = { food: "#C8641B", shop: "#7A5BC2", culture: "#B4407A", health: "#C93838", school: "#86683C", sport: "#3F7D3A", other: "#6E6A62" };
const POI_DARK = { food: "#F0A35E", shop: "#B9A1F0", culture: "#EE8DBB", health: "#F08585", school: "#D7BC8C", sport: "#8FCB86", other: "#A9A9AF" };

// 10.0 · « Cartoon » (choix de Malo, 21 nov.) : sol crème, pâtés de maisons pastel cernés, parcs vert franc et eau turquoise
// avec un contour, routes blanches épaisses au bord brun clair, grands axes jaunes, lignes épaisses à liseré blanc
const PLANS: Pal = {
  land: "#FBF4E4", wood: "#9ED487", park: "#A8DB8E", pitch: "#B6E2A0", sand: "#F6E7C1", ice: "#F7FAFC", hospital: "#F9DCD8", school: "#F6E6C6",
  industrial: "#F2E8D6", water: "#7FD0E6", aero: "#EFE9E0", runway: "#FFFFFF", bld: "#F7E3C7", bldLine: "#C9B79A", bld3d: "#F7DDBA",
  road: "#FFFFFF", roadCase: "#D3C3A6", major: "#FFE08A", majorCase: "#D9A93F", mw: "#FFD36B", mwCase: "#C9962E", path: "#FFFFFF",
  rail: "#D6C7AE", boundary: "#B5ADC6", label: "#3D3020", labelMinor: "#7A6A55", roadLabel: "#6E5E48", waterLabel: "#2E8FB0",
  parkLabel: "#3F7A2A", halo: "rgba(255,251,240,0.95)", lineCase: "#FFFFFF", stLabel: "#2B2B2B", hubStroke: "#2B2B2B",
  busFill: "#FFFFFF", busStroke: "#7C7C80", busLabel: "#55555A", velib: "#2A9D5C", velibOff: "#A1A1A6", lineW: 0.9, roadOpacity: 1, poi: POI_LIGHT,
  parkLine: "#6FA85A", waterLine: "#4FA9C2", outline: 1, roadW: 1.25, tree: "#7CC46A", treeLine: "#4E8E3E",
};
// « Nuit douce » : la version sombre du Cartoon, en bleu nuit plutôt qu'en noir
const DARK: Pal = {
  land: "#1E2633", wood: "#22402E", park: "#23412F", pitch: "#26462F", sand: "#2E3036", ice: "#2A2F38", hospital: "#33293A", school: "#2E2E36",
  industrial: "#222B39", water: "#16324F", aero: "#252D3A", runway: "#3A4659", bld: "#253043", bldLine: "#2F3B50", bld3d: "#2C384D",
  road: "#3A4659", roadCase: "#2B3546", major: "#4A5770", majorCase: "#3A465A", mw: "#56647E", mwCase: "#3E4A60", path: "#333F52",
  rail: "#3A4659", boundary: "#5F5A70", label: "#E2E8F2", labelMinor: "#9AA6B8", roadLabel: "#A9B4C4", waterLabel: "#7FB4E0",
  parkLabel: "#8EC283", halo: "rgba(22,29,40,0.92)", lineCase: "#1E2633", stLabel: "#F2F5FA", hubStroke: "#0E131B",
  busFill: "#2C3444", busStroke: "#A0AAB8", busLabel: "#B8C0CC", velib: "#34B86C", velibOff: "#5E6878", lineW: 0.87, roadOpacity: 1, poi: POI_DARK,
  parkLine: "#2F5A3B", waterLine: "#1F4A70", outline: 1, roadW: 1.15, tree: "#2E5B3B", treeLine: "#18331F",
};
const TRANSPORT: Pal = {
  ...PLANS, land: "#F4F4F2", wood: "#E1EBDA", park: "#E3EDDC", pitch: "#E3EDDC", sand: "#F2EFE6", hospital: "#F5ECEB", school: "#F2EFE8",
  industrial: "#F0F0EE", water: "#C7DFF3", bld: "#ECECE9", bldLine: "#E2E2DF", bld3d: "#EFEFEC", roadCase: "#E4E4E1", majorCase: "#DCDCD8",
  mw: "#FFFFFF", mwCase: "#D6D6D2", rail: "#DADAD6", label: "#4A4A4E", labelMinor: "#8A8A8F", roadLabel: "#8A8A8F", lineW: 1.0,
  road: "#FFFFFF", major: "#FFFFFF", outline: 0, roadW: 1, lineCase: "#FFFFFF", tree: "", treeLine: "",
};
const TRANSPORT_DARK: Pal = {
  ...DARK, land: "#19191B", wood: "#1C231E", park: "#1D2520", pitch: "#1D2520", water: "#172B3E", bld: "#232326", bldLine: "#2A2A2E",
  bld3d: "#28282C", road: "#2F3034", major: "#38393E", mw: "#414248", label: "#C9C9CE", labelMinor: "#8A8A90", roadLabel: "#8A8A90", lineW: 1.0,
  outline: 0, roadW: 1, tree: "", treeLine: "",
};
const SATELLITE: Pal = {
  ...PLANS, road: "rgba(255,255,255,0.32)", major: "rgba(255,255,255,0.45)", mw: "rgba(255,248,220,0.6)", path: "rgba(255,255,255,0.2)",
  label: "#FFFFFF", labelMinor: "#F2F2F2", roadLabel: "#FFFFFF", waterLabel: "#D6ECFF", parkLabel: "#E4F5D8", halo: "rgba(0,0,0,0.72)",
  stLabel: "#FFFFFF", lineCase: "rgba(255,255,255,0.9)", roadOpacity: 0.9, busLabel: "#FFFFFF", poi: POI_DARK, outline: 0, roadW: 1, tree: "", treeLine: "",
};

/** Le nom de l'image des arbres porte ses couleurs : la page la dessine à la demande (styleimagemissing), et passer de
 *  Cartoon à Nuit douce change simplement d'image. */
export function treeImage(p: Pal) {
  return `qh-tree-${p.tree.slice(1)}-${p.treeLine.slice(1)}`;
}

export function palette(type: MapType, appDark: boolean): Pal {
  if (type === "satellite") return SATELLITE;
  if (type === "transport") return appDark ? TRANSPORT_DARK : TRANSPORT;
  return isDarkMap(type, appDark) ? DARK : PLANS;
}
/** La couleur de la terre : le fond de la page avant la première tuile (pas d'éclair blanc en sombre). */
export function mapBg(type: MapType, appDark: boolean) {
  return type === "satellite" ? "#3B3F36" : palette(type, appDark).land;
}

// ------------------------------------------------------------------ petits outils
const R = ["Noto Sans Regular"];
const B = ["Noto Sans Bold"];
const I = ["Noto Sans Italic"];
type Stop = [number, unknown];
const lin = (...stops: unknown[]) => ["interpolate", ["linear"], ["zoom"], ...stops];
const exp = (base: number, ...stops: unknown[]) => ["interpolate", ["exponential", base], ["zoom"], ...stops];
const zexp = (base: number, stops: Stop[]) => exp(base, ...stops.flat());
const vis = (on: boolean) => ({ visibility: on ? "visible" : "none" });
const cls = (...names: string[]) => ["match", ["get", "class"], names, true, false];
const NONE = ["==", ["get", "kind"], "__none__"];
const EMPTY = { type: "FeatureCollection", features: [] };
// V11 suite (point 15) : les rames se montrent dès ce zoom (MapLibre) ; les profondeurs des lignes (m, données du serveur) ;
// le voile de « Sous la ville » : un seul rectangle sur le monde (son opacité dans « o »)
export const VEIL = (o: number) => ({ type: "FeatureCollection", features: [{ type: "Feature", properties: { o }, geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } }] });
export const RAMES_FROM = 12.5;
export const DEPTHS = [0, 6, 8, 10, 12, 14, 16, 18, 22, 26];
const tunnelFade = (o: number) => ["case", ["==", ["get", "brunnel"], "tunnel"], o * 0.45, o];
// une station porte ses modes lourds dans « heavy » (« metro,rer ») : visible si l'un d'eux est allumé
const anyMode = (prop: string, modes: string[]) => (modes.length ? ["any", ...modes.map((m) => ["in", m, ["get", prop]])] : NONE);
// le liseré d'une route : un peu plus large qu'elle (de loin +1,1 px pour que les grands axes blancs se voient sur la
// terre ivoire, 14 → +1,4, 18 → +2,4)
const caseAdd = (z: number) => (z <= 12 ? 1.1 : z <= 14 ? 1.1 + ((z - 12) / 2) * 0.3 : z <= 18 ? 1.4 + ((z - 14) / 4) : 2.4);
const r2 = (x: number) => Math.round(x * 100) / 100;
// largeurs des routes par palier de zoom ; les rues de service sont plus fines que les petites rues
const MINOR: Stop[] = [[12.5, 0.4], [14, 1.8], [16, 5.5], [18, 16]];
const SEC: Stop[] = [[9, 0.4], [12, 1.4], [14, 3.6], [16, 8.5], [18, 22]];
const PRI: Stop[] = [[6.5, 0.4], [10, 1.3], [12, 2.4], [14, 5], [16, 10.5], [18, 26]];
const MW: Stop[] = [[5, 0.5], [9, 1.5], [12, 2.8], [14, 5.5], [16, 11], [18, 28]];
const withService = (st: Stop[], casing: boolean): Stop[] =>
  st.map(([z, w]): Stop => {
    const add = casing ? caseAdd(z) : 0;
    return [z, ["match", ["get", "class"], "service", r2((w as number) * 0.6 + add), r2((w as number) + add)]];
  });
const cased = (st: Stop[]): Stop[] => st.map(([z, w]): Stop => [z, r2((w as number) + caseAdd(z))]);

/** Le style complet. Mêmes couches, dans le même ordre, quel que soit le choix : seuls les couleurs, les filtres et les
 *  visibilités changent (la page n'a qu'à comparer). */
// V14 (UX-31) : à partir de quel zoom (celui de la carte) les ronds deviennent des icônes, et leur taille
const HUB_ICON_FROM = 12.6;
const ST_ICON_FROM = 13.2;
const BUS_ICON_FROM = 14.4;
const ICON_SIZE = ["interpolate", ["linear"], ["zoom"], 12.6, 0.62, 14, 0.8, 15.5, 1];
const SEL_SIZE = ["interpolate", ["linear"], ["zoom"], 11, 1, 15.5, 1.4];
/** L'anneau d'un pôle : jusqu'à six morceaux, chacun teinté et tourné à sa place (n, c0 à c5 : src/map/stationKind.ts). */
const ringLayers = (source: string, id: string, size: unknown, minzoom: number, layout: Record<string, unknown>, only: unknown[] | null = null): Layer[] =>
  [0, 1, 2, 3, 4, 5].map((i) => ({
    id: `${id}-${i}`, type: "symbol", source, minzoom, filter: only ? ["all", only, ["has", `c${i}`]] : ["has", `c${i}`],
    layout: { "icon-image": ["concat", "qh-i-ring-", ["to-string", ["get", "n"]]], "icon-size": size, "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-rotate": ["*", 360, ["/", i + 0.5, ["get", "n"]]], "icon-rotation-alignment": "viewport", ...layout },
    paint: { "icon-color": ["get", `c${i}`], "icon-opacity": 1 },
  }));

export function mapStyle(o: StyleOpts): MapStyle {
  const p = palette(o.type, o.dark);
  const K = (st: Stop[]): Stop[] => st.map(([z, w]): Stop => [z, r2((w as number) * p.roadW)]);
  const sat = o.type === "satellite";
  const transport = o.type === "transport";
  const simple = o.detail === "simple";
  const all = o.detail === "all";
  const name = ["coalesce", ["get", `name:${o.lang}`], ["get", "name:latin"], ["get", "name"]];
  const heavy = lineModes({ ...o.show, bus: false }, o.detail);
  const lines = lineModes(o.show, o.detail);
  const busOn = o.show.bus && !simple;
  const w = p.lineW;
  const darkBase = isDarkMap(o.type, o.dark);
  // largeur d'une ligne selon son mode et le zoom (le mode est lu dans chaque palier : ["zoom"] reste en tête).
  // V10 : toutes un peu plus fines (−8 %), et le tram nettement plus fin que le métro (≈ 60 %) pour les distinguer.
  // V13 (10/12, Malo : « les tracés prennent beaucoup de place ») : environ 30 % plus fines encore (lineW des palettes).
  // V14 (22/12, Malo : « réduire légèrement la largeur des tracés ») : encore 15 % (1,25 → 1,06 ; de nuit 1,2 → 1,02).
  // V14 (22/12, MAP-13) : 15 % de moins une 2e fois (1,06 → 0,90 ; de nuit 1,02 → 0,87).
  const lineWidth = (k: number, extra = 0) =>
    lin(
      8.5, ["*", k, ["+", extra * 0.5, ["match", ["get", "mode"], "rer", 1.0, "train", 0.75, "tram", 0.5, "bus", 0.45, 0.85]]],
      11, ["*", k, ["+", extra, ["match", ["get", "mode"], "rer", 2.0, "train", 1.5, "tram", 1.1, "bus", 0.85, 1.85]]],
      13, ["*", k, ["+", extra, ["match", ["get", "mode"], "rer", 3.3, "train", 2.4, "tram", 1.8, "bus", 1.3, 3.1]]],
      16, ["*", k, ["+", extra * 1.2, ["match", ["get", "mode"], "rer", 6.0, "train", 4.1, "tram", 3.3, "bus", 2.2, 5.5]]],
    );
  // V14 (MAP-13, maquette 3) : les métros et les RER d'un même couloir côte à côte. « off » vient de la tuile (en largeurs
  // de trait, 0 quand la ligne est seule) ; un filet de carte entre les deux.
  const side = (z: number, px: number): Stop => [z, ["*", ["coalesce", ["get", "off"], 0], px]];
  const lineOffset = lin(...[side(8.5, 1.0 * w + 0.2), side(11, 2.0 * w + 0.4), side(13, 3.3 * w + 0.6), side(16, 6.0 * w + 1)].flat());
  const road = (id: string, classes: string[], minzoom: number, width: unknown, color: string, opacity = 1, on = true): Layer => ({
    id, type: "line", source: "omt", "source-layer": "transportation", minzoom,
    filter: ["all", ["match", ["get", "class"], classes, true, false], ["!=", ["get", "brunnel"], "ford"]],
    layout: { "line-cap": "round", "line-join": "round", ...vis(on) },
    paint: { "line-color": color, "line-width": width, "line-opacity": tunnelFade(opacity * p.roadOpacity) },
  });
  // V11 suite, point 4 : les lignes cachées une à une (« Lignes sur la carte »)
  const shown1: unknown[] = o.hide?.length ? [["!", ["in", ["concat", ["get", "mode"], ":", ["upcase", ["get", "code"]]], ["literal", o.hide]]]] : [];
  // V13 (itinéraire) : seulement les lignes du trajet (leurs codes), pour que le trajet se lise d'un coup d'œil
  if (o.only) shown1.push(["in", ["upcase", ["to-string", ["get", "code"]]], ["literal", o.only.map((c) => c.toUpperCase())]]);
  // V14 (Malo, 13/12 : « les stations qui ne sont pas sur l'itinéraire ne doivent pas apparaître ») : sur la carte d'un
  // itinéraire (« stopsOf » donné), aucune station du réseau, aucun arrêt de bus ni Vélib' : seuls les arrêts du trajet,
  // posés par l'appli avec le tracé (la montée, les changements, la descente : calque « qh-shape-stop »)
  const stopsOnly: unknown[] = o.stopsOf ? [false] : [];
  const lineFilter = ["all", ["==", ["get", "kind"], "line"], ["in", ["get", "mode"], ["literal", lines.filter((m) => m !== "bus")]], ...shown1];
  const busLineFilter = ["all", ["==", ["get", "kind"], "line"], ["==", ["get", "mode"], "bus"], ...shown1];
  const busLines = lines.includes("bus");
  const stIcon = (hub: 0 | 1): Layer => ({
    id: hub ? "qh-hub-i" : "qh-st-i", type: "symbol", source: "qh-net", minzoom: hub ? HUB_ICON_FROM : ST_ICON_FROM,
    filter: ["all", ["==", ["get", "kind"], "st"], ["==", ["get", "hub"], hub], anyMode("heavy", heavy), ...stopsOnly],
    layout: { "icon-image": ICON_EXPR, "icon-size": ICON_SIZE, "icon-allow-overlap": true, ...vis(heavy.length > 0) },
    // V14 (MAP-12, 22/12 : après « Suivre », les autres stations restaient pâles) : l'opacité normale toujours écrite. « Suivre »
    // la baisse pour les stations des autres lignes ; en quittant, un réglage absent ne remettait rien à sa place
    paint: { "icon-opacity": 1 },
  });
  const stName = (hub: 0 | 1, minzoom: number, size: unknown, offset: number): Layer => ({
    id: hub ? "qh-hub-name" : "qh-st-name", type: "symbol", source: "qh-net", minzoom,
    filter: ["all", ["==", ["get", "kind"], "st"], ["==", ["get", "hub"], hub], anyMode("heavy", heavy)],
    layout: { "text-field": ["get", "name"], "text-font": B, "text-size": size, "text-anchor": "left",
      // V14 (UX-31) : le nom commence après l'icône ; celle d'un pôle est plus large
      "text-offset": ["step", ["zoom"], ["literal", [offset, 0]], hub ? HUB_ICON_FROM : ST_ICON_FROM, ["case", POLE_EXPR, ["literal", [1.65, 0]], ["literal", [1.15, 0]]]],
      // V12.0.6 (fluidité) : plus de « symbol-sort-key » (une seule valeur par couche : il ne servait à rien, et il fait
      // saccader le zoom des couches très remplies — MapLibre, ticket 3223) ; les grandes stations passent avant par
      // l'ordre des couches
      // V14 (Malo, 13/12) : sur la carte d'un itinéraire (« only »), pas de noms de stations : seul le trajet compte
      "text-max-width": 9, "text-optional": true, ...vis(heavy.length > 0 && !o.only) },
    paint: { "text-color": p.stLabel, "text-halo-color": p.halo, "text-halo-width": 1.6 },
  });

  const layers: Layer[] = [
    { id: "bg", type: "background", paint: { "background-color": p.land } },
    // ---------------------------------------------------------------- sols
    { id: "landcover-wood", type: "fill", source: "omt", "source-layer": "landcover", filter: cls("wood"), paint: { "fill-color": p.wood, "fill-opacity": lin(6, 0.5, 11, 1), "fill-antialias": false } },
    { id: "landcover-grass", type: "fill", source: "omt", "source-layer": "landcover", filter: cls("grass"), paint: { "fill-color": p.park, "fill-opacity": lin(8, 0.6, 12, 1), "fill-antialias": false } },
    { id: "landcover-other", type: "fill", source: "omt", "source-layer": "landcover", filter: cls("sand", "ice", "wetland"),
      paint: { "fill-color": ["match", ["get", "class"], "sand", p.sand, "ice", p.ice, p.park], "fill-opacity": 0.8, "fill-antialias": false } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": p.park, "fill-opacity": lin(6, 0.35, 11, 0.7, 14, 0.9), "fill-antialias": false } },
    { id: "park-outline", type: "line", source: "omt", "source-layer": "park", minzoom: 12, layout: vis(p.outline > 0 && !sat),
      paint: { "line-color": p.parkLine, "line-width": lin(12, 0.4, 14, 1.2, 18, 2.6), "line-opacity": lin(12, 0, 13, 1) } },
    // 10.0 Cartoon : des arbres ronds semés dans les parcs et les bois (l'image est dessinée par la page, voir treeImage)
    ...(p.tree && !sat ? [
      // V12 (point 2, carte plus fluide) : les arbres seulement de très près
      { id: "park-trees", type: "fill", source: "omt", "source-layer": "park", minzoom: 14.5,
        paint: { "fill-pattern": treeImage(p), "fill-opacity": lin(14.5, 0, 15.5, 1), "fill-antialias": false } },
      { id: "wood-trees", type: "fill", source: "omt", "source-layer": "landcover", minzoom: 14.5, filter: cls("wood"),
        paint: { "fill-pattern": treeImage(p), "fill-opacity": lin(14.5, 0, 15.5, 1), "fill-antialias": false } },
    ] as Layer[] : []),
    { id: "landuse", type: "fill", source: "omt", "source-layer": "landuse", minzoom: 9,
      filter: cls("hospital", "school", "university", "college", "kindergarten", "industrial", "commercial", "retail", "garages", "railway", "cemetery", "pitch", "playground", "stadium", "track", "golf", "zoo", "theme_park"),
      paint: {
        "fill-color": ["match", ["get", "class"], "hospital", p.hospital, ["school", "university", "college", "kindergarten"], p.school,
          ["cemetery", "pitch", "playground", "stadium", "track", "golf", "zoo", "theme_park"], p.pitch, p.industrial],
        "fill-opacity": lin(9, 0, 11, 1),
      } },
    // ---------------------------------------------------------------- l'eau
    { id: "water", type: "fill", source: "omt", "source-layer": "water", filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "fill-color": p.water } },
    { id: "water-outline", type: "line", source: "omt", "source-layer": "water", minzoom: 10, filter: ["!=", ["get", "brunnel"], "tunnel"], layout: vis(p.outline > 0 && !sat),
      paint: { "line-color": p.waterLine, "line-width": lin(10, 0.5, 14, 1.4, 18, 2.6) } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", minzoom: 8, filter: ["!=", ["get", "brunnel"], "tunnel"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": p.water, "line-width": exp(1.4, 8, ["match", ["get", "class"], ["river", "canal"], 0.6, 0], 12, ["match", ["get", "class"], ["river", "canal"], 1.8, 0.3], 13, ["match", ["get", "class"], ["river", "canal"], 2.2, 0.5], 18, ["match", ["get", "class"], ["river", "canal"], 8, 3]) } },
    // ---------------------------------------------------------------- aéroports, bâtiments (à plat, puis en 3D de près)
    { id: "aeroway-area", type: "fill", source: "omt", "source-layer": "aeroway", minzoom: 10, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": p.aero, "fill-opacity": 0.8 } },
    { id: "aeroway-runway", type: "line", source: "omt", "source-layer": "aeroway", minzoom: 10, filter: ["all", ["==", ["geometry-type"], "LineString"], cls("runway", "taxiway")],
      paint: { "line-color": p.runway, "line-width": exp(1.5, 10, ["match", ["get", "class"], "runway", 1, 0.25], 12, ["match", ["get", "class"], "runway", 3, 0.5], 16, ["match", ["get", "class"], "runway", 30, 8]) } },
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 13.6, layout: vis(!sat),
      paint: { "fill-color": p.bld, "fill-outline-color": p.bldLine, "fill-opacity": lin(13.6, 0, 14.4, transport ? 0.7 : 1) } },
    { id: "building-3d", type: "fill-extrusion", source: "omt", "source-layer": "building", minzoom: 15.4, // V12 : la 3D de plus près filter: ["!=", ["get", "hide_3d"], true],
      layout: vis(!sat && !simple && o.b3d !== false),
      paint: {
        "fill-extrusion-color": p.bld3d,
        "fill-extrusion-height": lin(14.6, 0, 15.4, ["coalesce", ["get", "render_height"], 6]),
        "fill-extrusion-base": lin(14.6, 0, 15.4, ["coalesce", ["get", "render_min_height"], 0]),
        "fill-extrusion-opacity": darkBase ? 0.92 : 0.88,
        "fill-extrusion-vertical-gradient": true,
      } },
    // ---------------------------------------------------------------- photos (Satellite) et fond de secours (Esri, si les tuiles vectorielles ne viennent pas)
    { id: "sat", type: "raster", source: "sat", layout: vis(sat), paint: { "raster-fade-duration": 120 } },
    { id: "esri", type: "raster", source: "esri", layout: vis(false), paint: { "raster-fade-duration": 120 } },
    // ---------------------------------------------------------------- rues et routes (blanches, plus larges quand elles comptent)
    road("road-path", ["path", "track"], 14.5, lin(14.5, 0.5, 16, 1, 18, 2.2), p.path, sat ? 0.8 : 0.9, !simple),
    road("road-minor-case", ["minor", "service"], 12.5, zexp(1.5, withService(K(MINOR), true)), p.roadCase, 1, !sat),
    road("road-sec-case", ["secondary", "tertiary"], 9, zexp(1.4, cased(K(SEC))), p.majorCase, 1, !sat),
    road("road-pri-case", ["primary", "trunk"], 6.5, zexp(1.4, cased(K(PRI))), p.majorCase, 1, !sat),
    road("road-mw-case", ["motorway"], 5, zexp(1.4, cased(K(MW))), p.mwCase, 1, !sat),
    road("road-minor", ["minor", "service"], 12.5, zexp(1.5, withService(K(MINOR), false)), p.road),
    road("road-sec", ["secondary", "tertiary"], 9, zexp(1.4, K(SEC)), p.major),
    road("road-pri", ["primary", "trunk"], 6.5, zexp(1.4, K(PRI)), p.major),
    road("road-mw", ["motorway"], 5, zexp(1.4, K(MW)), p.mw),
    { id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 10, filter: ["all", cls("rail", "transit"), ["!=", ["get", "brunnel"], "tunnel"]],
      layout: vis(!simple), paint: { "line-color": p.rail, "line-width": lin(10, 0.4, 14, 1, 18, 2), "line-opacity": sat ? 0.5 : 1 } },
    { id: "boundary", type: "line", source: "omt", "source-layer": "boundary", filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
      paint: { "line-color": p.boundary, "line-dasharray": [3, 2], "line-width": lin(3, 0.6, 10, 1.4) } },
    // ---------------------------------------------------------------- tracés des lignes (serveur : /map/lines), liseré puis couleur
    // les bus (10.0) : leur propre source, demandée par zone, sous le réseau lourd qui ne bouge plus
    // V11 suite (point 15, « Sous la ville ») : un voile sur les rues (caché d'origine) ; plus haut, chaque ligne descendue
    // à sa profondeur. La carte montre ou cache ces couches et règle la descente (src/map/NativeMap.tsx).
    { id: "qh-veil", type: "fill", source: "qh-veil", paint: { "fill-color": p.land, "fill-opacity": ["coalesce", ["get", "o"], 0.62] } },
    { id: "qh-busline-case", type: "line", source: "qh-netbus", filter: busLineFilter,
      layout: { "line-cap": "round", "line-join": "round", ...vis(busLines) },
      paint: { "line-color": p.lineCase, "line-width": lineWidth(w, 2), "line-opacity": lin(11, 0, 12, 1) } },
    { id: "qh-busline", type: "line", source: "qh-netbus", filter: busLineFilter,
      layout: { "line-cap": "round", "line-join": "round", ...vis(busLines) },
      paint: { "line-color": ["get", "color"], "line-width": lineWidth(w), "line-opacity": lin(11, 0, 12, 0.7) } },
    { id: "qh-line-case", type: "line", source: "qh-net", filter: lineFilter,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "rank"], ...vis(lines.length > 0) },
      paint: { "line-color": p.lineCase, "line-width": lineWidth(w, 2), "line-offset": lineOffset, "line-opacity": lin(6.5, 0, 7.5, 1) } },
    { id: "qh-line", type: "line", source: "qh-net", filter: lineFilter,
      layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "rank"], ...vis(lines.length > 0) },
      paint: { "line-color": ["get", "color"], "line-width": lineWidth(w), "line-offset": lineOffset, "line-opacity": lin(6.5, 0, 7.5, 1) } },
    ...DEPTHS.flatMap((d) => [
      { id: `qh-deep-case-${d}`, type: "line", source: "qh-net", filter: ["all", lineFilter, ["==", ["get", "depth"], d]], layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
        paint: { "line-color": p.lineCase, "line-width": lineWidth(w, 2), "line-offset": lineOffset, "line-translate": [0, 0], "line-translate-anchor": "viewport" } },
      { id: `qh-deep-${d}`, type: "line", source: "qh-net", filter: ["all", lineFilter, ["==", ["get", "depth"], d]], layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
        paint: { "line-color": ["get", "color"], "line-width": lineWidth(w), "line-offset": lineOffset, "line-translate": [0, 0], "line-translate-anchor": "viewport" } },
      { id: `qh-deep-st-${d}`, type: "circle", source: "qh-net", filter: ["all", ["==", ["get", "kind"], "st"], ["==", ["get", "depth"], d]], layout: { visibility: "none" },
        paint: { "circle-radius": ["case", ["==", ["get", "hub"], 1], 7, 4.5], "circle-color": "#FFFFFF", "circle-stroke-width": 2.2,
          "circle-stroke-color": ["case", ["==", ["get", "hub"], 1], p.hubStroke, ["get", "color"]], "circle-translate": [0, 0], "circle-translate-anchor": "viewport", "circle-pitch-alignment": "viewport" } },
    ]),
    // tracés posés par l'appli (un trajet, une ligne choisie) : en trait plein, la marche en pointillés
    // V13 : un liseré blanc sous le trajet, pour qu'il se détache de la ligne du réseau qu'il emprunte (même couleur)
    { id: "qh-shape-case", type: "line", source: "qh-shape", filter: ["all", ["==", ["geometry-type"], "LineString"], ["!", ["has", "walk"]]], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": lin(10, 7, 16, 14) } },
    { id: "qh-shape", type: "line", source: "qh-shape", filter: ["all", ["==", ["geometry-type"], "LineString"], ["!", ["has", "walk"]]], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["coalesce", ["get", "color"], "#0A84FF"], "line-width": lin(10, 4, 16, 9) } },
    { id: "qh-shape-walk", type: "line", source: "qh-shape", filter: ["all", ["==", ["geometry-type"], "LineString"], ["has", "walk"]], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["coalesce", ["get", "color"], "#0A84FF"], "line-width": lin(10, 3, 16, 6), "line-dasharray": [0.1, 1.8] } },
    // V14 : les arrêts du trajet (montée, changements, descente) : rond blanc cerclé de la couleur de la ligne
    { id: "qh-shape-stop", type: "circle", source: "qh-shape", filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": lin(10, 3.5, 16, 7), "circle-color": "#FFFFFF", "circle-stroke-color": ["coalesce", ["get", "color"], "#0A84FF"], "circle-stroke-width": lin(10, 2, 16, 3.5) } },
    // ---------------------------------------------------------------- noms des rues, de l'eau, des lieux d'intérêt
    { id: "water-name-line", type: "symbol", source: "omt", "source-layer": "waterway", minzoom: 12, filter: cls("river", "canal"),
      layout: { "text-field": name, "text-font": I, "text-size": lin(12, 11, 17, 14), "symbol-placement": "line", "text-letter-spacing": 0.08, "symbol-spacing": 400, "text-max-angle": 30 },
      paint: { "text-color": p.waterLabel, "text-halo-color": p.halo, "text-halo-width": 1.2 } },
    { id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name", filter: ["==", ["geometry-type"], "Point"],
      layout: { "text-field": name, "text-font": I, "text-size": ["match", ["get", "class"], ["ocean", "sea"], 14, 12], "text-letter-spacing": 0.08, "text-max-width": 6 },
      paint: { "text-color": p.waterLabel, "text-halo-color": p.halo, "text-halo-width": 1.2 } },
    { id: "road-name", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: simple ? 14.5 : 13.6, // V12 : moins de noms à la fois
      filter: simple ? cls("motorway", "trunk", "primary", "secondary") : all ? ["has", "name"] : ["!", cls("service", "path", "track")],
      layout: { ...vis(o.streets !== false), "text-field": ["coalesce", ["get", `name:${o.lang}`], ["get", "name"]], "text-font": R, "text-size": lin(13, 10, 15, 11.5, 18, 14),
        "symbol-placement": "line", "symbol-spacing": 420, "text-max-angle": 28, "text-letter-spacing": 0.02, "text-padding": 6 },
      paint: { "text-color": p.roadLabel, "text-halo-color": p.halo, "text-halo-width": 1.5 } },
    { id: "poi", type: "symbol", source: "omt", "source-layer": "poi", minzoom: all ? 15 : 16,
      // 16/12 (Malo, Masséna à Lyon : trois « Masséna » à l'écran) : plus les noms de gares, stations et arrêts du fond de
      // carte ; les nôtres (station du réseau, arrêt de bus) suffisent
      filter: all ? ["all", ["<=", ["coalesce", ["get", "rank"], 99], 40], ["!", cls("railway", "bus")]] : ["all", ["<=", ["coalesce", ["get", "rank"], 99], 12], cls("park", "museum", "attraction", "hospital", "college", "stadium", "town_hall", "castle", "monument", "theatre", "cinema", "library")],
      layout: { "text-field": name, "text-font": R, "text-size": lin(15, 10.5, 18, 12.5), "text-max-width": 8, "text-padding": 4, ...vis(!simple && (!transport || all)) },
      paint: {
        "text-color": ["match", ["get", "class"],
          ["restaurant", "fast_food", "cafe", "bar", "pub", "ice_cream", "bakery"], p.poi.food,
          ["shop", "grocery", "clothing_store", "supermarket", "convenience", "jewelry", "books", "florist"], p.poi.shop,
          ["museum", "attraction", "theatre", "cinema", "art_gallery", "monument", "castle", "library", "town_hall"], p.poi.culture,
          ["hospital", "pharmacy", "doctors", "dentist"], p.poi.health,
          ["school", "college", "kindergarten"], p.poi.school,
          ["park", "garden", "stadium", "pitch", "sports_centre"], p.poi.sport, p.poi.other],
        "text-halo-color": p.halo, "text-halo-width": 1.3,
      } },
    { id: "housenumber", type: "symbol", source: "omt", "source-layer": "housenumber", minzoom: 16.5,
      layout: { "text-field": ["get", "housenumber"], "text-font": R, "text-size": 10, ...vis(all && o.streets !== false) }, paint: { "text-color": p.labelMinor, "text-halo-color": p.halo, "text-halo-width": 1 } },
    // ---------------------------------------------------------------- arrêts de bus (regroupés quand on dézoome)
    // (V14 : aucun arrêt de bus sur la carte d'un itinéraire)
    { id: "qh-bus-cluster", type: "circle", source: "qh-bus", minzoom: all ? 12.6 : 13.4, filter: ["has", "point_count"], layout: vis(busOn && !o.stopsOf),
      paint: { "circle-color": p.busFill, "circle-stroke-color": p.busStroke, "circle-stroke-width": 1.4, "circle-radius": ["step", ["get", "point_count"], 8, 10, 10, 30, 12] } },
    { id: "qh-bus-count", type: "symbol", source: "qh-bus", minzoom: all ? 12.6 : 13.4, filter: ["has", "point_count"],
      layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": B, "text-size": 10, "text-allow-overlap": true, ...vis(busOn && !o.stopsOf) }, paint: { "text-color": p.busLabel } },
    { id: "qh-bus", type: "circle", source: "qh-bus", minzoom: all ? 12.6 : 13.4, maxzoom: BUS_ICON_FROM, filter: ["!", ["has", "point_count"]], layout: vis(busOn && !o.stopsOf),
      paint: { "circle-radius": lin(13, 2.4, 15, 3.8, 17, 5.6), "circle-color": p.busFill, "circle-stroke-color": p.busStroke, "circle-stroke-width": lin(13, 1.1, 16, 1.8) } },
    // V14 (UX-31, maquette I2) : de près, l'arrêt de bus est une petite icône de bus (trois quarts de celle du métro)
    { id: "qh-bus-i", type: "symbol", source: "qh-bus", minzoom: BUS_ICON_FROM, filter: ["!", ["has", "point_count"]],
      layout: { "icon-image": "qh-i-bus", "icon-size": lin(14.4, 0.6, 16, 0.75), "icon-allow-overlap": true, ...vis(busOn && !o.stopsOf) } },
    // ---------------------------------------------------------------- stations : rond blanc cerclé de la couleur de sa ligne ; les grandes correspondances en gros ronds blancs cerclés de noir
    { id: "qh-st", type: "circle", source: "qh-net", minzoom: simple ? 12.4 : all ? 10.8 : 11.4, maxzoom: ST_ICON_FROM,
      filter: ["all", ["==", ["get", "kind"], "st"], ["==", ["get", "hub"], 0], anyMode("heavy", heavy), ...stopsOnly], layout: vis(heavy.length > 0),
      paint: { "circle-radius": lin(11, 1.6, 12, 2.4, 14, 4, 17, 6), "circle-color": "#FFFFFF", "circle-stroke-color": ["get", "color"],
        "circle-stroke-width": lin(11, 1, 14, 1.8, 17, 2.6), "circle-opacity": lin(11, 0, 11.8, 1), "circle-stroke-opacity": lin(11, 0, 11.8, 1) } },
    { id: "qh-hub", type: "circle", source: "qh-net", minzoom: 9, maxzoom: HUB_ICON_FROM,
      filter: ["all", ["==", ["get", "kind"], "st"], ["==", ["get", "hub"], 1], anyMode("heavy", heavy), ...stopsOnly], layout: vis(heavy.length > 0),
      paint: { "circle-radius": lin(9, 3.4, 11, 4.4, 13, 5.6, 15, 7.6, 17, 10), "circle-color": "#FFFFFF", "circle-stroke-color": p.hubStroke,
        "circle-stroke-width": lin(9, 1, 13, 2, 17, 3), "circle-opacity": 1, "circle-stroke-opacity": 1 } },
    // V14 (UX-31, maquettes M1 et P3) : de près, le rond laisse la place à l'icône de la station (M, R, T, train), et un
    // pôle à son grand rond avec l'anneau aux couleurs de ses lignes (« qh-pole », rempli par l'appli)
    stIcon(0),
    stIcon(1),
    // V14 (MAP-10) : avec les tuiles, l'anneau est dans la tuile, sur le même point que l'icône (toujours ensemble) ;
    // « qh-pole » ne sert plus qu'aux stations ajoutées par l'appli, et à la carte sans tuiles
    ...ringLayers("qh-net", "qh-ring-t", ICON_SIZE, HUB_ICON_FROM, vis(heavy.length > 0 && !o.stopsOf), ["all", ["==", ["get", "kind"], "st"], anyMode("heavy", heavy)]),
    ...ringLayers("qh-pole", "qh-ring", ICON_SIZE, HUB_ICON_FROM, vis(heavy.length > 0 && !o.stopsOf)),
    // ---------------------------------------------------------------- V11 suite (point 15) : les rames en direct
    // à plat : une gélule liserée de blanc, coupée en voitures, la cabine à l'avant ; de près ou en 3D : chaque voiture
    // en volume (côtés à la couleur de la ligne, bande de vitres sombre, toit plus clair), comme les immeubles
    { id: "qh-r-ring", type: "circle", source: "qh-rames", filter: ["all", ["==", ["get", "part"], "center"], ["==", ["get", "sel"], 1]],
      paint: { "circle-radius": exp(1.6, 13, 20, 15, 46, 18, 150), "circle-color": ["get", "color"], "circle-opacity": 0.13, "circle-stroke-color": ["get", "color"], "circle-stroke-width": 2, "circle-pitch-alignment": "map" } },
    { id: "qh-r-shadow", type: "line", source: "qh-rames", minzoom: RAMES_FROM, filter: ["==", ["get", "part"], "rame"], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#000000", "line-opacity": 0.22, "line-blur": 2, "line-translate": [0, 1.5], "line-width": lin(12.5, 8, 15, 17, 17, 27) } },
    { id: "qh-r-case", type: "line", source: "qh-rames", minzoom: RAMES_FROM, filter: ["==", ["get", "part"], "rame"], layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": lin(12.5, 7, 15, 16, 17, 25) } },
    { id: "qh-r-car", type: "line", source: "qh-rames", minzoom: RAMES_FROM, filter: ["==", ["get", "part"], "car"], layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": lin(12.5, 4.6, 15, 11.5, 17, 19) } },
    { id: "qh-r-cab", type: "circle", source: "qh-rames", minzoom: 14, filter: ["==", ["get", "part"], "head"],
      paint: { "circle-radius": lin(14, 1.8, 15, 2.5, 17, 4), "circle-color": "#FFFFFF", "circle-opacity": 0.9 } },
    { id: "qh-r3-body", type: "fill-extrusion", source: "qh-rames", filter: ["==", ["get", "part"], "box"],
      paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-height": ["coalesce", ["get", "h"], 3.3], "fill-extrusion-base": 0.3, "fill-extrusion-vertical-gradient": false } },
    { id: "qh-r3-win", type: "fill-extrusion", source: "qh-rames", filter: ["==", ["get", "part"], "win"],
      paint: { "fill-extrusion-color": "#1F2833", "fill-extrusion-height": ["*", ["coalesce", ["get", "h"], 3.3], 0.83], "fill-extrusion-base": ["*", ["coalesce", ["get", "h"], 3.3], 0.53], "fill-extrusion-vertical-gradient": false } },
    { id: "qh-r3-roof", type: "fill-extrusion", source: "qh-rames", filter: ["==", ["get", "part"], "box"],
      paint: { "fill-extrusion-color": ["get", "roof"], "fill-extrusion-height": ["*", ["coalesce", ["get", "h"], 3.3], 1.12], "fill-extrusion-base": ["coalesce", ["get", "h"], 3.3], "fill-extrusion-vertical-gradient": false } },
    // ---------------------------------------------------------------- Vélib' (vert : des vélos ; gris : aucun, ou station fermée)
    { id: "qh-velib", type: "circle", source: "qh-velib", minzoom: 13.4, layout: vis(o.show.velib && !o.stopsOf),
      paint: { "circle-radius": lin(13.4, 5, 15, 8, 17, 10), "circle-color": ["case", ["all", ["==", ["get", "ok"], 1], [">", ["get", "bikes"], 0]], p.velib, p.velibOff],
        "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5 } },
    { id: "qh-velib-n", type: "symbol", source: "qh-velib", minzoom: 14.4,
      layout: { "text-field": ["to-string", ["get", "bikes"]], "text-font": B, "text-size": 10, "text-allow-overlap": true, "text-ignore-placement": true, ...vis(o.show.velib && !o.stopsOf) },
      paint: { "text-color": "#FFFFFF" } },
    // ---------------------------------------------------------------- noms des stations (au-dessus des noms de rues)
    // les petites stations d'abord, les grandes au-dessus : une couche du dessus place ses noms en premier
    stName(0, simple ? 14.2 : all ? 12.4 : 13, lin(13, 10.5, 17, 13.5), 0.85),
    stName(1, simple ? 12 : 11.4, lin(11.4, 10.5, 14, 12.5, 17, 14.5), 0.95),
    { id: "qh-bus-name", type: "symbol", source: "qh-bus", minzoom: all ? 14.6 : 15.2, filter: ["!", ["has", "point_count"]],
      layout: { "text-field": ["get", "name"], "text-font": R, "text-size": lin(15, 10.5, 18, 12.5), "text-anchor": "left", "text-offset": [0.95, 0], "text-max-width": 9, "text-optional": true, ...vis(busOn && !o.only) },
      paint: { "text-color": darkBase ? "#64B5FF" : "#0A62C9", "text-halo-color": p.halo, "text-halo-width": 1.6 } },
    // ---------------------------------------------------------------- villes, quartiers, pays (au-dessus de tout le reste) ; le fond de secours Esri porte ses propres noms
    { id: "esri-ref", type: "raster", source: "esri-ref", layout: vis(false), paint: { "raster-fade-duration": 120 } },
    { id: "place-minor", type: "symbol", source: "omt", "source-layer": "place", minzoom: 12, maxzoom: 16, filter: simple ? cls("suburb") : cls("suburb", "quarter", "neighbourhood"),
      layout: { "text-field": name, "text-font": B, "text-size": lin(11.5, 9.5, 15, 11.5), "text-transform": "uppercase", "text-letter-spacing": 0.12, "text-max-width": 8, "text-padding": 4 },
      paint: { "text-color": p.labelMinor, "text-halo-color": p.halo, "text-halo-width": 1.4 } },
    { id: "place-village", type: "symbol", source: "omt", "source-layer": "place", minzoom: 10, filter: cls("village", "hamlet"),
      layout: { "text-field": name, "text-font": R, "text-size": lin(10, 10.5, 14, 13), "text-max-width": 8 }, paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 1.4 } },
    { id: "place-town", type: "symbol", source: "omt", "source-layer": "place", minzoom: 7, filter: cls("town"),
      layout: { "text-field": name, "text-font": R, "text-size": lin(7, 11, 12, 15), "text-max-width": 8 }, paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 1.5 } },
    { id: "place-city", type: "symbol", source: "omt", "source-layer": "place", minzoom: 3, maxzoom: 14.5, filter: cls("city"),
      layout: { "text-field": name, "text-font": B, "text-size": lin(3, 11, 8, 14.5, 12, 19), "text-max-width": 8, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
      paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 1.6 } },
    { id: "place-state", type: "symbol", source: "omt", "source-layer": "place", minzoom: 4, maxzoom: 8, filter: cls("state", "province"),
      layout: { "text-field": name, "text-font": R, "text-size": lin(4, 10, 8, 13), "text-transform": "uppercase", "text-letter-spacing": 0.1, "text-max-width": 8 },
      paint: { "text-color": p.labelMinor, "text-halo-color": p.halo, "text-halo-width": 1.2 } },
    { id: "place-country", type: "symbol", source: "omt", "source-layer": "place", maxzoom: 7, filter: cls("country"),
      layout: { "text-field": name, "text-font": B, "text-size": lin(1, 10, 6, 15), "text-max-width": 7 }, paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 1.6 } },
    // ---------------------------------------------------------------- la station choisie, puis les rames en mouvement (Labo)
    // V14 (UX-31) : l'icône touchée grossit ; sans icône (carte en secours, lieu sans ligne), l'ancien rond
    { id: "qh-sel-i", type: "symbol", source: "qh-sel", filter: ["has", "icon"],
      layout: { "icon-image": ["get", "icon"], "icon-size": SEL_SIZE, "icon-allow-overlap": true, "icon-ignore-placement": true } },
    ...ringLayers("qh-sel", "qh-sel-ring", SEL_SIZE, 0, {}),
    { id: "qh-sel", type: "circle", source: "qh-sel", filter: ["!", ["has", "icon"]],
      paint: { "circle-radius": lin(10, 8, 15, 11, 18, 13), "circle-color": ["coalesce", ["get", "color"], "#0A84FF"], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 4 } },
    { id: "qh-mov-halo", type: "circle", source: "qh-mov", paint: { "circle-radius": lin(10, 9, 16, 16), "circle-color": ["get", "color"], "circle-opacity": 0.22 } },
    { id: "qh-mov", type: "circle", source: "qh-mov",
      paint: { "circle-radius": lin(10, 5, 16, 8.5), "circle-color": ["get", "color"], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": lin(10, 2, 16, 3) } },
  ];
  // V11 (fluidité) : les grandes stations de l'appli absentes du réseau ont leur petite source (« qh-netx ») et les mêmes
  // couches : quand elles changent après un geste, le réseau entier (près de 1 Mo pour Paris) n'est plus renvoyé
  for (const id of ["qh-st", "qh-hub", "qh-st-i", "qh-hub-i", "qh-st-name", "qh-hub-name"]) {
    const i = layers.findIndex((l) => l.id === id);
    if (i >= 0) layers.splice(i + 1, 0, { ...layers[i], id: `${id}-x`, source: "qh-netx" } as Layer);
  }

  const esriDark = isDarkMap(o.type, o.dark);
  return {
    version: 8,
    name: `quaidheure-${o.type}`,
    glyphs: GLYPHS,
    light: { anchor: "viewport", color: "#ffffff", intensity: darkBase ? 0.14 : 0.22, position: [1.4, 210, 35] },
    sources: {
      omt: { type: "vector", url: OMT_URL, attribution: ATTRIBUTION.vector },
      sat: { type: "raster", tiles: [SAT_TILES], tileSize: 256, maxzoom: 19, bounds: SAT_BOUNDS, attribution: "© IGN" },
      esri: { type: "raster", tiles: [ESRI(esriDark, "Base")], tileSize: 256, maxzoom: 16 },
      "esri-ref": { type: "raster", tiles: [ESRI(esriDark, "Reference")], tileSize: 256, maxzoom: 16 },
      "qh-net": { type: "geojson", data: EMPTY, tolerance: 0.3, buffer: 64 },
      "qh-netx": { type: "geojson", data: EMPTY, tolerance: 0.3, buffer: 64 },
      "qh-pole": { type: "geojson", data: EMPTY },
      "qh-netbus": { type: "geojson", data: EMPTY, tolerance: 0.4, buffer: 64 },
      "qh-shape": { type: "geojson", data: EMPTY },
      "qh-bus": { type: "geojson", data: EMPTY, cluster: true, clusterRadius: 34, clusterMaxZoom: 14 },
      "qh-velib": { type: "geojson", data: EMPTY },
      "qh-sel": { type: "geojson", data: EMPTY },
      "qh-mov": { type: "geojson", data: EMPTY },
      "qh-rames": { type: "geojson", data: EMPTY, buffer: 32, tolerance: 0.2 },
      "qh-veil": { type: "geojson", data: EMPTY },
    },
    layers,
  };
}
