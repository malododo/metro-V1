// V11 (Q06) : la carte toujours prête. Au lieu de relancer la page de carte (et son moteur) à chaque ouverture, elle
// est posée une seule fois au-dessus de l'appli, puis cachée (invisible, sans toucher) quand on va ailleurs et
// montrée quand on revient sur /carte : ouverture instantanée, même endroit, lignes déjà dessinées. Elle est préparée
// en coulisse quelques secondes après l'ouverture de l'appli, pour que même la première visite soit rapide.
import { useGlobalSearchParams, usePathname } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Platform, StyleSheet } from "react-native";

import { CarteParams, CarteView } from "@/app/carte";
import { carteWanted, onCarteWanted, requestCarte } from "@/src/map/carteStore";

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
  const op = useRef(new Animated.Value(visible ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(op, { toValue: visible ? 1 : 0, duration: visible ? 180 : 120, useNativeDriver: true }).start();
  }, [visible, op]);
  if (!on) return null;
  return (
    <Animated.View
      pointerEvents={visible ? "auto" : "none"}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={!visible}
      style={[StyleSheet.absoluteFill, { opacity: op }]}
      testID="carte-host"
    >
      <CarteView params={last.current} visible={visible} />
    </Animated.View>
  );
}
