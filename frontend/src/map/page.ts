// La page de la carte telle que l'appli l'écrit (10.0) : le message « style » (le style complet de src/map/style.ts, son
// fond, l'attribution, les tracés et le Vélib' à demander) et la page de départ. Sans dépendance à l'appli (ni réseau,
// ni React) : le banc de rendu s'en sert tel quel.
import { mapHtml } from "@/src/map/mapHtml";
import { ATTRIBUTION, Detail, isDarkMap, lineModes, mapBg, mapStyle, MapType, Show } from "@/src/map/style";

export type PageLook = { type: MapType; detail: Detail; show: Show; hide?: string[]; streets?: boolean; b3d?: boolean; only?: string[]; stopsOf?: string[] };

/** Ce que la page reçoit pour un choix de calques : le style complet, son fond, l'attribution, les données à demander. */
export function styleMessage(p: { look: PageLook; dark: boolean; lang: string; satHere?: boolean }) {
  const { look } = p;
  return {
    type: "style" as const,
    style: mapStyle({ type: look.type, detail: look.detail, show: look.show, dark: p.dark, lang: p.lang, hide: look.hide, streets: look.streets, b3d: look.b3d, only: look.only, stopsOf: look.stopsOf }),
    bg: mapBg(look.type, p.dark),
    dark: isDarkMap(look.type, p.dark) || look.type === "satellite",
    attr: ATTRIBUTION,
    sat: look.type === "satellite" && p.satHere !== false,
    net: { modes: lineModes(look.show, look.detail), velib: look.show.velib },
  };
}

/** La page de départ (écrite une seule fois par carte ouverte ; ensuite tout passe par messages). */
export function pageHtml(
  p: { initial: { lat: number; lon: number }; initialZoom: number; look: PageLook; dark: boolean; lang: string; satHere?: boolean },
  api: string,
  web: boolean,
) {
  const m = styleMessage(p);
  return mapHtml({ lat: p.initial.lat, lon: p.initial.lon, zoom: p.initialZoom, style: m.style, bg: m.bg, dark: m.dark, api, attr: m.attr, sat: m.sat, net: m.net, web });
}
