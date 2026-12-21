// L'objet › Le bouton (V11, maquettes des réglages) : ce que fait chaque geste sur le bouton de l'objet, puis pendant
// un réveil.
import { StyleSheet, View } from "react-native";

import { Group, SubPage } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { fonts, makeStyles, useTheme, fs } from "@/src/theme";

const GESTURES = [
  { gesture: "Un appui", what: "Transport ⇄ Horloge" },
  { gesture: "Appui long", what: "Cadran suivant" },
  { gesture: "Deux appuis", what: "Changer de trajet" },
  { gesture: "Trois appuis", what: "QR code" },
  { gesture: "Appui de 4 s", what: "Tout recharger" },
];
const ALARM = [
  { gesture: "Un appui", what: "Répéter" },
  { gesture: "Appui long", what: "Arrêter" },
];

export default function DeviceButton() {
  const s = useStyles();
  const { colors } = useTheme();
  const list = (rows: typeof GESTURES) =>
    rows.map((b, i) => (
      <View key={b.gesture} style={[s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
        <Text style={s.gesture}>{b.gesture}</Text>
        <Text style={s.what}>{b.what}</Text>
      </View>
    ));
  return (
    <SubPage title="Le bouton" back="L’objet" testID="settings-device-button">
      <Group>{list(GESTURES)}</Group>
      <Group title="Pendant un réveil">{list(ALARM)}</Group>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  row: { minHeight: 50, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  gesture: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  what: { fontFamily: fonts.regular, fontSize: fs.body, color: c.muted, flexShrink: 1, textAlign: "right" },
}));
