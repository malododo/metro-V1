package expo.modules.appicon

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Chaque icône est un « alias » de l'activité principale déclaré dans le manifeste (icon_quai_nuit, icon_rame_bleu…).
// Changer d'icône = activer un alias et désactiver les autres. Le lanceur d'Android met l'icône à jour en quelques secondes.
class AppIconModule : Module() {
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

    // « En écoute » : relayer la musique du téléphone vers l'objet (il faut aussi l'accès aux notifications)
    Function("setMusicEnabled") { on: Boolean ->
      val ctx = appContext.reactContext ?: return@Function false
      ctx.getSharedPreferences("quai_tile", android.content.Context.MODE_PRIVATE).edit().putBoolean("music", on).apply()
      true
    }

    Function("musicAccess") {
      val ctx = appContext.reactContext ?: return@Function false
      val enabled = android.provider.Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: ""
      enabled.contains(ctx.packageName)
    }

    Function("openMusicAccess") {
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val i = android.content.Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
        i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(i)
        true
      } catch (e: Exception) {
        false
      }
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
