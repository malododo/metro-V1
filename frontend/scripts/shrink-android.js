// APK plus léger (5.0) : après `expo prebuild`, avant la compilation. R8 retire le code Java/Kotlin inutilisé et les
// ressources que rien n'utilise (activé par -Pandroid.enableMinifyInReleaseBuilds / ...ShrinkResources...). Par
// prudence, tout ce qui peut être appelé par réflexion (modules Expo, React Native, widget Android, nos services) est
// gardé tel quel : seules les grosses bibliothèques Google/AndroidX/Kotlin sont élaguées.
const fs = require("fs");
const path = require("path");

const rules = path.join(__dirname, "..", "android", "app", "proguard-rules.pro");
const KEEP = `
# --- OptiGo 5.0 : gardés en entier (réflexion, JNI, manifeste)
-keep class expo.modules.** { *; }
# V13 : le moteur de carte garde ses noms (le réglage de la carte, l'élan, le compteur d'images et la mémoire de carte
# le règlent par réflexion, nom par nom : élagué, il ne trouvait plus rien — la carte s'appelait « km2 »)
-keep class org.maplibre.** { *; }
-keep interface org.maplibre.** { *; }
-keep class com.facebook.** { *; }
-keep class com.swmansion.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.reactnativekeyboardcontroller.** { *; }
-keep class com.reactnativeandroidwidget.** { *; }
-keep class com.horcrux.svg.** { *; }
-keep class fr.greweb.reactnativeviewshot.** { *; }
-keep class com.reactnativecommunity.** { *; }
-keep class org.reactnative.** { *; }
-keep class com.emergent.** { *; }
-keep class * extends com.facebook.react.bridge.JavaScriptModule { *; }
-keep class * extends com.facebook.react.bridge.NativeModule { *; }
-keepclassmembers class * { @com.facebook.react.uimanager.annotations.ReactProp <methods>; @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-dontwarn **
`;
if (fs.existsSync(rules)) {
  const cur = fs.readFileSync(rules, "utf8");
  if (!cur.includes("OptiGo 5.0")) fs.writeFileSync(rules, cur + KEEP);
  console.log("Règles R8 ajoutées :", rules);
} else {
  fs.writeFileSync(rules, KEEP);
  console.log("Règles R8 créées :", rules);
}
