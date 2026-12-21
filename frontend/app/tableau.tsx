// Mode tableau (8.0, développé en 9.0) : une vieille tablette, un ordinateur, un téléphone posé sur l'étagère… devient
// un OptiGo. Trois façons de le remplir :
//   · Départs  — l'heure, la météo, vos prochains départs (« partir dans 2 min »), la perturbation du moment ;
//   · Comme l'objet — exactement l'écran à encre du mur, en grand ;
//   · Grande horloge — l'heure en très grand, la date, la météo, et le prochain départ en une ligne.
// Remis à jour toutes les 30 secondes, les minutes décomptées entre deux ; l'écran reste allumé, l'appareil peut tourner
// (Android), les barres du système s'effacent ; papier le jour, encre la nuit, et si on veut une veilleuse : seulement
// l'heure, en gris sur noir. Pour les écrans OLED, le contenu se décale de quelques pixels chaque minute.
// Les boutons s'effacent d'eux-mêmes ; on touche pour les revoir. Se règle dans Réglages › Mode tableau.
import { DUR } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, useWindowDimensions, View } from "react-native";

import { useDeviceId } from "@/src/api";
import { BoardLook, BoardView, INK, PAPER, STATIC, useBoardData, useBoardOpts, useNow, useWakeLock } from "@/src/components/Board";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, fs, radii } from "@/src/theme";

export default function Board() {
  const router = useRouter();
  const params = useLocalSearchParams<{ d?: string }>();
  const mine = useDeviceId();
  const id = (params.d || mine.data || "").toString().toUpperCase();
  const { width, height } = useWindowDimensions();
  const [opts, setOpts] = useBoardOpts();
  const now = useNow();
  const [chrome, setChrome] = useState(true);
  const fade = useRef(new Animated.Value(1)).current;
  const hideT = useRef<any>(null);
  const v = useBoardData(id).data;
  useWakeLock(!STATIC);

  // les boutons s'effacent au bout de 5 s ; un toucher les rappelle
  const poke = () => {
    setChrome(true);
    Animated.timing(fade, { toValue: 1, duration: DUR.small, useNativeDriver: true }).start();
    clearTimeout(hideT.current);
    if (STATIC) return;
    hideT.current = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 600, useNativeDriver: true }).start(() => setChrome(false)), 5000);
  };
  useEffect(() => {
    poke();
    return () => clearTimeout(hideT.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const night = v?.sun ? v.sun.night : now.getHours() >= 21 || now.getHours() < 7;
  const c = opts.night && night ? INK : opts.look === "ink" || (opts.look === "auto" && night) ? INK : PAPER;
  const full = () => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const el: any = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => undefined);
  };
  const pill = { height: 40, paddingHorizontal: 14, borderRadius: radii.round, justifyContent: "center" as const, borderWidth: 1.5, borderColor: c.ink };

  return (
    <Pressable onPress={poke} style={{ flex: 1, backgroundColor: c.bg, cursor: chrome ? "auto" : "none" } as any} testID="board">
      <BoardView id={id} opts={opts} w={width} h={height} now={now} />

      {/* les boutons, qui s'effacent */}
      <Animated.View pointerEvents={chrome ? "auto" : "none"} style={{ position: "absolute", top: 14, right: 14, left: 14, flexDirection: "row", justifyContent: "space-between", opacity: fade }}>
        <Pressable
          testID="board-back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/espace" as any))}
          style={{ height: 40, paddingHorizontal: 14, borderRadius: radii.round, backgroundColor: c.ink, flexDirection: "row", alignItems: "center", gap: 6 }}
        >
          <Lucide name="chevron-left" size={18} color={c.bg} />
          <Text style={{ fontFamily: fonts.semibold, fontSize: fs.text, color: c.bg }}>{t("Quitter")}</Text>
        </Pressable>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["auto", "paper", "ink"] as BoardLook[]).map((l) => (
            <Pressable key={l} testID={`board-look-${l}`} onPress={() => setOpts({ look: l })} style={[pill, { backgroundColor: opts.look === l ? c.ink : "transparent" }]}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: fs.text, color: opts.look === l ? c.bg : c.ink }}>{l === "auto" ? t("Auto") : l === "paper" ? t("Jour") : t("Nuit")}</Text>
            </Pressable>
          ))}
          {/* V11 (Q03) : plus de roue des réglages — la page Mode tableau n'existe plus (D01), elle ramenait à l'accueil ;
              et sur un téléphone, la rangée de boutons dépassait de l'écran */}
          {Platform.OS === "web" ? (
            <Pressable testID="board-full" onPress={full} style={[pill, { width: 40, paddingHorizontal: 0, alignItems: "center" }]}>
              <Lucide name="maximize" size={18} color={c.ink} />
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}

