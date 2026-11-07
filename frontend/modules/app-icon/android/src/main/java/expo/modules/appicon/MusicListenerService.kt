package expo.modules.appicon

import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.net.HttpURLConnection
import java.net.URL

// « En écoute » : quand un nouveau morceau démarre dans une appli de musique du téléphone (Spotify, Deezer,
// Apple Music, YouTube Music…), son titre et son artiste partent vers l'objet, qui l'affiche un instant.
// Android ne donne la lecture en cours qu'aux applis qui ont « l'accès aux notifications » (réglé par l'utilisateur).
// Rien n'est lu dans les notifications elles-mêmes : seulement la session de lecture (titre, artiste).
class MusicListenerService : NotificationListenerService() {
  private var manager: MediaSessionManager? = null
  private val watched = mutableMapOf<String, Pair<MediaController, MediaController.Callback>>()
  private var last = ""
  private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { list -> watch(list) }

  private fun prefs() = applicationContext.getSharedPreferences("quai_tile", Context.MODE_PRIVATE)

  override fun onListenerConnected() {
    super.onListenerConnected()
    try {
      val m = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
      manager = m
      val me = ComponentName(this, MusicListenerService::class.java)
      m.addOnActiveSessionsChangedListener(sessionsListener, me)
      watch(m.getActiveSessions(me))
    } catch (e: Exception) {
    }
  }

  override fun onListenerDisconnected() {
    try {
      manager?.removeOnActiveSessionsChangedListener(sessionsListener)
    } catch (e: Exception) {
    }
    for ((_, pair) in watched) {
      try {
        pair.first.unregisterCallback(pair.second)
      } catch (e: Exception) {
      }
    }
    watched.clear()
    super.onListenerDisconnected()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {}

  override fun onNotificationRemoved(sbn: StatusBarNotification?) {}

  private fun watch(list: List<MediaController>?) {
    val now = list ?: emptyList()
    val keep = now.map { it.packageName }.toSet()
    for (pkg in watched.keys.toList()) {
      if (pkg !in keep) {
        try {
          watched[pkg]?.let { it.first.unregisterCallback(it.second) }
        } catch (e: Exception) {
        }
        watched.remove(pkg)
      }
    }
    for (c in now) {
      if (watched.containsKey(c.packageName)) continue
      val cb = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) {
          inspect(c)
        }

        override fun onPlaybackStateChanged(state: PlaybackState?) {
          inspect(c)
        }
      }
      try {
        c.registerCallback(cb)
        watched[c.packageName] = Pair(c, cb)
      } catch (e: Exception) {
      }
      inspect(c)
    }
  }

  private fun inspect(c: MediaController) {
    try {
      if (c.playbackState?.state != PlaybackState.STATE_PLAYING) return
      val md = c.metadata ?: return
      val title = md.getString(MediaMetadata.METADATA_KEY_TITLE) ?: return
      val artist = md.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: ""
      val key = "$title|$artist"
      if (key == last) return
      last = key
      send(title, artist, label(c.packageName))
    } catch (e: Exception) {
    }
  }

  private fun label(pkg: String): String =
    try {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (e: Exception) {
      ""
    }

  private fun esc(s: String): String {
    val b = StringBuilder()
    for (ch in s.take(120)) {
      when {
        ch == '"' -> b.append("\\\"")
        ch == '\\' -> b.append("\\\\")
        ch < ' ' -> b.append(' ')
        else -> b.append(ch)
      }
    }
    return b.toString()
  }

  private fun send(title: String, artist: String, app: String) {
    val p = prefs()
    if (!p.getBoolean("music", false)) return
    val api = p.getString("api", null) ?: return
    val id = p.getString("device", null) ?: return
    val pin = p.getString("pin", null)
    val body = "{\"title\":\"${esc(title)}\",\"artist\":\"${esc(artist)}\",\"app\":\"${esc(app.take(40))}\"}"
    Thread {
      try {
        val conn = URL("$api/devices/$id/now_playing").openConnection() as HttpURLConnection
        conn.requestMethod = "PUT"
        conn.doOutput = true
        conn.connectTimeout = 10_000
        conn.readTimeout = 30_000
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
        if (!pin.isNullOrEmpty()) conn.setRequestProperty("X-Pin", pin)
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        conn.responseCode
        conn.disconnect()
      } catch (e: Exception) {
      }
    }.start()
  }
}
