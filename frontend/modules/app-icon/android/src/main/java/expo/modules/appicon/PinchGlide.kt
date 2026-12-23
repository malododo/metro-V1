package expo.modules.appicon

import android.graphics.PointF
import android.util.Log
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln

// V14 (lot 12, MAP-17 à 20) : l'élan du zoom à deux doigts.
// Le moteur MapLibre prépare son élan au premier doigt levé, mais ne le lance qu'une fois le second levé, et l'oublie après
// 0,15 s ; entre-temps, le doigt qui reste pousse la carte. Ici, au premier doigt levé :
//   1. la carte reçoit « geste fini » (ACTION_CANCEL) : le doigt en retard ne la pousse plus ;
//   2. l'élan part tout de suite, autour du point qui était entre les doigts, à la vitesse du pincement ;
//   3. le doigt en retard est ignoré. S'il glisse vraiment (regrab), ou si un autre doigt se pose, l'élan s'arrête et un
//      geste neuf commence pour la carte.
// Un geste à deux doigts qui ne zoome pas (tourner, incliner, toucher à deux doigts) reste au moteur, comme avant.
// Les chiffres viennent de l'appli (setPinchParams) : ils changent sans nouvel APK.
class PinchGlide {
  @Volatile var on = true
  @Volatile var boost = 1.0 // la vitesse du pincement, multipliée
  @Volatile var tau = 0.23 // secondes : la vitesse est divisée par e à chaque tau
  @Volatile var maxV = 15.0 // niveaux de zoom par seconde
  @Volatile var minV = 1.0 // en dessous : pas d'élan
  @Volatile var regrab = 24.0 // points (dp) : au-delà, le doigt en retard reprend la carte

  /** Ce qui s'est passé au dernier lâcher (rapport du banc d'essai de la carte). */
  @Volatile var last = "aucun pincement"
  private var count = 0

  private class Target(val view: View, val map: Any) {
    val getZoom = map.javaClass.getMethod("getZoom")
    val setZoom = map.javaClass.getMethod("setZoom", Double::class.javaPrimitiveType!!, PointF::class.java, Long::class.javaPrimitiveType!!)
    val min = map.javaClass.getMethod("getMinZoomLevel")
    val max = map.javaClass.getMethod("getMaxZoomLevel")
    val ui: Any = map.javaClass.getMethod("getUiSettings").invoke(map)!!

    // le début et la fin du mouvement, dits à l'appli par le moteur lui-même : sans eux, elle garderait le zoom du lâcher
    private val dispatcher: Any? = field("cameraChangeDispatcher")
    private val transform: Any? = field("transform")
    private fun field(name: String): Any? = try {
      map.javaClass.getDeclaredField(name).apply { isAccessible = true }.get(map)
    } catch (e: Throwable) { null }
    private fun call(o: Any?, name: String, vararg a: Int) {
      if (o == null) return
      try {
        val m = o.javaClass.declaredMethods.first { it.name == name && it.parameterTypes.size == a.size }
        m.isAccessible = true
        m.invoke(o, *a.toTypedArray())
      } catch (e: Throwable) {
        Log.w(TAG, "$name : $e")
      }
    }
    val signals get() = dispatcher != null && transform != null
    fun moving() = call(dispatcher, "onCameraMoveStarted", 1) // 1 = un geste ; retire le « immobile » encore en attente
    fun idle() {
      call(transform, "invalidateCameraPosition")
      call(dispatcher, "onCameraIdle")
    }

    fun zoom() = (getZoom.invoke(map) as Number).toDouble()
    fun zoomTo(z: Double, p: PointF) { setZoom.invoke(map, z, p, 0L) }
    fun flag(name: String) = ui.javaClass.getMethod("is$name").invoke(ui) as Boolean
    fun flag(name: String, v: Boolean) { ui.javaClass.getMethod("set$name", Boolean::class.javaPrimitiveType!!).invoke(ui, v) }
  }

  private val targets = java.util.WeakHashMap<View, Target>()
  private var scaling: Target? = null // la carte que les deux doigts zooment en ce moment

  /** Se brancher sur une carte (une fois). Faux : cette version du moteur ne le permet pas, son élan reste. */
  fun attach(view: View, map: Any): Boolean {
    targets[view]?.let { if (it.map === map) return true }
    return try {
      val t = Target(view, map)
      val ifc = Class.forName("org.maplibre.android.maps.MapLibreMap\$OnScaleListener")
      val l = java.lang.reflect.Proxy.newProxyInstance(ifc.classLoader, arrayOf(ifc)) { p, m, a ->
        when (m.name) {
          "onScaleBegin" -> { scaling = t; null }
          "onScaleEnd" -> { if (scaling === t) scaling = null; null }
          "hashCode" -> System.identityHashCode(p)
          "equals" -> a?.getOrNull(0) === p
          "toString" -> "QhPinch"
          else -> null
        }
      }
      map.javaClass.getMethod("addOnScaleListener", ifc).invoke(map, l)
      targets[view] = t
      if (Log.isLoggable(TAG, Log.DEBUG)) trace(t)
      last = "branché" + if (t.signals) "" else " (sans le signal de fin)"
      Log.i(TAG, last)
      true
    } catch (e: Throwable) {
      last = "pas branché : $e"
      Log.w(TAG, last)
      false
    }
  }

  // Seulement pendant les essais (adb shell setprop log.tag.QhPinch DEBUG, avant d'ouvrir l'appli) : chaque mouvement de la
  // carte et chaque « immobile », dans le journal du téléphone. Sert à scripts/android_pinch.py.
  private fun trace(t: Target) {
    try {
      val point = t.map.javaClass.getMethod("getProjection").invoke(t.map)!!
      val geo = point.javaClass.getMethod("fromScreenLocation", PointF::class.java)
      fun say(what: String) {
        val g = geo.invoke(point, PointF(t.view.width / 2f, t.view.height / 2f))!!
        val lat = g.javaClass.getMethod("getLatitude").invoke(g)
        val lon = g.javaClass.getMethod("getLongitude").invoke(g)
        Log.d(TAG, "$what t=${android.os.SystemClock.uptimeMillis()} z=${t.zoom()} lat=$lat lon=$lon carte=${System.identityHashCode(t.view)}")
      }
      fun listen(o: Any, add: String, cls: String, what: String) {
        val ifc = Class.forName(cls)
        val l = java.lang.reflect.Proxy.newProxyInstance(ifc.classLoader, arrayOf(ifc)) { p, m, a ->
          when (m.name) {
            "hashCode" -> System.identityHashCode(p)
            "equals" -> a?.getOrNull(0) === p
            "toString" -> what
            else -> { say(what); null }
          }
        }
        o.javaClass.getMethod(add, ifc).invoke(o, l)
      }
      listen(t.view, "addOnCameraDidChangeListener", "org.maplibre.android.maps.MapView\$OnCameraDidChangeListener", "cam")
      listen(t.map, "addOnCameraIdleListener", "org.maplibre.android.maps.MapLibreMap\$OnCameraIdleListener", "immobile")
    } catch (e: Throwable) {
      Log.w(TAG, "suivi : $e")
    }
  }

  // ---------------------------------------------------------------- la vitesse du pincement
  // l'écart des deux doigts, en niveaux de zoom (log2 : deux fois plus d'écart = un niveau), à chaque relevé de l'écran
  private val tms = LongArray(N)
  private val lvl = DoubleArray(N)
  private var n = 0
  private var midX = 0f
  private var midY = 0f

  private fun note(t: Long, x0: Float, y0: Float, x1: Float, y1: Float) {
    if (n == N) {
      System.arraycopy(tms, 1, tms, 0, N - 1)
      System.arraycopy(lvl, 1, lvl, 0, N - 1)
      n--
    }
    tms[n] = t
    lvl[n] = ln(maxOf(1.0, hypot((x1 - x0).toDouble(), (y1 - y0).toDouble()))) / LN2
    n++
    midX = (x0 + x1) / 2
    midY = (y0 + y1) / 2
  }

  /** Niveaux de zoom par seconde au lâcher : la pente des derniers 80 ms (0 si les doigts étaient arrêtés). */
  private fun speed(up: Long): Double {
    if (n < 3 || up - tms[n - 1] > STILL_MS) return 0.0
    var from = n - 1
    while (from > 0 && tms[n - 1] - tms[from - 1] <= WINDOW_MS) from--
    val k = n - from
    if (k < 3 || tms[n - 1] - tms[from] < 12) return 0.0
    var st = 0.0; var sz = 0.0
    for (i in from until n) { st += (tms[i] - tms[n - 1]); sz += lvl[i] }
    st /= k; sz /= k
    var a = 0.0; var b = 0.0
    for (i in from until n) {
      val dt = (tms[i] - tms[n - 1]) - st
      a += dt * (lvl[i] - sz)
      b += dt * dt
    }
    return if (b == 0.0) 0.0 else 1000 * a / b
  }

  // ---------------------------------------------------------------- l'élan
  private var frame: Choreographer.FrameCallback? = null
  private var gliding: Target? = null

  fun stop() {
    val cb = frame ?: return
    Choreographer.getInstance().removeFrameCallback(cb)
    finish()
  }

  private fun finish() {
    val t = gliding
    frame = null
    gliding = null
    t?.idle()
  }

  private fun start(t: Target, v0: Double, upMs: Long, at: PointF) {
    val lo = (t.min.invoke(t.map) as Number).toDouble()
    val hi = (t.max.invoke(t.map) as Number).toDouble()
    val k = tau
    var v = v0
    var z = t.zoom()
    var before = upMs * 1_000_000L // l'heure du lâcher (la même horloge que Choreographer) : pas d'image arrêtée
    val ch = Choreographer.getInstance()
    val cb = object : Choreographer.FrameCallback {
      override fun doFrame(now: Long) {
        if (frame !== this) return
        try {
          // la carte a disparu, ou autre chose l'a bougée (une rame suivie, « Me localiser ») : on lui laisse la place
          if (!t.view.isAttachedToWindow || abs(t.zoom() - z) > 0.02) { finish(); return }
          // (téléphone occupé : l'élan prend un peu de retard plutôt que de sauter en avant ; il va aussi loin)
          val dt = ((now - before) / 1e9).coerceIn(0.0, 0.05)
          before = now
          val f = exp(-dt / k)
          val want = z + v * k * (1 - f) // l'intégrale de v·e^(-t/k)
          v *= f
          z = want.coerceIn(lo, hi)
          t.zoomTo(z, at)
          if (z != want || abs(v) < 0.04) finish() else ch.postFrameCallback(this)
        } catch (e: Throwable) {
          Log.w(TAG, "élan arrêté : $e")
          finish()
        }
      }
    }
    frame = cb
    gliding = t
    t.moving()
    ch.postFrameCallback(cb)
  }

  /** Dit à l'appli que la carte bouge encore (vrai), ou qu'elle s'est arrêtée (faux). Sert aussi à la glisse à un doigt. */
  fun tell(map: Any, moving: Boolean) {
    val t = targets.values.firstOrNull { it.map === map } ?: return
    if (moving) t.moving() else t.idle()
  }

  // ---------------------------------------------------------------- les doigts
  private var ignoring = false // un doigt en retard est encore posé, la carte ne le voit plus
  private var lateId = -1
  private var lateX = 0f
  private var lateY = 0f
  private var newDown = 0L // le doigt a repris la carte : un geste neuf pour elle (0 : le geste d'origine)
  private var takenX = 0f
  private var takenY = 0f
  private var takenMoved = false

  /**
   * Un toucher de la fenêtre. `send` le donne à l'écran (la carte, l'appli) et rend sa réponse.
   * Rend null si le toucher doit suivre son chemin normal, sinon la réponse à donner à Android.
   */
  fun touch(e: MotionEvent, regrabbed: () -> Unit, send: (MotionEvent) -> Boolean): Boolean? {
    val act = e.actionMasked
    if (act == MotionEvent.ACTION_DOWN) {
      stop()
      ignoring = false
      newDown = 0L
      scaling = null
      n = 0
      return null
    }
    if (ignoring) return late(e, act, regrabbed, send)
    when (act) {
      MotionEvent.ACTION_POINTER_DOWN -> n = 0
      MotionEvent.ACTION_MOVE -> if (e.pointerCount == 2) {
        for (h in 0 until e.historySize) note(e.getHistoricalEventTime(h), e.getHistoricalX(0, h), e.getHistoricalY(0, h), e.getHistoricalX(1, h), e.getHistoricalY(1, h))
        note(e.eventTime, e.getX(0), e.getY(0), e.getX(1), e.getY(1))
      }
      MotionEvent.ACTION_POINTER_UP -> {
        val t = scaling
        if (on && t != null && e.pointerCount == 2 && n > 0) return release(e, t, send)
        n = 0
      }
    }
    if (newDown == 0L) return null
    return asNew(e, act, send)
  }

  /** Le premier doigt se lève après un vrai zoom : la carte est lâchée, l'élan part. */
  private fun release(e: MotionEvent, t: Target, send: (MotionEvent) -> Boolean): Boolean {
    val v = (speed(e.eventTime) * boost).coerceIn(-maxV, maxV)
    val stay = 1 - e.actionIndex
    ignoring = true
    lateId = e.getPointerId(stay)
    lateX = e.getX(stay)
    lateY = e.getY(stay)
    n = 0
    val loc = IntArray(2)
    t.view.getLocationInWindow(loc)
    val at = try {
      t.ui.javaClass.getMethod("getFocalPoint").invoke(t.ui) as? PointF
    } catch (x: Throwable) { null } ?: PointF(midX - loc[0], midY - loc[1])
    // l'élan du moteur est coupé juste pour ce lâcher (sinon il prévoit le sien, puis annonce « immobile » en plein élan) ;
    // il reste allumé pour le reste : le zoom à un doigt et la rotation
    val names = listOf("ScaleVelocityAnimationEnabled", "RotateVelocityAnimationEnabled")
    val was = names.map { try { t.flag(it) } catch (x: Throwable) { false } }
    fun put(v: (Int) -> Boolean) = names.forEachIndexed { i, s -> try { t.flag(s, v(i)) } catch (x: Throwable) {} }
    val c = MotionEvent.obtain(if (newDown != 0L) copy(e, newDown, MotionEvent.ACTION_CANCEL) else e)
    c.action = MotionEvent.ACTION_CANCEL
    put { false }
    try {
      send(c)
    } finally {
      put { was[it] }
      c.recycle()
    }
    newDown = 0L
    scaling = null
    count++
    val go = abs(v) >= minV
    try {
      last = "$count, dernier %.1f niveaux/s%s".format(java.util.Locale.ROOT, v, if (go) "" else " (trop lent : pas d'élan)")
      Log.i(TAG, "lâcher t=${e.eventTime} v=$v z=${t.zoom()} x=${at.x} y=${at.y} élan=$go")
      // sans élan, dire tout de suite que la carte est arrêtée : après un geste coupé, le moteur ne le dit pas (l'appli
      // attendait le toucher suivant pour charger ce que la carte montre)
      if (go) start(t, v, e.eventTime, at) else t.idle()
    } catch (x: Throwable) {
      Log.w(TAG, "élan impossible : $x")
    }
    return true
  }

  /** Le doigt en retard : ignoré, sauf s'il glisse vraiment ou si un autre doigt se pose. */
  private fun late(e: MotionEvent, act: Int, regrabbed: () -> Unit, send: (MotionEvent) -> Boolean): Boolean {
    if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) {
      Log.i(TAG, "doigt en retard levé t=${e.eventTime}")
      ignoring = false
      return true
    }
    val i = e.findPointerIndex(lateId)
    if (i < 0) return true
    val second = act == MotionEvent.ACTION_POINTER_DOWN
    val far = hypot((e.getX(i) - lateX).toDouble(), (e.getY(i) - lateY).toDouble()) > regrab * density()
    if (!second && !far) return true
    stop()
    ignoring = false
    scaling = null
    n = 0
    newDown = e.eventTime
    takenX = e.getX(i)
    takenY = e.getY(i)
    takenMoved = second
    Log.i(TAG, if (second) "un autre doigt : geste neuf t=${e.eventTime}" else "le doigt reprend la carte t=${e.eventTime}")
    val d = one(e, i, newDown, MotionEvent.ACTION_DOWN)
    send(d)
    d.recycle()
    regrabbed()
    return if (second) asNew(e, act, send) else true
  }

  /** La suite d'un geste neuf : les mêmes touchers, avec leur nouvelle heure de départ (sinon Android croit à un appui long). */
  private fun asNew(e: MotionEvent, act: Int, send: (MotionEvent) -> Boolean): Boolean {
    if (act == MotionEvent.ACTION_POINTER_DOWN) takenMoved = true
    if (!takenMoved && hypot((e.x - takenX).toDouble(), (e.y - takenY).toDouble()) > 8 * density()) takenMoved = true
    // levé sans presque plus bouger : ce n'est pas un toucher sur une station
    val c = copy(e, newDown, if (act == MotionEvent.ACTION_UP && !takenMoved) MotionEvent.ACTION_CANCEL else e.action)
    if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) newDown = 0L
    return try { send(c) } finally { c.recycle() }
  }

  private fun density() = android.content.res.Resources.getSystem().displayMetrics.density

  private fun one(e: MotionEvent, i: Int, down: Long, action: Int): MotionEvent {
    val p = MotionEvent.PointerProperties().also { e.getPointerProperties(i, it) }
    val c = MotionEvent.PointerCoords().also { e.getPointerCoords(i, it) }
    return MotionEvent.obtain(down, e.eventTime, action, 1, arrayOf(p), arrayOf(c), e.metaState, e.buttonState, e.xPrecision, e.yPrecision, e.deviceId, e.edgeFlags, e.source, e.flags)
  }

  private fun copy(e: MotionEvent, down: Long, action: Int): MotionEvent {
    val k = e.pointerCount
    val p = Array(k) { i -> MotionEvent.PointerProperties().also { e.getPointerProperties(i, it) } }
    val c = Array(k) { i -> MotionEvent.PointerCoords().also { e.getPointerCoords(i, it) } }
    return MotionEvent.obtain(down, e.eventTime, action, k, p, c, e.metaState, e.buttonState, e.xPrecision, e.yPrecision, e.deviceId, e.edgeFlags, e.source, e.flags)
  }

  private companion object {
    const val TAG = "QhPinch"
    const val N = 64
    const val WINDOW_MS = 80L
    const val STILL_MS = 50L
    val LN2 = ln(2.0)
  }
}
