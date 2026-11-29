// 10.0 (Labo, « Ok Google, prochain métro ») : la réponse vient de OptiGo. Android lit res/xml/qh_shortcuts.xml :
//   - une capacité App Actions « actions.intent.OPEN_APP_FEATURE » : l'Assistant montre le widget « Prochain départ »
//     (react-native-android-widget, classe .widget.QuaiDepart) dans sa propre réponse, sans ouvrir l'appli ; s'il ne
//     sait pas montrer un widget, il ouvre la petite page « Prochain départ » (frontend://prochain) ;
//   - un raccourci statique « Prochain métro » (appui long sur l'icône) relié à cette capacité, avec ses synonymes.
// Le raccourci est déclaré sur l'activité principale et sur chaque alias d'icône (plugins/app-icons.js), qui portent le
// lanceur. Ce fichier ne fait qu'écrire des ressources : rien ne tourne tant qu'on ne dit pas « Ok Google ».
const fs = require("fs");
const path = require("path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const SHORTCUTS_META = { $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/qh_shortcuts" } };
const SYNONYMS = ["prochain métro", "prochain départ", "prochain bus", "prochain train", "prochain RER", "prochain tram", "next metro", "next departure", "next train", "next bus"];
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/'/g, "\\'");

function shortcutsXml(pkg, scheme, icon = "qh_quai_nuit") {
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <capability android:name="actions.intent.OPEN_APP_FEATURE">
    <app-widget android:identifier="qh_next_widget" android:targetClass="${pkg}.widget.QuaiDepart" android:targetPackage="${pkg}">
      <parameter android:name="feature.name" android:key="feature" android:required="true" />
    </app-widget>
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity">
      <url-template android:value="${scheme}://prochain{?feature}" />
      <parameter android:name="feature.name" android:key="feature" />
    </intent>
  </capability>
  <shortcut android:shortcutId="qh_next" android:enabled="true" android:icon="@mipmap/${icon}"
    android:shortcutShortLabel="@string/qh_next_short" android:shortcutLongLabel="@string/qh_next_long">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${pkg}" android:targetClass="${pkg}.MainActivity" android:data="${scheme}://prochain" />
    <capability-binding android:key="actions.intent.OPEN_APP_FEATURE">
      <parameter-binding android:key="feature" android:value="@array/qh_next_synonyms" />
    </capability-binding>
  </shortcut>
</shortcuts>
`;
}

const withActionFiles = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res");
      const pkg = cfg.android?.package;
      const scheme = Array.isArray(cfg.scheme) ? cfg.scheme[0] : cfg.scheme || "frontend";
      for (const dir of ["xml", "values"]) fs.mkdirSync(path.join(res, dir), { recursive: true });
      fs.writeFileSync(path.join(res, "xml", "qh_shortcuts.xml"), shortcutsXml(pkg, scheme));
      // V11 (Q04) : un fichier par icône (dessin × couleur), chacun avec sa propre image (plugins/app-icons.js)
      for (const [d, c] of require("./app-icons").variants()) fs.writeFileSync(path.join(res, "xml", `qh_shortcuts_${d}_${c}.xml`), shortcutsXml(pkg, scheme, `qh_${d}_${c}`));
      const items = SYNONYMS.map((x) => `    <item>${esc(x)}</item>`).join("\n");
      fs.writeFileSync(
        path.join(res, "values", "qh_app_actions.xml"),
        `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="qh_next_short">Prochain métro</string>\n  <string name="qh_next_long">Prochain départ</string>\n  <string-array name="qh_next_synonyms">\n${items}\n  </string-array>\n</resources>\n`,
      );
      return cfg;
    },
  ]);

const withShortcutsMeta = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const add = (el) => {
      const meta = (el["meta-data"] = el["meta-data"] || []);
      if (!meta.some((m) => m.$["android:name"] === "android.app.shortcuts")) meta.push(SHORTCUTS_META);
    };
    (app.activity || []).filter((a) => a.$["android:name"] === ".MainActivity").forEach(add);
    (app["activity-alias"] || []).forEach(add);
    return cfg;
  });

module.exports = (config) => withShortcutsMeta(withActionFiles(config));
module.exports.SHORTCUTS_META = SHORTCUTS_META;
