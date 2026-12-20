// V14 (HOR-05, maquette A2 validée le 20/12) : « Régler » la tuile Horaires (appui long sur la tuile). Sa taille (Petit,
// Moyen, Grand, Très grand) avec l'aperçu, puis la gare qu'elle montre (une gare de « Gares et stations », ou une
// autre à ajouter). Sans gare, la tuile montre la station.
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { View } from "react-native";

import { haptic } from "@/src/a11y";
import { CheckRow, Group, Row } from "@/src/components/IosList";
import { Sheet } from "@/src/components/Sheet";
import { ShortcutTile, TileData, tileBg } from "@/src/components/ShortcutTiles";
import { Text } from "@/src/components/TText";
import { Segmented } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { tileGareOf, useMyStations, useTileGare } from "@/src/myStations";
import { fonts, useTheme } from "@/src/theme";

// les tailles de la tuile (celles de la grille de l'accueil) : Petit = 2 places, Moyen = 4, Grand = toute la largeur,
// Très grand = toute la largeur sur quatre rangées
const SIZES = [
  { value: "1", label: "Petit" },
  { value: "2", label: "Moyen" },
  { value: "3", label: "Grand" },
  { value: "4", label: "Très grand" },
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
  const sc = size >= 4 ? 0.62 : 1;
  return (
    <Sheet visible={visible} title={t("Horaires")} onClose={onClose} grouped testID="tt-tile-sheet">
      <View style={{ paddingTop: 4 }}>
        <Segmented
          testID="tt-tile-size"
          value={String(size) as (typeof SIZES)[number]["value"]}
          onChange={(v) => {
            const ok = onSize(Number(v) as 1 | 2 | 3 | 4);
            setNoRoom(!ok);
            haptic(ok ? "select" : "warning");
          }}
          options={SIZES.map((x) => ({ value: x.value, label: t(x.label) }))}
        />
        {noRoom ? (
          <Text style={{ marginTop: 8, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13.5, color: colors.error }} testID="tt-tile-noroom">
            {t("Plus de place sur l’accueil pour cette taille : réduisez ou retirez un raccourci.")}
          </Text>
        ) : null}
        <View style={{ marginTop: 16, alignItems: "center", paddingVertical: 14, borderRadius: 22, backgroundColor: scheme === "dark" ? colors.surfaceSecondary : colors.surface }} testID="tt-tile-preview">
          <View style={{ width: w * sc, height: h * sc, overflow: "hidden" }}>
            <View
              pointerEvents="none"
              style={{ width: w, height: h, borderRadius: 12, overflow: "hidden", backgroundColor: tileBg(colors, scheme === "dark"), transform: [{ translateX: (-w * (1 - sc)) / 2 }, { translateY: (-h * (1 - sc)) / 2 }, { scale: sc }] }}
            >
              <ShortcutTile k="timetables" size={size} d={data} title={t("Horaires")} />
            </View>
          </View>
        </View>
      </View>
      <Group title="Gare" footer="Sans gare, la tuile montre ta station." testID="tt-tile-gares">
        {gares.map((x, i) => (
          <CheckRow
            key={x.id}
            testID={`tt-tile-gare-${i}`}
            label={x.name}
            sub={x.lines.filter((l) => l.mode === "train" || l.mode === "rer").map((l) => (l.mode === "rer" ? `RER ${l.code}` : l.code)).join(" · ")}
            selected={gare?.id === x.id}
            onPress={() => {
              haptic("select");
              setChosen(x.id);
            }}
          />
        ))}
        <Row
          testID="tt-tile-gare-add"
          accent
          chevron={false}
          label={gares.length ? "Choisir une autre gare" : "Ajouter ma gare"}
          onPress={() => {
            onClose();
            router.push("/horaires?add=1&from=home" as any);
          }}
        />
      </Group>
    </Sheet>
  );
}
