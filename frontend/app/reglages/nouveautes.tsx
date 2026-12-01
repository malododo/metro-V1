// Réglages › Nouveautés (V11, D32) : comprendre une version en 20 secondes, dans l'esprit d'HyperOS 4 et d'iOS. En tête,
// la version installée et sa date ; puis deux ou trois nouveautés, chacune en grande carte : un titre, une phrase, une
// illustration dessinée (pas de captures de l'appli), les « Nouveau : … » en points, et « Essayer » qui ouvre la
// fonction. Les corrections et les versions précédentes sont repliées en bas.
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { Appear } from "@/src/components/Appear";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ArtKind, NewsArt } from "@/src/components/NewsArt";
import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { CHANGELOG } from "@/src/changelog";
import { locale, t } from "@/src/i18n";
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

export default function WhatsNew() {
  const s = useStyles();
  const g = useGrouped();
  const router = useRouter();
  const { colors } = useTheme();
  const [at, setAt] = useState<number | null>(null);
  const [sheet, setSheet] = useState<"fixes" | "older" | null>(null);
  const rel = CHANGELOG[0];
  useEffect(() => {
    markNewsSeen(); // le résumé de l'accueil ne revient plus
    installedAt(rel?.version ?? "").then(setAt).catch(() => undefined);
  }, [rel?.version]);
  const when = at ? new Date(at).toLocaleDateString(locale(), { day: "numeric", month: "long" }) : null;
  const fixes = FIXES.length ? FIXES[0].replace(/^Corrections\s*:\s*/, "").split(/\s*;\s*/) : [];
  return (
    <SubPage title="Nouveautés" testID="whats-new">
      <Text style={s.version} testID="whats-new-version">
        {`OptiGo ${(rel?.version ?? "").replace(/\.0$/, "")}${when ? ` · ${t("installée le")} ${when}` : ""}`}
      </Text>

      {FEATURES.map((f, i) => (
        <Appear key={f.title} delay={40 + i * 60}>
          <View style={[s.card, { backgroundColor: g.card }]} testID={`news-${i}`}>
            <Text style={s.title}>{t(f.title)}</Text>
            {f.sub ? <Text style={s.sub}>{t(f.sub)}</Text> : null}
            {f.art ? (
              <View style={{ marginTop: 14, marginBottom: f.art === "places" || f.art === "voie" ? -6 : 0 }}>
                <NewsArt kind={f.art} />
              </View>
            ) : null}
            {f.notes?.length ? <Text style={s.notesHead}>{t("Notes :")}</Text> : null}
            {(f.notes ?? f.list ?? []).map((n) => (
              <View key={n} style={s.note}>
                <Text style={s.dot}>•</Text>
                <Text style={s.noteText}>{t(n)}</Text>
              </View>
            ))}
            {f.go ? (
              <Pressable testID={`news-try-${i}`} onPress={() => router.push(f.go as any)} hitSlop={8} style={{ alignSelf: "flex-start", marginTop: 12 }}>
                <Text style={[s.go, { color: colors.brandPrimary }]}>{`${t("Essayer")} ›`}</Text>
              </Pressable>
            ) : null}
          </View>
        </Appear>
      ))}

      {/* repliés : les corrections et les versions précédentes */}
      <Group>
        <Row testID="news-fixes" icon="check" tint={TINT.green} label={`${fixes.length} ${t("corrections")}`} sub={fixes.slice(0, 2).map((x) => t(x.charAt(0).toUpperCase() + x.slice(1))).join(" · ")} onPress={() => setSheet("fixes")} />
        <Row testID="news-older" icon="clock" tint={TINT.gray} label="Versions précédentes" onPress={() => setSheet("older")} />
      </Group>
      <View style={{ height: 30 }} />

      <Sheet visible={sheet === "fixes"} title={t("Corrections")} onClose={() => setSheet(null)} testID="news-fixes-sheet">
        <View style={{ gap: 10, paddingBottom: 8 }}>
          {fixes.map((x) => (
            <View key={x} style={s.note}>
              <Text style={s.dot}>•</Text>
              <Text style={s.noteText}>{t(x.charAt(0).toUpperCase() + x.slice(1))}</Text>
            </View>
          ))}
        </View>
      </Sheet>
      <Sheet visible={sheet === "older"} title={t("Versions précédentes")} onClose={() => setSheet(null)} testID="news-older-sheet">
        <View style={{ gap: 18, paddingBottom: 8 }}>
          {CHANGELOG.slice(1).map((r) => (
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
