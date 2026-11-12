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
class PhoneAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (action !in ACTIONS) return
    val pending = goAsync()
    Thread {
      try {
        send(context.applicationContext, action == RECHECK)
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
      if (!force && p.getLong("alarm_sent", -2L) == at) return true
      val app = (n.pkg ?: "").replace("\"", "")
      val body = if (at > 0) "{\"at\":$at,\"app\":\"$app\"}" else "{\"at\":null,\"skipped\":${if (n.at > 0) n.at else "null"},\"app\":\"$app\"}"
      // 9.0 : un seul essai court (Android coupe un récepteur qui travaille trop longtemps, Xiaomi encore plus vite) ;
      // si le serveur dort ou s'il n'y a pas de réseau, on repasse dans 2 min (le premier essai l'a réveillé), puis
      // 10 min, puis toutes les 30 min, jusqu'à ce que ça passe.
      var ok = false
      try {
        val c = URL("$api/devices/$id/phone_alarm").openConnection() as HttpURLConnection
        c.requestMethod = "POST"
        c.doOutput = true
        c.connectTimeout = 8_000
        c.readTimeout = 22_000
        c.setRequestProperty("Content-Type", "application/json")
        if (!pin.isNullOrEmpty()) c.setRequestProperty("X-Pin", pin)
        c.outputStream.use { it.write(body.toByteArray()) }
        ok = c.responseCode in 200..299
        c.disconnect()
      } catch (e: Exception) {
        ok = false
      }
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
