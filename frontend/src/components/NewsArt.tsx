// V11 (D32) : les illustrations des Nouveautés, dessinées (pas de captures de l'appli), dans l'esprit d'HyperOS 4 :
// un fond gris clair arrondi, un ou deux téléphones stylisés qui sortent du cadre, et seulement des formes simples
// aux couleurs de l'appli. Chaque nouveauté a la sienne.
import Lucide from "@react-native-vector-icons/lucide";
import { View } from "react-native";

import { GUIMARD } from "@/src/guimard";
import { Text } from "@/src/components/TText";
import { inkFonts, useTheme } from "@/src/theme";

export type ArtKind = "accueils" | "reveil" | "raccourcis" | "gares" | "widgets" | "places" | "voie" | "hyperos" | "carte";

const bar = (w: number | string, h = 6, c = "#D9D9DE", r = 3) => <View style={{ width: w as any, height: h, borderRadius: r, backgroundColor: c }} />;

// un téléphone stylisé : cadre noir, écran blanc, petite caméra ; son contenu est donné
function Phone({ w, h, left, top, children, dark }: { w: number; h: number; left: number; top: number; children: React.ReactNode; dark?: boolean }) {
  return (
    <View style={{ position: "absolute", left, top, width: w, height: h, borderRadius: 26, borderWidth: 4, borderColor: "#1C1C1E", backgroundColor: dark ? "#1C1C1E" : "#FFFFFF", overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 }}>
      <View style={{ position: "absolute", top: 7, alignSelf: "center", width: 9, height: 9, borderRadius: 5, backgroundColor: "#1C1C1E", zIndex: 2 }} />
      {children}
    </View>
  );
}

export function NewsArt({ kind, height = 190 }: { kind: ArtKind; height?: number }) {
  const { scheme, colors } = useTheme();
  const bg = scheme === "dark" ? "#2C2C2E" : "#ECECF0";
  const blue = colors.brandPrimary;
  // V11 suite (point 13, maquette « Nouveautés 11.0 ») : deux dessins plus bas (150 points), sans téléphone
  if (kind === "places" || kind === "voie")
    return (
      <View style={{ height: 150, borderRadius: 18, backgroundColor: scheme === "dark" ? "#2C2C2E" : "#EEF0F4", overflow: "hidden" }} testID={`news-art-${kind}`}>
        {kind === "places" ? (
          <>
            {/* les tuiles de Mon écran et de Mes transports, à côté de l'écran en noyer */}
            <View style={{ position: "absolute", left: 24, top: 22, flexDirection: "row", gap: 8 }}>
              {["#FF9500", "#FF3B30", "#34C759"].map((c) => (
                <View key={c} style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: c }} />
              ))}
            </View>
            <View style={{ position: "absolute", left: 24, top: 80, flexDirection: "row", gap: 8 }}>
              <View style={{ width: 96, height: 44, borderRadius: 13, backgroundColor: "#0A84FF" }} />
              <View style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: "#30B0C7" }} />
            </View>
            <View style={{ position: "absolute", right: 22, top: 26, width: 110, height: 100, borderRadius: 16, backgroundColor: "#2E5D48", alignItems: "center", justifyContent: "center" }}>
              <View style={{ width: 86, height: 60, borderRadius: 8, backgroundColor: "#FFFFFF" }} />
            </View>
          </>
        ) : (
          /* le tableau d'une gare : deux trains et leur voie */
          <View style={{ position: "absolute", left: 28, right: 28, top: 26, bottom: 26, borderRadius: 12, backgroundColor: "#5B3A22", padding: 7 }}>
            <View style={{ flex: 1, borderRadius: 7, backgroundColor: "#FFFFFF", overflow: "hidden" }}>
              <View style={{ backgroundColor: "#000000", paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text allowFontScaling={false} style={{ color: "#FFFFFF", fontFamily: inkFonts.bold, fontSize: 11 }}>Départs · Paris Gare de Lyon</Text>
              </View>
              {[["9:00 Lyon Perrache", "K"], ["9:10 Hyères", "19"]].map(([x, v], i) => (
                <View key={v} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 8, paddingVertical: 4, borderBottomWidth: i ? 0 : 1, borderColor: "#000000" }}>
                  <Text allowFontScaling={false} style={{ color: "#000000", fontFamily: inkFonts.bold, fontSize: 11 }}>{x}</Text>
                  <View style={{ borderWidth: 1.5, borderColor: "#000000", paddingHorizontal: 4 }}>
                    <Text allowFontScaling={false} style={{ color: "#000000", fontFamily: inkFonts.bold, fontSize: 11 }}>{v}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    );
  return (
    <View style={{ height, borderRadius: 22, backgroundColor: bg, overflow: "hidden" }} testID={`news-art-${kind}`}>
      {kind === "accueils" ? (
        <>
          {/* deux téléphones : le bandeau vert de Mon écran, le bandeau bleu de Mes transports */}
          <Phone w={128} h={250} left={34} top={22}>
            <View style={{ height: 96, backgroundColor: GUIMARD.bandTop, padding: 12, paddingTop: 22, gap: 8 }}>
              {bar(70, 9, "rgba(255,255,255,0.9)", 4)}
              <View style={{ height: 44, borderRadius: 8, backgroundColor: "#5B3A29", padding: 4 }}>
                <View style={{ flex: 1, borderRadius: 5, backgroundColor: "#FFFFFF", padding: 5, gap: 4 }}>
                  {bar(34, 10, "#111", 3)}
                  {bar(50, 4)}
                </View>
              </View>
            </View>
            <View style={{ padding: 10, gap: 7 }}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: ["#0A84FF", "#30B0C7", "#AF52DE"][i] }} />
                  {bar(60 - i * 8)}
                </View>
              ))}
            </View>
          </Phone>
          <Phone w={128} h={250} left={196} top={62}>
            <View style={{ height: 92, backgroundColor: blue, padding: 12, paddingTop: 22, gap: 8 }}>
              {bar(66, 9, "rgba(255,255,255,0.9)", 4)}
              <View style={{ height: 22, borderRadius: 11, backgroundColor: "#FFFFFF" }} />
            </View>
            <View style={{ padding: 10, gap: 8 }}>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {["#FF9500", "#FF3B30", "#34C759", "#30B0C7"].map((c) => (
                  <View key={c} style={{ width: 20, height: 20, borderRadius: 6, backgroundColor: c }} />
                ))}
              </View>
              {bar(80)}
              {bar(60)}
            </View>
          </Phone>
        </>
      ) : kind === "reveil" ? (
        <>
          {/* un réveil, et la coche verte de l'objet qui confirme */}
          <Phone w={150} h={260} left={40} top={26}>
            <View style={{ padding: 14, paddingTop: 28, gap: 10 }}>
              {bar(60, 9, "#1C1C1E", 4)}
              <View style={{ borderRadius: 14, backgroundColor: "#F2F2F5", padding: 10, gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ width: 54, height: 22, borderRadius: 4, backgroundColor: "#1C1C1E" }} />
                  <View style={{ width: 30, height: 18, borderRadius: 9, backgroundColor: "#34C759" }} />
                </View>
                <View style={{ height: 1, backgroundColor: "#D9D9DE" }} />
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Lucide name="check" size={11} color="#1F9D47" />
                  {bar(70, 5, "#1F9D47")}
                </View>
              </View>
            </View>
          </Phone>
          <View style={{ position: "absolute", left: 214, top: 54, width: 112, height: 112, borderRadius: 56, backgroundColor: "#34C759", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 5 }}>
            <Lucide name="alarm-clock-check" size={54} color="#FFFFFF" />
          </View>
        </>
      ) : kind === "raccourcis" ? (
        <>
          {/* un raccourci soulevé qui s'agrandit, son coin à tirer */}
          <Phone w={300} h={230} left={30} top={30}>
            <View style={{ padding: 16, paddingTop: 30, gap: 14 }}>
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                <View style={{ width: 132, height: 46, borderRadius: 14, backgroundColor: "#FF9500", flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 }}>
                  <Lucide name="bell" size={18} color="#FFFFFF" />
                  {bar(56, 7, "rgba(255,255,255,0.9)", 4)}
                </View>
                <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: "#34C759", opacity: 0.35 }} />
                <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: "#30B0C7", opacity: 0.35 }} />
              </View>
              <View style={{ width: 170, borderRadius: 12, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E5E5EA", overflow: "hidden" }}>
                {["arrow-up-down", "move", "trash-2"].map((ic, i) => (
                  <View key={ic} style={{ height: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, borderTopWidth: i ? 1 : 0, borderTopColor: "#EFEFF2" }}>
                    {bar(i === 2 ? 40 : 54, 6, i === 2 ? "#FF3B30" : "#C7C7CC")}
                    <Lucide name={ic as any} size={12} color={i === 2 ? "#FF3B30" : "#1C1C1E"} />
                  </View>
                ))}
              </View>
            </View>
            <View style={{ position: "absolute", left: 136, top: 62, width: 22, height: 22, borderRadius: 11, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 4, elevation: 3 }}>
              <View style={{ width: 7, height: 7, borderRightWidth: 2, borderBottomWidth: 2, borderColor: blue, marginLeft: -2, marginTop: -2 }} />
            </View>
          </Phone>
        </>
      ) : kind === "hyperos" ? (
        <>
          {/* V11 suite n°2 : l'accueil flou, le raccourci soulevé, le menu en verre et l'arc blanc du coin */}
          <Phone w={300} h={230} left={30} top={30}>
            <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "#EEF2F8" }} />
            <View style={{ position: "absolute", left: 18, top: 36, width: 250, height: 44, borderRadius: 12, backgroundColor: "#DCE7F7", opacity: 0.6 }} />
            {["#9BD8E4", "#F7A9A4", "#A7E3B4"].map((c, i) => (
              <View key={c} style={{ position: "absolute", left: [18, 148, 212][i], top: 96, width: 50, height: 50, borderRadius: 14, backgroundColor: c, opacity: 0.45 }} />
            ))}
            <View style={{ position: "absolute", left: 80, top: 92, width: 56, height: 56, borderRadius: 16, backgroundColor: "#FF9500", alignItems: "center", justifyContent: "center", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
              <Lucide name="bell" size={26} color="#FFFFFF" />
            </View>
            <View style={{ position: "absolute", left: 122, top: 134, width: 22, height: 22, borderRightWidth: 4, borderBottomWidth: 4, borderColor: "#FFFFFF", borderBottomRightRadius: 16 }} />
            <View style={{ position: "absolute", left: 150, top: 24, width: 128, borderRadius: 16, backgroundColor: "rgba(250,250,252,0.97)", paddingVertical: 4, shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 12, elevation: 6 }}>
              {[["repeat", "#1C1C1E", 64], ["square-pen", "#1C1C1E", 76], ["trash-2", "#FF3B30", 52]].map(([ic, c, w]) => (
                <View key={ic as string} style={{ height: 26, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 11 }}>
                  <Lucide name={ic as any} size={13} color={c as string} />
                  {bar(w as number, 6, c === "#FF3B30" ? "#FF3B30" : "#C7C7CC")}
                </View>
              ))}
            </View>
          </Phone>
        </>
      ) : kind === "carte" ? (
        <>
          {/* V11 suite n°2 : la carte sans bande en bas — la colonne de droite et la bulle des lignes */}
          <Phone w={300} h={230} left={30} top={30}>
            <View style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "#F1ECDF" }} />
            <View style={{ position: "absolute", left: -20, top: 150, width: 360, height: 7, backgroundColor: "#E2231A", transform: [{ rotate: "-14deg" }] }} />
            <View style={{ position: "absolute", left: 40, top: 60, width: 7, height: 220, backgroundColor: "#0055C8", transform: [{ rotate: "-18deg" }] }} />
            <View style={{ position: "absolute", left: -20, top: 100, width: 360, height: 6, backgroundColor: "#00643C", transform: [{ rotate: "8deg" }] }} />
            <View style={{ position: "absolute", left: 14, top: 26, width: 190, height: 30, borderRadius: 15, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, elevation: 3 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#34C759" }} />
              {bar(80, 7, "#1C1C1E", 4)}
            </View>
            <View style={{ position: "absolute", right: 12, top: 66, width: 32, borderRadius: 10, backgroundColor: "#FFFFFF", overflow: "hidden", elevation: 3 }}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={{ height: 28, alignItems: "center", justifyContent: "center", backgroundColor: i === 1 ? "#1C1C1E" : "#FFFFFF" }}>
                  {i === 1 ? <View style={{ flexDirection: "row", gap: 2 }}>{["#E2231A", "#0055C8"].map((c) => <View key={c} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />)}</View> : bar(12, 4, "#8E8E93", 2)}
                </View>
              ))}
            </View>
            <View style={{ position: "absolute", right: 52, top: 66, width: 130, borderRadius: 14, backgroundColor: "#FFFFFF", padding: 9, gap: 6, elevation: 5 }}>
              {bar(60, 7, "#1C1C1E", 4)}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {["#E2231A", "#0055C8", "#00643C", "#BE418D", "#FFCD00", "#7FB2E5", "#62259D", "#D5C900"].map((c, i) => (
                  <View key={c} style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: c, opacity: i === 3 ? 0.3 : 1 }} />
                ))}
              </View>
            </View>
          </Phone>
        </>
      ) : kind === "gares" ? (
        <>
          {/* un tableau de gare : l'onglet Départs / Arrivées, l'heure, la voie dans sa case */}
          <Phone w={300} h={240} left={30} top={28}>
            <View style={{ padding: 14, paddingTop: 28, gap: 10 }}>
              <View style={{ height: 22, borderRadius: 11, backgroundColor: "#E9E9EE", flexDirection: "row", padding: 2 }}>
                <View style={{ flex: 1, borderRadius: 9, backgroundColor: "#FFFFFF" }} />
                <View style={{ flex: 1 }} />
              </View>
              {[["#1F9D47", "11"], ["#C2410C", "K"], ["#1F9D47", "?"]].map(([c, v], i) => (
                <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <View style={{ width: 36, height: 12, borderRadius: 3, backgroundColor: "#1C1C1E" }} />
                  <View style={{ flex: 1, gap: 4 }}>
                    {bar(110 - i * 16, 7, "#3A3A3C", 3)}
                    {bar(60, 5, c, 3)}
                  </View>
                  <View style={{ width: 28, height: 18, borderRadius: 5, borderWidth: 1.5, borderStyle: v === "?" ? "dashed" : "solid", borderColor: "#1C1C1E" }} />
                </View>
              ))}
            </View>
          </Phone>
        </>
      ) : (
        <>
          {/* les widgets à leur vraie forme */}
          <Phone w={300} h={250} left={30} top={26} dark>
            <View style={{ padding: 14, paddingTop: 30, gap: 10, flexDirection: "row", flexWrap: "wrap" }}>
              <View style={{ width: 264, height: 64, borderRadius: 16, backgroundColor: "#FFFFFF", padding: 10, gap: 6 }}>
                {bar(80, 7, "#1C1C1E", 3)}
                {bar(40, 16, "#1C1C1E", 4)}
              </View>
              <View style={{ width: 127, height: 92, borderRadius: 16, backgroundColor: blue, padding: 10, gap: 6 }}>
                {bar(50, 6, "rgba(255,255,255,0.8)")}
                {bar(70, 16, "#FFFFFF", 4)}
              </View>
              <View style={{ width: 127, height: 92, borderRadius: 16, backgroundColor: "#2C2C2E", padding: 10, gap: 8 }}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: ["#00A88F", "#0064B0", "#00A88F"][i] }} />
                    {bar(54, 6, "#8E8E93")}
                  </View>
                ))}
              </View>
            </View>
          </Phone>
        </>
      )}
    </View>
  );
}
