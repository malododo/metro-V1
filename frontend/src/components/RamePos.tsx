// Où se placer dans la rame (9.0) : la rame dessinée de profil, en route vers la droite, la bonne voiture pleine, de la
// couleur de la ligne ; dessous, en une ligne, « Montez en queue · voiture 5 sur 5 · pour la correspondance ».
// Les données viennent d'Île-de-France Mobilités et de la RATP (métro, RER A et B).
import React from "react";
import { View } from "react-native";

import type { RamePosition } from "@/src/api";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, ink } from "@/src/theme";

export const RAME_WHERE: Record<string, string> = { f: "Montez en tête", m: "Montez au milieu", b: "Montez en queue" };
const VIA: Record<string, string> = { escalator: "escalier mécanique", lift: "ascenseur", stairs: "escalier" };

/** Le conseil en mots, court : pour le message de l'objet. */
export function rameShort(p: RamePosition): string {
  return `${t(RAME_WHERE[p.where] ?? "Montez")} (${t(`voiture ${p.car} sur ${p.of}`)})`;
}

// `short` : sans la seconde ligne (le dessin montre déjà la bonne voiture ; le lecteur d'écran la dit en entier)
export function RamePos({ p, color, short, testID }: { p: RamePosition; color: string; short?: boolean; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const tint = color === ink.black || color.toUpperCase() === ink.white ? colors.onSurface : color;
  // La voiture 1 est en tête : la rame roule vers la droite, la tête est donc à droite.
  const cars = Array.from({ length: p.of }, (_, i) => p.of - i);
  const why = p.kind === "transfer" ? t("pour la correspondance") : p.to ? `${t("pour la sortie")} ${p.to}` : t("pour la sortie");
  return (
    <View style={s.box} testID={testID} accessibilityLabel={`${t(RAME_WHERE[p.where] ?? "")}, ${t(`voiture ${p.car} sur ${p.of}`)}, ${why}`}>
      <View style={s.row}>
        <View style={s.train}>
          {cars.map((n) => (
            <View key={n} style={[s.car, n === 1 && s.head, { backgroundColor: n === p.car ? tint : colors.border }]} />
          ))}
        </View>
        <Text style={[s.strong, { color: colors.onSurface }]} numberOfLines={1}>{t(RAME_WHERE[p.where] ?? "Montez")}</Text>
      </View>
      {short ? null : <Text style={s.text} numberOfLines={2}>
        {`${t(`voiture ${p.car} sur ${p.of}`).replace(/^./, (c) => c.toUpperCase())} · ${why}${p.via && VIA[p.via] ? ` · ${t(VIA[p.via])}` : ""}`}
      </Text>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: 2, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  train: { flexDirection: "row", alignItems: "center", gap: 2.5 },
  car: { width: 11, height: 8, borderRadius: 2 },
  head: { width: 14, borderTopRightRadius: 5, borderBottomRightRadius: 2.5 },
  text: { fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 18, color: c.muted },
  strong: { fontFamily: fonts.semibold, fontSize: fs.small },
}));
