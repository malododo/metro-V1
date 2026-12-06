package expo.modules.appicon

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Chaque icône est un « alias » de l'activité principale déclaré dans le manifeste (icon_quai_nuit, icon_rame_bleu…).
// Changer d'icône = activer un alias et désactiver les autres. Le lanceur d'Android met l'icône à jour en quelques secondes.
class AppIconModule : Module() {
  private var savedUi = 0

  // Un réveil dans l'Horloge du téléphone (AlarmClock.ACTION_SET_ALARM). Jours : 0 = lundi … 6 = dimanche (aucun :
  // une seule fois). skipUi : posé sans ouvrir l'Horloge (10.0).
  private fun clockAlarm(ctx: android.content.Context, hour: Int, minute: Int, days: List<Int>, label: String, skipUi: Boolean): String {
    val i = android.content.Intent(android.provider.AlarmClock.ACTION_SET_ALARM)
      .putExtra(android.provider.AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
      .putExtra(android.provider.AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
      .putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, label.take(40))
      .putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, skipUi)
    if (days.isNotEmpty()) {
      val map = intArrayOf(java.util.Calendar.MONDAY, java.util.Calendar.TUESDAY, java.util.Calendar.WEDNESDAY, java.util.Calendar.THURSDAY,
        java.util.Calendar.FRIDAY, java.util.Calendar.SATURDAY, java.util.Calendar.SUNDAY)
      i.putExtra(android.provider.AlarmClock.EXTRA_DAYS, ArrayList(days.filter { it in 0..6 }.distinct().map { map[it] }))
    }
    i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
    if (i.resolveActivity(ctx.packageManager) == null) return "no_app"
    return try {
      ctx.startActivity(i)
      "ok"
    } catch (e: SecurityException) {
      "denied"
    } catch (e: android.content.ActivityNotFoundException) {
      "no_app"
    } catch (e: Exception) {
      "error"
    }
  }

  // V13 (fluidité) : l'heure de chaque image dessinée par la carte (les 4000 dernières), lue par mapFrames()
  private val frameLock = Any()
  private val frameTimes = LongArray(4000)
  private var frameHead = 0
  private var frameCount = 0
  private val watched = java.util.Collections.newSetFromMap(java.util.WeakHashMap<Any, Boolean>())

  private fun noteFrame() {
    synchronized(frameLock) {
      frameTimes[frameHead] = System.nanoTime()
      frameHead = (frameHead + 1) % frameTimes.size
      frameCount++
    }
  }

  // MapView.addOnDidFinishRenderingFrameListener, par son nom (la signature de l'écouteur change selon les versions du
  // moteur : on compte chaque appel, quels que soient ses arguments)
  private fun watchFrames(mv: Any) {
    if (watched.contains(mv)) return
    try {
      val ifc = Class.forName("org.maplibre.android.maps.MapView\$OnDidFinishRenderingFrameListener")
      val l = java.lang.reflect.Proxy.newProxyInstance(ifc.classLoader, arrayOf(ifc)) { _, m, args ->
        when (m.name) {
          "onDidFinishRenderingFrame" -> { noteFrame(); null }
          "hashCode" -> 7177
          "equals" -> (args?.getOrNull(0) === mv)
          "toString" -> "QhFrames"
          else -> null
        }
      }
      mv.javaClass.getMethod("addOnDidFinishRenderingFrameListener", ifc).invoke(mv, l)
      watched.add(mv)
    } catch (e: Throwable) {
      android.util.Log.w("QhMapTune", "compteur d'images absent : $e")
    }
  }

  private fun topRate(act: android.app.Activity): Float {
    if (android.os.Build.VERSION.SDK_INT < 30) return 0f
    return try {
      val d = act.display ?: return 0f
      val cur = d.mode
      d.supportedModes.filter { it.physicalWidth == cur.physicalWidth && it.physicalHeight == cur.physicalHeight }.maxOf { it.refreshRate }
    } catch (e: Throwable) {
      0f
    }
  }

  private fun requestTopRefresh(act: android.app.Activity) {
    if (android.os.Build.VERSION.SDK_INT < 30) return
    try {
      val d = act.display ?: return
      val cur = d.mode
      val best = d.supportedModes.filter { it.physicalWidth == cur.physicalWidth && it.physicalHeight == cur.physicalHeight }.maxByOrNull { it.refreshRate } ?: return
      val lp = act.window.attributes
      if (lp.preferredDisplayModeId != best.modeId) {
        lp.preferredDisplayModeId = best.modeId
        act.window.attributes = lp
      }
    } catch (e: Throwable) {
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AppIcon")

    Function("setIcon") { chosen: String, all: List<String> ->
      val ctx = appContext.reactContext ?: return@Function false
      val pm = ctx.packageManager
      val pkg = ctx.packageName
      // d'abord activer la nouvelle (pour qu'il y ait toujours une icône), puis éteindre les autres
      pm.setComponentEnabledSetting(ComponentName(pkg, "$pkg.icon_$chosen"), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP)
      for (name in all) {
        if (name == chosen) continue
        pm.setComponentEnabledSetting(ComponentName(pkg, "$pkg.icon_$name"), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
      }
      true
    }

    // Tuile « Pause de l'écran » : adresse du serveur, code de l'objet, code PIN (vide : aucun)
    Function("setTileConfig") { api: String, device: String, pin: String ->
      val ctx = appContext.reactContext ?: return@Function false
      ctx.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE).edit()
        .putString("api", api).putString("device", device).putString("pin", pin).apply()
      true
    }

    // V10 : plus de lecture des notifications (Google Play Protect bloque l'installation des applis qui la demandent) :
    // « En écoute » passe par Spotify et Last.fm, les mails par Gmail, côté serveur.

    // 8.0 : la marque du téléphone (Xiaomi, Redmi, POCO… bloquent les applis fermées sans « démarrage automatique »)
    Function("manufacturer") {
      android.os.Build.MANUFACTURER ?: ""
    }

    // 8.0 : ouvrir la page « Démarrage automatique » du téléphone (Xiaomi, Oppo, Vivo, Huawei…), sinon les infos de
    // l'appli : sans elle, Android n'envoie pas à l'appli fermée les changements du réveil
    Function("openAutostart") {
      val ctx = appContext.reactContext ?: return@Function false
      val tries = listOf(
        android.content.ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
        android.content.ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
        android.content.ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"),
        android.content.ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
        android.content.ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
        android.content.ComponentName("com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"),
      )
      // 9.0 : depuis Android 11, resolveActivity() ne « voit » pas l'appli Sécurité de Xiaomi (visibilité des
      // paquets) : on ouvrait toujours la page générique. On essaie donc d'ouvrir chaque écran pour de vrai.
      for (c in tries) {
        try {
          val i = android.content.Intent().setComponent(c).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(i)
          return@Function true
        } catch (e: Exception) {}
      }
      try {
        val i = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + ctx.packageName))
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(i)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Mode tableau (8.0) : l'écran du téléphone ou de la tablette reste allumé tant que la page est ouverte
    Function("keepScreenOn") { on: Boolean ->
      val act = appContext.currentActivity ?: return@Function false
      act.runOnUiThread {
        val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (on) act.window.addFlags(flag) else act.window.clearFlags(flag)
      }
      true
    }

    // Mode tableau (9.0) : l'écran reste allumé, l'appareil peut tourner (une tablette posée en paysage), les barres du
    // système s'effacent (un glissement du bord les rappelle). Tout revient comme avant en quittant.
    Function("boardMode") { on: Boolean ->
      val act = appContext.currentActivity ?: return@Function false
      act.runOnUiThread {
        val w = act.window
        val keep = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (on) w.addFlags(keep) else w.clearFlags(keep)
        try {
          act.requestedOrientation = if (on) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        } catch (_: Exception) {}
        try {
          if (android.os.Build.VERSION.SDK_INT >= 30) {
            val c = w.insetsController
            if (c != null) {
              if (on) {
                c.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                c.hide(android.view.WindowInsets.Type.systemBars())
              } else {
                c.show(android.view.WindowInsets.Type.systemBars())
              }
            }
          } else {
            val d = w.decorView
            if (on) {
              savedUi = d.systemUiVisibility
              d.systemUiVisibility = savedUi or android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
            } else {
              d.systemUiVisibility = savedUi
            }
          }
        } catch (_: Exception) {}
      }
      true
    }

    // 9.0 : l'économie de batterie (Doze, et sur Xiaomi « Économiseur de batterie ») coupe le réseau des applis
    // fermées : le réveil changé la nuit n'arrivait pas au serveur. « Sans restriction » règle ça.
    Function("batteryUnrestricted") {
      val ctx = appContext.reactContext ?: return@Function true
      try {
        val pm = ctx.getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager
        pm.isIgnoringBatteryOptimizations(ctx.packageName)
      } catch (e: Exception) {
        true
      }
    }

    Function("askBatteryUnrestricted") {
      val ctx = appContext.reactContext ?: return@Function false
      val pkg = ctx.packageName
      val tries = listOf(
        // Xiaomi, Redmi, POCO (MIUI, HyperOS) : la page « Économiseur de batterie » de l'appli
        android.content.Intent().setComponent(android.content.ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"))
          .putExtra("package_name", pkg).putExtra("package_label", "Quai d’heure"),
        android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:$pkg")),
        android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      )
      for (i in tries) {
        try {
          ctx.startActivity(i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
          return@Function true
        } catch (e: Exception) {}
      }
      false
    }

    Function("openAppSettings") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val i = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + ctx.packageName))
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(i)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Widget « Compte à rebours » : titre (« M14 · Bibliothèque »), détail, heures de passage (ms depuis 1970)
    Function("setCountdown") { title: String, sub: String, times: List<Double> ->
      val ctx = appContext.reactContext ?: return@Function false
      CountdownWidget.save(ctx, title, sub, times)
      true
    }

    // Couleur de chaque événement (celle choisie dans Google Agenda, sinon celle de son agenda)
    Function("eventColors") { ids: List<String> ->
      val ctx = appContext.reactContext ?: return@Function emptyMap<String, String>()
      val out = HashMap<String, String>()
      val clean = ids.mapNotNull { it.toLongOrNull() }.take(300)
      if (clean.isEmpty()) return@Function out
      try {
        ctx.contentResolver.query(
          android.provider.CalendarContract.Events.CONTENT_URI,
          arrayOf(android.provider.CalendarContract.Events._ID, android.provider.CalendarContract.Events.DISPLAY_COLOR),
          android.provider.CalendarContract.Events._ID + " IN (" + clean.joinToString(",") + ")", null, null
        )?.use { c ->
          while (c.moveToNext()) {
            val col = c.getInt(1)
            out[c.getLong(0).toString()] = String.format("#%06X", 0xFFFFFF and col)
          }
        }
      } catch (e: Exception) {}
      out
    }

    // Prochain réveil réglé dans l'appli Horloge du téléphone (ms depuis 1970), -1 s'il n'y en a pas
    Function("nextPhoneAlarm") {
      val ctx = appContext.reactContext ?: return@Function -1.0
      val n = PhoneAlarmReceiver.read(ctx)
      if (n.kept) n.at.toDouble() else -1.0
    }

    // 9.0 : le prochain réveil tel qu'Android le donne, l'appli qui l'a posé, et s'il est suivi (sinon pourquoi :
    // « hours » hors des heures de réveil, « ignored » appli écartée, « self » Quai d'heure, « none » aucun)
    Function("phoneAlarmInfo") {
      val ctx = appContext.reactContext ?: return@Function mapOf("at" to -1.0, "pkg" to "", "app" to "", "kept" to false, "reason" to "none")
      val n = PhoneAlarmReceiver.read(ctx)
      mapOf("at" to n.at.toDouble(), "pkg" to (n.pkg ?: ""), "app" to PhoneAlarmReceiver.appLabel(ctx, n.pkg), "kept" to n.kept, "reason" to n.reason)
    }

    // Les heures où un réveil du téléphone compte (de, à ; égales : toute la journée), et les applis écartées
    AsyncFunction("setAlarmRules") { from: Int, to: Int, ignore: List<String> ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      PhoneAlarmReceiver.prefs(ctx).edit().putInt("alarm_from", from).putInt("alarm_to", to).putStringSet("alarm_ignore", ignore.toSet()).apply()
      PhoneAlarmReceiver.send(ctx.applicationContext, true)
    }

    // Suivre le réveil du téléphone : le récepteur envoie chaque changement au serveur, même appli fermée.
    // Renvoie aussitôt l'heure actuelle (true : envoyée). À appeler hors du fil principal côté JS (AsyncFunction).
    AsyncFunction("setAlarmFollow") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val p = ctx.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE)
      p.edit().putBoolean("follow_alarm", on).remove("alarm_sent").apply()
      if (on) PhoneAlarmReceiver.send(ctx.applicationContext, true) else true
    }

    // Dernier envoi réussi du réveil du téléphone (ms depuis 1970), 0 : jamais
    Function("alarmSyncedAt") {
      val ctx = appContext.reactContext ?: return@Function 0.0
      ctx.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE).getLong("alarm_synced", 0L).toDouble()
    }

    // Créer ce réveil aussi dans l'appli Horloge du téléphone (jours : 0 = lundi … 6 = dimanche) — appli d'avant la
    // 10.0 : l'Horloge s'ouvre pour confirmer
    Function("setPhoneAlarm") { hour: Int, minute: Int, days: List<Int>, label: String ->
      val ctx = appContext.reactContext ?: return@Function false
      clockAlarm(ctx, hour, minute, days, label, false) == "ok"
    }

    // 10.0 : Quai d'heure pose le réveil dans l'Horloge du téléphone, sans l'ouvrir (EXTRA_SKIP_UI). Renvoie « ok »,
    // « no_app » (aucune appli Horloge ne répond), « denied » (refusé par le téléphone) ou « error ». L'Horloge
    // d'Android (et celle de Xiaomi) ne recrée pas un réveil identique déjà présent.
    Function("addClockAlarm") { hour: Int, minute: Int, days: List<Int>, label: String, skipUi: Boolean ->
      val ctx = appContext.reactContext ?: return@Function "error"
      clockAlarm(ctx, hour, minute, days, label, skipUi)
    }

    // 10.0 : ouvrir la liste des réveils de l'Horloge (pour en retirer un : Android ne laisse pas une appli le faire)
    Function("openClockAlarms") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        ctx.startActivity(android.content.Intent(android.provider.AlarmClock.ACTION_SHOW_ALARMS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (e: Exception) {
        false
      }
    }

    // 10.0 : le journal du récepteur (ce qui s'est passé appli fermée), en JSON
    Function("alarmJournal") {
      val ctx = appContext.reactContext ?: return@Function "[]"
      PhoneAlarmReceiver.prefs(ctx).getString("alarm_log", "[]") ?: "[]"
    }

    // 10.0 : « Démarrage automatique » de Xiaomi (MIUI, HyperOS) : « on », « off », ou « unknown » quand le téléphone ne
    // le dit pas (autres marques, ou Xiaomi qui refuse la question). Aucune permission : simple lecture.
    Function("autostartState") {
      val ctx = appContext.reactContext ?: return@Function "unknown"
      try {
        val cls = Class.forName("android.miui.AppOpsUtils")
        val m = cls.getDeclaredMethod("getApplicationAutoStart", android.content.Context::class.java, String::class.java)
        when (m.invoke(null, ctx, ctx.packageName) as Int) {
          0 -> "on"
          1 -> "off"
          else -> "unknown"
        }
      } catch (e: Throwable) {
        "unknown"
      }
    }

    // Ajouter un compte (Google…) au téléphone : ouvre l'écran d'Android
    Function("openAddAccount") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val i = android.content.Intent(android.provider.Settings.ACTION_ADD_ACCOUNT)
        i.putExtra(android.provider.Settings.EXTRA_ACCOUNT_TYPES, arrayOf("com.google"))
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(i)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Proposer d'ajouter un widget sur l'écran d'accueil (Android 8+ ; le lanceur affiche sa fenêtre)
    // name : « QuaiLignes » (widgets de l'appli, classe <paquet>.widget.<nom>) ou un nom de classe complet
    Function("pinWidget") { name: String ->
      val ctx = appContext.reactContext ?: return@Function false
      if (android.os.Build.VERSION.SDK_INT < 26) return@Function false
      try {
        val mgr = ctx.getSystemService(android.appwidget.AppWidgetManager::class.java) ?: return@Function false
        if (!mgr.isRequestPinAppWidgetSupported) return@Function false
        val cls = if (name.contains(".")) name else ctx.packageName + ".widget." + name
        mgr.requestPinAppWidget(ComponentName(ctx, cls), null, null)
      } catch (e: Exception) {
        false
      }
    }

    // V12 (point 7) : l'icône choisie suit aussi ailleurs qu'à l'écran d'accueil. La petite icône des notifications (lue
    // par expo-notifications, voir plugins/app-icons.js) et la vignette des applis récentes (TaskDescription).
    Function("syncIconExtras") { name: String, design: String, tint: String ->
      val ctx = appContext.reactContext ?: return@Function false
      val res = ctx.resources
      val pkg = ctx.packageName
      val nt = res.getIdentifier("qh_nt_$design", "drawable", pkg)
      ctx.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE).edit()
        .putString("notif_icon", if (nt != 0) "qh_nt_$design" else null).apply()
      val act = appContext.currentActivity ?: return@Function true
      val color = try { android.graphics.Color.parseColor(tint) } catch (e: Exception) { android.graphics.Color.BLACK }
      val icon = res.getIdentifier("qh_$name", "mipmap", pkg)
      val label = try { ctx.applicationInfo.loadLabel(ctx.packageManager).toString() } catch (e: Exception) { "OptiGo" }
      act.runOnUiThread {
        try {
          if (android.os.Build.VERSION.SDK_INT >= 33 && icon != 0) {
            act.setTaskDescription(android.app.ActivityManager.TaskDescription.Builder().setLabel(label).setIcon(icon).setPrimaryColor(color).build())
          } else if (android.os.Build.VERSION.SDK_INT >= 28 && icon != 0) {
            @Suppress("DEPRECATION")
            act.setTaskDescription(android.app.ActivityManager.TaskDescription(label, icon, color))
          } else {
            val bmp = if (icon != 0) android.graphics.BitmapFactory.decodeResource(res, icon) else null
            @Suppress("DEPRECATION")
            act.setTaskDescription(android.app.ActivityManager.TaskDescription(label, bmp, color))
          }
        } catch (e: Exception) {
        }
      }
      true
    }

    // V12 (point 2) : l'élan de la carte comme Google Maps. Les réglages du moteur MapLibre (UiSettings) ne sont pas
    // proposés par la bibliothèque React Native : on retrouve chaque carte affichée et on les règle directement, par leur
    // nom (si une version du moteur n'a pas un réglage, il est simplement ignoré).
    Function("tuneMaps") { baseMs: Double, threshold: Double ->
      val act = appContext.currentActivity ?: return@Function false
      act.runOnUiThread {
        try {
          val cbClass = Class.forName("org.maplibre.android.maps.OnMapReadyCallback")
          val mapViewClass = Class.forName("org.maplibre.android.maps.MapView")
          val found = ArrayList<android.view.View>()
          fun walk(v: android.view.View) {
            if (mapViewClass.isInstance(v)) found.add(v)
            if (v is android.view.ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
          }
          walk(act.window.decorView)
          // V13 (fluidité) : l'écran au plus haut rythme qu'il sait faire, à la même résolution (Xiaomi, Samsung… laissent
          // sinon la carte à 60 Hz, ou moins, pendant que le reste de l'appli tourne à 120)
          if (found.isNotEmpty()) requestTopRefresh(act)
          for (mv in found) {
            watchFrames(mv)
            if (android.os.Build.VERSION.SDK_INT >= 30) {
              fun surfaces(v: android.view.View) {
                if (v is android.view.SurfaceView) {
                  try {
                    val rate = act.display?.mode?.refreshRate ?: 120f
                    v.holder.surface.setFrameRate(maxOf(rate, topRate(act)), android.view.Surface.FRAME_RATE_COMPATIBILITY_DEFAULT)
                  } catch (e: Exception) {
                  }
                }
                if (v is android.view.ViewGroup) for (i in 0 until v.childCount) surfaces(v.getChildAt(i))
              }
              surfaces(mv)
            }
            val cb = java.lang.reflect.Proxy.newProxyInstance(cbClass.classLoader, arrayOf(cbClass)) { _, m, args ->
              if (m.name == "onMapReady" && args != null && args.isNotEmpty()) {
                try {
                  val ui = args[0]!!.javaClass.getMethod("getUiSettings").invoke(args[0])
                  fun set(name: String, type: Class<*>, value: Any) {
                    try {
                      ui.javaClass.getMethod(name, type).invoke(ui, value)
                      android.util.Log.i("QhMapTune", "$name = $value")
                    } catch (e: Exception) {
                      android.util.Log.w("QhMapTune", "$name absent")
                    }
                  }
                  set("setFlingVelocityAnimationEnabled", Boolean::class.javaPrimitiveType!!, true)
                  set("setScaleVelocityAnimationEnabled", Boolean::class.javaPrimitiveType!!, true)
                  set("setRotateVelocityAnimationEnabled", Boolean::class.javaPrimitiveType!!, true)
                  set("setFlingAnimationBaseTime", Long::class.javaPrimitiveType!!, baseMs.toLong())
                  set("setFlingThreshold", Long::class.javaPrimitiveType!!, threshold.toLong())
                } catch (e: Exception) {
                }
              }
              when (m.name) {
                "hashCode" -> System.identityHashCode(mv)
                "equals" -> (args?.getOrNull(0) === mv)
                "toString" -> "QhMapTune"
                else -> null
              }
            }
            mapViewClass.getMethod("getMapAsync", cbClass).invoke(mv, cb)
          }
        } catch (e: Exception) {
        }
      }
      true
    }

    // V13 (fluidité) : les images que le moteur de carte a vraiment dessinées depuis la dernière lecture (compteur natif :
    // les événements envoyés à l'appli pouvaient être regroupés et sous-compter). Rend [nombre, médiane, 95e centile,
    // pire intervalle en ms, rythme de l'écran en Hz] et repart de zéro.
    Function("mapFrames") {
      synchronized(frameLock) {
        val g = ArrayList<Double>()
        for (i in 1 until frameCount.coerceAtMost(frameTimes.size)) {
          val a = frameTimes[(frameHead - i - 1 + frameTimes.size) % frameTimes.size]
          val b = frameTimes[(frameHead - i + frameTimes.size) % frameTimes.size]
          if (a > 0 && b > a) g.add((b - a) / 1_000_000.0)
        }
        g.sort()
        fun q(p: Double) = if (g.isEmpty()) 0.0 else g[minOf(g.size - 1, (p * g.size).toInt())]
        val hz = if (android.os.Build.VERSION.SDK_INT >= 30) {
          try { appContext.currentActivity?.display?.mode?.refreshRate?.toDouble() ?: 0.0 } catch (e: Throwable) { 0.0 }
        } else 0.0
        val out = listOf(frameCount.toDouble(), q(0.5), q(0.95), if (g.isEmpty()) 0.0 else g.last(), hz)
        frameCount = 0
        frameHead = 0
        java.util.Arrays.fill(frameTimes, 0L)
        out
      }
    }

    // V12 (point 2) : le fond de la ville ne se télécharge qu'en Wi-Fi (un réseau sans compteur)
    Function("onWifi") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val cm = ctx.getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return@Function false
        caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) ||
          caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET) ||
          caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
      } catch (e: Exception) {
        false
      }
    }

    Function("getIcon") { all: List<String>, fallback: String ->
      val ctx = appContext.reactContext ?: return@Function fallback
      val pm = ctx.packageManager
      val pkg = ctx.packageName
      for (name in all) {
        val st = pm.getComponentEnabledSetting(ComponentName(pkg, "$pkg.icon_$name"))
        if (st == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return@Function name
      }
      fallback
    }
  }
}
