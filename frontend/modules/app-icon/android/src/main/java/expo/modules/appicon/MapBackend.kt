package expo.modules.appicon

// V13 (fluidité de la carte) : le moteur de dessin de la carte, choisi au lancement (MainApplication.onCreate, posé par
// plugins/map-backend.js), avant que la bibliothèque de la carte n'initialise MapLibre elle-même. Le réglage vient de
// l'appli (Labo › Moteur de la carte) : « vulkan » (par défaut), « opengl », ou « auto ». Tout passe par la réflexion :
// si une version du moteur n'a pas ce choix, rien ne casse (MapLibre choisit seul).
object MapBackend {
  const val PREFS = "qh_map"
  @JvmStatic var note: String = "pas encore choisi"
  @JvmStatic var active: String = "?"

  @JvmStatic
  fun init(app: android.app.Application) {
    try {
      val want = app.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getString("backend", "vulkan") ?: "vulkan"
      val ml = Class.forName("org.maplibre.android.MapLibre")
      val m = ml.methods.firstOrNull { it.name == "getInstance" && it.parameterTypes.size == 4 && it.parameterTypes[3].isEnum }
      if (m == null) {
        note = "getInstance(4) absent (une seule variante dans l'APK ?)"
        return
      }
      val typeCls = m.parameterTypes[3]
      val tsCls = m.parameterTypes[2]
      val wanted = when (want) { "opengl" -> "OPENGL"; "auto" -> ""; else -> "VULKAN" }
      val type = if (wanted.isEmpty()) null else typeCls.enumConstants?.firstOrNull { (it as Enum<*>).name.equals(wanted, true) }
      val ts = if (tsCls.isEnum) tsCls.enumConstants?.firstOrNull { (it as Enum<*>).name.equals("MapLibre", true) } else null
      try {
        m.invoke(null, app, null, ts, type)
        note = "demandé : $want"
      } catch (e: java.lang.reflect.InvocationTargetException) {
        // ce moteur n'est pas dans l'APK, ou pas sur ce téléphone : MapLibre choisit seul
        note = "refusé ($want) : ${e.targetException}"
        m.invoke(null, app, null, ts, null)
      }
      active = try {
        val eng = typeCls.enclosingClass ?: Class.forName("org.maplibre.android.RenderingEngine")
        eng.getMethod("getCurrentType").invoke(null)?.toString() ?: "?"
      } catch (e: Throwable) {
        "inconnu ($e)"
      }
    } catch (e: Throwable) {
      note = "erreur : $e"
    }
  }

  @JvmStatic
  fun setWanted(ctx: android.content.Context, v: String) {
    ctx.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit().putString("backend", v).apply()
  }

  @JvmStatic
  fun wanted(ctx: android.content.Context): String =
    ctx.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getString("backend", "vulkan") ?: "vulkan"
}
