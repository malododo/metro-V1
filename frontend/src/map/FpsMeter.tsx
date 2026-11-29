// V11 suite (point 16) : mesurer la fluidité de la carte sur le téléphone (Labo › Images par seconde). Le compteur
// regarde les images de l'appli (la boucle qui fait avancer les rames et répond au doigt) : la moyenne sur 2 secondes
// et la plus longue image (en ms). Les deux nombres se comparent avant et après une mise à jour.
import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { Text } from "@/src/components/TText";
import { fonts } from "@/src/theme";

export function FpsMeter({ top }: { top: number }) {
  const [v, setV] = useState({ fps: 0, worst: 0 });
  useEffect(() => {
    let raf = 0;
    let n = 0;
    let t0 = 0;
    let prev = 0;
    let worst = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (prev) worst = Math.max(worst, t - prev);
      prev = t;
      if (!t0) t0 = t;
      n++;
      if (t - t0 >= 2000) {
        setV({ fps: Math.round((n * 1000) / (t - t0)), worst: Math.round(worst) });
        n = 0;
        t0 = t;
        worst = 0;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const good = v.fps >= 55;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 12, top, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.72)" }} testID="fps-meter">
      <Text allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: 13, color: good ? "#34C759" : v.fps >= 40 ? "#FFCC00" : "#FF453A", fontVariant: ["tabular-nums"] }}>
        {`${v.fps} i/s · ${v.worst} ms`}
      </Text>
    </View>
  );
}
