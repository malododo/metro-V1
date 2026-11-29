package expo.modules.appicon

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar

// Réveil du téléphone → réveil de l'objet, comme l'agenda : Android prévient dès que le prochain réveil change (ajouté,
// modifié, éteint, sonné). Même appli fermée, on envoie aussitôt l'heure au serveur (POST /devices/{id}/phone_alarm),
// qui cale le réveil « Téléphone » de l'objet dessus.
//
// 9.0 — ce qui faisait sonner l'objet à la mauvaise heure : Android ne donne que LE prochain « réveil » de tout le
// téléphone, et pas seulement celui de l'Horloge : le rappel « heure du coucher » (22:00 sur beaucoup de Xiaomi), un
// agenda, une appli de sommeil passaient devant le vrai réveil du matin. Désormais :
//   • on sait quelle appli a posé ce réveil (et on écarte Quai d'heure elle-même, et les applis qu'on a écartées) ;
//   • seules les heures de réveil comptent (3 h → 13 h par défaut, réglable) ;
//   • un réveil écarté n'efface rien : on reviendra lire juste après son heure (le vrai réveil apparaît alors) ;
//   • après chaque réveil suivi, une relecture aussi (filet de sécurité si Android ne prévient pas).
// L'appli confie l'adresse du serveur, le code de l'objet et le PIN (setTileConfig) et l'accord (setAlarmFollow).
//
// 10.0 — un journal court (40 lignes, dans le téléphone) garde ce que le récepteur a fait appli fermée : ce qui l'a
// réveillé, le réveil lu (et l'appli qui l'a posé), écarté ou non et pourquoi, l'envoi au serveur réussi ou non et la
// raison. L'appli le montre dans « Diagnostic du réveil » et le joint à « Copier le journal ».
class PhoneAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (action !in ACTIONS) return
    val pending = goAsync()
    Thread {
      try {
        val ctx = context.applicationContext
        if (prefs(ctx).getBoolean("follow_alarm", false)) log(ctx, "trigger", detail = action.substringAfterLast('.'))
        send(ctx, action == RECHECK)
      } catch (e: Exception) {
      } finally {
        pending.finish()
      }
    }.start()
  }

  data class Next(val at: Long, val pkg: String?, val kept: Boolean, val reason: String)

  companion object {
    const val RECHECK = "expo.modules.appicon.ALARM_RECHECK"
    private val ACTIONS = setOf(
      AlarmManager.ACTION_NEXT_ALARM_CLOCK_CHANGED, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED, RECHECK,
    )

    fun prefs(ctx: Context) = ctx.getSharedPreferences("quai_tile", Context.MODE_PRIVATE)

    // 10.0 : une ligne de journal { t, k, at, app, r, ok, d } ; on garde les 40 dernières
    @Synchronized
    fun log(ctx: Context, kind: String, at: Long = -1L, app: String? = null, reason: String? = null, ok: Boolean? = null, detail: String? = null) {
      try {
        val p = prefs(ctx)
        val old = try { org.json.JSONArray(p.getString("alarm_log", "[]")) } catch (e: Exception) { org.json.JSONArray() }
        val o = org.json.JSONObject().put("t", System.currentTimeMillis()).put("k", kind)
        if (at > 0) o.put("at", at)
        if (!app.isNullOrEmpty()) o.put("app", app)
        if (reason != null) o.put("r", reason)
        if (ok != null) o.put("ok", ok)
        if (!detail.isNullOrEmpty()) o.put("d", detail.take(120))
        val out = org.json.JSONArray()
        val start = maxOf(0, old.length() - 39)
        for (i in start until old.length()) out.put(old.get(i))
        out.put(o)
        p.edit().putString("alarm_log", out.toString()).apply()
      } catch (e: Exception) {
      }
    }

    fun nextAlarm(ctx: Context): Long {
      val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      return am.nextAlarmClock?.triggerTime ?: -1L
    }

    // Le prochain réveil du téléphone, l'appli qui l'a posé, et s'il compte comme réveil du matin
    fun read(ctx: Context): Next {
      val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val info = am.nextAlarmClock ?: return Next(-1L, null, false, "none")
      val at = info.triggerTime
      val pkg = try { info.showIntent?.creatorPackage } catch (e: Exception) { null }
      val p = prefs(ctx)
      if (pkg != null && pkg == ctx.packageName) return Next(at, pkg, false, "self")
      val ignored = p.getStringSet("alarm_ignore", emptySet()) ?: emptySet()
      if (pkg != null && ignored.contains(pkg)) return Next(at, pkg, false, "ignored")
      // V11 — le « mauvais réveil » : Android donne le prochain réveil de TOUT le téléphone. Une appli de rappels, de
      // tâches, d'agenda ou de sport qui pose un « réveil » le matin passait devant le vrai réveil de l'Horloge. On ne
      // suit plus que les applis de réveil (Horloge, applis de sommeil…), sauf celles qu'on a choisi de suivre (« +nom »).
      if (pkg != null && !isAlarmApp(pkg) && !ignored.contains("+$pkg")) return Next(at, pkg, false, "not_clock")
      val from = p.getInt("alarm_from", 3)
      val to = p.getInt("alarm_to", 13)
      if (from != to) {
        val cal = Calendar.getInstance()
        cal.timeInMillis = at
        val h = cal.get(Calendar.HOUR_OF_DAY)
        val inside = if (from < to) (h >= from && h < to) else (h >= from || h < to)
        if (!inside) return Next(at, pkg, false, "hours")
      }
      return Next(at, pkg, true, "ok")
    }

    // Une appli de réveil ? Les horloges des fabricants (com.android.deskclock, com.google.android.deskclock,
    // com.sec.android.app.clockpackage, com.oneplus.deskclock…) et les applis de réveil ou de sommeil.
    private val ALARM_WORDS = listOf("clock", "alarm", "sleep", "wake", "reveil", "réveil", "deskclock")
    fun isAlarmApp(pkg: String): Boolean {
      val p = pkg.lowercase()
      return ALARM_WORDS.any { p.contains(it) } || p == "droom.sleepifucan"
    }

    // Le nom de l'appli (« Horloge »…), sinon son identifiant
    fun appLabel(ctx: Context, pkg: String?): String {
      if (pkg.isNullOrEmpty()) return ""
      return try {
        val pm = ctx.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
      } catch (e: Exception) {
        pkg
      }
    }

    // Relire le prochain réveil à cette heure-là (sans permission spéciale : Android peut décaler de quelques minutes)
    fun scheduleRecheck(ctx: Context, at: Long, code: Int = 4711) {
      try {
        if (at <= System.currentTimeMillis()) return
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val i = Intent(ctx, PhoneAlarmReceiver::class.java).setAction(RECHECK)
        val pi = PendingIntent.getBroadcast(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
      } catch (e: Exception) {
      }
    }

    // force : renvoyer même si rien n'a changé depuis le dernier envoi (« Synchroniser maintenant », relecture)
    fun send(ctx: Context, force: Boolean): Boolean {
      val p = prefs(ctx)
      if (!p.getBoolean("follow_alarm", false)) return false
      val api = p.getString("api", null) ?: return false
      val id = p.getString("device", null) ?: return false
      val pin = p.getString("pin", null)
      val n = read(ctx)
      val at = if (n.kept) n.at else -1L
      // un réveil écarté (heure du coucher…) cache peut-être le vrai : on relit juste après lui ; un réveil suivi : on
      // relit juste après qu'il a sonné
      if (n.at > 0) scheduleRecheck(ctx, n.at + if (n.kept) 90_000L else 60_000L)
      p.edit().putString("alarm_pkg", n.pkg ?: "").putString("alarm_reason", n.reason).putLong("alarm_seen", n.at).apply()
      val sameAsSent = p.getLong("alarm_sent", -2L) == at
      // 10.0 : journal — ce qui a été lu (et pourquoi c'est écarté), seulement quand ça change ou à la demande
      if (force || !sameAsSent) log(ctx, "read", n.at, appLabel(ctx, n.pkg), n.reason)
      if (!force && sameAsSent) return true
      val app = (n.pkg ?: "").replace("\"", "")
      // 10.0 : « by » : le serveur et le diagnostic savent que l'envoi vient d'Android, appli fermée
      val body = if (at > 0) "{\"at\":$at,\"app\":\"$app\",\"by\":\"android\"}"
                 else "{\"at\":null,\"skipped\":${if (n.at > 0) n.at else "null"},\"app\":\"$app\",\"by\":\"android\"}"
      // 9.0 : un seul essai court (Android coupe un récepteur qui travaille trop longtemps, Xiaomi encore plus vite) ;
      // si le serveur dort ou s'il n'y a pas de réseau, on repasse dans 2 min (le premier essai l'a réveillé), puis
      // 10 min, puis toutes les 30 min, jusqu'à ce que ça passe.
      var ok = false
      var why = ""
      val t0 = System.currentTimeMillis()
      try {
        val c = URL("$api/devices/$id/phone_alarm").openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.doOutput = true
        c.connectTimeout = 8_000
        c.readTimeout = 22_000
        c.setRequestProperty("Content-Type", "application/json")
        if (!pin.isNullOrEmpty()) c.setRequestProperty("X-Pin", pin)
        c.outputStream.use { it.write(body.toByteArray()) }
        val code = c.responseCode
        ok = code in 200..299
        if (!ok) why = if (code == 403) "pin" else "http $code"
        c.disconnect()
      } catch (e: java.net.SocketTimeoutException) {
        why = "timeout"
      } catch (e: java.net.UnknownHostException) {
        why = "offline"
      } catch (e: java.io.IOException) {
        why = "network"
      } catch (e: Exception) {
        why = e.javaClass.simpleName
      }
      log(ctx, "send", at, null, why.ifEmpty { null }, ok, "${System.currentTimeMillis() - t0} ms")
      if (ok) {
        p.edit().putLong("alarm_sent", at).putLong("alarm_synced", System.currentTimeMillis()).putInt("alarm_retry", 0).apply()
      } else {
        val n2 = p.getInt("alarm_retry", 0)
        p.edit().putInt("alarm_retry", n2 + 1).putLong("alarm_failed", System.currentTimeMillis()).apply()
        val wait = when (n2) { 0 -> 2 * 60_000L; 1 -> 10 * 60_000L; else -> 30 * 60_000L }
        scheduleRecheck(ctx, System.currentTimeMillis() + wait, 4712)
      }
      return ok
    }
  }
}
