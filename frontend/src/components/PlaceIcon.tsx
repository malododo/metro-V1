// V12.1 (point 13) : l'icône d'un lieu, partout la même (Mes lieux, la page du lieu, l'accueil) : une icône au trait
// blanche sur sa couleur, un emoji, ou l'initiale du lieu.
import Lucide from "@react-native-vector-icons/lucide";
import { View } from "react-native";

import { Text } from "@/src/components/TText";
import { placeColor, placeGlyph } from "@/src/places";
import { fonts, ink } from "@/src/theme";

export function PlaceIcon({ place, size = 32, testID }: { place: { icon: string; name: string; color?: string | null }; size?: number; testID?: string }) {
  const g = placeGlyph(place);
  const emoji = g.kind === "text" && place.icon.startsWith("emoji:");
  return (
    <View testID={testID} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), backgroundColor: emoji ? "#FFF4D6" : placeColor(place), alignItems: "center", justifyContent: "center" }}>
      {g.kind === "icon" ? (
        <Lucide name={g.value as any} size={Math.round(size * 0.56)} color={ink.white} />
      ) : (
        <Text style={{ fontFamily: fonts.bold, fontSize: Math.round(size * (emoji ? 0.56 : 0.5)), color: emoji ? undefined : ink.white, lineHeight: Math.round(size * 0.72) }}>{g.value}</Text>
      )}
    </View>
  );
}
