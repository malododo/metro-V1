// V14 (HOR-05, maquette A2 validée le 20/12) : « Régler » la tuile Horaires (appui long sur la tuile). Sa taille (Petit,
// Moyen, Grand, Très grand) avec l'aperçu, puis la gare qu'elle montre (une gare de « Gares et stations », ou une
// autre à ajouter). Sans gare, la tuile montre la station.
// V14 (UX-30, maquettes H1 et G3 choisies le 21/12, d'après « Modifier un dossier » d'HyperOS, la forme seulement, le
// style reste iOS) : l'aperçu en haut sur un fond gris uni ; « Taille » : quatre cases dessinées (2 × 1, 2 × 2, 4 × 2,
// 4 × 4), celle choisie bordée de bleu ; « Gare » : une liste courte, les lignes en pastilles de couleur.
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, View } from "react-native";

import { haptic } from "@/src/a11y";
import { CheckRow, Group, Row } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { ShortcutTile, TileData, tileBg } from "@/src/components/ShortcutTiles";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { tileGareOf, useMyStations, useTileGare } from "@/src/myStations";
import Lucide from "@react-native-vector-icons/lucide";
import { fonts, useTheme, fs, radii, ink } from "@/src/theme";

// les tailles de la tuile (celles de la grille de l'accueil) : Petit = 2 places, Moyen = 4, Grand = toute la largeur,
// Très grand = toute la largeur sur quatre rangées
const SIZES = [
  { value: 1, label: "Petit", cols: 2, rows: 1 },
  { value: 2, label: "Moyen", cols: 2, rows: 2 },
  { value: 3, label: "Grand", cols: 4, rows: 2 },
  { value: 4, label: "Très grand", cols: 4, rows: 4 },
] as const;
const GAP = 10;

export function TimetableTileSheet({ visible, onClose, size, onSize, data, cell }: { visible: boolean; onClose: () => void; size: number; onSize: (n: 1 | 2 | 3 | 4) => boolean; data: TileData; cell: number }) {
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const my = useMyStations();
  const [chosen, setChosen] = useTileGare();
  const gare = tileGareOf(my.list, chosen);
  const gares = my.list.filter((x) => x.lines.some((l) => l.mode === "train" || l.mode === "rer"));
  const [noRoom, setNoRoom] = useState(false);
  // l'aperçu, à la vraie taille de la tuile (réduit pour « Très grand », qui ferait toute la feuille)
  const w = size >= 3 ? 4 * cell + 3 * GAP : size >= 1 ? 2 * cell + GAP : cell;
  const h = size >= 4 ? 4 * cell + 3 * GAP : size >= 2 ? 2 * cell + GAP : cell;
  const PREV_H = 250; // la place de l'aperçu (fixe : la feuille ne saute pas quand la taille change)
  const sc = Math.min(1, (PREV_H - 28) / h, 340 / w);
  const choose = (n: 1 | 2 | 3 | 4) => {
    const ok = onSize(n);
    setNoRoom(!ok);
    haptic(ok ? "select" : "warning");
  };
  return (
    <Sheet visible={visible} title={t("Horaires")} onClose={onClose} grouped testID="tt-tile-sheet">
      <View style={{ paddingTop: 4 }}>
        <View style={{ height: PREV_H, alignItems: "center", justifyContent: "center", borderRadius: radii.card, backgroundColor: scheme === "dark" ? colors.surfaceSecondary : "#E5E5EA" }} testID="tt-tile-preview">
          <View style={{ width: w * sc, height: h * sc, overflow: "hidden" }}>
            <View
              pointerEvents="none"
              style={{ width: w, height: h, borderRadius: radii.chip, overflow: "hidden", backgroundColor: tileBg(colors, scheme === "dark"), transform: [{ translateX: (-w * (1 - sc)) / 2 }, { translateY: (-h * (1 - sc)) / 2 }, { scale: sc }] }}
            >
              <ShortcutTile k="timetables" size={size} d={data} title={t("Horaires")} />
            </View>
          </View>
        </View>
      </View>
      <Group title="Taille" testID="tt-tile-size">
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 10, paddingVertical: 12 }}>
          {SIZES.map((x) => {
            const on = size === x.value;
            return (
              <Pressable
                key={x.value}
                testID={`tt-tile-size-${x.value}`}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t(x.label)}
                onPress={() => choose(x.value)}
                style={{ alignItems: "center", gap: 7, flex: 1 }}
              >
                <View
                  style={{
                    width: 70,
                    height: 70,
                    borderRadius: radii.tile,
                    alignItems: "center",
                    justifyContent: "center",
                    borderWidth: 2.5,
                    borderColor: on ? colors.brandPrimary : "transparent",
                    backgroundColor: on ? colors.surface : scheme === "dark" ? colors.surfaceSecondary : ink.paleGray,
                  }}
                >
                  <View style={{ width: x.cols * 11 + (x.cols - 1) * 3, flexDirection: "row", flexWrap: "wrap", gap: 3 }}>
                    {Array.from({ length: x.cols * x.rows }).map((_, i) => (
                      <View key={i} style={{ width: 11, height: 11, borderRadius: 3.5, backgroundColor: on ? colors.brandPrimary : scheme === "dark" ? "#48484A" : ink.lineGray, opacity: on ? 0.55 : 1 }} />
                    ))}
                  </View>
                </View>
                <Text style={{ fontFamily: on ? fonts.semibold : fonts.regular, fontSize: fs.small, color: on ? colors.brandPrimary : colors.onSurface }} numberOfLines={1}>
                  {t(x.label)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Group>
      {noRoom ? (
        <Text style={{ marginTop: -6, marginBottom: 8, paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: fs.small, color: colors.error }} testID="tt-tile-noroom">
          {t("Plus de place sur l’accueil pour cette taille : réduisez ou retirez un raccourci.")}
        </Text>
      ) : null}
      <Group title="Gare" footer="Sans gare, la tuile montre ta station." testID="tt-tile-gares">
        {gares.map((x, i) => (
          <Row
            key={x.id}
            testID={`tt-tile-gare-${i}`}
            label={x.name}
            chevron={false}
            onPress={() => {
              haptic("select");
              setChosen(x.id);
            }}
            right={
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                {x.lines
                  .filter((l) => l.mode === "train" || l.mode === "rer")
                  .slice(0, 4)
                  .map((l) => (
                    <LineBadge key={l.id} line={l} />
                  ))}
                <View style={{ width: 26, alignItems: "flex-end" }}>{gare?.id === x.id ? <Lucide name="check" size={20} color={colors.brandPrimary} /> : null}</View>
              </View>
            }
          />
        ))}
        <Row
          testID="tt-tile-gare-add"
          accent
          chevron={false}
          label={gares.length ? "Autre gare…" : "Ajouter ma gare"}
          onPress={() => {
            onClose();
            router.push("/horaires?add=1&from=home" as any);
          }}
        />
      </Group>
    </Sheet>
  );
}
