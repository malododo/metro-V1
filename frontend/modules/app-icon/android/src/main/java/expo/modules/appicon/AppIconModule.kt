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
      totalFrames++
      frameTimes[frameHead] = System.nanoTime()
      frameHead = (frameHead + 1) % frameTimes.size
      frameCount++
    }
  }

  // MapView.addOnDidFinishRenderingFrameListener, par son nom (la signature de l'écouteur change selon les versions du
  // moteur : on compte chaque appel, quels que soient ses arguments)
  // V13 : ce que le réglage natif a trouvé et branché (lu par mapDiag, envoyé avec le banc d'essai)
  private val diag = java.util.concurrent.ConcurrentHashMap<String, String>()
  private var totalFrames = 0L

  private fun watchFrames(mv: Any) {
    if (watched.contains(mv)) return
    val done = ArrayList<String>()
    // chaque méthode « addOnDidFinishRenderingFrame…Listener » de la carte (le nom et les arguments de l'écouteur
    // changent selon les versions du moteur) : on compte chaque appel, quels que soient ses arguments
    val cands = mv.javaClass.methods.filter { it.name.startsWith("addOnDidFinishRenderingFrame") && it.parameterTypes.size == 1 && it.parameterTypes[0].isInterface }
    // un seul écouteur : le moteur prévient par chacun à chaque image (avec les deux, chaque image comptait deux fois) ;
    // celui avec statistiques de préférence, sinon le premier
    val pick = cands.firstOrNull { it.parameterTypes[0].simpleName.contains("Stats") } ?: cands.firstOrNull()
    for (m in listOfNotNull(pick)) {
      try {
        val ifc = m.parameterTypes[0]
        val l = java.lang.reflect.Proxy.newProxyInstance(ifc.classLoader, arrayOf(ifc)) { _, mm, args ->
          when (mm.name) {
            "hashCode" -> System.identityHashCode(mv) + 7177
            "equals" -> false
            "toString" -> "QhFrames"
            else -> {
              if (mm.name.startsWith("onDidFinishRenderingFrame")) noteFrame()
              null
            }
          }
        }
        m.invoke(mv, l)
        done.add(m.name + "(" + ifc.simpleName + ")")
      } catch (e: Throwable) {
        done.add(m.name + " ÉCHEC " + e)
      }
    }
    watched.add(mv)
    diag["frames"] = if (done.isEmpty()) "aucun écouteur d'images trouvé sur " + mv.javaClass.name else done.joinToString(", ")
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

  // ---------------------------------------------------------------- V13 : l'élan de la carte, calculé par nous
  // Le moteur MapLibre lance un seul mouvement animé au lâcher du doigt (durée fixe, courbe fixe) : il paraît saccadé
  // dès qu'une image tarde. Ici, comme Google Maps et Plans : la vitesse du doigt au lâcher, puis à chaque image de
  // l'écran (Choreographer) la carte avance de ce que cette vitesse parcourt, et la vitesse décroît en exponentielle
  // (constante TAU). On observe les touchers de la fenêtre sans en prendre aucun (Window.Callback enveloppé) ; l'élan
  // ne part que si la carte a vraiment bougé sous le doigt (pas en glissant une fiche posée dessus), avec un seul doigt.
  private var glideOn = true
  private var cacheSet = false
  // V13 : réglables depuis l'appli (setGlideParams), sans nouvel APK. TAU : la durée de la glisse (plus grand = plus loin,
  // plus doux ; Plans d'Apple ≈ 0,5 s) ; BOOST : la vitesse du doigt multipliée ; MINV / MAXV : px/s
  @Volatile private var TAU = 0.55
  @Volatile private var BOOST = 1.0
  @Volatile private var MINV = 250.0
  @Volatile private var MAXV = 16000.0
  // V13 : MODE 0 = glisse d'Apple (ralentissement exponentiel, TAU) ; 1 = glisse d'Android (OverScroller, FRICTION)
  @Volatile private var MODE = 0
  @Volatile private var FRICTION = 0.015
  private val glideMaps = java.util.WeakHashMap<android.view.View, Any>()
  private var glideMap: Any? = null
  private var glideTracker: android.view.VelocityTracker? = null
  private var glideMulti = false
  private var glideMoved = false
  private var glideCb: android.view.Choreographer.FrameCallback? = null
  private var watchedWindow: android.view.Window? = null
  // V14 (lot 12) : l'élan du zoom à deux doigts (PinchGlide.kt)
  private val pinch = PinchGlide()
  @Volatile private var pinchWanted = true

  private fun stopGlide() {
    val cb = glideCb ?: return
    android.view.Choreographer.getInstance().removeFrameCallback(cb)
    endGlide()
  }

  // V14 (lot 12) : la glisse à un doigt ne dit pas à l'appli où la carte s'arrête (elle croit être restée à l'endroit du
  // lâcher ; mesuré le 23/12). Corrigé ici, mais éteint tant que Malo ne l'a pas demandé (setGlideTells)
  @Volatile private var glideTells = false
  private var told: Any? = null
  private fun tellGlide() {
    val m = glideMap
    if (glideTells && glideCb != null && told == null && m != null) {
      told = m
      pinch.tell(m, true)
    }
  }

  private fun endGlide() {
    glideCb = null
    told?.let { pinch.tell(it, false) }
    told = null
  }

  private fun mapUnder(x: Float, y: Float): Pair<android.view.View, Any>? {
    val loc = IntArray(2)
    for ((v, m) in glideMaps) {
      if (!v.isAttachedToWindow || !v.isShown) continue
      v.getLocationOnScreen(loc)
      if (x >= loc[0] && x <= loc[0] + v.width && y >= loc[1] && y <= loc[1] + v.height) return Pair(v, m)
    }
    return null
  }

  private fun onWindowTouch(e: android.view.MotionEvent) {
    when (e.actionMasked) {
      android.view.MotionEvent.ACTION_DOWN -> {
        stopGlide()
        glideTracker?.recycle()
        glideTracker = null
        glideMulti = false
        glideMoved = false
        val hit = mapUnder(e.rawX, e.rawY)
        glideMap = hit?.second
        if (hit != null) {
          glideTracker = android.view.VelocityTracker.obtain()
          glideTracker?.addMovement(e)
        }
      }
      android.view.MotionEvent.ACTION_POINTER_DOWN -> glideMulti = true
      android.view.MotionEvent.ACTION_MOVE -> glideTracker?.addMovement(e)
      android.view.MotionEvent.ACTION_UP -> {
        val t = glideTracker ?: return
        t.addMovement(e)
        t.computeCurrentVelocity(1000, MAXV.toFloat())
        var vx = t.xVelocity.toDouble() * BOOST
        var vy = t.yVelocity.toDouble() * BOOST
        val upNanos = e.eventTime * 1_000_000L // l'heure du lâcher (même horloge que Choreographer)
        t.recycle()
        glideTracker = null
        val map = glideMap ?: return
        if (glideMulti || !glideMoved || Math.hypot(vx, vy) < MINV) return
        val scroll = try {
          map.javaClass.getMethod("scrollBy", Float::class.javaPrimitiveType!!, Float::class.javaPrimitiveType!!)
        } catch (x: Throwable) {
          return
        }
        val ch = android.view.Choreographer.getInstance()
        if (MODE == 1) {
          // V13 : la glisse d'Android (OverScroller, celle des listes et de Google Maps) : part vite puis ralentit en
          // douceur ; FRICTION plus petit = plus loin
          val sc = android.widget.OverScroller(appContext.reactContext ?: return)
          sc.setFriction(FRICTION.toFloat())
          val big = Int.MAX_VALUE / 4
          sc.fling(0, 0, vx.toInt(), vy.toInt(), -big, big, -big, big)
          var px = 0
          var py = 0
          val cbA = object : android.view.Choreographer.FrameCallback {
            override fun doFrame(now: Long) {
              if (glideCb !== this) return
              if (!sc.computeScrollOffset()) {
                endGlide()
                return
              }
              val dx = sc.currX - px
              val dy = sc.currY - py
              px = sc.currX
              py = sc.currY
              try {
                if (dx != 0 || dy != 0) scroll.invoke(map, dx.toFloat(), dy.toFloat())
              } catch (x: Throwable) {
                endGlide()
                return
              }
              if (sc.isFinished) endGlide() else ch.postFrameCallback(this)
            }
          }
          glideCb = cbA
          ch.postFrameCallback(cbA)
          return
        }
        // V13 : la glisse part dès l'image qui suit le lâcher (avant : une image sans bouger, un petit arrêt sec), avec le
        // chemin déjà parcouru depuis le lâcher
        var last = upNanos
        val tau = TAU
        val cb = object : android.view.Choreographer.FrameCallback {
          override fun doFrame(now: Long) {
            if (glideCb !== this) return
            val dt = ((now - last) / 1e9).coerceIn(0.0, 0.05)
            last = now
            val k = Math.exp(-dt / tau)
            // la distance parcourue pendant dt : l'intégrale de v·e^(-t/tau)
            val dx = vx * tau * (1 - k)
            val dy = vy * tau * (1 - k)
            vx *= k
            vy *= k
            try {
              scroll.invoke(map, dx.toFloat(), dy.toFloat())
            } catch (x: Throwable) {
              endGlide()
              return
            }
            if (Math.hypot(vx, vy) > 12.0) ch.postFrameCallback(this) else endGlide()
          }
        }
        glideCb = cb
        ch.postFrameCallback(cb)
      }
      android.view.MotionEvent.ACTION_CANCEL -> {
        glideTracker?.recycle()
        glideTracker = null
      }
    }
  }

  private fun attachGlide(act: android.app.Activity, mv: android.view.View, map: Any): Boolean {
    return try {
      // sans scrollBy, pas d'élan à nous : celui du moteur reste (exception → false)
      map.javaClass.getMethod("scrollBy", Float::class.javaPrimitiveType!!, Float::class.javaPrimitiveType!!)
      // la carte a-t-elle bougé sous le doigt ? (raison 1 = un geste ; les déplacements de l'appli ne comptent pas)
      if (!glideMaps.containsKey(mv)) {
        val ifc = Class.forName("org.maplibre.android.maps.MapLibreMap\$OnCameraMoveStartedListener")
        val l = java.lang.reflect.Proxy.newProxyInstance(ifc.classLoader, arrayOf(ifc)) { _, m, args ->
          when (m.name) {
            "onCameraMoveStarted" -> {
              if ((args?.getOrNull(0) as? Int) == 1) glideMoved = true
              null
            }
            "hashCode" -> 7178
            "equals" -> (args?.getOrNull(0) === map)
            "toString" -> "QhGlideMove"
            else -> null
          }
        }
        map.javaClass.getMethod("addOnCameraMoveStartedListener", ifc).invoke(map, l)
        glideMaps[mv] = map
      }
      val w = act.window
      if (watchedWindow !== w) {
        val orig = w.callback ?: return false
        val p = java.lang.reflect.Proxy.newProxyInstance(android.view.Window.Callback::class.java.classLoader, arrayOf(android.view.Window.Callback::class.java)) { _, m, args ->
          if (m.name == "dispatchTouchEvent" && args != null && args.isNotEmpty() && args[0] is android.view.MotionEvent) {
            val e = args[0] as android.view.MotionEvent
            // V14 (lot 12) : le pincement d'abord ; il garde pour lui le doigt en retard, et rend null pour tout le reste
            val done = pinch.touch(e, { glideMoved = true }) { x ->
              try { onWindowTouch(x) } catch (y: Throwable) {}
              try {
                (m.invoke(orig, x) as Boolean).also { tellGlide() }
              } catch (y: java.lang.reflect.InvocationTargetException) {
                throw y.targetException ?: y
              }
            }
            if (done != null) return@newProxyInstance done
            try { onWindowTouch(e) } catch (x: Throwable) {}
          }
          try {
            val r = if (args == null) m.invoke(orig) else m.invoke(orig, *args)
            if (m.name == "dispatchTouchEvent") tellGlide()
            r
          } catch (x: java.lang.reflect.InvocationTargetException) {
            throw x.targetException ?: x
          }
        } as android.view.Window.Callback
        w.callback = p
        watchedWindow = w
      }
      true
    } catch (e: Throwable) {
      android.util.Log.w("QhMapTune", "élan natif absent : $e")
      false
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
          diag["cartes"] = "${found.size} : " + found.joinToString(", ") { it.javaClass.simpleName + (if (it.isShown) "" else " (cachée)") }
          // V13 (fluidité) : l'écran au plus haut rythme qu'il sait faire, à la même résolution (Xiaomi, Samsung… laissent
          // sinon la carte à 60 Hz, ou moins, pendant que le reste de l'appli tourne à 120)
          if (found.isNotEmpty()) requestTopRefresh(act)
          // V13 : une mémoire de carte de 300 Mo (50 par défaut) : les quartiers déjà vus ne se rechargent plus
          if (found.isNotEmpty() && !cacheSet) {
            cacheSet = true
            try {
              val om = Class.forName("org.maplibre.android.offline.OfflineManager")
              val inst = om.getMethod("getInstance", android.content.Context::class.java).invoke(null, act.applicationContext)
              val cbi = Class.forName("org.maplibre.android.offline.OfflineManager\$FileSourceCallback")
              val cbp = java.lang.reflect.Proxy.newProxyInstance(cbi.classLoader, arrayOf(cbi)) { _, m, _ ->
                when (m.name) {
                  "hashCode" -> 7179
                  "equals" -> false
                  "toString" -> "QhCache"
                  else -> null
                }
              }
              om.getMethod("setMaximumAmbientCacheSize", Long::class.javaPrimitiveType!!, cbi).invoke(inst, 300L * 1024 * 1024, cbp)
              diag["mémoire"] = "300 Mo"
            } catch (e: Throwable) {
              android.util.Log.w("QhMapTune", "mémoire de carte : $e")
              diag["mémoire"] = "ÉCHEC $e"
            }
          }
          for (mv in found) {
            watchFrames(mv)
            if (android.os.Build.VERSION.SDK_INT >= 30) {
              try {
                val top = topRate(act).toInt()
                if (top > 0) mapViewClass.getMethod("setMaximumFps", Int::class.javaPrimitiveType!!).invoke(mv, top)
                diag["plafond"] = "$top i/s"
              } catch (e: Throwable) {
                diag["plafond"] = "ÉCHEC $e"
              }
            }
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
                  val map = args[0]!!
                  // V13 : les morceaux de carte voisins chargés d'avance (moins de carrés vides en glissant)
                  try {
                    map.javaClass.getMethod("setPrefetchesTiles", Boolean::class.javaPrimitiveType!!).invoke(map, true)
                    diag["préchargement"] = "oui"
                  } catch (e: Throwable) {
                    diag["préchargement"] = "ÉCHEC $e"
                  }
                  try { map.javaClass.getMethod("setPrefetchZoomDelta", Int::class.javaPrimitiveType!!).invoke(map, 4) } catch (e: Throwable) {}
                  // V13 : l'élan calculé par nous, image par image (ralentissement progressif, comme Google Maps) ; celui du
                  // moteur n'est coupé que si le nôtre a bien pu se brancher
                  val ours = glideOn && attachGlide(act, mv, map)
                  // V14 (lot 12) : l'élan du zoom, si le nôtre est là (« Ancien élan » du Labo coupe les deux)
                  if (ours) pinch.attach(mv, map)
                  diag["élan"] = if (ours) "le nôtre" else if (glideOn) "celui du moteur (le nôtre n'a pas pu se brancher)" else "celui du moteur (Labo)"
                  set("setFlingVelocityAnimationEnabled", Boolean::class.javaPrimitiveType!!, !ours)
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
            try {
              mapViewClass.getMethod("getMapAsync", cbClass).invoke(mv, cb)
            } catch (e: Throwable) {
              diag["élan"] = "réglage impossible : $e"
            }
          }
        } catch (e: Exception) {
          diag["réglage"] = "ÉCHEC $e"
        }
      }
      true
    }

    // V13 (fluidité) : les images que le moteur de carte a vraiment dessinées depuis la dernière lecture (compteur natif :
    // les événements envoyés à l'appli pouvaient être regroupés et sous-compter). Rend [nombre, médiane, 95e centile,
    // pire intervalle en ms, rythme de l'écran en Hz] et repart de zéro.
    // V13 : le rapport du réglage natif de la carte (moteur, cartes trouvées, écouteurs, élan…), pour le banc d'essai
    Function("mapDiag") {
      val hz = if (android.os.Build.VERSION.SDK_INT >= 30) {
        try { appContext.currentActivity?.display?.mode?.refreshRate?.toString() ?: "?" } catch (e: Throwable) { "?" }
      } else "?"
      val parts = ArrayList<String>()
      parts.add("moteur " + MapBackend.active + " (" + MapBackend.note + ")")
      parts.add("écran $hz Hz")
      parts.add("images vues $totalFrames")
      parts.add("pincement : " + (if (pinch.on && glideOn) "" else "éteint, ") + pinch.last)
      parts.add("connexion : " + NetKeep.note)
      for ((k, v) in diag) parts.add("$k : $v")
      parts.joinToString(" | ")
    }

    // V13 : le moteur de la carte voulu au prochain lancement (« vulkan », « opengl », « auto »)
    Function("setMapBackend") { v: String ->
      val ctx = appContext.reactContext ?: return@Function false
      MapBackend.setWanted(ctx, v)
      true
    }
    Function("mapBackend") {
      val ctx = appContext.reactContext
      listOf(MapBackend.active, if (ctx != null) MapBackend.wanted(ctx) else "?")
    }

    // V13 : l'élan calculé par nous (vrai par défaut) ; faux : celui du moteur, au prochain réglage des cartes
    Function("setGlide") { on: Boolean ->
      glideOn = on
      if (!on) stopGlide()
      pinch.on = on && pinchWanted
      true
    }

    // V14 (lot 12) : les réglages de l'élan du zoom à deux doigts (Développeur › Réglage de l'élan › Pincement) : allumé,
    // force, durée du ralentissement (s), vitesses maxi et mini (niveaux de zoom par seconde), glissement (points) à
    // partir duquel le doigt en retard reprend la carte
    Function("setPinchParams") { on: Boolean, boost: Double, tau: Double, maxV: Double, minV: Double, regrab: Double ->
      pinchWanted = on
      pinch.on = on && glideOn
      pinch.boost = boost.coerceIn(0.1, 5.0)
      pinch.tau = tau.coerceIn(0.03, 2.0)
      pinch.maxV = maxV.coerceIn(1.0, 60.0)
      pinch.minV = minV.coerceIn(0.0, 20.0)
      pinch.regrab = regrab.coerceIn(2.0, 200.0)
      true
    }

    // V13 : les réglages de l'élan, depuis l'appli (Labo › Réglage de l'élan) : durée (s), force, vitesses mini et maxi
    Function("setGlideParams") { tau: Double, boost: Double, minV: Double, maxV: Double, mode: Int, friction: Double ->
      MODE = if (mode == 1) 1 else 0
      FRICTION = friction.coerceIn(0.002, 0.05)
      TAU = tau.coerceIn(0.15, 2.0)
      BOOST = boost.coerceIn(0.5, 3.0)
      MINV = minV.coerceIn(50.0, 2000.0)
      MAXV = maxV.coerceIn(2000.0, 40000.0)
      true
    }

    // V14 (lot 12) : la glisse à un doigt dit aussi à l'appli où la carte s'arrête (éteint au départ)
    Function("setGlideTells") { on: Boolean ->
      glideTells = on
      true
    }

    // V13 : un réglage du moteur de carte par son nom, sur toutes les cartes ouvertes, pour ajuster sans nouvel APK
    // (cible « map » = MapLibreMap, « ui » = ses UiSettings, « view » = la MapView ; arguments : nombres ou booléens).
    // Rend ce qui s'est passé, carte par carte.
    Function("mapTune") { target: String, method: String, args: List<Any?> ->
      val out = ArrayList<String>()
      val act = appContext.currentActivity ?: return@Function "pas d'activité"
      val latch = java.util.concurrent.CountDownLatch(1)
      act.runOnUiThread {
        try {
          for ((v, map) in glideMaps) {
            val obj: Any? = when (target) {
              "map" -> map
              "ui" -> try { map.javaClass.getMethod("getUiSettings").invoke(map) } catch (e: Throwable) { null }
              else -> v
            }
            if (obj == null) { out.add("cible absente"); continue }
            val m = obj.javaClass.methods.firstOrNull { it.name == method && it.parameterTypes.size == args.size }
            if (m == null) { out.add("$method absent"); continue }
            val conv = args.mapIndexed { i, a ->
              val t = m.parameterTypes[i]
              when {
                a == null -> null
                t == Boolean::class.javaPrimitiveType || t == java.lang.Boolean::class.java -> (a as? Boolean) ?: (a.toString() == "true")
                t == Int::class.javaPrimitiveType || t == java.lang.Integer::class.java -> (a as Number).toInt()
                t == Long::class.javaPrimitiveType || t == java.lang.Long::class.java -> (a as Number).toLong()
                t == Float::class.javaPrimitiveType || t == java.lang.Float::class.java -> (a as Number).toFloat()
                t == Double::class.javaPrimitiveType || t == java.lang.Double::class.java -> (a as Number).toDouble()
                else -> a
              }
            }
            val r = m.invoke(obj, *conv.toTypedArray())
            out.add("ok" + (if (r != null) " → $r" else ""))
          }
        } catch (e: Throwable) {
          out.add("ÉCHEC $e")
        }
        latch.countDown()
      }
      latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
      if (out.isEmpty()) "aucune carte" else out.joinToString(" | ")
    }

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
