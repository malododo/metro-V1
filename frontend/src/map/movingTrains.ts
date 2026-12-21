// V14 (ARCH-02) : les rames en mouvement du Labo, posées sur la carte.
import { useEffect, useMemo, useState } from "react";
import { Device } from "@/src/api";
import { screenLines } from "@/src/components/LineSheet";
import { useLabo } from "@/src/labo";
import type { MovingTrain } from "@/src/map/bridge";
import { useMetro } from "@/src/useMetro";
import { ink } from "@/src/theme";

// 10.0 (Labo, « Rame en mouvement ») : la prochaine rame de chaque ligne suivie, posée sur le tracé en amont de sa
// station, à la distance que la rame parcourt en ce qu'il reste de minutes (vitesse moyenne du mode, arrêts compris) ;
// elle glisse toutes les 5 secondes, jusqu'à la station. C'est une estimation : le temps réel donne l'heure de passage,
// pas la position des rames.
const SPEED_M_PER_MIN: Record<string, number> = { metro: 450, rer: 750, train: 900, transilien: 800, tram: 300, bus: 250 };
export function useMovingTrains(device: Device | undefined, visible = true): MovingTrain[] | undefined {
  const [labo] = useLabo();
  const m = useMetro();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!labo.moving_train || !visible) return; // carte cachée (V11, Q06) : elle ne travaille pas
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [labo.moving_train, visible]);
  const lines = new Map(screenLines(device).map((l) => [l.id, l]));
  const at = (m.v?.clock?.epoch ?? now / 1000) * 1000; // l'heure à laquelle les minutes ont été calculées
  const out: MovingTrain[] = [];
  for (const e of labo.moving_train ? (m.v?.transit ?? []) : []) {
    const l = lines.get(e.id);
    if (!l || e.state !== "ok" || e.minutes == null || e.visible === false || !l.station.lat) continue;
    const left = Math.max(0, e.minutes - (now - at) / 60000);
    if (left > 20) continue; // trop loin pour être utile sur la carte
    out.push({
      id: e.id,
      line: l.line.id,
      color: l.line.color || ink.blue,
      label: l.line.code,
      st: { lat: l.station.lat, lon: l.station.lon },
      back: left * (SPEED_M_PER_MIN[l.line.mode ?? "metro"] ?? 400),
      dest: e.destination || l.direction || "",
      ms: 4800,
    });
  }
  const key = JSON.stringify(out);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => out, [key]); // le même envoi tant que rien ne bouge (pas à chaque rendu de la carte)
  return labo.moving_train ? list : undefined;
}
