import "@/src/perf"; // V14 (PERF-01) : l'heure d'ouverture de l'appli, lue en tout premier
import { DUR, EASE } from "@/src/motion";
import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import * as Notifications from "expo-notifications";
import { router, Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useRef, useState } from "react";
import { Animated, AppState, BackHandler, LogBox, Platform, StyleSheet, useWindowDimensions } from "react-native";
import { DialogHost, iosAlert } from "@/src/components/Dialog";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { CarteHost } from "@/src/map/CarteHost";
import { backInside } from "@/src/backStack";
import { PageShade } from "@/src/components/PageShade";
import { FpsMeter } from "@/src/map/FpsMeter";
import { IosGuide } from "@/src/components/IosGuide";
import { WebGate } from "@/src/components/WebGate";
import { watchPrefs } from "@/src/prefsSync";
import { useLabo } from "@/src/labo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { installCrashHandlers, sendCrashes, setCrashPlace } from "@/src/crash";
import { subscribeNet } from "@/src/netState";
import { ensureDeviceId, flushWrites, isPinError, pendingCount, primeFromCache, setPin, syncTile, useDevice } from "@/src/api";
import { registerBackground, syncAll } from "@/src/background";
import { loadLabo } from "@/src/labo";
import { syncAutoDepart } from "@/src/liveTrip"; // définit aussi les tâches du trajet en direct
import { PinScreen } from "@/src/components/PinPad";
import { setupNotifications } from "@/src/notify";
import { queryClient } from "@/src/query-client";
import { restoreAppFont } from "@/src/appFonts";
import { loadIcon, watchIconChange } from "@/src/appIcons";
import { autoCityMap } from "@/src/map/nativePreload";
import { loadSecrets } from "@/src/secrets";
import { autoUpdate, loadUpdatePrefs } from "@/src/appUpdates";
import { loadBeta } from "@/src/beta";
import { useReduceMotion } from "@/src/a11y";
import { loadLang, t, useLang } from "@/src/i18n";
import { loadThemePreference, useTheme } from "@/src/theme";
import { quiet, noteQuiet } from "@/src/quiet";
import "@/src/webFix"; // V14 (SITE-04) : partager et « ouvrir les réglages » dans un navigateur
import { isWeb, PAGE_W, useWide } from "@/src/web";

// Disable logbox errors etc so that users can see the app
// and agent works as expected.
LogBox.ignoreAllLogs(true);
SplashScreen.preventAutoHideAsync().catch(quiet("_layout:splash"));
// V10 : les plantages sont gardés puis envoyés au serveur, sans rien de personnel (src/crash.ts)
installCrashHandlers();

// 7.0 : le geste retour d'Android ne sort plus de l'appli par surprise. Dans une page sans historique (ouverte depuis
// une notification, un widget ou après un redémarrage), retour ramène à l'accueil ; sur l'accueil, on demande.
function useBackGuard() {
  const path = usePathname();
  useEffect(() => setCrashPlace(path), [path]); // V10 : la page où un plantage arrive (sans ses paramètres)
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (backInside()) return true; // V13 : d'abord ce qui est ouvert dans la page (une fiche, une feuille, la recherche)
      const home = path === "/dashboard" || path === "/" || path === "/index" || path === "/welcome";
      if (!home) {
        if (router.canGoBack()) return false; // la page précédente existe : retour normal
        router.replace("/dashboard");
        return true;
      }
      iosAlert(t("Quitter OptiGo ?"), t("L’écran continue tout seul, même sans l’appli."), [
        { text: t("Rester"), style: "cancel" },
        { text: t("Quitter"), style: "destructive", onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    });
    return () => sub.remove();
  }, [path]);
}

// V13 (point 20) : le compteur d'images (Labo › Images par seconde) sur toute l'appli, pour mesurer chaque transition
function GlobalFps() {
  const [labo] = useLabo();
  const insets = useSafeAreaInsets();
  return labo.fps ? <FpsMeter top={insets.top + 64} /> : null;
}

// les pages qui prennent toute la largeur d'un ordinateur
const FULL = new Set(["index", "demarrer", "dashboard", "carte", "tableau", "espace"]);

function ThemedStack() {
  const winW = useWindowDimensions().width;
  const { scheme, colors } = useTheme();
  const lang = useLang(); // changer de langue redessine toute l'appli
  // 10.0 : les pages glissent ; « Réduire les animations » : elles apparaissent en fondu. V12 (point 18) : au rythme
  // d'Android (glissement depuis la droite, 0,3 s ; le retour au doigt depuis le bord est celui du système)
  const reduce = useReduceMotion();
  const wide = useWide(); // V14 (SITE-02) : sur ordinateur, les pages simples tiennent dans une colonne au milieu
  useBackGuard();
  // V14 (film du 23/12) : le fond de la fenêtre du téléphone, au gris des pages : presque blanc, il se voyait une image à
  // droite quand une page revenait
  useEffect(() => {
    if (isWeb) return;
    try {
      require("expo-system-ui").setBackgroundColorAsync(scheme === "dark" ? colors.surface : colors.surfaceSecondary)?.catch?.(quiet("layout:fond"));
    } catch {
      /* ancien APK */
    }
  }, [scheme, colors.surface, colors.surfaceSecondary]);
  // 8.0 : changer de langue redessine toute l'appli, mais garde l'historique (on reste sur la page Langue, un seul retour
  // suffit). Un voile de la couleur de la page cache le redessin, puis s'efface : un fondu au lieu d'un clignotement.
  const path = usePathname();
  const veil = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    veil.setValue(1);
    Animated.timing(veil, { toValue: 0, duration: DUR.open, delay: 90, easing: EASE.out, useNativeDriver: true }).start();
    const back = (globalThis as any).__afterLang as string | undefined;
    (globalThis as any).__afterLang = undefined;
    // seulement si le redessin a perdu la page (sinon on l'ouvrirait deux fois)
    if (back && path !== back) {
      const h = setTimeout(() => router.push(back as any), 60);
      return () => clearTimeout(h);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  return (
    <>
      <React.Fragment key={lang}>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <WebGate>
        <PinGate>
          <Stack
            screenLayout={({ children, navigation, route }: any) => <PageShade navigation={navigation} route={route}>{children}</PageShade>}
            screenOptions={({ route }: any) => ({
              headerShown: false,
              contentStyle: wide && !FULL.has(route.name) ? { backgroundColor: scheme === "dark" || route.name === "welcome" || route.name.startsWith("setup/") ? colors.surface : colors.surfaceSecondary, paddingHorizontal: Math.max(0, (winW - PAGE_W) / 2) } : { backgroundColor: colors.surface },
              // V12 (point 18) : une page ouverte depuis un raccourci (« via=tile ») arrive en fondu, par-dessus la carte
              // qui a grandi depuis le raccourci (src/components/OpenFrom.tsx)
              animation: reduce || route.params?.via === "tile" ? "fade" : "ios_from_right", // V13 (point 20) : façon iOS — la page arrive de la droite, l’ancienne recule un peu
              animationDuration: DUR.open, // 9/12 : suit la vitesse des animations
              freezeOnBlur: true,
            })}
          >
            <Stack.Screen name="index" options={{ animation: "fade" }} />
            <Stack.Screen name="dashboard" options={{ animation: "fade" }} />
            <Stack.Screen name="welcome" options={{ animation: "fade" }} />
            <Stack.Screen name="carte" options={{ animation: reduce ? "fade" : "fade_from_bottom" }} />
            <Stack.Screen name="tableau" options={{ animation: "fade" }} />
            <Stack.Screen name="demarrer" options={{ animation: "fade" }} />
          </Stack>
          {/* V11 (Q06) : la carte, gardée vivante au-dessus de l'appli, visible seulement sur /carte */}
          <CarteHost />
          <GlobalFps />
          {isWeb ? <IosGuide ready={path === "/dashboard"} /> : null}
        </PinGate>
        </WebGate>
      </React.Fragment>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceSecondary, opacity: veil }]} />
    </>
  );
}

function PinGate({ children }: { children: React.ReactNode }) {
  const { data: device, error, refetch } = useDevice();
  // 10.0 (Labo) : la zone du « Départ automatique » suit le Domicile (posée ou retirée selon le Labo)
  const home = device?.places?.find((p) => p.icon === "house") ?? device?.places?.[0];
  useEffect(() => {
    if (Platform.OS !== "web" && device) loadLabo().then(() => syncAutoDepart(device)).catch(quiet("layout:144"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home?.address?.lat, home?.address?.lon]);
  // V12 (point 2) : le fond de carte de la ville (20 km autour du Domicile, 10 km autour des lieux éloignés) gardé sur
  // le téléphone, téléchargé tout seul en Wi-Fi, un peu après l'ouverture (rien ne ralentit le démarrage)
  const spots = (device?.places ?? [])
    .slice()
    .sort((a, b) => (a === home ? -1 : b === home ? 1 : 0))
    .map((p) => p.address)
    .filter((a): a is NonNullable<typeof a> => !!a && Number.isFinite(a.lat) && Number.isFinite(a.lon))
    .map((a) => ({ lat: a.lat, lon: a.lon }));
  const spotsSig = spots.map((p) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`).join(";");
  useEffect(() => {
    if (Platform.OS === "web" || !spots.length) return;
    const h = setTimeout(() => autoCityMap(spots).catch(quiet("layout:158")), 15000);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsSig]);
  if (!isPinError(error)) return <>{children}</>;
  return (
    <PinScreen
      locked={!!(error as any).locked}
      onCode={async (code) => {
        await setPin(await ensureDeviceId(), code);
        const r = await refetch();
        if (isPinError(r.error)) return false;
        queryClient.invalidateQueries();
        return true;
      }}
    />
  );
}

// À chaque retour dans l'appli : agenda, anniversaires et widget remis à jour (sans bloquer l'affichage)
function useForegroundSync() {
  useEffect(() => {
    // V12 : le jeton bêta tout de suite (une seule lecture), pour que À propos et la bêta le montrent dès l'ouverture
    const beta = loadBeta().catch(quiet("layout:181"));
    if (isWeb) {
      // V14 (SITE-04) : une alerte touchée alors qu'OptiGo est déjà ouvert : la bonne page s'ouvre dans cette fenêtre
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
      const on = (e: MessageEvent) => {
        const url = e.data?.optigo === "open" ? e.data.url : null;
        if (typeof url === "string" && /^\/(?!\/)/.test(url)) router.push(url as any);
      };
      navigator.serviceWorker.addEventListener("message", on);
      return () => navigator.serviceWorker.removeEventListener("message", on);
    }
    setupNotifications().then(registerBackground).catch(quiet("layout:183"));
    syncTile().catch(quiet("layout:184")); // tuile « Pause de l'écran » d'Android
    const t = setTimeout(() => syncAll().catch(quiet("layout:185")), 1500);
    const crashes = setTimeout(() => sendCrashes().catch(quiet("layout:186")), 4000); // V10 : les plantages des fois précédentes
    // V10, point 8 bis : mise à jour de l'appli cherchée et téléchargée en arrière-plan (installée à la prochaine ouverture)
    const upd = setTimeout(() => beta.then(loadUpdatePrefs).then(autoUpdate).catch(quiet("layout:188")), 6000);
    // réglages en attente (serveur injoignable un instant) : renvoyés au retour dans l'appli, et toutes les 20 s
    flushWrites().catch(quiet("layout:190"));
    const retry = setInterval(() => {
      if (pendingCount()) flushWrites().catch(quiet("layout:192"));
    }, 20000);
    // V13, point 7 : la file part dès que le serveur répond de nouveau (sans attendre les 20 s)
    const back = subscribeNet((down) => {
      if (!down && pendingCount()) setTimeout(() => flushWrites().catch(quiet("layout:196")), 300);
    });
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        syncAll().catch(quiet("layout:200"));
        flushWrites().catch(quiet("layout:201"));
        autoUpdate().catch(quiet("layout:202"));
      }
    });
    // Toucher une notification ouvre la bonne page (agenda, anniversaires…)
    let tap: { remove: () => void } | undefined;
    try {
      tap = Notifications.addNotificationResponseReceivedListener((r) => {
        const url = r.notification.request.content.data?.url;
        if (typeof url === "string" && url.startsWith("/")) router.push(url as any);
      });
    } catch (err) { noteQuiet("_layout:useEffect", err); }
    return () => {
      clearTimeout(t);
      clearTimeout(crashes);
      clearTimeout(upd);
      clearInterval(retry);
      back();
      sub.remove();
      tap?.remove();
    };
  }, []);
}

export default function RootLayout() {
  const [prefLoaded, setPrefLoaded] = useState(false);
  useEffect(() => (prefLoaded ? watchPrefs() : undefined), [prefLoaded]); // V14 (SITE-02) : les réglages suivent le compte
  useForegroundSync();
  const [fontsLoaded, fontError] = useFonts({
    "Inter-Regular": require("../assets/fonts/Inter-Regular.ttf"),
    "Inter-Medium": require("../assets/fonts/Inter-Medium.ttf"),
    "Inter-SemiBold": require("../assets/fonts/Inter-SemiBold.ttf"),
    "Inter-Bold": require("../assets/fonts/Inter-Bold.ttf"),
    // Prewarm the icon font so icons render on first paint (Expo Go Android).
    Lucide: require("@react-native-vector-icons/lucide/fonts/Lucide.ttf"),
  });

  useEffect(() => {
    // thème + dernières données connues (affichées tout de suite, sans attendre le serveur)
    // (+ police, icône et secrets choisis : l'appli s'ouvre directement avec la bonne apparence)
    Promise.all([
      loadThemePreference(),
      loadLang().catch(quiet("layout:242")),
      restoreAppFont().catch(quiet("layout:243")),
      loadIcon().catch(quiet("layout:244")),
      loadSecrets().catch(quiet("layout:245")),
      primeFromCache().catch(quiet("layout:246")),
    ]).finally(() => setPrefLoaded(true));
    return watchIconChange();
  }, []);

  // V14 (SITE-05) : dans un navigateur, au plus 1,5 s d'attente pour les polices (Safari pouvait laisser une page blanche plusieurs
  // secondes) ; elles se posent ensuite toutes seules
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!isWeb) return;
    const h = setTimeout(() => setLate(true), 1500);
    return () => clearTimeout(h);
  }, []);
  const ready = (fontsLoaded || !!fontError || late) && prefLoaded;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(quiet("_layout:splash"));
  }, [ready]);

  if (!ready) return null;

  // GestureHandlerRootView must wrap the whole tree or gestures crash in Expo Go.
  return (
    <GestureHandlerRootView style={styles.root}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <ThemedStack />
            <DialogHost />
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
