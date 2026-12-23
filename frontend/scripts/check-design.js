#!/usr/bin/env node
// V14 (DS-03 à DS-05) : le design reste mesurable. Ce test (node scripts/check-design.js, sans dépendance) échoue si une
// page écrit une taille de texte, un arrondi ou une couleur en dur au lieu de prendre ceux du thème (src/theme.ts) :
//   · fs : huit tailles (11, 13, 15, 17, 20, 24, 28, 34) ; les chiffres géants (38 et plus) sont libres ;
//   · radii : carte 22, tuile 16, petite case 12, rond ; les pastilles de moins de 9 points sont libres ;
//   · ink : une couleur de la liste ne s'écrit plus en dur, et une couleur nouvelle (hors liste) est refusée.
// Les dessins à l'échelle (l'objet, vignettes, widgets, illustrations, site) gardent leurs mesures.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const DRAWN = /(Eink|StyleThumb|LayoutThumb|MiniMap|WidgetPreviews|\/widget\/|NewsArt|ClockFaces|NativeMap|\/site\/|banc-carte|FpsMeter|\/reference|TileMap|LinePlan|WalnutFrame|labo-serveur|developpeur|VectorMap|TimeRangeDial)/;
const KNOWN = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "couleurs.json"), "utf8")));
const theme = fs.readFileSync(path.join(ROOT, "src/theme.ts"), "utf8");
const INK = new Map([...theme.slice(theme.indexOf("export const ink"), theme.indexOf("export const fs")).matchAll(/(\w+): "(#[0-9A-F]{6})"/g)].map((m) => [m[2], m[1]]));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, out);
    else if (e.name.endsWith(".tsx")) out.push(rel);
  }
  return out;
}
const errors = [];
let pages = 0;
for (const f of [...walk("app"), ...walk("src")]) {
  if (DRAWN.test(`/${f}`)) continue;
  pages++;
  fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((line, i) => {
    const at = `${f}:${i + 1}`;
    for (const m of line.matchAll(/(?<![A-Za-z])fontSize: ([\d.]+)\b(?! ?[*+/])/g)) if (+m[1] >= 9.5 && +m[1] < 38) errors.push(`${at} : taille de texte ${m[1]} en dur (fs.…)`);
    for (const m of line.matchAll(/border(?:(?:Top|Bottom)(?:Left|Right))?Radius: ([\d.]+)\b(?! ?[*+/])/g)) if (+m[1] >= 9 && !/(?:width|height): (?:[12]\d|3[0-3])\b/i.test(line)) errors.push(`${at} : arrondi ${m[1]} en dur (radii.…)`);
    for (const m of line.matchAll(/"(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})"/g)) {
      const c = (m[1].length === 4 ? `#${[...m[1].slice(1)].map((x) => x + x).join("")}` : m[1]).toUpperCase();
      if (KNOWN.has(`${f} ${c}`)) continue;
      errors.push(`${at} : couleur ${m[1]} en dur (${INK.has(c) ? `ink.${INK.get(c)}` : "l’ajouter au thème"})`);
    }
  });
}
// V14 (23/12) : expo-router embarque sa propre copie de react-native-screens ; en charger une deuxième empêche l'appli de s'ouvrir
for (const f of [...walk("src"), ...walk("app")]) if (/from "react-native-screens"/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))) errors.push(`${f} : « react-native-screens » ne s'importe pas (l'appli ne s'ouvre plus)`);
if (errors.length) {
  console.error(`check-design : ${errors.length} mesure(s) hors du thème :\n  - ${errors.slice(0, 40).join("\n  - ")}`);
  process.exitCode = 1;
} else console.log(`check-design : ok — ${pages} fichiers, 8 tailles, 3 arrondis et ${INK.size} couleurs fixes.`);
