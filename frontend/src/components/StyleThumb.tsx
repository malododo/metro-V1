// V11 suite, point 2 (maquette « Style : 6 styles dessinés ») : l'aperçu de chaque style dessiné comme celui de
// Sur mesure — des cases noires aux coins arrondis sur fond blanc, pas une photo de l'écran. Même dessin pour tous,
// avec la ligne et la station de l'objet.
import type { ReactNode } from "react";
import { StyleProp, View, ViewStyle } from "react-native";

import type { Line } from "@/src/api";
import type { StyleKey } from "@/src/transportStyle";
import { Text } from "@/src/components/TText";
import { inkFonts as fonts } from "@/src/theme";

const INK = "#000000";
const PAPER = "#FFFFFF";

function Badge({ code, size = 11 }: { code: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: INK, alignItems: "center", justifyContent: "center", marginRight: 3 }}>
      <Text allowFontScaling={false} style={{ color: PAPER, fontFamily: fonts.bold, fontSize: size * 0.55, lineHeight: size * 0.7 }}>{code}</Text>
    </View>
  );
}

function Case({ style, children, dark }: { style?: StyleProp<ViewStyle>; children?: ReactNode; dark?: boolean }) {
  return <View style={[{ borderWidth: 1.5, borderColor: INK, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 3, overflow: "hidden", backgroundColor: dark ? INK : PAPER }, style]}>{children}</View>;
}

const T = (size: number, bold = true, color = INK) => ({ fontFamily: bold ? fonts.bold : fonts.medium, fontSize: size, color, lineHeight: size * 1.2 });

export function StyleThumb({ k, line, station }: { k: StyleKey; line?: Line | null; station?: string | null }) {
  const code = line?.code ?? "4";
  const name = station || "Les Halles";
  const row = { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const };
  const stationRow = (upper = false) => (
    <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 1 }}>
      <Badge code={code} />
      <Text allowFontScaling={false} style={[T(9), { flexShrink: 1 }]} numberOfLines={1}>{upper ? name.toUpperCase() : name}</Text>
    </View>
  );
  let body: ReactNode = null;
  if (k === "quai")
    body = (
      <>
        <Case dark style={[row, { height: 22 }]}>
          <Text allowFontScaling={false} style={T(11, true, PAPER)}>8:46</Text>
          <Text allowFontScaling={false} style={T(7, true, PAPER)}>DIM 29 · 4°</Text>
        </Case>
        <Case style={[row, { flex: 1 }]}>
          {stationRow(true)}
          <Text allowFontScaling={false} style={T(20)}>7</Text>
        </Case>
      </>
    );
  else if (k === "epure")
    body = (
      <>
        <Case style={{ flex: 1, justifyContent: "space-between" }}>
          {stationRow()}
          <View style={[row, { alignItems: "flex-end" }]}>
            <Text allowFontScaling={false} style={[T(26), { lineHeight: 26 }]}>
              7<Text allowFontScaling={false} style={T(8)}> min</Text>
            </Text>
            <Text allowFontScaling={false} style={T(13)}>8:54</Text>
          </View>
        </Case>
        <Case style={[row, { height: 18, paddingVertical: 0 }]}>
          <Text allowFontScaling={false} style={T(9)}>8:46</Text>
          <Text allowFontScaling={false} style={T(9)}>4°</Text>
        </Case>
      </>
    );
  else if (k === "tableau")
    body = (
      <>
        <View style={[row, { height: 16, paddingHorizontal: 3, borderBottomWidth: 1.5, borderBottomColor: "#000000" }]}>
          <Text allowFontScaling={false} style={T(8)}>Prochains départs</Text>
          <Text allowFontScaling={false} style={T(8)}>8:46</Text>
        </View>
        <Case style={[row, { flex: 1 }]}>
          {stationRow()}
          <Text allowFontScaling={false} style={T(14)}>7 min</Text>
        </Case>
        <Case style={[row, { flex: 1 }]}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Badge code="1" />
            <Text allowFontScaling={false} style={T(9)}>Châtelet</Text>
          </View>
          <Text allowFontScaling={false} style={T(14)}>3 min</Text>
        </Case>
      </>
    );
  else if (k === "londres")
    body = (
      <Case dark style={{ flex: 1, justifyContent: "space-between" }}>
        <View style={row}>
          <Text allowFontScaling={false} style={{ fontFamily: "monospace", fontSize: 8, color: PAPER, flexShrink: 1 }} numberOfLines={1}>{`M${code} ${name}`}</Text>
          <Text allowFontScaling={false} style={{ fontFamily: "monospace", fontSize: 8, color: PAPER }}>7 min</Text>
        </View>
        <Text allowFontScaling={false} style={{ fontFamily: "monospace", fontSize: 18, color: PAPER, textAlign: "center" }}>8:46</Text>
      </Case>
    );
  else if (k === "gare") {
    const trains: [string, string, string][] = [["8:57", "Clermont-Fd", "11"], ["9:00", "Lyon Perrache", "K"]];
    body = (
      <>
        <Case dark style={[row, { height: 16, paddingVertical: 0 }]}>
          <Text allowFontScaling={false} style={T(8, true, PAPER)}>Départs · Gare de Lyon</Text>
          <Text allowFontScaling={false} style={T(8, true, PAPER)}>8:46</Text>
        </Case>
        <Case style={{ flex: 1, justifyContent: "center", gap: 3 }}>
          {trains.map(([h, d, v]) => (
            <View key={h} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text allowFontScaling={false} style={[T(8), { width: 24 }]}>{h}</Text>
              <Text allowFontScaling={false} style={[T(8), { flex: 1 }]} numberOfLines={1}>{d}</Text>
              <View style={{ borderWidth: 1.3, borderColor: INK, minWidth: 14, alignItems: "center" }}>
                <Text allowFontScaling={false} style={T(7)}>{v}</Text>
              </View>
            </View>
          ))}
        </Case>
      </>
    );
  } else
    body = (
      <View style={{ flex: 1, flexDirection: "row", gap: 4 }}>
        <Case style={{ flex: 2, justifyContent: "space-between" }}>
          {stationRow()}
          <Text allowFontScaling={false} style={[T(24), { lineHeight: 24 }]}>
            7<Text allowFontScaling={false} style={T(8)}> min</Text>
          </Text>
        </Case>
        <View style={{ flex: 1, gap: 4 }}>
          <Case style={{ flex: 1 }}>
            <Text allowFontScaling={false} style={T(13)}>8:46</Text>
          </Case>
          <Case style={{ flex: 1 }}>
            <Text allowFontScaling={false} style={T(13)}>4°</Text>
          </Case>
        </View>
      </View>
    );
  return <View style={{ flex: 1, gap: 4 }}>{body}</View>;
}
