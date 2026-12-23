// Le pont entre l'appli et la page de la carte (9.0, 10.0) : l'appli envoie le style (type de carte, détail,
// interrupteurs, thème), les arrêts, la sélection, votre position, l'épingle, les « va là », un tracé à montrer et, plus
// tard, les rames en mouvement ; la carte renvoie sa vue, les touchers et « prête ». Les envois faits avant que la carte
// soit prête sont gardés et rejoués ; une seule copie de chaque état est envoyée (rien ne repart s'il n'a pas changé).
// 10.0 : changer de thème ou de calques ne recharge plus la page (le style est comparé dans la page, src/map/mapHtml.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BACKEND, Line, MapStop } from "@/src/api";
import { pageHtml, styleMessage } from "@/src/map/page";
import { useTheme } from "@/src/theme";
import type { Detail, MapType, Show } from "@/src/map/style";
import type { RamesFeed } from "@/src/map/rames";

export { styleMessage } from "@/src/map/page";

export type LatLon = { lat: number; lon: number };
export type Region = { center: LatLon; zoom: number; radiusM: number };
/** Un arrêt connu de l'appli (/map/stops) : les arrêts de bus vont dans la couche regroupée, les stations complètent
 *  celles que le serveur envoie avec les tracés. */
export type VectorStop = { id: string; lat: number; lon: number; name: string; color: string; big: boolean; hub?: boolean; modes: string; /** V14 (UX-31) : un pôle, les couleurs de son anneau */ ring?: string[]; idf?: boolean };
/** Une station touchée sur la carte : ce que la carte sait d'elle (les lignes viennent du serveur avec les tracés). */
export type TappedStop = { id: string; name: string; lat: number; lon: number; lines: Line[]; drawn?: LatLon };
/** V10 : ce que la page de la carte a trouvé autour de la vue (voir onNear). */
export type NearStops = { lat: number; lon: number; covered: boolean; list: MapStop[] | null };
/** Les choix du bouton Calques. */
// V11 suite, point 4 : `hide` — les lignes dont on cache le tracé (« mode:CODE ») ; `rames` — les lignes dont on montre les
// rames en direct (absent : toutes)
export type MapLook = { type: MapType; detail: Detail; show: Show; hide?: string[]; rames?: string[] | null; streets?: boolean; b3d?: boolean; only?: string[]; stopsOf?: string[] };
/** Une rame en mouvement (Labo, pas encore activé) : un point posé sur le tracé d'une ligne (« line:IDFM:C01382 »),
 *  à une position (il se colle au tracé) ou à une fraction du parcours (0 → 1), qui glisse jusque-là en `ms`. */
// 10.0 (Labo) : st + back + dest — à « back » mètres en amont de la station « st », à l'opposé du terminus « dest »
export type MovingTrain = { id: string; line: string; color: string; p?: LatLon; frac?: number; ms?: number; label?: string; st?: LatLon; back?: number; dest?: string };
export type RamesView = { feed: RamesFeed; skew: number; sel: string | null; follow: boolean; ride: boolean; line: string | null };
export type VectorMapHandle = {
  flyTo: (p: LatLon, zoom?: number) => void;
  region: () => Region;
  /** V14 (23/12) : posée là tout de suite, sans vol (pendant que le voile d'ouverture la cache) */
  jumpTo?: (p: LatLon, zoom?: number) => void;
  /** V12 (point 1) : une photo de la carte telle qu'elle est dessinée (un fichier sur le téléphone), si le moteur sait la faire */
  snap?: () => Promise<string | null>;
  /** V13 (banc d'essai de la fluidité) : un déplacement animé, zoom de la carte elle-même (sans le +1 de l'appli) */
  easeTo?: (o: { lat: number; lon: number; zoom: number; ms: number }) => void;
  /** V13 (Position, idée A) : tourner la carte vers un cap (0 = nord), autour d'un point si donné */
  rotateTo?: (bearing: number, at?: LatLon) => void;
};
/** V13 : le banc d'essai de la fluidité règle la carte lui-même (sans toucher aux réglages du Labo) */
export type MapBench = { lite?: boolean; noBase?: boolean; noApp?: boolean; texture?: boolean; ourBase?: boolean };
export type VectorMapProps = {
  initial: LatLon;
  initialZoom: number;
  dark: boolean;
  lang: string;
  look: MapLook;
  /** V14 : la hauteur cachée en bas de la carte (une feuille par-dessus) : la mention © OpenStreetMap remonte au-dessus */
  attrBottom?: number;
  /** les photos de l'IGN couvrent-elles la vue ? (sinon « Satellite » montre le fond Plans) */
  satHere?: boolean;
  stops: VectorStop[];
  /** `hide` : la hauteur cachée par la fiche en bas ; la carte se décale si la station serait dessous */
  // name : pour poser le rond de la station choisie sur la station dessinée le long du tracé
  selected: (LatLon & { color?: string; hide?: number; hl?: string[]; name?: string; exact?: boolean; icon?: string; ring?: string[] }) | null;
  me: LatLon | null;
  pin: LatLon | null;
  pinColor?: string;
  /** un tracé à montrer (un trajet : lignes, marche en pointillés avec `walk: 1`) */
  shape?: object | null;
  /** les rames en mouvement (Labo) : non utilisé pour l'instant */
  trains?: MovingTrain[];
  /** V11 suite (point 15) : les rames en direct (serveur) et ce que la carte en fait : la rame choisie (entourée), suivie
   *  (la carte reste centrée dessus), vue de l'intérieur (caméra derrière elle), la ligne isolée, la carte inclinée */
  rames?: RamesView | null;
  onRamePress?: (id: string) => void;
  /** V11 suite (« Sous la ville ») : les lignes à leur profondeur ; `k` 0 (à la rue) → 1 (vraie profondeur) */
  depth?: { k: number; hideStreets: boolean } | null;
  /** la carte inclinée (bouton 3D) */
  tilt?: boolean;
  /** V13 (Réglages › Carte) : tourner la carte avec deux doigts */
  rotate?: boolean;
  onRegion?: (r: Region) => void;
  /** V10 : les arrêts autour de la vue, trouvés par la page dans le fichier de la région gardé sur le téléphone
   *  (src/map/stopsRules.ts). `covered` : le fichier couvre tous les réseaux du lieu ; `list` nul : pas de fichier ici. */
  onNear?: (n: NearStops) => void;
  onStopPress?: (id: string, st: TappedStop | null) => void;
  onPress?: (at: LatLon) => void;
  onLongPress?: (at: LatLon) => void;
  onGesture?: () => void;
  onReady?: () => void;
  onFull?: () => void; // V14 (MAP-08 bis) : toutes les tuiles de la vue sont dessinées
  onFail?: (why: string) => void;
  /** V13 : le banc d'essai (compte les images, et choisit fond, nos couches et affichage) */
  bench?: MapBench | null;
  testID?: string;
};

/** La page de la carte, avec le style du moment (écrite une seule fois par carte ouverte). */
export function firstMapHtml(p: VectorMapProps, web: boolean) {
  return pageHtml({ initial: p.initial, initialZoom: p.initialZoom, look: p.look, dark: p.dark, lang: p.lang, satHere: p.satHere }, `${BACKEND}/api`, web);
}

export function useMapBridge(p: VectorMapProps, send: (json: string) => void) {
  const [ready, setReady] = useState(false);
  const reg = useRef<Region>({ center: p.initial, zoom: p.initialZoom, radiusM: 800 });
  const cb = useRef(p);
  cb.current = p;
  const sendRef = useRef(send);
  sendRef.current = send;
  const out = useCallback((m: object) => sendRef.current(JSON.stringify(m)), []);

  const receive = useCallback((raw: string) => {
    let m: any;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const c = cb.current;
    if (m.type === "ready") {
      setReady(true);
      c.onReady?.();
    } else if (m.type === "region") {
      reg.current = { center: { lat: m.lat, lon: m.lon }, zoom: m.zoom, radiusM: Math.min(m.radius, 60000) };
      c.onRegion?.(reg.current);
    } else if (m.type === "near") {
      c.onNear?.({ lat: Number(m.lat), lon: Number(m.lon), covered: !!m.covered, list: Array.isArray(m.list) ? m.list : null });
    } else if (m.type === "stop") c.onStopPress?.(m.id, m.st ?? null);
    else if (m.type === "press") c.onPress?.({ lat: m.lat, lon: m.lon });
    else if (m.type === "long") c.onLongPress?.({ lat: m.lat, lon: m.lon });
    else if (m.type === "gesture") c.onGesture?.();
    else if (m.type === "error") c.onFail?.(String(m.why || "error"));
  }, []);

  // V11 (Q04) : la couleur de l'appli (Apparence › Couleur, ou celle de l'icône) pour la position, la station choisie
  const accent = useTheme().colors.brandPrimary;
  useEffect(() => {
    if (ready) sendRef.current(JSON.stringify({ type: "acc", c: accent }));
  }, [ready, accent]);

  // chaque état part quand il change ; le premier style est déjà dans la page (rien à renvoyer tant qu'il est le même)
  const styleJson = useMemo(
    () => JSON.stringify(styleMessage({ look: p.look, dark: p.dark, lang: p.lang, satHere: p.satHere })),
    [p.look, p.dark, p.lang, p.satHere],
  );
  const firstStyle = useRef(styleJson);
  useEffect(() => {
    if (ready && styleJson !== firstStyle.current) {
      firstStyle.current = "";
      sendRef.current(styleJson);
    }
  }, [ready, styleJson]);
  const stopsJson = useMemo(() => JSON.stringify(p.stops.map((s) => ({ ...s, lat: +s.lat.toFixed(6), lon: +s.lon.toFixed(6) }))), [p.stops]);
  useEffect(() => {
    if (ready) sendRef.current(`{"type":"stops","list":${stopsJson}}`);
  }, [ready, stopsJson]);
  const selJson = JSON.stringify(p.selected ?? null);
  useEffect(() => {
    if (ready) sendRef.current(`{"type":"sel","p":${selJson},"color":${JSON.stringify(p.selected?.color ?? null)},"hide":${p.selected?.hide ?? 0},"hl":${JSON.stringify(p.selected?.hl ?? null)},"icon":${JSON.stringify(p.selected?.icon ?? null)},"ring":${JSON.stringify(p.selected?.ring ?? [])}}`);
  }, [ready, selJson, p.selected?.color]);
  const meJson = JSON.stringify(p.me ?? null);
  useEffect(() => {
    if (ready) sendRef.current(`{"type":"me","p":${meJson}}`);
  }, [ready, meJson]);
  const pinJson = JSON.stringify(p.pin ?? null);
  useEffect(() => {
    if (ready) out({ type: "pin", p: p.pin, color: p.pinColor });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pinJson, p.pinColor, out]);
  useEffect(() => {
    if (ready && p.shape !== undefined) out({ type: "shape", data: p.shape });
  }, [ready, p.shape, out]);
  useEffect(() => {
    if (ready && p.trains) out({ type: "mov", list: p.trains });
  }, [ready, p.trains, out]);

  const pending = useRef<{ p: LatLon; zoom?: number } | null>(null);
  useEffect(() => {
    if (ready && pending.current) {
      out({ type: "fly", ...pending.current });
      pending.current = null;
    }
  }, [ready, out]);
  const handle = useMemo<VectorMapHandle>(
    () => ({
      flyTo: (pt, zoom) => {
        if (!ready) pending.current = { p: pt, zoom };
        else out({ type: "fly", p: pt, zoom });
      },
      region: () => reg.current,
    }),
    [ready, out],
  );
  return { ready, receive, handle };
}
