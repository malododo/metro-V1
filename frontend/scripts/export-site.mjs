import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const output = fileURLToPath(new URL("../../app-web/", import.meta.url));
execFileSync(process.execPath, ["node_modules/expo/bin/cli", "export", "--platform", "web", "--output-dir", output], {
  cwd: project,
  stdio: "inherit",
  env: { ...process.env, EXPO_PUBLIC_WEB_BASE_PATH: "/app", EXPO_NO_TELEMETRY: "1", NODE_ENV: "production" },
});

// L'export Expo « single » utilise son gabarit HTML et ne passe pas par app/+html.tsx.
const entry = output + "index.html";
const html = readFileSync(entry, "utf8");
if (!html.includes("/app/_expo/") || !html.includes("</head>")) {
  throw new Error("L’export web ne contient pas l’entrée /app/ attendue.");
}
writeFileSync(entry, html.replace("</head>", `
<link rel="manifest" href="/app/manifest.json">
<link rel="apple-touch-icon" href="/app/apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="OptiGo">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="theme-color" content="#EBEBF0" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<title>OptiGo</title>
<style>
#root:empty::before{content:"OptiGo";position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font:700 34px/1 -apple-system,system-ui,sans-serif;letter-spacing:-.02em;color:#0A84FF;background:#EBEBF0}
@media (prefers-color-scheme:dark){#root:empty::before{background:#000}}
input:focus,textarea:focus{outline:none}
</style>
</head>`).replace(/<title>[^<]*<\/title>(?=[\s\S]*<title>)/, "").replace('<html lang="en">', '<html lang="fr">').replace("shrink-to-fit=no", "shrink-to-fit=no, viewport-fit=cover")
  .replace(/<noscript>[^<]*<\/noscript>/, '<noscript>Activez JavaScript pour ouvrir OptiGo.</noscript>'));
