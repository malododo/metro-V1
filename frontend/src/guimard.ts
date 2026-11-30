// Accueil Écran (10.5) — vert Guimard : les couleurs du bandeau, de la pilule et des tuiles du bas.
// (Maquette accueil-ecran-guimard.png, validée par Malo le 24 novembre.)
export const GUIMARD = {
  tab: "#2F5A4C", // onglet choisi de la pilule (texte blanc)
  bandTop: "#40705D", // haut du bandeau (dégradé)
  bandBottom: "#234739", // bas du bandeau
  barTab: "#E5E5EA", // onglet « Écran » choisi dans la barre du bas (texte noir)
  barTabDark: "#48484A", // idem en mode sombre (texte blanc)
  off: "#E9E9EE", // pastille éteinte des tuiles
  offDark: "#3A3A3C",
};

// V11 suite, point 8 : le bandeau de Mon écran prend la couleur de la ligne en tête de la liste (violet pour la 4, rouge
// pour le RER A), le dégradé et l'onglet choisi de la pilule aussi. Une ligne très claire (la 1 jaune, le 40 bleu ciel)
// est foncée juste assez pour que le texte blanc reste lisible (contraste d'au moins 4,5). Sans ligne : le vert Guimard.
export type BandPalette = { tab: string; bandTop: string; bandBottom: string };
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c: number[]) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
function lum(c: number[]) {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Le contraste du blanc sur cette couleur (1 à 21). */
export const whiteContrast = (c: number[]) => 1.05 / (lum(c) + 0.05);
export function lineBand(color?: string | null): BandPalette {
  if (!color || !/^#?[0-9a-f]{6}$/i.test(color)) return { tab: GUIMARD.tab, bandTop: GUIMARD.bandTop, bandBottom: GUIMARD.bandBottom };
  let c = rgb(color.startsWith("#") ? color : `#${color}`);
  for (let i = 0; i < 20 && whiteContrast(c) < 4.5; i++) c = mix(c, [0, 0, 0], 0.08);
  const top = mix(c, [255, 255, 255], 0.1);
  return { tab: hex(mix(c, [0, 0, 0], 0.08)), bandTop: hex(whiteContrast(top) >= 3.2 ? top : c), bandBottom: hex(mix(c, [0, 0, 0], 0.32)) };
}
