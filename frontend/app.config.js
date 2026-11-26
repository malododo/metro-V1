// V10, point 8 bis : les mises à jour de l'appli sans réinstaller d'APK (expo-updates). Tout le reste est dans app.json.
// Elles ne sont branchées que quand GitHub compile l'APK ou publie une mise à jour, avec les trois choses nécessaires :
//   - EXPO_PUBLIC_BACKEND_URL : notre serveur (variable BACKEND_URL), qui sert les mises à jour ;
//   - APP_RUNTIME : le « runtime » de l'APK (« apk-20 ») : une mise à jour ne va qu'à l'APK qui sait la lancer ;
//   - code-signing/certificate.pem : le certificat (public) du serveur, pour vérifier la signature de chaque mise à jour.
// Sinon (développement, web, tests), l'appli marche comme avant, sans mises à jour.
const fs = require("fs");
const path = require("path");

const CERT = "./code-signing/certificate.pem";

module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_WEB_BASE_PATH === "/app") {
    config = {
      ...config,
      web: { ...config.web, lang: "fr", name: "OptiGo", themeColor: "#f6f8fc" },
      experiments: { ...config.experiments, baseUrl: "/app" },
    };
  }
  const base = (process.env.EXPO_PUBLIC_BACKEND_URL || "").trim().replace(/\/+$/, "");
  const runtime = (process.env.APP_RUNTIME || "").trim();
  if (!base || !runtime || !fs.existsSync(path.join(__dirname, CERT))) return { ...config, updates: { ...(config.updates || {}), enabled: false } };
  return {
    ...config,
    runtimeVersion: runtime,
    updates: {
      url: `${base}/api/updates/manifest`,
      enabled: true,
      checkAutomatically: "NEVER", // l'appli cherche elle-même (src/appUpdates.ts), selon l'interrupteur des réglages
      fallbackToCacheTimeout: 0,
      codeSigningCertificate: CERT,
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
    },
  };
};
