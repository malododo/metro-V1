package expo.modules.appicon

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import java.util.Calendar

// Widget « Compte à rebours » : les minutes avant le prochain passage du transport principal, qui défilent toutes seules
// (un Chronometer d'Android, sans réveiller l'appli). À zéro, le widget passe au départ suivant.
// Les heures de passage sont données par l'appli à chaque chargement (setCountdown dans AppIconModule).
class CountdownWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = render(ctx)

  override fun onReceive(ctx: Context, intent: Intent) {
    super.onReceive(ctx, intent)
    if (intent.action == ACTION_TICK) render(ctx)
  }

  companion object {
    const val ACTION_TICK = "expo.modules.appicon.COUNTDOWN_TICK"
    private const val PREFS = "quai_countdown"

    fun save(ctx: Context, title: String, sub: String, times: List<Double>) {
      ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putString("title", title).putString("sub", sub)
        .putString("times", times.joinToString(",") { it.toLong().toString() }).apply()
      render(ctx)
    }

    fun render(ctx: Context) {
      val mgr = AppWidgetManager.getInstance(ctx)
      val ids = mgr.getAppWidgetIds(ComponentName(ctx, CountdownWidget::class.java))
      if (ids.isEmpty()) return
      val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val now = System.currentTimeMillis()
      val times = (p.getString("times", "") ?: "").split(",").mapNotNull { it.toLongOrNull() }.filter { it > now + 5000 }.sorted()
      val v = RemoteViews(ctx.packageName, ctx.resources.getIdentifier("qh_countdown", "layout", ctx.packageName))
      val id = { name: String -> ctx.resources.getIdentifier(name, "id", ctx.packageName) }
      v.setTextViewText(id("qh_cd_title"), p.getString("title", "Quai d’heure"))
      if (times.isEmpty()) {
        v.setViewVisibility(id("qh_cd_chrono"), View.GONE)
        v.setViewVisibility(id("qh_cd_empty"), View.VISIBLE)
        v.setTextViewText(id("qh_cd_sub"), "Ouvrez l’appli pour mettre à jour")
      } else {
        val next = times[0]
        v.setViewVisibility(id("qh_cd_chrono"), View.VISIBLE)
        v.setViewVisibility(id("qh_cd_empty"), View.GONE)
        v.setChronometer(id("qh_cd_chrono"), SystemClock.elapsedRealtime() + (next - now), null, true)
        if (Build.VERSION.SDK_INT >= 24) v.setChronometerCountDown(id("qh_cd_chrono"), true)
        val c = Calendar.getInstance()
        val after = times.drop(1).take(2).joinToString(" · ") { c.timeInMillis = it; "%d:%02d".format(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)) }
        val sub = p.getString("sub", "") ?: ""
        v.setTextViewText(id("qh_cd_sub"), listOf(sub, if (after.isNotEmpty()) "puis $after" else "").filter { it.isNotEmpty() }.joinToString(" · "))
        schedule(ctx, next + 1000)
      }
      ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
        val pi = PendingIntent.getActivity(ctx, 41, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        v.setOnClickPendingIntent(id("qh_cd_root"), pi)
      }
      mgr.updateAppWidget(ids, v)
    }

    // Au passage du métro : on redessine pour afficher le suivant
    private fun schedule(ctx: Context, at: Long) {
      val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val i = Intent(ctx, CountdownWidget::class.java).setAction(ACTION_TICK)
      val pi = PendingIntent.getBroadcast(ctx, 42, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      try {
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) am.setAndAllowWhileIdle(AlarmManager.RTC, at, pi)
        else am.setExactAndAllowWhileIdle(AlarmManager.RTC, at, pi)
      } catch (e: Exception) {
        am.set(AlarmManager.RTC, at, pi)
      }
    }
  }
}
