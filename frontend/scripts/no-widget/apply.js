// Retire le widget Android (si sa bibliothèque ne compile pas avec cette version de React Native) :
// l'appli reste complète, seul le widget de l'écran d'accueil manque.
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "../..");
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
delete pkg.dependencies["react-native-android-widget"];
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
const appPath = path.join(root, "app.json");
const app = JSON.parse(fs.readFileSync(appPath, "utf8"));
app.expo.plugins = app.expo.plugins.filter((p) => (Array.isArray(p) ? p[0] : p) !== "react-native-android-widget");
fs.writeFileSync(appPath, JSON.stringify(app, null, 2) + "\n");
for (const f of ["handler.tsx", "QuaiWidget.tsx"]) fs.rmSync(path.join(root, "src/widget", f), { force: true });
for (const f of ["index.ts", "register.ts"]) fs.copyFileSync(path.join(__dirname, f), path.join(root, "src/widget", f));
console.log("Widget retiré : l'APK sera compilé sans lui.");
