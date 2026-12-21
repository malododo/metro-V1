// Réglages › Nouveautés (V11, D32) : comprendre une version en 20 secondes, dans l'esprit d'HyperOS 4 et d'iOS. En tête,
// la version installée et sa date ; puis deux ou trois nouveautés, chacune en grande carte : un titre, une phrase, une
// illustration dessinée (pas de captures de l'appli), les « Nouveau : … » en points, et « Essayer » qui ouvre la
// fonction. Les corrections et les versions précédentes sont repliées en bas.
import Lucide from "@react-native-vector-icons/lucide";
import { Image } from "expo-image";
import { useEffect, useState, useSyncExternalStore } from "react";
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
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { VERSION } from "@/src/version";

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
// V14 (maquette « Nouveautés de la V14 », validée le 15/12) : la même page, le contenu de la V14
const STRONG: { icon: string | null; tint: string; title: string; sub: string }[] = [
  { icon: "search", tint: ink.blue, title: "Chercher, partout pareil", sub: "Où allez-vous ?, Trajet et la carte cherchent de la même façon : vos lieux, les stations, les adresses, et la vraie carte dans la fiche d’un lieu." },
  { icon: "map", tint: ink.teal, title: "Le plan de métro en fond", sub: "Le bleu de Mes transports montre les lignes autour de chez vous, les vôtres un peu plus marquées. Ou le cercle, au choix." },
  { icon: "clock", tint: ink.orange, title: "Chaque cadran se règle", sub: "Cinq réglages par cadran, une page par famille, et six nouveaux cadrans : La ligne, Le temps qui passe, Mots croisés, Le ticket, La frise, La journée en %." },
  { icon: "route", tint: ink.indigo, title: "Trajet : le détail et Me prévenir", sub: "Le détail d’un trajet dans une feuille, et une alerte pour partir, pour descendre, ou si le trajet change." },
  { icon: "radio", tint: ink.green, title: "Le direct dans plus de villes", sub: "Marseille, Strasbourg, Grenoble, Valenciennes, Mulhouse, Niort : leurs minutes en direct dès que leur réseau répond." },
  { icon: "shield-check", tint: ink.gray, title: "Votre compte, mieux protégé", sub: "Se déconnecter n’oublie plus rien du compte sur le téléphone ; supprimer son compte se fait avec un code reçu par e-mail." },
];
const CHANGES: { name: string; icon: string; tint: string; items: string[] }[] = [
  { name: "Recherche", icon: "search", tint: ink.blue, items: ["Une seule recherche pour Où allez-vous ?, Trajet et la carte", "La vraie carte dans la fiche d’un lieu", "Plus d’arrêts de bus en double dans les résultats"] },
  { name: "Accueil et raccourcis", icon: "layout-grid", tint: ink.orange, items: ["Le bas du bleu en arc, plus plat", "Le plan de métro en fond, ou le cercle", "« Où allez-vous ? » toujours en haut", "Autour de moi se range avec sa voisine", "Une ligne en souci et la tuile Trafic en orange, ensemble", "Le dessin d’un raccourci suit sa taille pendant le geste"] },
  { name: "Horloge", icon: "clock", tint: ink.orange, items: ["Réglages du cadran et de sa famille, chacun dans sa page", "Cinq réglages par cadran, appliqués tout de suite", "« Ajouter un cadran » devient une page", "Six nouveaux cadrans"] },
  { name: "Trajet", icon: "route", tint: ink.indigo, items: ["La feuille du détail, qui défile", "Me prévenir : pour partir, pour descendre, si le trajet change"] },
  { name: "La carte", icon: "map", tint: ink.green, items: ["Réglages › Carte : une page courte, avec l’aperçu", "Le fond de carte et ce qu’on voit, dans le calque", "Satellite retiré"] },
  { name: "Envoyer à l’écran", icon: "send", tint: ink.purple, items: ["Glisser un message récent pour l’effacer, ou Tout effacer", "Moins de phrases, l’aperçu suffit"] },
  { name: "Notifications", icon: "bell", tint: ink.red, items: ["La pilule toute ronde", "Partir pour mes rendez-vous", "Anniversaires et rappels de l’agenda retirés : l’agenda les envoie déjà"] },
  { name: "Réglages", icon: "sliders-horizontal", tint: ink.gray, items: ["Compte, Réveils, La maison, Nouveau moment : le même style partout", "Apparence › Fond de l’accueil"] },
  { name: "Sécurité", icon: "shield-check", tint: ink.gray, items: ["Se déconnecter : plus rien du compte sur le téléphone", "Supprimer son compte avec un code", "Les essais de code PIN comptés même après une mise à jour"] },
  { name: "Fluidité", icon: "waves", tint: ink.teal, items: ["Une seule façon de bouger, partout"] },
];
// les corrections suivent la version de l'appli installée : chacune avec la version qui l'apporte, une ligne courte, et
// son détail (montré quand on la touche)
const FIXES12: { since: string; text: string; detail: string }[] = [
  { since: "13.0", text: "La fiche horaire de chaque station", detail: "Certaines stations trouvées par la recherche (Rome, ligne 2…) donnaient « Fiche horaire indisponible » : leur fiche s’ouvre de nouveau." },
  { since: "13.0", text: "Les chiffres des Mots croisés à leur place", detail: "Les numéros des cases sont dans le coin, dans l’ordre, et ne recouvrent plus les lettres." },
  { since: "13.0", text: "Empilé ne déborde plus", detail: "Le dernier chiffre de l’heure restait coupé au bord de l’aperçu." },
  { since: "13.0", text: "Les réglages s’appliquent tout de suite", detail: "Un réglage de cadran change l’aperçu et l’objet dès qu’on le touche, sans revenir en arrière." },
  { since: "13.0", text: "Le cadre simple du cadran L’entrée, redessiné", detail: "Un cadre net et sobre à la place de l’ancien, qui se voyait mal sur l’encre." },
  { since: "13.0", text: "Supprimer un compte créé avec un code", detail: "Sans mot de passe connu, la suppression était impossible : elle se fait avec un code reçu par e-mail." },
  { since: "13.0", text: "Une famille s’ouvre en feuille", detail: "Dans « Ajouter un cadran », toucher une famille ouvre une feuille, comme avant ; la page du cadran n’a plus de ligne vers sa famille en double." },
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
  const version = VERSION;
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
      <LinesHero testID="whats-new-version" version={t("Version 14 · décembre 2026")} />

      <Text style={s.big}>{t("Les points forts")}</Text>
      {STRONG.map((f, i) => (
        <Appear key={f.title} delay={40 + i * 50}>
          <View style={s.feat} testID={`news-${i}`}>
            {f.icon ? (
              <View style={[s.featIcon, { backgroundColor: f.tint }]}>
                <Lucide name={f.icon as any} size={24} color={ink.white} />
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
              <Lucide name={c.icon as any} size={16} color={ink.white} />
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
          {CHANGELOG.filter((r) => !r.version.startsWith("14")).map((r) => (
            <View key={r.version} style={{ gap: 4 }}>
              <Text style={s.oldTitle}>{`OptiGo ${r.version} · ${t(r.title)}`}</Text>
              <Text style={s.oldDate}>{r.date}</Text>
              {r.items.map((x) => (
                <View key={x} style={s.note}>
                  <Text style={s.dot}>•</Text>
                  <Text style={[s.noteText, { fontSize: fs.text }]}>{t(x)}</Text>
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
  big: { fontFamily: fonts.bold, fontSize: fs.heading, color: c.onSurface, paddingHorizontal: 14, marginTop: 4, marginBottom: 12 },
  feat: { flexDirection: "row", gap: 14, paddingHorizontal: 14, marginBottom: 18, alignItems: "flex-start" },
  featIcon: { width: 46, height: 46, borderRadius: radii.chip, alignItems: "center", justifyContent: "center" },
  featTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  featSub: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 19, color: c.muted, marginTop: 2 },
  secHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4, paddingTop: 22, paddingBottom: 8 },
  secIcon: { width: 26, height: 26, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  secName: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface },
  secCard: { borderRadius: radii.card, overflow: "hidden" },
  item: { flexDirection: "row", gap: 10, paddingVertical: 10, paddingRight: 16, marginLeft: 16 },
  itemSep: { borderTopWidth: 0.5, borderTopColor: c.divider },
  itemDot: { width: 6, height: 6, borderRadius: radii.round, marginTop: 8 },
  itemText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.onSurface },
  version: { paddingHorizontal: 4, marginTop: 2, fontFamily: fonts.regular, fontSize: fs.body, color: c.muted },
  card: { marginTop: 16, borderRadius: radii.card, paddingHorizontal: 18, paddingTop: 20, paddingBottom: 18 },
  title: { fontFamily: fonts.bold, fontSize: fs.title, lineHeight: 29, letterSpacing: -0.4, color: c.onSurface },
  sub: { marginTop: 4, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted },
  notesHead: { marginTop: 18, marginBottom: 6, fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  note: { flexDirection: "row", gap: 10, paddingVertical: 3 },
  dot: { fontFamily: fonts.bold, fontSize: fs.body, lineHeight: 23, color: c.onSurface },
  noteText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 23, color: c.onSurface },
  go: { fontFamily: fonts.semibold, fontSize: fs.body },
  fixRow: { paddingVertical: 6 },
  fixHead: { flexDirection: "row", gap: 10, alignItems: "center" },
  fixDetail: { fontFamily: fonts.regular, fontSize: fs.text, lineHeight: 21, color: c.muted, marginLeft: 20, marginTop: 4 },
  oldTitle: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
  oldDate: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginBottom: 4 },
}));
