#!/usr/bin/env node
// V10, point 8 bis : l'empreinte de la partie « native » de l'appli (modules, permissions, plugins, version d'Expo).
// Calculée par GitHub quand il compile l'APK (gardée avec l'APK dans « Releases ») et quand il publie une mise à jour :
// si elle a changé, la mise à jour ne pourrait pas tourner dans l'APK installé, il faut un nouvel APK.
// À lancer depuis frontend/ après « yarn install », avant d'écrire .env et de toucher à app.json (même état des deux côtés).
// Affiche : {"hash":"…"}
const { execSync } = require("child_process");

async function main() {
  let fp;
  try {
    fp = require("@expo/fingerprint");
  } catch {
    // pas installé avec expo : l'outil officiel, téléchargé pour l'occasion
    const out = execSync("npx --yes @expo/fingerprint .", { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    console.log(JSON.stringify({ hash: JSON.parse(out).hash }));
    return;
  }
  const r = await fp.createFingerprintAsync(process.cwd());
  console.log(JSON.stringify({ hash: r.hash }));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
