// V13 (fluidité de la carte) : le moteur de carte choisi au lancement de l'appli, OpenGL ou Vulkan. L'APK porte les deux
// (org.maplibre.gl:android-sdk-vulkan-opengl, réglé dans app.json) ; MapLibre garde le premier choix pour toute la vie
// du processus : on le fait donc dès le démarrage de l'application (MainApplication.onCreate), avant toute carte, selon
// le réglage gardé par l'appli (Labo › Moteur de la carte). Voir modules/app-icon (MapBackend.kt).
// V14 (NET-02) : au même endroit, le contrôle régulier de la connexion (NetKeep.kt), avant la première demande.
const { withMainApplication } = require("expo/config-plugins");

module.exports = function withMapBackend(config) {
  return withMainApplication(config, (c) => {
    const src = c.modResults.contents;
    if (src.includes("MapBackend.init")) return c;
    const call = "    expo.modules.appicon.MapBackend.init(this) // V13 : le moteur de la carte (OpenGL ou Vulkan), avant toute carte\n" +
      "    expo.modules.appicon.NetKeep.init(this) // V14 (NET-02) : le contrôle régulier de la connexion\n";
    if (/super\.onCreate\(\)\n/.test(src)) c.modResults.contents = src.replace(/(super\.onCreate\(\)\n)/, `$1${call}`);
    else throw new Error("map-backend : super.onCreate() introuvable dans MainApplication");
    return c;
  });
};
