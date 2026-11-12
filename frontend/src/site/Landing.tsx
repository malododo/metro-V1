// Le site (7.0, 8.0), page d'accueil de la version web : une page produit sobre, à la manière d'Apple. L'objet en grand,
// dans son cadre de noyer, qui passe tout seul d'un écran à l'autre (Transport, Horloge, Maison) ; puis, nouveau en 8.0,
// les départs en direct de n'importe quelle station, sans compte ; ce qu'il fait, en cases ; les 36 réseaux ; l'appli
// sur Android, sur iPhone et en mode tableau ; la création du compte. Clair et sombre.
import Lucide from "@react-native-vector-icons/lucide";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Image, Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { api } from "@/src/api";
import { isIosWeb } from "@/src/components/InstallHint";
import { Text } from "@/src/components/TText";
import { LiveBoard } from "@/src/site/LiveBoard";
import { fonts, makeStyles, useTheme } from "@/src/theme";

type Kind = "transport" | "clock" | "home";
const SCREENS: { k: Kind; label: string; icon: string; title: string; text: string }[] = [
  { k: "transport", label: "Transport", icon: "train-front", title: "Partez au bon moment", text: "Vos lignes, les minutes qui restent, et quand sortir de chez vous — marche comprise." },
  { k: "clock", label: "Horloge", icon: "clock", title: "Une horloge, tout simplement", text: "Chiffres, aiguilles ou mots. La date, la météo, et le prochain réveil." },
  { k: "home", label: "Maison", icon: "house", title: "La journée de toute la maison", text: "Rendez-vous, messages, tâches, météo : des cases qu'on arrange à son goût." },
];
const FEATURES: { icon: string; title: string; text: string; big?: boolean }[] = [
  { icon: "footprints", title: "Partir dans 2 min", text: "Le temps de marche, mesuré depuis chez vous : l'écran dit quand sortir, pas seulement quand passe le métro.", big: true },
  { icon: "alarm-clock", title: "Un vrai réveil", text: "Il sonne même sans Wi-Fi, et plus tôt si votre ligne est perturbée." },
  { icon: "map", title: "Toutes les stations, sur une carte", text: "Touchez une station : ses lignes, ses prochains passages. Ou un endroit, et ses arrêts autour." },
  { icon: "battery-full", title: "Des semaines sur batterie", text: "L'encre garde l'image sans rien consommer. Aucune lumière la nuit.", big: true },
  { icon: "triangle-alert", title: "Les perturbations, en clair", text: "Travaux, incidents, en entier sur le téléphone ; en un mot sur l'écran." },
  { icon: "coffee", title: "Rien ne presse", text: "L'itinéraire vous dit quand partir plus tard sans arriver plus tard — ou quand y aller à pied." },
  { icon: "users", title: "À partager", text: "Toute la famille règle le même écran, chacun depuis son téléphone.", big: true },
];
// [nom, temps réel ?]
const NETWORKS: [string, boolean][] = [
  ["Île-de-France", true], ["Lyon", true], ["Marseille", false], ["Toulouse", true], ["Bordeaux", true], ["Lille", true],
  ["Nantes", true], ["Strasbourg", false], ["Montpellier", true], ["Rennes", true], ["Nice", true], ["Grenoble", false],
  ["Saint-Étienne", true], ["Toulon", true], ["Rouen", false], ["Tours", true], ["Dijon", true], ["Angers", true],
  ["Clermont-Ferrand", true], ["Reims", true], ["Orléans", true], ["Caen", false], ["Brest", true], ["Le Mans", true],
  ["Metz", true], ["Nancy", true], ["Mulhouse", false], ["Besançon", false], ["Avignon", true], ["Poitiers", true],
  ["Nîmes", true], ["Aix-en-Provence", false], ["Annecy", false], ["Pau", false], ["Menton", true], ["Monaco", false],
  ["Perpignan", false], ["Limoges", false], ["La Rochelle", false], ["Amiens", true], ["Le Havre", true], ["Bayonne", true],
  ["Valence", true], ["Chambéry", false], ["Lorient", false], ["Quimper", true], ["Vannes", true], ["Dunkerque", true],
  ["Valenciennes", false], ["Troyes", true], ["Béziers", true], ["La Roche-sur-Yon", false], ["Niort", false], ["Angoulême", true],
  ["Chartres", true], ["Cherbourg", true], ["Saint-Brieuc", false], ["Calais", true], ["Boulogne-sur-Mer", true], ["Arras", false],
  ["Douai", false], ["Lens", true], ["Colmar", false], ["Belfort", false], ["Montbéliard", false], ["Bourges", true],
  ["Blois", false], ["Laval", false], ["Saint-Malo", true], ["Cannes", true], ["Ajaccio", false], ["Bastia", false],
  ["Carcassonne", false], ["Narbonne", true], ["Tarbes", false], ["Agen", true], ["Périgueux", false], ["Brive", false],
  ["Montauban", false], ["Bourg-en-Bresse", false], ["Mâcon", false], ["Chalon-sur-Saône", false], ["Nevers", false], ["Auxerre", false],
  ["Évreux", true], ["Saint-Quentin", false], ["Charleville-Mézières", true], ["Épinal", true], ["Thionville", true], ["Vienne", true],
  ["Annemasse", true], ["Sète", true], ["Arles", true],
  ["Suisse", true], ["Milan", false],
];
const STEPS: { icon: string; title: string; text: string }[] = [
  { icon: "plug", title: "Branchez", text: "L'écran affiche un code et rejoint votre Wi-Fi." },
  { icon: "map-pin", title: "Choisissez", text: "Votre adresse, vos lignes. L'appli trouve les arrêts autour." },
  { icon: "sparkles", title: "C'est tout", text: "Il se met à jour tout seul, chaque minute." },
];

// L'écran à encre, dessiné : trois écrans, comme sur l'objet
function Screen({ k }: { k: Kind }) {
  const s = useStyles();
  if (k === "clock")
    return (
      <View style={[s.paper, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={s.bigTime}>8:05</Text>
        <Text style={s.paperSub}>mardi 3 novembre · ☁ 11°</Text>
        <View style={s.paperPill}>
          <Lucide name="alarm-clock" size={13} color="#111" />
          <Text style={s.paperPillText}>Réveil 6:45</Text>
        </View>
      </View>
    );
  if (k === "home")
    return (
      <View style={[s.paper, { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12 }]}>
        {[
          ["calendar-days", "Agenda", "9:30 Réunion"],
          ["cloud-sun", "Météo", "11° · éclaircies"],
          ["message-circle", "Messages", "Léa · On se voit ?"],
          ["list-checks", "À faire", "Pain, lait, fleurs"],
        ].map(([ic, t1, t2]) => (
          <View key={t1} style={s.tile}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Lucide name={ic as any} size={12} color="#111" />
              <Text style={s.tileHead}>{t1}</Text>
            </View>
            <Text style={s.tileText} numberOfLines={1}>{t2}</Text>
          </View>
        ))}
      </View>
    );
  return (
    <View style={s.paper}>
      {[
        ["1", "Nation", "→ La Défense · partir dans 2 min", "6", 15],
        ["A", "Nation", "→ Marne-la-Vallée · dans 9 min", "14", 6],
      ].map(([code, st, dir, min, r], i) => (
        <React.Fragment key={code as string}>
          {i ? <View style={s.paperRule} /> : null}
          <View style={s.paperRow}>
            <View style={[s.badge, { borderRadius: r as number }]}>
              <Text style={s.badgeText}>{code}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.paperSt}>{st}</Text>
              <Text style={s.paperDir} numberOfLines={1}>{dir}</Text>
            </View>
            <Text style={s.paperMin}>
              {min}
              <Text style={s.paperMinUnit}> min</Text>
            </Text>
          </View>
        </React.Fragment>
      ))}
      <View style={[s.paperRule, { height: 2, marginTop: 8 }]} />
      <View style={[s.paperRow, { justifyContent: "space-between" }]}>
        <Text style={s.paperFoot}>8:05</Text>
        <Text style={s.paperFoot}>☁ 11°</Text>
      </View>
    </View>
  );
}

// L'objet : un cadre de noyer, l'écran dedans, qui change tout seul d'écran (fondu) — aussi dans la présentation (9.0)
export type ObjectKind = Kind;
export function Device({ k, width }: { k: Kind; width: number }) {
  const s = useStyles();
  const fade = useRef(new Animated.Value(1)).current;
  const [shown, setShown] = useState<Kind>(k);
  useEffect(() => {
    if (k === shown) return;
    Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => {
      setShown(k);
      Animated.timing(fade, { toValue: 1, duration: 320, useNativeDriver: true }).start();
    });
  }, [k, shown, fade]);
  return (
    <View style={[s.deviceWrap, { width }]}>
      <LinearGradient colors={["#7A5236", "#5B3A25", "#6E4A31"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.wood}>
        <View style={[s.screen, { height: (width - 44) * 0.6 }]}>
          <Animated.View style={{ flex: 1, opacity: fade }}>
            <Screen k={shown} />
          </Animated.View>
        </View>
      </LinearGradient>
      <View style={s.shadow} />
    </View>
  );
}

export function Landing() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [cur, setCur] = useState(0);
  const [auto, setAuto] = useState(true);
  const scroller = useRef<any>(null);
  const marks = useRef<Record<string, number>>({});
  const status = useQuery({ queryKey: ["site-status"], queryFn: () => api<{ apk_url?: string | null }>("/status"), staleTime: 600000, retry: 0 });
  const apk = status.data?.apk_url || "";
  const ios = isIosWeb();
  useEffect(() => {
    if (!auto) return;
    const h = setInterval(() => setCur((x) => (x + 1) % SCREENS.length), 4200);
    return () => clearInterval(h);
  }, [auto]);
  const go = (id: string) => scroller.current?.scrollTo({ y: Math.max(0, (marks.current[id] ?? 0) - 70), animated: true });
  const mark = (id: string) => (e: any) => {
    marks.current[id] = e.nativeEvent.layout.y;
  };
  const scr = SCREENS[cur];
  const devW = wide ? 520 : Math.min(width - 40, 520);

  return (
    <View style={s.page}>
      {/* barre du haut, toujours là */}
      <View style={[s.navBar, { backgroundColor: scheme === "dark" ? "rgba(0,0,0,0.78)" : "rgba(255,255,255,0.82)", borderBottomColor: colors.border }]}>
        <View style={s.navIn}>
          <Pressable onPress={() => scroller.current?.scrollTo({ y: 0, animated: true })} style={s.brandRow}>
            <Image source={require("../../assets/images/icon.png")} style={s.logo} />
            <Text style={s.brand}>Quai d’heure</Text>
          </Pressable>
          {wide ? (
            <View style={s.links}>
              {[
                ["objet", "L’objet"],
                ["direct", "En direct"],
                ["reseaux", "Réseaux"],
                ["appli", "L’appli"],
              ].map(([id, l]) => (
                <Pressable key={id} onPress={() => go(id)} hitSlop={8}>
                  <Text style={s.link}>{l}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Pressable onPress={() => router.push("/espace")} style={[s.navBtn, { backgroundColor: colors.onSurface }]} testID="site-login">
            <Text style={[s.navBtnText, { color: colors.surface }]}>Mon espace</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 64 }} testID="site-landing" scrollEventThrottle={16}>
        {/* ---------------------------------------------------------------- en grand */}
        <View style={s.hero} onLayout={mark("objet")}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>Quai d’heure</Text>
          <Text style={[s.h1, !wide && { fontSize: 40, lineHeight: 44 }]}>Le prochain métro,{"\n"}au mur.</Text>
          <Text style={[s.lead, { textAlign: "center" }]}>Un petit écran à encre, sans lumière ni bruit. Vos départs, l’heure et votre journée, d’un coup d’œil en passant.</Text>
          <View style={[s.ctas, { justifyContent: "center" }]}>
            {apk ? (
              <Pressable testID="site-download" onPress={() => (globalThis as any).open?.(apk, "_blank")} style={[s.cta, { backgroundColor: colors.brandPrimary }]}>
                <Lucide name="download" size={18} color="#FFFFFF" />
                <Text style={[s.ctaText, { color: "#FFFFFF" }]}>Télécharger pour Android</Text>
              </Pressable>
            ) : null}
            {ios ? (
              <Pressable testID="site-iphone" onPress={() => go("appli")} style={[s.cta, { backgroundColor: colors.brandPrimary }]}>
                <Lucide name="smartphone" size={18} color="#FFFFFF" />
                <Text style={[s.ctaText, { color: "#FFFFFF" }]}>Installer sur iPhone</Text>
              </Pressable>
            ) : null}
            <Pressable testID="site-live-cta" onPress={() => go("direct")} style={[s.cta, { backgroundColor: apk || ios ? colors.surfaceSecondary : colors.brandPrimary }]}>
              <Lucide name="radio" size={18} color={apk || ios ? colors.onSurface : "#FFFFFF"} />
              <Text style={[s.ctaText, { color: apk || ios ? colors.onSurface : "#FFFFFF" }]}>Départs en direct</Text>
            </Pressable>
          </View>
          <View style={{ marginTop: 34, alignItems: "center" }}>
            <Device k={scr.k} width={devW} />
          </View>
          {/* trois écrans, un bouton : juste sous l'objet, pour voir l'écran changer */}
          <View style={{ alignItems: "center", gap: 10, marginTop: 22 }}>
            <View style={[s.seg, { backgroundColor: colors.surfaceSecondary }]}>
              {SCREENS.map((x, i) => {
                const on = i === cur;
                return (
                  <Pressable
                    key={x.k}
                    testID={`site-screen-${x.k}`}
                    onPress={() => {
                      setAuto(false);
                      setCur(i);
                    }}
                    style={[s.segBtn, on && { backgroundColor: colors.surface, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }]}
                  >
                    <Lucide name={x.icon as any} size={16} color={on ? colors.onSurface : colors.muted} />
                    <Text style={[s.segText, { color: on ? colors.onSurface : colors.muted }]}>{x.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[s.h3, { textAlign: "center" }]}>{scr.title}</Text>
            <Text style={[s.lead, { textAlign: "center", fontSize: 16, lineHeight: 24 }]}>{scr.text}</Text>
          </View>
        </View>

        {/* ---------------------------------------------------------------- en direct (8.0) */}
        <View style={s.section} onLayout={mark("direct")}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>En direct</Text>
          <Text style={s.h2}>Le prochain passage, d’ici.</Text>
          <Text style={s.lead}>Sans compte, sans rien installer : cherchez une station, ou touchez la cible pour ce qui passe autour de vous. Remis à jour toutes les 30 secondes.</Text>
          <LiveBoard />
        </View>

        {/* ---------------------------------------------------------------- ce qu'il fait */}
        <View style={s.section}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>Ce qu’il fait</Text>
          <Text style={s.h2}>Voir, sans rien toucher.</Text>
          <View style={[s.bento, wide && { flexDirection: "row", flexWrap: "wrap" }]}>
            {FEATURES.map((f) => (
              <View key={f.title} style={[s.card, { backgroundColor: colors.surfaceSecondary }, wide && { width: f.big ? "62%" : "35%", flexGrow: 1 }]}>
                <View style={[s.cardIcon, { backgroundColor: colors.brandPrimary }]}>
                  <Lucide name={f.icon as any} size={20} color="#FFFFFF" />
                </View>
                <Text style={[s.cardTitle, f.big && { fontSize: 24 }]}>{f.title}</Text>
                <Text style={s.cardText}>{f.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ---------------------------------------------------------------- réseaux */}
        <View style={s.section} onLayout={mark("reseaux")}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>Réseaux</Text>
          <Text style={s.h2}>Métro, RER, train, tram et bus.</Text>
          <Text style={s.lead}>{NETWORKS.length} réseaux, de Brest à Nice et de Lille à Pau. Le temps réel partout où il est publié, les horaires officiels ailleurs. Et l’itinéraire de porte à porte, dans l’appli.</Text>
          <View style={s.chips}>
            {NETWORKS.map(([n, rt]) => (
              <View key={n} style={[s.chip, { backgroundColor: colors.surfaceSecondary }]}>
                <View style={[s.rtDot, { backgroundColor: rt ? "#34C759" : colors.muted, opacity: rt ? 1 : 0.45 }]} />
                <Text style={s.chipText}>{n}</Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 18, marginTop: 4 }}>
            <View style={s.legend}>
              <View style={[s.rtDot, { backgroundColor: "#34C759" }]} />
              <Text style={s.legendText}>Temps réel</Text>
            </View>
            <View style={s.legend}>
              <View style={[s.rtDot, { backgroundColor: colors.muted, opacity: 0.45 }]} />
              <Text style={s.legendText}>Horaires officiels</Text>
            </View>
          </View>
        </View>

        {/* ---------------------------------------------------------------- en trois gestes */}
        <View style={s.section} onLayout={mark("appli")}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>L’appli</Text>
          <Text style={s.h2}>En place en trois gestes.</Text>
          <View style={[s.steps, wide && { flexDirection: "row" }]}>
            {STEPS.map((st, i) => (
              <View key={st.title} style={[s.step, wide && { flex: 1 }]}>
                <View style={[s.stepNum, { borderColor: colors.brandPrimary }]}>
                  <Text style={[s.stepNumText, { color: colors.brandPrimary }]}>{i + 1}</Text>
                </View>
                <Text style={s.cardTitle}>{st.title}</Text>
                <Text style={s.cardText}>{st.text}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ---------------------------------------------------------------- partout (8.0) */}
        <View style={s.section}>
          <Text style={s.h2}>Sur Android, sur iPhone, et au mur.</Text>
          <View style={[s.bento, wide && { flexDirection: "row" }]}>
            {[
              { icon: "smartphone", title: "Android", text: "L’appli complète, avec ses widgets, son réveil et ses notifications.", cta: apk ? "Télécharger" : "", on: () => apk && (globalThis as any).open?.(apk, "_blank") },
              { icon: "share", title: "iPhone", text: "Ouvrez ce site dans Safari, touchez Partager puis « Sur l’écran d’accueil » : l’appli web s’ouvre en plein écran.", cta: "Ouvrir l’appli web", on: () => router.push("/demarrer" as any) },
              { icon: "tablet", title: "Mode tableau", text: "Une vieille tablette ou un ordinateur devient un Quai d’heure : l’heure, la météo et vos départs, en grand.", cta: "Essayer", on: () => router.push("/espace") },
            ].map((c) => (
              <View key={c.title} style={[s.card, { backgroundColor: colors.surfaceSecondary }, wide && { flex: 1 }]}>
                <View style={[s.cardIcon, { backgroundColor: colors.onSurface }]}>
                  <Lucide name={c.icon as any} size={20} color={colors.surface} />
                </View>
                <Text style={s.cardTitle}>{c.title}</Text>
                <Text style={[s.cardText, { flex: 1 }]}>{c.text}</Text>
                {c.cta ? (
                  <Pressable onPress={c.on} style={[s.smallCta, { borderColor: colors.brandPrimary }]} testID={`site-get-${c.title}`}>
                    <Text style={[s.smallCtaText, { color: colors.brandPrimary }]}>{c.cta}</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </View>

        {/* ---------------------------------------------------------------- bandeau final */}
        <View style={[s.band, { backgroundColor: colors.brandPrimary }]}>
          <Text style={s.bandTitle}>Vos passages, partout.</Text>
          <Text style={s.bandText}>Créez votre compte Quai d’heure ici même, en un instant : les prochains départs de vos écrans, sur n’importe quel ordinateur, et le mode tableau.</Text>
          <Pressable onPress={() => router.push("/espace")} style={s.bandBtn} testID="site-space-2">
            <Text style={[s.ctaText, { color: colors.brandPrimary }]}>Créer mon compte</Text>
          </Pressable>
        </View>

        <View style={[s.section, { paddingBottom: 10 }]}>
          <Text style={[s.kicker, { color: colors.brandPrimary }]}>Crédits</Text>
          <Text style={[s.h2, { fontSize: 24 }]}>Imaginé par Matthew et Raphaël</Text>
          <Text style={s.lead}>Ils ont eu l’idée et conçu l’objet. L’appli, le serveur et le programme de l’écran ont été réalisés avec l’aide de l’IA.</Text>
        </View>
        <Text style={s.footer}>© Quai d’heure · Horaires : Île-de-France Mobilités, réseaux en données ouvertes (transport.data.gouv.fr), transport.opendata.ch · Carte : © Esri, HERE, Garmin, OpenStreetMap · Adresses : IGN Géoplateforme, Photon · Météo : Open-Meteo</Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.surface },
  navBar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, height: 64, borderBottomWidth: 0.5 },
  navIn: { flex: 1, width: "100%", maxWidth: 1080, alignSelf: "center", paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 30, height: 30, borderRadius: 8 },
  brand: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: -0.3, color: c.onSurface },
  links: { flexDirection: "row", gap: 28 },
  link: { fontFamily: fonts.medium, fontSize: 14.5, color: c.onSurface },
  navBtn: { borderRadius: 100, paddingHorizontal: 16, height: 36, justifyContent: "center" },
  navBtnText: { fontFamily: fonts.semibold, fontSize: 14.5 },
  hero: { alignItems: "center", gap: 16, paddingTop: 64, paddingBottom: 30, paddingHorizontal: 20, width: "100%", maxWidth: 1080, alignSelf: "center" },
  kicker: { fontFamily: fonts.semibold, fontSize: 14, textTransform: "uppercase", letterSpacing: 1.2 },
  h1: { fontFamily: fonts.bold, fontSize: 64, lineHeight: 68, letterSpacing: -2.2, color: c.onSurface, textAlign: "center" },
  h2: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -1, color: c.onSurface },
  h3: { fontFamily: fonts.semibold, fontSize: 22, letterSpacing: -0.5, color: c.onSurface },
  lead: { fontFamily: fonts.regular, fontSize: 18, lineHeight: 27, color: c.muted, maxWidth: 640 },
  ctas: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 6 },
  cta: { flexDirection: "row", alignItems: "center", gap: 8, height: 50, paddingHorizontal: 22, borderRadius: 25 },
  ctaText: { fontFamily: fonts.semibold, fontSize: 16 },
  deviceWrap: { alignItems: "center" },
  wood: { width: "100%", borderRadius: 30, padding: 22 },
  screen: { borderRadius: 10, overflow: "hidden", backgroundColor: "#F2F1EC" },
  shadow: { width: "70%", height: 22, borderRadius: 100, backgroundColor: "rgba(0,0,0,0.16)", marginTop: 14, transform: [{ scaleY: 0.5 }] },
  paper: { flex: 1, backgroundColor: "#F2F1EC", padding: 18, gap: 4, justifyContent: "center" },
  paperRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  paperRule: { height: 1, backgroundColor: "#111" },
  badge: { width: 28, height: 28, backgroundColor: "#111", alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#F2F1EC", fontFamily: fonts.bold, fontSize: 14 },
  paperSt: { fontFamily: fonts.bold, fontSize: 17, color: "#111" },
  paperDir: { fontFamily: fonts.regular, fontSize: 12, color: "#333" },
  paperMin: { fontFamily: fonts.bold, fontSize: 34, color: "#111", letterSpacing: -1 },
  paperMinUnit: { fontSize: 13, letterSpacing: 0 },
  paperFoot: { fontFamily: fonts.bold, fontSize: 15, color: "#111" },
  bigTime: { fontFamily: fonts.bold, fontSize: 84, letterSpacing: -3, color: "#111", lineHeight: 92 },
  paperSub: { fontFamily: fonts.medium, fontSize: 15, color: "#111" },
  paperPill: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, borderWidth: 1.5, borderColor: "#111", borderRadius: 100, paddingHorizontal: 12, height: 28 },
  paperPillText: { fontFamily: fonts.semibold, fontSize: 13, color: "#111" },
  tile: { width: "48%", flexGrow: 1, borderWidth: 1.5, borderColor: "#111", borderRadius: 10, padding: 10, gap: 6, justifyContent: "center" },
  tileHead: { fontFamily: fonts.bold, fontSize: 12, color: "#111", textTransform: "uppercase", letterSpacing: 0.5 },
  tileText: { fontFamily: fonts.semibold, fontSize: 15, color: "#111" },
  section: { paddingVertical: 44, paddingHorizontal: 20, gap: 12, width: "100%", maxWidth: 1080, alignSelf: "center" },
  seg: { flexDirection: "row", alignSelf: "center", borderRadius: 100, padding: 4, gap: 2 },
  segBtn: { flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingHorizontal: 16, borderRadius: 100 },
  segText: { fontFamily: fonts.semibold, fontSize: 14.5 },
  bento: { gap: 14, marginTop: 8 },
  card: { borderRadius: 24, padding: 24, gap: 8 },
  cardIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  cardTitle: { fontFamily: fonts.semibold, fontSize: 19, color: c.onSurface, letterSpacing: -0.3 },
  cardText: { fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 23, color: c.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 10 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 100 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14.5, color: c.onSurface },
  rtDot: { width: 8, height: 8, borderRadius: 4 },
  legend: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendText: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  smallCta: { alignSelf: "flex-start", marginTop: 8, height: 38, paddingHorizontal: 16, borderRadius: 19, borderWidth: 1.5, justifyContent: "center" },
  smallCtaText: { fontFamily: fonts.semibold, fontSize: 14.5 },
  steps: { gap: 22, marginTop: 10 },
  step: { gap: 8 },
  stepNum: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  stepNumText: { fontFamily: fonts.bold, fontSize: 16 },
  band: { marginHorizontal: 20, marginVertical: 30, borderRadius: 30, padding: 34, gap: 12, alignItems: "center", maxWidth: 1040, alignSelf: "center", width: "92%" },
  bandTitle: { fontFamily: fonts.bold, fontSize: 32, letterSpacing: -1, color: "#FFFFFF", textAlign: "center" },
  bandText: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 25, color: "rgba(255,255,255,0.88)", textAlign: "center", maxWidth: 560 },
  bandBtn: { marginTop: 8, backgroundColor: "#FFFFFF", height: 50, paddingHorizontal: 24, borderRadius: 25, justifyContent: "center" },
  footer: { marginTop: 10, marginBottom: 40, paddingHorizontal: 20, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textAlign: "center" },
}));
