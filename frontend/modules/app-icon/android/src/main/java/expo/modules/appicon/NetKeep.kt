package expo.modules.appicon

import android.app.Application
import android.util.Log
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Dispatcher
import okhttp3.OkHttpClient

// V14 (lot 12, NET-02) : le contrôle régulier de la connexion. Quand le Wi-Fi saute un instant, Android garde une connexion
// morte et y renvoie toutes les demandes : l'appli restait « Hors ligne » jusqu'aux données mobiles. Toutes les 8 s, tant
// qu'une connexion est ouverte, un petit « tu es là ? » (HTTP/2) ; sans réponse avant le suivant (8 s), elle est jetée et la
// demande suivante en ouvre une neuve. Posé au démarrage (MainApplication, plugins/map-backend.js), avant la première demande.
object NetKeep {
  private const val PING_S = 8L
  @JvmStatic var note: String = "pas posé"

  @JvmStatic
  fun init(app: Application) {
    note = try {
      OkHttpClientProvider.setOkHttpClientFactory(object : OkHttpClientFactory {
        override fun createNewNetworkModuleClient(): OkHttpClient =
          OkHttpClientProvider.createClientBuilder(app).pingInterval(PING_S, TimeUnit.SECONDS).build()
      })
      "appli"
    } catch (e: Throwable) {
      "appli : ÉCHEC $e"
    }
    // les morceaux de la carte ont leur propre client, réglé comme celui de MapLibre (20 demandes à la fois)
    note += try {
      val c = OkHttpClient.Builder().dispatcher(Dispatcher().apply { maxRequestsPerHost = 20 }).pingInterval(PING_S, TimeUnit.SECONDS).build()
      Class.forName("org.maplibre.android.module.http.HttpRequestUtil").getMethod("setOkHttpClient", Call.Factory::class.java).invoke(null, c)
      " et carte, toutes les $PING_S s"
    } catch (e: Throwable) {
      ", carte : ÉCHEC $e"
    }
    Log.i("QhNet", "contrôle de la connexion : $note")
  }
}
