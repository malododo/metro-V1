// Plugin de configuration : déclare une icône par dessin, par style et par couleur (alias de l'activité principale) et
// range les images dans les ressources Android. L'icône par défaut est « rame_bleu » (V13 ; avant : « quai_nuit »).
// V12 (point 7) : deux styles, faits par scripts/make-app-icons.py comme les maquettes du PDF V12 :
//   · Classique (« quai_bleu ») : premier plan blanc (les trous laissent voir le fond) sur un fond en léger dégradé ;
//   · Signature (« quai_jaune_sig ») : fond noir en dégradé, premier plan avec son détail en couleur.
// Le dessin blanc sert aussi d'icône « à thème » d'Android 13 (monochrome) et, en silhouette, de petite icône des
// notifications : expo-notifications la lit dans les préférences de l'appli (qh_nt_<dessin>, écrite par le module
// app-icon) avant celle du manifeste — le seul endroit à retoucher dans son code, ci-dessous (withNotifIcon).
const fs = require("fs");
const path = require("path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const CLASSIC = {
  nuit: ["#2C2C2E", "#000000"], bleu: ["#4BA3FF", "#0060DF"], vert: ["#3CC97A", "#128A47"], corail: ["#FF8077", "#F0453A"],
  violet: ["#8A4FD0", "#4E1B86"], orange: ["#FFA43A", "#E46D00"], rose: ["#FF6FAE", "#D62E78"], menthe: ["#2FD3B6", "#008C76"], or: ["#D9A93A", "#9A6E08"],
};
const SIGNATURE = ["jaune", "bleu", "vert", "corail", "violet", "orange", "rose", "menthe", "or"];
const SIG_BG = ["#2C2C2E", "#000000"];
const DESIGNS = ["quai", "rame", "ticket", "ligne", "pastille", "depart"];
const DEFAULT = "rame_bleu"; // V13 : la rame, en bleu classique, par défaut (avant : quai_nuit)
// [dessin, couleur] ; la couleur d'une icône Signature finit par « _sig » (le nom complet : `${dessin}_${couleur}`)
function variants() {
  const out = [];
  for (const d of DESIGNS) {
    for (const c of Object.keys(CLASSIC)) if (c !== "or" || d === "ticket") out.push([d, c]);
    for (const c of SIGNATURE) if (c !== "or" || d === "ticket") out.push([d, `${c}_sig`]);
  }
  return out;
}
const bgXml = ([top, bot]) => `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item><shape android:shape="rectangle"><gradient android:angle="270" android:startColor="${top}" android:endColor="${bot}"/></shape></item>
  <item><shape android:shape="rectangle"><gradient android:angle="270" android:startColor="#1AFFFFFF" android:centerColor="#00FFFFFF" android:endColor="#00FFFFFF"/></shape></item>
</layer-list>
`;

const withIconFiles = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res");
      const src = path.join(cfg.modRequest.projectRoot, "assets", "app-icons");
      for (const dir of ["mipmap-anydpi-v26", "mipmap-xxxhdpi", "drawable-nodpi", "drawable-xxxhdpi", "drawable"]) fs.mkdirSync(path.join(res, dir), { recursive: true });
      const copy = (from, to) => {
        const f = path.join(src, from);
        if (!fs.existsSync(f)) throw new Error(`plugins/app-icons : image manquante ${from} (lancer scripts/make-app-icons.py)`);
        fs.copyFileSync(f, to);
      };
      for (const d of DESIGNS) {
        copy(`fg_${d}.png`, path.join(res, "drawable-nodpi", `qh_fg_${d}.png`));
        copy(`nt_${d}.png`, path.join(res, "drawable-xxxhdpi", `qh_nt_${d}.png`));
      }
      for (const [c, cols] of Object.entries(CLASSIC)) fs.writeFileSync(path.join(res, "drawable", `qh_bg_${c}.xml`), bgXml(cols));
      fs.writeFileSync(path.join(res, "drawable", "qh_bg_sig.xml"), bgXml(SIG_BG));
      for (const [d, c] of variants()) {
        const name = `${d}_${c}`;
        const sig = c.endsWith("_sig");
        const fg = sig ? `qh_fgs_${d}_${c.replace(/_sig$/, "")}` : `qh_fg_${d}`;
        if (sig) copy(`fgs_${d}_${c.replace(/_sig$/, "")}.png`, path.join(res, "drawable-nodpi", `${fg}.png`));
        copy(`leg_${name}.png`, path.join(res, "mipmap-xxxhdpi", `qh_${name}.png`));
        fs.writeFileSync(
          path.join(res, "mipmap-anydpi-v26", `qh_${name}.xml`),
          `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@drawable/${sig ? "qh_bg_sig" : `qh_bg_${c}`}"/>\n  <foreground android:drawable="@drawable/${fg}"/>\n  <monochrome android:drawable="@drawable/qh_fg_${d}"/>\n</adaptive-icon>\n`,
        );
      }
      return cfg;
    },
  ]);

// expo-notifications prend la petite icône dans le manifeste (une seule, fixe). On lui fait d'abord lire celle de
// l'icône choisie (préférence « notif_icon » écrite par le module app-icon) ; sans elle, rien ne change.
const withNotifIcon = (config) =>
  withDangerousMod(config, [
    "android",
    async (cfg) => {
      let dir;
      try {
        dir = path.dirname(require.resolve("expo-notifications/package.json", { paths: [cfg.modRequest.projectRoot] }));
      } catch {
        return cfg; // pas d'expo-notifications : rien à faire
      }
      const f = path.join(dir, "android", "src", "main", "java", "expo", "modules", "notifications", "notifications", "presentation", "builders", "ExpoNotificationBuilder.kt");
      if (!fs.existsSync(f)) throw new Error("plugins/app-icons : ExpoNotificationBuilder.kt introuvable (expo-notifications a changé)");
      let s = fs.readFileSync(f, "utf8");
      if (s.includes("QH_NOTIF_ICON")) return cfg;
      const re = /(protected open val icon: Int[\s\S]*?get\(\) \{\n)/;
      if (!re.test(s)) throw new Error("plugins/app-icons : la petite icône d'expo-notifications n'est plus au même endroit");
      s = s.replace(
        re,
        `$1      // QH_NOTIF_ICON (OptiGo, plugins/app-icons.js) : la petite icône suit l'icône choisie dans l'appli
      try {
        val qhName = context.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE).getString("notif_icon", null)
        if (!qhName.isNullOrEmpty()) {
          val qhId = context.resources.getIdentifier(qhName, "drawable", context.packageName)
          if (qhId != 0) return qhId
        }
      } catch (e: Exception) {
      }
`,
      );
      fs.writeFileSync(f, s);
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

module.exports = (config) => withAliases(withNotifIcon(withIconFiles(config)));
module.exports.variants = variants;
