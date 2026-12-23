// V11 (Q06) : la carte toujours prête. Au lieu de relancer la page de carte (et son moteur) à chaque ouverture, elle
// est posée une seule fois au-dessus de l'appli, puis cachée (invisible, sans toucher) quand on va ailleurs et
// montrée quand on revient sur /carte : ouverture instantanée, même endroit, lignes déjà dessinées. Elle est préparée
// en coulisse quelques secondes après l'ouverture de l'appli, pour que même la première visite soit rapide.
import { useGlobalSearchParams, usePathname } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Platform, StyleSheet } from "react-native";

import { CarteParams, CarteView } from "@/app/carte";
import { carteWanted, onCarteWanted, requestCarte } from "@/src/map/carteStore";
import { reduceMotionNow } from "@/src/a11y";
import { useTheme, ink } from "@/src/theme";

export function CarteHost() {
  const path = usePathname();
  const gp = useGlobalSearchParams();
  const [on, setOn] = useState(carteWanted());
  useEffect(() => {
    const off = onCarteWanted(() => setOn(true));
    // demandée avant que ce composant écoute (ouverture directe sur /carte) : on la montre quand même
    if (carteWanted()) setOn(true);
    return off;
  }, []);
  useEffect(() => {
    if (Platform.OS === "web" || (globalThis as any).__STATIC) return; // le site et les aperçus : seulement à la demande
    const id = setTimeout(requestCarte, 6000);
    return () => clearTimeout(id);
  }, []);
  const visible = path === "/carte";
  const last = useRef<CarteParams>({});
  if (visible) last.current = gp as CarteParams;
  // V12.5.9 (bug du 8/12 : depuis un lieu, l'ouverture de la carte grésillait) : la carte elle-même n'est plus jamais
  // fondue (la transparence animée d'une vue dessinée par le moteur de carte scintille, et on voyait l'ancien endroit
  // sauter jusqu'au lieu). Un voile uni passe par-dessus : il se pose (0,14 s), la carte est montrée ou cachée d'un
  // coup dessous et a le temps d'aller au lieu, puis le voile s'efface (0,2 s).
  const { scheme, colors } = useTheme();
  const op = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const veil = useRef(new Animated.Value(0)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    veil.stopAnimation();
    if (reduceMotionNow()) {
      op.setValue(visible ? 1 : 0);
      return;
    }
    Animated.timing(veil, { toValue: 1, duration: visible ? 110 : 90, useNativeDriver: true }).start(({ finished }) => {
      if (!finished) return;
      op.setValue(visible ? 1 : 0);
      Animated.timing(veil, { toValue: 0, delay: visible ? 130 : 20, duration: visible ? 180 : 140, useNativeDriver: true }).start();
    });
  }, [visible, op, veil]);
  const veilColor = scheme === "dark" ? ink.night : colors.surfaceSecondary; // V14 (23/12) : le gris des pages, plus d'éclair beige
  if (!on) return null;
  return (
    <>
    <Animated.View
      pointerEvents={visible ? "auto" : "none"}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!visible}
      style={[StyleSheet.absoluteFill, { opacity: op }]}
      testID="carte-host"
    >
      <CarteView params={last.current} visible={visible} />
    </Animated.View>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veilColor, opacity: veil }]} />
    </>
  );
}
