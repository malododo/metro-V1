#!/usr/bin/env node
// 10.0 (harmonisation) — « les mêmes icônes pour la même chose partout, une couleur par famille ».
// Ce test (node scripts/check-icons.js, sans dépendance) échoue si une même chose (le même libellé) a deux icônes ou
// deux couleurs selon l'endroit : une ligne de réglage (<Row icon="…" tint={TINT.…} label="…">), une entrée de la
// recherche des réglages (src/settingsIndex.ts) ou un raccourci de la page Téléphone (src/shortcuts.ts).
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const TINT = { blue: "#0A84FF", orange: "#FF9500", purple: "#AF52DE", red: "#FF3B30", green: "#34C759", indigo: "#5856D6", gray: "#8E8E93", teal: "#30B0C7", pink: "#FF2D55", yellow: "#FFCC00" };
const NAME = Object.fromEntries(Object.entries(TINT).map(([k, v]) => [v, k]));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
}

const seen = new Map(); // libellé → [{ icon, tint, where }]
const add = (label, icon, tint, where) => {
  const k = label.toLowerCase();
  if (!seen.has(k)) seen.set(k, []);
  seen.get(k).push({ label, icon, tint, where });
};

for (const f of [...walk("app"), ...walk("src")]) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  // une ligne de liste : l'élément JSX qui porte icon, tint et label (dans n'importe quel ordre)
  for (const m of src.matchAll(/<[A-Z]\w*\b[^<>]*?>/gs)) {
    const el = m[0];
    const icon = /\bicon="([a-z0-9-]+)"/.exec(el);
    const tint = /\btint=\{(?:TINT|C)\.(\w+)\}/.exec(el);
    const label = /\b(?:label|title)=(?:"([^"]+)"|\{t\("([^"]+)"\)\})/.exec(el);
    if (icon && tint && label) add(label[1] || label[2], icon[1], tint[1], f);
  }
  // la recherche des réglages : E("côté", "rubrique", "libellé", "icône", C.couleur, …)
  for (const m of src.matchAll(/E\("\w+", "[^"]*", "([^"]+)", "([a-z0-9-]+)", C\.(\w+)/g)) add(m[1], m[2], m[3], f);
  // les catalogues : { label: "…", …, icon: "…", tint: "#……" }
  for (const m of src.matchAll(/label: "([^"]+)",[^{}]*?icon: "([a-z0-9-]+)", tint: "(#[0-9A-F]{6})"/g)) add(m[1], m[2], NAME[m[3]] ?? m[3], f);
}

// des mots trop généraux pour désigner une seule chose (« Afficher » une batterie, un dessin… ; « Horaires » du
// serveur ou d'un message quotidien)
const GENERIC = new Set(["afficher", "horaires"]);
const errors = [];
for (const [k, list] of seen) {
  if (GENERIC.has(k)) continue;
  const kinds = new Set(list.map((x) => `${x.icon} · ${x.tint}`));
  if (kinds.size > 1) errors.push(`« ${list[0].label} » : ${list.map((x) => `${x.icon} ${x.tint} (${x.where})`).join(", ")}`);
}
if (errors.length) {
  console.error(`check-icons : ${errors.length} chose(s) avec deux icônes ou deux couleurs :\n  - ${errors.join("\n  - ")}`);
  process.exit(1);
}
console.log(`check-icons : ok — ${seen.size} libellés, chacun avec une seule icône et une seule couleur.`);
require("./check-design.js"); // V14 (DS-03 à DS-05) : et toute nouvelle taille, tout nouvel arrondi, toute nouvelle couleur en dur
