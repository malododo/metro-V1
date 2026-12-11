// Réglages › Nouveautés (V11, D32) : comprendre une version en 20 secondes, dans l'esprit d'HyperOS 4 et d'iOS. En tête,
// la version installée et sa date ; puis deux ou trois nouveautés, chacune en grande carte : un titre, une phrase, une
// illustration dessinée (pas de captures de l'appli), les « Nouveau : … » en points, et « Essayer » qui ouvre la
// fonction. Les corrections et les versions précédentes sont repliées en bas.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useEffect, useState, useSyncExternalStore } from "react";
import Constants from "expo-constants";
import { Pressable, View } from "react-native";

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
import { fonts, makeStyles, useTheme } from "@/src/theme";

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

// V13 (point 13) : la page de la V13 comme celle de la V12 (idée 1) — les points forts, puis tout ce qui change, rangé
// par endroit de l'appli ; les corrections repliées en bas, une ligne courte chacune, le détail en la touchant
const STRONG: { icon: string | null; tint: string; title: string; sub: string }[] = [
  { icon: "layout-grid", tint: "#FF9500", title: "Des raccourcis qui répondent", sub: "Chaque raccourci montre sa réponse en grand : tes minutes, l’état du trafic, l’heure de partir, la pluie, les vélos… dans un cadre ajusté." },
  { icon: "route", tint: "#0A84FF", title: "Trajet : une seule page", sub: "Départ, arrivée, l’heure et la réponse au même endroit : on tape directement dans le champ, vos lieux en grandes cases, et « Partez dans 2 min » en grand." },
  { icon: "alarm-clock", tint: "#FF3B30", title: "L’heure de partir", sub: "Arriver à l’heure : une réponse avec sa marge « Sûr » ou « Juste », le réveil de trajet, et l’objet qui dit quand partir." },
  { icon: "map", tint: "#34C759", title: "La carte refaite", sub: "Chercher en bas, vos lieux et la station la plus proche ; une station touchée dit « Partez dans 3 min »." },
  { icon: "clock", tint: "#FF9500", title: "Mes cadrans", sub: "Seulement vos cadrans à faire défiler, et « Ajouter un cadran » comme les widgets de l’iPhone." },
  { icon: "lamp", tint: "#8E5A2B", title: "La famille 1900", sub: "Trois cadrans d’après les entrées de métro de Guimard : L’entrée, Le cartouche, À aiguilles." },
];
const CHANGES: { name: string; icon: string; tint: string; items: string[] }[] = [
  { name: "Accueil et raccourcis", icon: "layout-grid", tint: "#FF9500", items: ["Les raccourcis redessinés, dans un cadre ajusté", "Changer la taille : un cadre bleu, droit à la bonne taille", "Les raccourcis gardent leur place, cases vides comprises", "Un raccourci lâché se pose simplement, sans rebond", "La liste suit la pilule de plus près", "La nuit : un bandeau, et « Voir maintenant »"] },
  { name: "Horloge", icon: "clock", tint: "#FF9500", items: ["« Mes cadrans » : seulement les vôtres, dans le cadre en noyer", "« Ajouter un cadran » : chercher, les familles, faire glisser", "L’appui long sur l’objet fait le tour de vos cadrans"] },
  { name: "Maison", icon: "house", tint: "#34C759", items: ["Régler une case : une demi-feuille, l’écran reste visible au-dessus", "La case change de taille sous vos yeux"] },
  { name: "Itinéraire et réveils", icon: "route", tint: "#0A84FF", items: ["Trajet : une seule page, on tape directement dans le champ", "Vos lieux en grandes cases, avec le temps pour y aller", "L’heure de départ ou d’arrivée se règle dans la page", "Une réponse conseillée, avec sa marge « Sûr » ou « Juste »", "La carte du trajet en vignette, à agrandir", "Le réveil de trajet : réveil et départ calculés ensemble", "La maison : qui part le matin, qui rentre le soir"] },
  { name: "La carte", icon: "map", tint: "#34C759", items: ["En bas : chercher, vos lieux et la station la plus proche", "Une station touchée dit quand partir ; tirée vers le haut, tous ses passages", "Prévenir avant le passage, d’un toucher", "« Sur la carte » et Réglages › Carte", "Le trajet : la feuille se descend jusqu’à sa pilule", "Jusqu’à 120 images par seconde, sans accroc"] },
  { name: "Mon écran", icon: "monitor", tint: "#0A84FF", items: ["Le panneau de départ : « Partez dans 6 min », puis « C’est l’heure »", "Pourquoi le réveil a sonné plus tôt", "Les départs de la maison le matin, et qui rentre le soir", "Plus de raccourci Météo : l’écran l’affiche déjà"] },
  { name: "Fluidité", icon: "waves", tint: "#30B0C7", items: ["Un geste à la fois : les feuilles et « tirer pour mettre à jour »", "Glisser d’un écran à l’autre, sans à-coups"] },
  { name: "Réglages", icon: "sliders-horizontal", tint: "#8E8E93", items: ["Plus légers : 10 lignes, un bandeau s’il y a un souci", "Mes écrans : l’état de chaque écran, Régler, Partager, Retirer", "La langue rangée dans Apparence"] },
];
// les corrections suivent la version de l'appli installée : chacune avec la version qui l'apporte, une ligne courte, et
// son détail (montré quand on la touche)
const FIXES12: { since: string; text: string; detail: string }[] = [
  { since: "12.5.36", text: "Le détail du trajet, dans la réponse", detail: "Sous « Partez dans… », « Le détail » déplie la frise du trajet (les heures, la marche, où monter, les arrêts) ; « Tout le détail » ouvre le reste. Les pastilles sous « Où allez-vous ? » glissent de nouveau avec leur élan, sans faire bouger la page. Le cadre Début / Fin est mieux dessiné." },
  { since: "12.5.35", text: "Choisir sur la carte, sans détour", detail: "Ajouter une ligne, une station pour les horaires, un lieu ou un trajet : la carte n’a plus que ce qu’il faut (une barre en bas, Annuler), et la station touchée va droit au choix de sa ligne." },
  { since: "12.5.35", text: "Trafic ouvre l’info trafic", detail: "Le raccourci Trafic ouvre toujours l’info trafic, même quand tout roule ; dans « Ajouter un raccourci », plus d’aperçu en double." },
  { since: "12.5.34", text: "Les heures d’un moment, plus simples", detail: "Programme › Nouveau moment : Matin, Journée, Soirée, Nuit en un toucher, puis Début et Fin sur deux lignes, avec une petite roue par quart d’heure. Le grand cadran est parti, la feuille est plus courte." },
  { since: "12.5.33", text: "Le trajet sur sa ligne", detail: "Sur la carte du trajet, seul le morceau qu’on prend est tracé, de la montée à la descente : plus de deuxième trait à côté." },
  { since: "12.5.33", text: "La feuille du trajet s’agrandit", detail: "Sur la carte agrandie, la feuille se tire tout en haut (le conseil, les autres trajets), à mi-hauteur, ou jusqu’à sa pilule." },
  { since: "12.5.33", text: "La feuille de la carte reste collée en bas", detail: "Tirée vers le haut, elle ne laisse plus voir la carte dessous, et repart de là où le doigt l’a laissée." },
  { since: "12.5.33", text: "Rentrer : l’heure d’arrivée n’est plus coupée", detail: "Dans les raccourcis larges, la dernière ligne tient dans la case ; Horaires en grand montre ses directions sous le titre." },
  { since: "12.5.32", text: "Chercher un trajet, sans détour", detail: "Plus de fenêtre qui s’ouvre puis d’ancienne page Itinéraire au retour : tout se fait sur la page Trajet, et Retour ramène là d’où vous venez." },
  { since: "12.5.32", text: "Ajouter un raccourci, avec ses vrais dessins", detail: "La feuille montre chaque raccourci tel qu’il sera sur l’accueil, et celui qu’on choisit s’affiche à la taille choisie avant de l’ajouter." },
  { since: "12.5.31", text: "Plus de saut en changeant l’ordre", detail: "Dans Personnaliser cette page, Mes cadrans, les lignes et l’accueil : ce qu’on lâche se pose à sa place, sans revenir un instant en arrière." },
  { since: "12.5.31", text: "La taille d’un raccourci, sans détour", detail: "Pour passer en 2×2, plus de passage par 2×1 : une taille n’apparaît que si le doigt la vise vraiment. Le contenu n’est plus recréé pendant le geste." },
  { since: "12.5.4", text: "L’aperçu ne reste plus coincé", detail: "Entre deux écrans, la page se pose toujours pile, et la pilule avec." },
  { since: "12.5.4", text: "Le titre ne passe plus sous l’heure", detail: "Une fois la page défilée, la barre du haut prend la couleur du bandeau." },
  { since: "12.5.4", text: "Plus de grésillement en glissant", detail: "Les aperçus ne sont plus redessinés sous le doigt : la page glisse d’un bloc." },
  { since: "12.5.5", text: "La pilule va jusqu’au bout", detail: "Toucher un onglet fait glisser la page jusqu’au bout, sans s’arrêter au milieu." },
  { since: "12.5.5", text: "Ajouter un cadran, bien centré", detail: "Le défilé d’une famille est centré et ne revient plus au premier cadran." },
  { since: "12.5.6", text: "Un geste à la fois", detail: "Une feuille ne se ferme plus dans la suite du même geste : il faut un nouveau geste vers le bas." },
  { since: "12.5.6", text: "Plus de rebond entre deux écrans", detail: "La page ne descend plus quand on glisse l’aperçu sur le côté." },
  { since: "12.5.7", text: "Moins de vide sous la pilule", detail: "La liste (Affichage, Mes lieux…) suit la pilule de près." },
  { since: "12.5.8", text: "Glisser même après un court appui", detail: "Passer d’un écran à l’autre marche aussi quand le doigt s’arrête un instant avant de partir." },
  { since: "12.5.9", text: "Le raccourci Carte garde la vraie carte", detail: "Plus de petite carte grise de temps en temps, et plus de scintillement quand on change sa taille." },
  { since: "12.5.9", text: "La carte s’ouvre en douceur depuis un lieu", detail: "Un fondu uni passe devant le temps que la carte arrive au lieu : plus de scintillement." },
  { since: "12.5.13", text: "Toute l’appli sans réseau", detail: "L’accueil, Mon écran, les horaires prévus et les itinéraires déjà cherchés s’ouvrent sans réseau. Un écran choisi en glissant reste choisi, et part vers l’objet au retour du réseau." },
  { since: "12.5.13", text: "Réglages › Hors ligne", detail: "La zone de la carte gardée, Seulement en Wi-Fi, la place prise, ce qui attend d’être envoyé, et Supprimer." },
  { since: "12.5.14", text: "Un raccourci agrandi reste à sa place", detail: "Même après avoir bougé les raccourcis : ce sont ses voisins qui se poussent." },
  { since: "12.5.14", text: "Gare : grandes lignes ou RER", detail: "Tous, Grandes lignes (TGV, OUIGO, Intercités, TER) ou RER avec les Transilien. Avant la voie, le hall ; les RER, qui n’ont pas de voie, montrent « — »." },
  { since: "12.5.15", text: "Transport › Gare, plus simple", detail: "La gare en vedette avec ses trains et « Changer », puis Tableau, Trains et Fond noir dans une seule liste." },
  { since: "12.5.15", text: "L’écran Gare suit la taille du texte", detail: "Le nom du train et son numéro ne se chevauchent plus, et les trains vont jusqu’en bas de l’écran." },
  { since: "12.5.15", text: "Plus de ligne en haut des accueils", detail: "La bande sous l’heure n’apparaît qu’une fois le bandeau passé dessous. Et plus de liseré blanc autour de l’aperçu."  },
  { since: "12.5.16", text: "Le coin des raccourcis suit le doigt", detail: "Pour agrandir ou réduire : l’arc reste sous le doigt, et la taille ne grésille plus au bord d’une case." },
  { since: "12.5.17", text: "L’accueil glisse même depuis un raccourci", detail: "Seul un appui tenu sur place prend le raccourci ; un doigt qui part tout de suite fait glisser l’accueil." },
  { since: "12.5.17", text: "Le bois touche l’écran", detail: "Plus de trait ni de liseré blanc autour de l’aperçu. Et Réglages ne descend plus trop bas après le clavier." },
  { since: "12.5.18", text: "Des mouvements plus doux et plus simples", detail: "Une seule façon de bouger dans toute l’appli : les pages arrivent comme sur iOS, les feuilles et les boutons se posent sans rebondir, et plus rien n’arrive en cascade." },
  { since: "12.5.18", text: "Un fondu sous l’heure", detail: "Quand la page défile, ce qui passe sous l’heure et les notifications s’efface en douceur. La pilule de taille des raccourcis est retirée." },
  { since: "12.5.19", text: "Le programme de l’objet se télécharge de nouveau", detail: "« Programme à téléverser » donnait un fichier incomplet depuis les cadrans 1900 : il est de nouveau complet." },
  { since: "12.5.19", text: "Changer la taille d’un raccourci, comme sur HyperOS", detail: "La case suit le doigt en continu, puis se pose sur la grille. L’arc reste sur la case, même si la page défile." },
  { since: "12.5.19", text: "Des cadrans dans leur vrai cadre", detail: "Les vignettes ont le même cadre en noyer que l’accueil, et « Ajouter » parle toujours du cadran affiché. En entrant dans Affichage, l’aperçu ne saute plus." },
  { since: "12.5.20", text: "Deux nouveaux cadrans 1900", detail: "La plaque : l’heure sur la plaque émaillée d’une station. L’indicateur : une ampoule s’allume toutes les 5 minutes. Sur l’objet, avec la mise à jour du programme n°54." },
  { since: "12.5.20", text: "Installer le programme, pas à pas", detail: "L’objet › Installer le programme : depuis le navigateur ou avec Arduino. La page passe au vert dès que l’objet se connecte." },
  { since: "12.5.20", text: "Raccourcis façon widgets HyperOS, et la vitesse des animations", detail: "Pour changer la taille, un cadre suit le doigt et le raccourci change par crans. Accessibilité › Vitesse des animations. Widgets passe dans Mes transports." },
  { since: "12.5.21", text: "La bulle de l’objet toujours là", detail: "Batterie et version toujours affichées, le bouton seulement s’il y a une mise à jour. L’accueil ne reste plus entre deux écrans." },
  { since: "12.5.22", text: "La taille des raccourcis, comme sur HyperOS 4", detail: "Tire l’arc : passé la moitié d’une case, le raccourci prend la taille suivante en douceur, son contenu change en fondu et les autres se rangent. L’arc reste au coin." },
  { since: "12.5.23", text: "Envoyer à l’écran, plus simple", detail: "L’écran en petit montre ce que vous écrivez ; tout tient dans une carte, Durée et Signer en capsules. Dessin et Photo suivent le même modèle." },
  { since: "12.5.24", text: "Photo : tous les moments visibles", detail: "« Quand l’afficher » passe à la ligne : plus besoin de glisser pour voir Week-end et Toujours." },
  { since: "12.5.23", text: "Réveils : l’envoi en petite pastille", detail: "« En route » puis « Sur l’objet », à côté des jours. Et les raccourcis changent de taille sans grésiller." },
  { since: "12.5.25", text: "Les cadrans 1900 se règlent", detail: "La plaque sur le carrelage ou sur un mur uni, l’indicateur avec ses ampoules qui se remplissent ou une seule. « Ajouter un cadran » ajoute bien celui du milieu." },
  { since: "12.5.29", text: "Carte : les feuilles se tirent au doigt", detail: "Vers le haut pour agrandir, vers le bas pour réduire ou fermer : la feuille du bas, la fiche d’une station, la recherche." },
  { since: "12.5.29", text: "Le retour ferme d’abord ce qui est ouvert", detail: "Le geste ou le bouton retour ferme la fiche, la feuille ou la recherche avant de quitter la carte ou l’itinéraire." },
  { since: "12.5.26", text: "Carte : plus d’accroc à l’arrêt", detail: "Quand la carte s’arrête, elle se met à jour d’abord, la page ensuite. Le raccourci Carte change de taille sans grésiller : la même photo, juste recadrée." },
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
  const fixList = FIXES12.filter((x) => atLeast(version, x.since));
  const fixes = fixList.map((x) => x.text);
  // V13 (Malo) : la ligne ne montre que les deux plus récentes ; toutes s'ouvrent en la touchant
  const num = (v: string) => (vnum(v) ?? [0]).reduce((a, n) => a * 1000 + n, 0);
  const recent = [...fixList].sort((a, b) => num(b.since) - num(a.since)).map((x) => x.text);
  const [open, setOpen] = useState<string | null>(null);
  const { colors } = useTheme();
  useEffect(() => {
    markNewsSeen(); // le résumé de l'accueil ne revient plus
    installedAt(rel?.version ?? "").catch(() => undefined);
  }, [rel?.version]);
  return (
    <SubPage title="Nouveautés" back="À propos" testID="whats-new">
      <LinesHero testID="whats-new-version" version={vnum(version) && vnum(version)![0] >= 12 ? t("Version 13 · décembre 2026").replace("13", version) : t("Version 13 · décembre 2026")} />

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
        <Row testID="news-fixes" icon="check" tint={TINT.green} label={`${fixes.length} ${t("corrections")}`} sub={fixes.length > 2 ? `${t(recent[0])}, ${t(recent[1]).charAt(0).toLowerCase() + t(recent[1]).slice(1)}… ${t("Touchez pour toutes les voir.")}` : fixes.map((x, i) => (i ? t(x).charAt(0).toLowerCase() + t(x).slice(1) : t(x))).join(", ")} onPress={() => setSheet("fixes")} />
        <Row testID="news-older" icon="clock" tint={TINT.gray} label="Versions précédentes" onPress={() => setSheet("older")} />
      </Group>
      <View style={{ height: 30 }} />

      <Sheet visible={sheet === "fixes"} title={t("Corrections")} onClose={() => setSheet(null)} testID="news-fixes-sheet">
        {/* V13 (point 13) : une ligne courte par correction ; son détail s'ouvre quand on la touche */}
        <View style={{ gap: 2, paddingBottom: 8 }}>
          {fixList.map((x) => {
            const on = open === x.text;
            return (
              <Pressable key={x.text} testID={`fix-${x.since}`} onPress={() => setOpen(on ? null : x.text)} style={s.fixRow} accessibilityRole="button" accessibilityState={{ expanded: on }}>
                <View style={s.fixHead}>
                  <Text style={s.dot}>•</Text>
                  <Text style={s.noteText}>{t(x.text)}</Text>
                  <Lucide name={on ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                </View>
                {on ? <Text style={s.fixDetail}>{t(x.detail)}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
      <Sheet visible={sheet === "older"} title={t("Versions précédentes")} onClose={() => setSheet(null)} testID="news-older-sheet">
        <View style={{ gap: 18, paddingBottom: 8 }}>
          {CHANGELOG.filter((r) => !r.version.startsWith("13")).map((r) => (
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
  fixRow: { paddingVertical: 6 },
  fixHead: { flexDirection: "row", gap: 10, alignItems: "center" },
  fixDetail: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted, marginLeft: 20, marginTop: 4 },
  oldTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  oldDate: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, marginBottom: 4 },
}));
