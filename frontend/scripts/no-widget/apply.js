// Plan B de GitHub, si l'APK ne compile pas : retire les deux parties natives ajoutées à l'appli
// (le widget Android et le changement d'icône). L'appli reste complète ; seuls ces deux bonus manquent.
// 10.0 : les pages Widgets et « Créer un widget » se servent des dessins des widgets pour leurs aperçus : on garde
// src/widget/ et on remplace seulement la bibliothèque par rnaw-stub.ts (même interface, rien de natif) ; la tâche
// des widgets (handler.tsx) n'est plus branchée (register.ts vide).
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "../..");
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
delete pkg.dependencies["react-native-android-widget"];
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
const appPath = path.join(root, "app.json");
const app = JSON.parse(fs.readFileSync(appPath, "utf8"));
const drop = ["react-native-android-widget", "./plugins/app-icons"];
app.expo.plugins = app.expo.plugins.filter((p) => !drop.includes(Array.isArray(p) ? p[0] : p));
fs.writeFileSync(appPath, JSON.stringify(app, null, 2) + "\n");
const dir = path.join(root, "src/widget");
fs.rmSync(path.join(dir, "handler.tsx"), { force: true });
fs.copyFileSync(path.join(__dirname, "register.ts"), path.join(dir, "register.ts"));
fs.copyFileSync(path.join(__dirname, "rnaw-stub.ts"), path.join(dir, "rnaw-stub.ts"));
for (const f of fs.readdirSync(dir)) {
  if (!/\.tsx?$/.test(f)) continue;
  const p = path.join(dir, f);
  const src = fs.readFileSync(p, "utf8");
  const out = src.replace(/from "react-native-android-widget"/g, 'from "./rnaw-stub"');
  if (out !== src) fs.writeFileSync(p, out);
}
// module natif de l'icône : sans lui, l'appli garde l'icône d'origine (index.ts le détecte tout seul)
fs.rmSync(path.join(root, "modules/app-icon/android"), { recursive: true, force: true });
fs.rmSync(path.join(root, "modules/app-icon/expo-module.config.json"), { force: true });
console.log("Widget et changement d'icône retirés : l'APK sera compilé sans eux.");
