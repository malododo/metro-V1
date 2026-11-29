// Plugin de configuration : déclare une icône par dessin et par couleur (alias de l'activité principale),
// copie les images dans les ressources Android. L'icône par défaut est « quai_nuit » (l'icône d'origine).
const fs = require("fs");
const path = require("path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const COLORS = { nuit: "#000000", bleu: "#0A84FF", vert: "#1E9E57", corail: "#FF5A4E", violet: "#62259D", orange: "#F07D00", rose: "#E8438B", menthe: "#00A88E", or: "#B8860B" };
const DESIGNS = ["quai", "rame", "ticket", "ligne", "pastille", "depart"];
const DEFAULT = "quai_nuit";
function variants() {
  const out = [];
  for (const d of DESIGNS) for (const c of Object.keys(COLORS)) if (c !== "or" || d === "ticket") out.push([d, c]);
  return out;
}

const withIconFiles = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res");
      const src = path.join(cfg.modRequest.projectRoot, "assets", "app-icons");
      for (const dir of ["mipmap-anydpi-v26", "mipmap-xxxhdpi", "drawable-nodpi", "values"]) fs.mkdirSync(path.join(res, dir), { recursive: true });
      for (const d of DESIGNS) fs.copyFileSync(path.join(src, `fg_${d}.png`), path.join(res, "drawable-nodpi", `qh_fg_${d}.png`));
      for (const [d, c] of variants()) {
        fs.copyFileSync(path.join(src, `${d}_${c}.png`), path.join(res, "mipmap-xxxhdpi", `qh_${d}_${c}.png`));
        fs.writeFileSync(
          path.join(res, "mipmap-anydpi-v26", `qh_${d}_${c}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@color/qh_bg_${c}"/>\n  <foreground android:drawable="@drawable/qh_fg_${d}"/>\n  <monochrome android:drawable="@drawable/qh_fg_${d}"/>\n</adaptive-icon>\n`,
        );
      }
      const colors = Object.entries(COLORS).map(([c, hex]) => `  <color name="qh_bg_${c}">${hex}</color>`).join("\n");
      fs.writeFileSync(path.join(res, "values", "qh_icon_colors.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${colors}\n</resources>\n`);
      return cfg;
    },
  ]);

const withAliases = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    const main = (app.activity || []).find((a) => a.$["android:name"] === ".MainActivity");
    if (!main) return cfg;
    const isLauncher = (f) => (f.action || []).some((a) => a.$["android:name"] === "android.intent.action.MAIN");
    main["intent-filter"] = (main["intent-filter"] || []).filter((f) => !isLauncher(f));
    app["activity-alias"] = variants().map(([d, c]) => ({
      $: {
        "android:name": `.icon_${d}_${c}`,
        "android:enabled": `${d}_${c}` === DEFAULT ? "true" : "false",
        "android:exported": "true",
        "android:icon": `@mipmap/qh_${d}_${c}`,
        "android:roundIcon": `@mipmap/qh_${d}_${c}`,
        "android:label": "@string/app_name",
        "android:targetActivity": ".MainActivity",
      },
      "intent-filter": [
        {
          action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
          category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }],
        },
      ],
      // 10.0 (Labo) : le raccourci « Prochain métro » et sa capacité App Actions (plugins/app-actions.js), portés par
      // le lanceur — donc par chaque alias d'icône, quel que soit l'ordre des plugins
      // V11 (Q04) : chaque icône a son propre fichier de raccourcis, pour que le raccourci montre l'icône choisie
      "meta-data": [{ $: { "android:name": "android.app.shortcuts", "android:resource": `@xml/qh_shortcuts_${d}_${c}` } }],
    }));
    return cfg;
  });

module.exports = (config) => withAliases(withIconFiles(config));
module.exports.variants = variants;
