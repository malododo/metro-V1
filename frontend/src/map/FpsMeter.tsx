// V11 suite (point 16) : mesurer la fluidité de la carte sur le téléphone (Labo › Images par seconde). Le compteur
// regarde les images de l'appli (la boucle qui fait avancer les rames et répond au doigt) : la moyenne sur 2 secondes
// et la plus longue image (en ms). Les deux nombres se comparent avant et après une mise à jour.
import React, { useEffect, useState } from "react";
import { View } from "react-native";

import { Text } from "@/src/components/TText";
import { fonts } from "@/src/theme";
import { t } from "@/src/i18n";
import { takeMapFrames } from "@/src/map/perf";

// V13 (point 20, « mesuré ») : les images perdues — une image qui dure deux fois la cadence de l'écran en perd une, trois
// fois en perd deux… Comptées sur les 2 dernières secondes, et en tout depuis l'ouverture du compteur : on fait une
// transition, on regarde le nombre monter (ou pas). Le compteur est posé sur toute l'appli (app/_layout.tsx).
let lostTotal = 0;
export function FpsMeter({ top }: { top: number }) {
  const [v, setV] = useState({ fps: 0, worst: 0, map: 0, mapWorst: 0, lost: 0, total: 0 });
  useEffect(() => {
    let raf = 0;
    let n = 0;
    let t0 = 0;
    let prev = 0;
    let worst = 0;
    let lost = 0;
    let base = 1000 / 60; // la cadence de l'écran : la plus courte image vue (8,3 ms à 120 Hz)
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (prev) {
        const dt = t - prev;
        worst = Math.max(worst, dt);
        if (dt >= 6) base = Math.min(base * 1.0005, Math.max(6, Math.min(base, dt))); // suit l'écran, remonte doucement
        // une pause de plus d'1/4 s : l'appli était en arrière-plan ou la page dormait, rien de perdu à l'écran
        if (dt < 250) {
          const k = Math.max(0, Math.round(dt / base) - 1);
          lost += k;
          lostTotal += k;
        }
      }
      prev = t;
      if (!t0) t0 = t;
      n++;
      if (t - t0 >= 2000) {
        // la carte ne dessine que quand elle bouge : moins de 10 images en 2 s, elle était immobile (« — »)
        const mf = takeMapFrames();
        const mapFps = mf.n >= 20 ? Math.round((mf.n * 1000) / (t - t0)) : 0;
        setV({ fps: Math.round((n * 1000) / (t - t0)), worst: Math.round(worst), map: mapFps, mapWorst: mf.n >= 20 ? mf.worst : 0, lost, total: lostTotal });
        n = 0;
        t0 = t;
        worst = 0;
        lost = 0;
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
      <Text allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: 13, color: !v.map ? "#AEAEB2" : v.map >= 55 ? "#34C759" : v.map >= 40 ? "#FFCC00" : "#FF453A", fontVariant: ["tabular-nums"] }}>
        {v.map ? `${t("carte")} ${v.map} i/s · ${v.mapWorst} ms` : `${t("carte")} —`}
      </Text>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: 13, color: v.lost === 0 ? "#34C759" : v.lost <= 3 ? "#FFCC00" : "#FF453A", fontVariant: ["tabular-nums"] }}>
        {`${t("perdues")} ${v.lost} · ${t("en tout")} ${v.total}`}
      </Text>
    </View>
  );
}
