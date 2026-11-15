// 10.0 : les petits pictogrammes des widgets (météo, alerte, agenda), d'un seul trait, à la couleur du texte.
// Un widget Android n'a pas d'icônes : on les dessine en SVG (SvgWidget). Les mêmes tracés servent à l'aperçu dans
// l'appli (src/widget/Preview.tsx). Pas d'émoji : ils arrivent en couleur, et la seule couleur d'un widget est celle
// de la ligne. Dessins d'après Lucide (licence ISC), grille de 24.
export type WIcon = "sun" | "moon" | "cloud-sun" | "cloud" | "cloud-fog" | "cloud-drizzle" | "cloud-rain" | "cloud-snow" | "cloud-lightning" | "alert" | "calendar" | "sparkles";

// des chemins (« d »), et des cercles [cx, cy, r]
export const ICONS: Record<WIcon, { d: string[]; c?: [number, number, number][] }> = {
  sun: { d: ["M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"], c: [[12, 12, 4]] },
  moon: { d: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"] },
  "cloud-sun": { d: ["M12 2v2", "m4.93 4.93 1.41 1.41", "M20 12h2", "m19.07 4.93-1.41 1.41", "M15.947 12.65a4 4 0 0 0-5.925-4.128", "M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"] },
  cloud: { d: ["M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"] },
  "cloud-fog": { d: ["M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "M16 17H7", "M17 21H9"] },
  "cloud-drizzle": { d: ["M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "M8 19v1", "M8 14v1", "M16 19v1", "M16 14v1", "M12 21v1", "M12 16v1"] },
  "cloud-rain": { d: ["M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "M16 14v6", "M8 14v6", "M12 16v6"] },
  "cloud-snow": { d: ["M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242", "M8 15h.01", "M8 19h.01", "M12 17h.01", "M12 21h.01", "M16 15h.01", "M16 19h.01"] },
  "cloud-lightning": { d: ["M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973", "m13 12-3 5h4l-3 5"] },
  alert: { d: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"] },
  calendar: { d: ["M8 2v4", "M16 2v4", "M3 10h18"], c: [] },
  sparkles: { d: ["M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"] },
};

/** Le SVG d'une icône, prêt pour SvgWidget (trait de 2, bouts ronds, à la couleur donnée). */
export function iconSvg(name: WIcon, color: string, size = 24): string {
  const ic = ICONS[name] ?? ICONS.cloud;
  const paths = ic.d.map((d) => `<path d="${d}"/>`).join("");
  const circles = (ic.c ?? []).map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join("");
  const rect = name === "calendar" ? `<rect width="18" height="18" x="3" y="4" rx="2"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${rect}${paths}${circles}</svg>`;
}

/** Code météo OMM (celui d'Open-Meteo et du serveur) → pictogramme ; la nuit, un ciel clair est une lune. */
export function weatherIcon(code: number | null | undefined, night = false): WIcon {
  const c = code ?? 3;
  if (c === 0 || c === 1) return night ? "moon" : "sun";
  if (c === 2) return night ? "cloud" : "cloud-sun";
  if (c === 3) return "cloud";
  if (c === 45 || c === 48) return "cloud-fog";
  if (c >= 51 && c <= 57) return "cloud-drizzle";
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return "cloud-rain";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "cloud-snow";
  if (c >= 95) return "cloud-lightning";
  return "cloud";
}
