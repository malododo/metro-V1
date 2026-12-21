#!/usr/bin/env node
// 10.0 — Les réglages sont rangés en DEUX endroits, sans doublon :
//   - Réglages de l'écran (app/mon-ecran.tsx) : ce que fait l'objet ;
//   - Réglages du téléphone (app/settings.tsx) : l'appli et ce téléphone.
// Ce test (node scripts/check-settings.js, sans dépendance) échoue si :
//   1. une même page est listée des deux côtés (les liens « Régler dans… », testID « elsewhere-… », ne comptent pas) ;
//   2. une entrée de la recherche (src/settingsIndex.ts) est rangée du mauvais côté ;
//   3. un lien des réglages ou de la recherche mène à une page qui n'existe pas (app/…).
// Les lignes des composants partagés (AppearanceRow, IconRow… de src/components/AppRows.tsx) sont suivies aussi.
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const SIDES = { ecran: "app/mon-ecran.tsx", telephone: "app/settings.tsx" };
const LABEL = { ecran: "Réglages de l’écran", telephone: "Réglages du téléphone" };
const errors = [];

// « /reglages/planning?from=ecran » → « /reglages/planning »
const pageOf = (p) => p.split("?")[0].replace(/\/+$/, "") || "/";

// Les liens d'un bout de code : router.push("…"), go("…"), to="…", chacun rattaché au testID qui le précède
function links(src) {
  const out = [];
  const re = /testID=(?:"([^"]+)"|\{`([^`]+)`\})|(?:router\.(?:push|replace)|go)\(\s*["'`]([^"'`$]+)["'`]|\bto=["']([^"']+)["']/g;
  let id = "";
  for (const m of src.matchAll(re)) {
    if (m[1] || m[2]) id = m[1] || m[2];
    else out.push({ id, to: m[3] || m[4] });
  }
  return out;
}

// Les lignes venues de src/components/AppRows.tsx (<AppearanceRow />…) : leurs liens comptent pour la page qui les pose
function sharedRows(src) {
  const kit = read("src/components/AppRows.tsx");
  const out = [];
  for (const m of src.matchAll(/<([A-Z]\w*Row)\b/g)) {
    const start = kit.indexOf(`export function ${m[1]}(`);
    if (start < 0) continue;
    const next = kit.indexOf("\nexport ", start + 1);
    out.push(...links(kit.slice(start, next < 0 ? undefined : next)));
  }
  return out;
}

// Une page de l'appli existe-t-elle ? (« /reglages/aide » → app/reglages/aide.tsx)
function pageExists(p) {
  const base = path.join(ROOT, "app", pageOf(p));
  return [".tsx", ".ts", "/index.tsx", "/index.ts"].some((ext) => fs.existsSync(base + ext));
}

// 1. chaque côté et ses pages
const listed = { ecran: new Map(), telephone: new Map() };
for (const [side, file] of Object.entries(SIDES)) {
  const src = read(file);
  for (const l of [...links(src), ...sharedRows(src)]) {
    if (!l.to.startsWith("/")) continue;
    if (!pageExists(l.to)) errors.push(`${file} : « ${l.to} » (${l.id || "sans testID"}) mène à une page qui n’existe pas`);
    if (l.id.startsWith("elsewhere-")) continue; // un lien vers l'autre côté, pas une copie
    listed[side].set(pageOf(l.to), l.id);
  }
}
// Les deux endroits se répondent : chacun a un lien « elsewhere- » vers l'autre, ce n'est pas un doublon
listed.ecran.delete("/settings");
listed.telephone.delete("/mon-ecran");
for (const [page, id] of listed.ecran) {
  if (listed.telephone.has(page)) errors.push(`« ${page} » est listée des deux côtés : ${SIDES.ecran} (${id}) et ${SIDES.telephone} (${listed.telephone.get(page)}). Gardez-la d’un seul côté, et un lien « Régler dans… » (testID « elsewhere-… ») de l’autre.`);
}

// 2. et 3. la recherche : chaque entrée du bon côté, vers une page qui existe
const index = read("src/settingsIndex.ts");
let n = 0;
for (const m of index.matchAll(/\bE\(\s*"(ecran|telephone)",\s*"([^"]*)",\s*"([^"]*)",\s*"[^"]*",\s*[\w.]+,\s*"([^"]+)"/g)) {
  n++;
  const [, side, , label, go] = m;
  const page = pageOf(go);
  if (!pageExists(go)) errors.push(`src/settingsIndex.ts : « ${label} » mène à « ${go} », une page qui n’existe pas`);
  const other = side === "ecran" ? "telephone" : "ecran";
  if (listed[other].has(page) && !listed[side].has(page)) errors.push(`src/settingsIndex.ts : « ${label} » est rangé dans ${LABEL[side]}, mais sa page « ${page} » est listée dans ${LABEL[other]}`);
}
if (!n) errors.push("src/settingsIndex.ts : aucune entrée lue (le format de E(…) a changé ?)");

if (errors.length) {
  console.error(`check-settings : ${errors.length} problème(s)\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log(`check-settings : ok — ${listed.ecran.size} pages dans ${LABEL.ecran}, ${listed.telephone.size} dans ${LABEL.telephone}, ${n} entrées de recherche, aucun doublon.`);
