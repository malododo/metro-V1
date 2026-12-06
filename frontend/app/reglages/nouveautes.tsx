// Réglages › Nouveautés (V11, D32) : comprendre une version en 20 secondes, dans l'esprit d'HyperOS 4 et d'iOS. En tête,
// la version installée et sa date ; puis deux ou trois nouveautés, chacune en grande carte : un titre, une phrase, une
// illustration dessinée (pas de captures de l'appli), les « Nouveau : … » en points, et « Essayer » qui ouvre la
// fonction. Les corrections et les versions précédentes sont repliées en bas.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useEffect, useState, useSyncExternalStore } from "react";
import Constants from "expo-constants";
import { View } from "react-native";

import { getIcon, iconImage, subscribeIcon } from "@/src/appIcons";
import { LinesHero } from "@/src/components/LinesHero";

import { Appear } from "@/src/components/Appear";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import type { ArtKind } from "@/src/components/NewsArt";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { CHANGELOG } from "@/src/changelog";
import { t } from "@/src/i18n";
import { installedAt, markNewsSeen } from "@/src/news";
import { fonts, makeStyles } from "@/src/theme";

// les nouveautés de la version (les corrections sont à part). V11 suite (point 13, maquette « Nouveautés 11.0 ») : trois
// cartes en tête — les raccourcis à leur place, toutes les gares avec la voie, et « Et aussi » (le reste, en points).
type Feature = { art?: ArtKind; title: string; sub?: string; notes?: string[]; list?: string[]; go?: string };
// V11 suite n°2 (maquette « Nouveautés de la V11 ») : deux cartes en tête, les raccourcis comme HyperOS et la carte
const FEATURES: Feature[] = [
  {
    art: "hyperos",
    title: "Vos raccourcis, comme sur HyperOS",
    sub: "Un appui long : on le glisse sans lâcher, ou on choisit dans le menu.",
    notes: [
      "Nouveau : l’arc du coin pour la taille, et − / +",
      "Nouveau : jusqu’à 8 raccourcis sur Mes transports, 6 sur Mon écran",
      "Nouveau : « Annuler » après Retirer ; « Ajouter » dans Modifier l’accueil",
    ],
    go: "/dashboard",
  },
  {
    art: "carte",
    title: "Une carte légère et instantanée",
    sub: "Rien en bas : Calques et Lignes sur le côté, et les tracés de chaque ville tout de suite.",
    notes: ["Nouveau : une pastille par ligne, un toucher pour la cacher", "Nouveau : la ligne suivie dans la barre du haut", "Nouveau : les grandes villes gardées sur le téléphone"],
    go: "/carte",
  },
  {
    art: "places",
    title: "Les raccourcis à leur place",
    sub: "Ceux de l’écran sur Mon écran, ceux des trajets sur Mes transports.",
    notes: ["Nouveau : Rafraîchir, Minuteur, Anniversaire et Météo pour l’écran", "Nouveau : agrandir ou réduire en douceur"],
    go: "/dashboard",
  },
  {
    art: "voie",
    title: "Toutes les gares, avec la voie",
    sub: "Départs et arrivées, et le tableau change dès qu’on choisit une gare.",
    go: "/reglages/style",
  },
  {
    title: "Et aussi",
    list: [
      "Recherches plus vives : les stations d’abord, les adresses ensuite",
      "Autour de moi et la fiche d’une station plus rapides",
      "Votre dernier écran, retrouvé en vous connectant",
      "Maison : la séparation change à l’instant",
      "Le widget suit votre phrase",
      "L’icône et la couleur choisies, sur le téléphone",
    ],
  },
  {
    art: "accueils",
    title: "Deux accueils, deux rôles clairs",
    sub: "Mon écran pour l’objet au mur, Mes transports pour vos trajets.",
    notes: [
      "Nouveau : la barre du bas en deux dessins, les titres à la même hauteur",
      "Nouveau : chaque ligne de Mon écran dit sa valeur (Épuré, votre station, le programme, l’objet connecté)",
      "Nouveau : les Réglages rangés en quatre familles",
    ],
    go: "/dashboard",
  },
  {
    art: "reveil",
    title: "Un réveil fiable",
    sub: "Ce que l’objet a vraiment reçu, jamais un ancien réglage.",
    notes: ["Nouveau : « confirmé à 7:02 » sous chaque réveil", "Nouveau : un réveil éteint reste éteint", "Nouveau : la sonnerie et le volume dans leur page"],
    go: "/reglages/reveils",
  },
  {
    art: "raccourcis",
    title: "Des widgets à votre main",
    sub: "À leur vraie forme, ou décrits avec vos mots.",
    notes: [
      "Nouveau : les widgets à leur vraie forme, et « Créer » pour décrire le vôtre",
      "Nouveau : les gares en départs et arrivées, la voie dès qu’elle est annoncée",
    ],
    go: "/widgets",
  },
];
const FIXES = (CHANGELOG[0]?.items ?? []).filter((x) => x.startsWith("Corrections"));

// V12 (point 33, idée A, maquette page 15) : dans le thème d'À propos — « OptiGo Quai » sur les lignes de couleur —, les
// points forts, puis tout ce qui change dans la V12, rangé par endroit de l'appli ; les corrections et les versions
// précédentes repliées en bas
const STRONG: { icon: string | null; tint: string; title: string; sub: string }[] = [
  { icon: null, tint: "#1C1C1E", title: "Votre icône, partout", sub: "Classique ou Signature, six dessins redessinés ; elle suit dans les applis récentes et les notifications." },
  { icon: "map", tint: "#34C759", title: "La carte, fluide", sub: "Le fond de votre ville gardé sur le téléphone, un élan plus long et plus doux, des tracés d’un seul trait." },
  { icon: "map-pin", tint: "#0A84FF", title: "Mes lieux, plus clairs", sub: "Une heure à côté de chaque ligne, même loin ; une fiche de ligne nette, les deux sens en un toucher." },
  { icon: "sliders-horizontal", tint: "#8E8E93", title: "Des réglages comme sur iPhone", sub: "Apparence et Compte refaits ; l’Aide avec « Signaler un souci » et les vraies questions." },
];
const CHANGES: { name: string; icon: string; tint: string; items: string[] }[] = [
  { name: "Accueil et raccourcis", icon: "layout-grid", tint: "#FF9500", items: ["Changer un raccourci : une galerie avec l’aperçu de chacun", "Le raccourci Carte montre la vraie carte, avec ses lignes", "La page glisse même quand le doigt part d’un raccourci"] },
  { name: "Mes lieux", icon: "map-pin", tint: "#0A84FF", items: ["Un lieu, une carte : le plan de ses lignes en fondu, puis ses lignes et leurs minutes", "Les prochains passages toujours affichés : les minutes, l’heure prévue, ou « demain »", "La fiche d’une ligne refaite : les deux sens en un toucher, les trois prochains passages", "16 icônes et dix couleurs pour vos lieux, devinées d’après l’adresse", "Autour, à pied : un arrêt par ligne"] },
  { name: "La carte", icon: "map", tint: "#34C759", items: ["Le fond de votre ville gardé sur le téléphone, téléchargé tout seul en Wi-Fi", "Un élan plus long et plus doux, comme Google Maps", "Rien ne se recharge pendant le geste", "La carte des lignes plus fine et mieux espacée"] },
  { name: "Votre écran", icon: "monitor", tint: "#FF2D55", items: ["L’aperçu en haut de chaque réglage, sans bulle orange", "L’écran Gare plus aéré, sans bande d’alerte", "Régler une case : la case en haut, la taille en trois boutons", "La page Maison plus courte"] },
  { name: "Réglages", icon: "sliders-horizontal", tint: "#8E8E93", items: ["Apparence : Clair ou Sombre en vignettes, puis Couleur, Police et Icône", "Compte : votre rond en haut ouvre « Moi »", "Les longues pages raccourcies, des icônes de couleur comme sur iPhone", "Accessibilité, avec un aperçu"] },
  { name: "Aide, mises à jour et bêta", icon: "circle-help", tint: "#5856D6", items: ["À propos réunit la mise à jour, les nouveautés, l’aide et l’objet", "Aide : « Signaler un souci » en haut, et les vraies questions", "La mise à jour de l’appli, plus claire", "Programme bêta : avec un code, les nouveautés avant tout le monde"] },
  { name: "Fluidité", icon: "waves", tint: "#30B0C7", items: ["Les mêmes animations partout ; les pages grandissent depuis leur raccourci", "Les feuilles suivent le doigt quand on les tire vers le bas, et redescendent en douceur"] },
];
// V12.0.4 : les corrections suivent la version de l'appli installée (celle d'À propos) : chacune avec la version qui
// l'apporte ; on ne montre que celles déjà sur le téléphone
const FIXES12: { since: string; text: string }[] = [
  { since: "12.0", text: "Votre direction (ligne 2 à Rome)" },
  { since: "12.0", text: "Mon écran après Horloge" },
  { since: "12.0", text: "Les tracés coupés de la carte" },
  { since: "12.0.2", text: "Choisir sa direction en suivant une ligne" },
  { since: "12.0.2", text: "La sécurité du programme bêta" },
  { since: "12.0.3", text: "Les horaires de certaines stations de la carte" },
  { since: "12.0.3", text: "Les stations en double ou à côté de leur tracé" },
  { since: "12.0.3", text: "Les feuilles se ferment en les tirant vers le bas" },
  { since: "12.0.4", text: "Des rangées et des fiches mieux alignées" },
  { since: "12.0.7", text: "La carte dessine au rythme de l'écran" },
];
// « 12.0.3 » comparé à « 12.0 » : nombre par nombre (une version illisible, ou d'avant la V12 : tout est montré)
const vnum = (v: string) => (/^\d+(\.\d+)*$/.test(v) ? v.split(".").map(Number) : null);
function atLeast(v: string, since: string) {
  const a = vnum(v);
  const b = vnum(since);
  if (!a || !b || a[0] < 12) return true;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const [sheet, setSheet] = useState<"fixes" | "older" | null>(null);
  const icon = useSyncExternalStore(subscribeIcon, getIcon, getIcon);
  const rel = CHANGELOG[0];
  // la version installée (celle d'À propos et de Mise à jour), et les corrections qu'elle contient
  const version = Constants.expoConfig?.version ?? "";
  const fixes = FIXES12.filter((x) => atLeast(version, x.since)).map((x) => x.text);
  useEffect(() => {
    markNewsSeen(); // le résumé de l'accueil ne revient plus
    installedAt(rel?.version ?? "").catch(() => undefined);
  }, [rel?.version]);
  return (
    <SubPage title="Nouveautés" back="À propos" testID="whats-new">
      <LinesHero testID="whats-new-version" version={vnum(version) && vnum(version)![0] >= 12 ? t("Version 12 · décembre 2026").replace("12", version) : t("Version 12 · décembre 2026")} />

      <Text style={s.big}>{t("Les points forts")}</Text>
      {STRONG.map((f, i) => (
        <Appear key={f.title} delay={40 + i * 50}>
          <View style={s.feat} testID={`news-${i}`}>
            {f.icon ? (
              <View style={[s.featIcon, { backgroundColor: f.tint }]}>
                <Lucide name={f.icon as any} size={24} color="#FFFFFF" />
              </View>
            ) : (
              <Image source={iconImage(icon)} style={s.featIcon} contentFit="contain" />
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.featTitle}>{t(f.title)}</Text>
              <Text style={s.featSub}>{t(f.sub)}</Text>
            </View>
          </View>
        </Appear>
      ))}

      <Text style={[s.big, { marginTop: 18 }]}>{t("Tout ce qui change")}</Text>
      {CHANGES.map((c) => (
        <View key={c.name}>
          <View style={s.secHead}>
            <View style={[s.secIcon, { backgroundColor: c.tint }]}>
              <Lucide name={c.icon as any} size={16} color="#FFFFFF" />
            </View>
            <Text style={s.secName}>{t(c.name)}</Text>
          </View>
          <View style={[s.secCard, { backgroundColor: g.card }]}>
            {c.items.map((x, k) => (
              <View key={x} style={[s.item, k > 0 && s.itemSep]}>
                <View style={[s.itemDot, { backgroundColor: c.tint }]} />
                <Text style={s.itemText}>{t(x)}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}

      {/* repliés : les corrections et les versions précédentes */}
      <Group>
        <Row testID="news-fixes" icon="check" tint={TINT.green} label={`${fixes.length} ${t("corrections")}`} sub={fixes.map((x, i) => (i ? t(x).charAt(0).toLowerCase() + t(x).slice(1) : t(x))).join(", ")} onPress={() => setSheet("fixes")} />
        <Row testID="news-older" icon="clock" tint={TINT.gray} label="Versions précédentes" onPress={() => setSheet("older")} />
      </Group>
      <View style={{ height: 30 }} />

      <Sheet visible={sheet === "fixes"} title={t("Corrections")} onClose={() => setSheet(null)} testID="news-fixes-sheet">
        <View style={{ gap: 10, paddingBottom: 8 }}>
          {fixes.map((x) => (
            <View key={x} style={s.note}>
              <Text style={s.dot}>•</Text>
              <Text style={s.noteText}>{t(x)}</Text>
            </View>
          ))}
        </View>
      </Sheet>
      <Sheet visible={sheet === "older"} title={t("Versions précédentes")} onClose={() => setSheet(null)} testID="news-older-sheet">
        <View style={{ gap: 18, paddingBottom: 8 }}>
          {CHANGELOG.filter((r) => !r.version.startsWith("12")).map((r) => (
            <View key={r.version} style={{ gap: 4 }}>
              <Text style={s.oldTitle}>{`OptiGo ${r.version} · ${t(r.title)}`}</Text>
              <Text style={s.oldDate}>{r.date}</Text>
              {r.items.map((x) => (
                <View key={x} style={s.note}>
                  <Text style={s.dot}>•</Text>
                  <Text style={[s.noteText, { fontSize: 15 }]}>{t(x)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </Sheet>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  big: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface, paddingHorizontal: 14, marginTop: 4, marginBottom: 12 },
  feat: { flexDirection: "row", gap: 14, paddingHorizontal: 14, marginBottom: 18, alignItems: "flex-start" },
  featIcon: { width: 46, height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  featTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  featSub: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, marginTop: 2 },
  secHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingTop: 22, paddingBottom: 8 },
  secIcon: { width: 26, height: 26, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  secName: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  secCard: { borderRadius: 22, overflow: "hidden" },
  item: { flexDirection: "row", gap: 10, paddingVertical: 10, paddingRight: 16, marginLeft: 16 },
  itemSep: { borderTopWidth: 0.5, borderTopColor: c.divider },
  itemDot: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  itemText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.onSurface },
  version: { paddingHorizontal: 4, marginTop: 2, fontFamily: fonts.regular, fontSize: 17, color: c.muted },
  card: { marginTop: 16, borderRadius: 26, paddingHorizontal: 18, paddingTop: 20, paddingBottom: 18 },
  title: { fontFamily: fonts.bold, fontSize: 23, lineHeight: 28, letterSpacing: -0.4, color: c.onSurface },
  sub: { marginTop: 4, fontFamily: fonts.regular, fontSize: 16, lineHeight: 22, color: c.muted },
  notesHead: { marginTop: 18, marginBottom: 6, fontFamily: fonts.bold, fontSize: 17, color: c.onSurface },
  note: { flexDirection: "row", gap: 10, paddingVertical: 3 },
  dot: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23, color: c.onSurface },
  noteText: { flex: 1, fontFamily: fonts.regular, fontSize: 16, lineHeight: 23, color: c.onSurface },
  go: { fontFamily: fonts.semibold, fontSize: 16 },
  oldTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  oldDate: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginBottom: 4 },
}));
