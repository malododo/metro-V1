package expo.modules.appicon

import android.app.Notification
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
// Pour la musique, rien n'est lu dans les notifications : seulement la session de lecture (titre, artiste).
//
// « Mails sur l'écran » (5.0, si l'utilisateur l'active) : quand une appli de mail (Gmail, Outlook, Samsung Mail,
// Proton, Yahoo, Thunderbird…) affiche un nouveau mail, son expéditeur et son objet — jamais le texte du mail — partent
// vers l'objet ; quand la notification disparaît (mail lu ou effacé), il quitte l'écran. Les autres applis sont ignorées.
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

  private val mailApps = setOf(
    "com.google.android.gm", "com.microsoft.office.outlook", "com.samsung.android.email.provider", "com.android.email",
    "ch.protonmail.android", "me.proton.android.mail", "com.yahoo.mobile.client.android.mail", "com.fsck.k9",
    "net.thunderbird.android", "net.thunderbird.android.beta", "com.easilydo.mail", "com.readdle.spark", "com.edison.mail",
    "fr.laposte.lapostemobile", "com.orange.mail.fr", "com.sfr.android.sfrmail", "com.free.android.mail", "com.gmx.mobile.android.mail",
    "de.web.mobile.android.mail", "com.mail.mobile.android.mail", "ru.mail.mailapp", "com.tutanota", "de.tutao.tutanota",
    "com.zoho.mail", "com.netease.mail", "com.tencent.androidqqmail", "com.microsoft.outlooklite"
  )

  private fun mailKey(sbn: StatusBarNotification) = "${sbn.packageName}|${sbn.key}".take(118)

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    try {
      if (sbn == null || sbn.packageName !in mailApps || !prefs().getBoolean("mail", false)) return
      val n = sbn.notification ?: return
      if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return  // le résumé « 3 nouveaux messages » : déjà compté
      val ex = n.extras ?: return
      val sender = (ex.getCharSequence(Notification.EXTRA_TITLE) ?: "").toString().trim()
      var subject = (ex.getCharSequence(Notification.EXTRA_TEXT) ?: "").toString().trim()
      if (subject.contains('\n')) subject = subject.substringBefore('\n')  // seulement l'objet, pas le début du mail
      if (sender.isEmpty() && subject.isEmpty()) return
      postMail(mailKey(sbn), sender, subject, label(sbn.packageName))
    } catch (e: Exception) {
    }
  }

  override fun onNotificationRemoved(sbn: StatusBarNotification?) {
    try {
      if (sbn == null || sbn.packageName !in mailApps || !prefs().getBoolean("mail", false)) return
      request("DELETE", "mail/" + java.net.URLEncoder.encode(mailKey(sbn), "UTF-8").replace("+", "%20"), null)
    } catch (e: Exception) {
    }
  }

  private fun postMail(key: String, sender: String, subject: String, app: String) {
    val body = "{\"key\":\"${esc(key)}\",\"sender\":\"${esc(sender)}\",\"subject\":\"${esc(subject)}\",\"app\":\"${esc(app.take(40))}\"}"
    request("POST", "mail", body)
  }

  private fun request(method: String, path: String, body: String?) {
    val p = prefs()
    val api = p.getString("api", null) ?: return
    val id = p.getString("device", null) ?: return
    val pin = p.getString("pin", null)
    Thread {
      try {
        val conn = URL("$api/devices/$id/$path").openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 10_000
        conn.readTimeout = 30_000
        if (!pin.isNullOrEmpty()) conn.setRequestProperty("X-Pin", pin)
        if (body != null) {
          conn.doOutput = true
          conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
          conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        }
        conn.responseCode
        conn.disconnect()
      } catch (e: Exception) {
      }
    }.start()
  }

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
