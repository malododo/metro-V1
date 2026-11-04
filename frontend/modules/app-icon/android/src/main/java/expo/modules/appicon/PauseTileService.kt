package expo.modules.appicon

import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import java.net.HttpURLConnection
import java.net.URL

// Tuile du volet rapide d'Android : un toucher met l'écran Quai d'heure en pause 1 h, un autre le rallume.
// L'appli lui confie l'adresse du serveur, le code de l'objet et son code PIN (AppIconModule.setTileConfig).
class PauseTileService : TileService() {
  private fun prefs() = applicationContext.getSharedPreferences("quai_tile", Context.MODE_PRIVATE)

  override fun onStartListening() {
    super.onStartListening()
    refresh()
  }

  override fun onClick() {
    super.onClick()
    val p = prefs()
    val api = p.getString("api", null) ?: return
    val id = p.getString("device", null) ?: return
    val pin = p.getString("pin", null)
    val before = p.getLong("paused_until", 0L)
    val paused = before > System.currentTimeMillis()
    val minutes = if (paused) 0 else 60
    p.edit().putLong("paused_until", if (minutes > 0) System.currentTimeMillis() + minutes * 60_000L else 0L).apply()
    refresh()
    Thread {
      var ok = false
      try {
        val c = URL("$api/devices/$id").openConnection() as HttpURLConnection
        c.requestMethod = "PUT"
        c.doOutput = true
        c.connectTimeout = 10_000
        c.readTimeout = 20_000
        c.setRequestProperty("Content-Type", "application/json")
        if (!pin.isNullOrEmpty()) c.setRequestProperty("X-Pin", pin)
        c.outputStream.use { it.write("{\"pause_minutes\":$minutes}".toByteArray()) }
        ok = c.responseCode in 200..299
        c.disconnect()
      } catch (e: Exception) {
        ok = false
      }
      if (!ok) prefs().edit().putLong("paused_until", before).apply() // échec : on revient à l'état d'avant
      try {
        requestListeningState(applicationContext, ComponentName(applicationContext, PauseTileService::class.java))
      } catch (e: Exception) {
      }
    }.start()
  }

  private fun refresh() {
    val t = qsTile ?: return
    val p = prefs()
    val configured = p.getString("device", null) != null
    val paused = p.getLong("paused_until", 0L) > System.currentTimeMillis()
    t.state = when {
      !configured -> Tile.STATE_UNAVAILABLE
      paused -> Tile.STATE_ACTIVE
      else -> Tile.STATE_INACTIVE
    }
    t.label = "Pause de l’écran"
    if (Build.VERSION.SDK_INT >= 29) t.subtitle = if (paused) "1 h · toucher pour reprendre" else "Quai d’heure"
    t.updateTile()
  }
}
