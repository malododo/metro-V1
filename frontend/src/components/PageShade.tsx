// V14 (vidéo de Malo du 23/12, 90 images par seconde) : quand une page glisse par-dessus une autre, les deux ont le même gris.
// Rien ne montrait le bord de celle du dessus : ses cartes blanches semblaient coupées net, au milieu de nulle part. Comme sur
// iPhone, la page du dessous s'assombrit un peu pendant que l'autre la couvre, et s'éclaire quand elle revient, sur le fil de
// l'affichage. Le site a sa version, vide : PageShade.web.tsx.
// Ne pas importer « react-native-screens » ici : expo-router en a sa propre copie, et une deuxième empêche l'appli de s'ouvrir
// (essai Android du 23/12). On suit donc la navigation : « blur » (couverte), « focus » (revenue).
import React from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { reduceMotionNow } from "@/src/a11y";
import { DUR } from "@/src/motion";
import { ink, useTheme } from "@/src/theme";

export function PageShade({ children, navigation, route }: { children: React.ReactNode; navigation: any; route: { key: string } }) {
  const { scheme } = useTheme();
  const k = React.useRef(new Animated.Value(0)).current; // 0 : claire, 1 : couverte
  const key = route.key;
  React.useEffect(() => {
    const to = (v: number) => {
      k.stopAnimation();
      if (reduceMotionNow()) return k.setValue(0);
      Animated.timing(k, { toValue: v, duration: DUR.open, easing: Easing.inOut(Easing.quad), useNativeDriver: true }).start();
    };
    const offs = [
      // fermée (elle n'est plus dans la pile), elle s'en va claire : seule une page couverte s'assombrit
      navigation.addListener("blur", () => {
        if (navigation.getState()?.routes?.some((r: { key: string }) => r.key === key)) to(1);
      }),
      navigation.addListener("focus", () => to(0)),
      // quoi qu'il arrive, une page arrivée est claire
      navigation.addListener("transitionEnd", (e: any) => {
        if (!e?.data?.closing && navigation.isFocused()) (k.stopAnimation(), k.setValue(0));
      }),
    ];
    return () => offs.forEach((f: () => void) => f());
  }, [navigation, key, k]);
  const opacity = k.interpolate({ inputRange: [0, 1], outputRange: [0, scheme === "dark" ? 0.4 : 0.16] });
  return (
    <View style={{ flex: 1 }}>
      {children}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: ink.black, opacity }]} />
    </View>
  );
}
