package expo.modules.appicon

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL

// Réveil du téléphone → réveil de l'objet, comme l'agenda : Android prévient dès que le prochain réveil de l'appli
// Horloge change (ajouté, modifié, éteint, sonné). Même appli fermée, on envoie aussitôt l'heure au serveur
// (POST /devices/{id}/phone_alarm), qui cale le réveil « Téléphone » de l'objet dessus.
// L'appli confie l'adresse du serveur, le code de l'objet et le PIN (setTileConfig) et l'accord (setAlarmFollow).
class PhoneAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (action != AlarmManager.ACTION_NEXT_ALARM_CLOCK_CHANGED && action != Intent.ACTION_BOOT_COMPLETED &&
      action != Intent.ACTION_MY_PACKAGE_REPLACED && action != Intent.ACTION_TIME_CHANGED && action != Intent.ACTION_TIMEZONE_CHANGED
    ) return
    val pending = goAsync()
    Thread {
      try {
        send(context.applicationContext, false)
      } finally {
        pending.finish()
      }
    }.start()
  }

  companion object {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("quai_tile", Context.MODE_PRIVATE)

    fun nextAlarm(ctx: Context): Long {
      val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      return am.nextAlarmClock?.triggerTime ?: -1L
    }

    // force : renvoyer même si l'heure n'a pas changé depuis le dernier envoi (« Synchroniser maintenant »)
    fun send(ctx: Context, force: Boolean): Boolean {
      val p = prefs(ctx)
      if (!p.getBoolean("follow_alarm", false)) return false
      val api = p.getString("api", null) ?: return false
      val id = p.getString("device", null) ?: return false
      val pin = p.getString("pin", null)
      val at = nextAlarm(ctx)
      if (!force && p.getLong("alarm_sent", -2L) == at) return true
      val body = if (at > 0) "{\"at\":$at}" else "{\"at\":null}"
      var ok = false
      // le serveur gratuit peut dormir : deux essais
      for (attempt in 0..1) {
        try {
          val c = URL("$api/devices/$id/phone_alarm").openConnection() as HttpURLConnection
          c.requestMethod = "POST"
          c.doOutput = true
          c.connectTimeout = 15_000
          c.readTimeout = 45_000
          c.setRequestProperty("Content-Type", "application/json")
          if (!pin.isNullOrEmpty()) c.setRequestProperty("X-Pin", pin)
          c.outputStream.use { it.write(body.toByteArray()) }
          ok = c.responseCode in 200..299
          c.disconnect()
        } catch (e: Exception) {
          ok = false
        }
        if (ok) break
        try { Thread.sleep(5_000) } catch (e: InterruptedException) {}
      }
      if (ok) p.edit().putLong("alarm_sent", at).putLong("alarm_synced", System.currentTimeMillis()).apply()
      return ok
    }
  }
}
