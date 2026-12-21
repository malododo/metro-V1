// V12 (point 29, maquette page 11 « La règle ») : à droite de chaque ligne de Mes lieux, toujours quelque chose — jamais
// « — » :
//  · moins d'une heure, en temps réel : les minutes, le petit signal vert, et dessous « puis 11 min » ;
//  · moins d'une heure, sans temps réel : les minutes, et dessous « prévu » ;
//  · plus d'une heure : l'heure prévue (« 21:42 »), et dessous « prévu » ;
//  · plus rien aujourd'hui : l'heure du premier passage, et dessous « demain » (ou le jour) ;
//  · rien dans les 7 jours : « Pas de passage ».
import { useQuery } from "@tanstack/react-query";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Text } from "@/src/components/TText";

import { lineNextPassage } from "@/src/api";
import type { ScreenLine } from "@/src/components/LineSheet";
import { t } from "@/src/i18n";
import { fonts, makeStyles, fs, ink } from "@/src/theme";

const GREEN = ink.green;
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// minutes d'ici à « 21:42 » (le lendemain si l'heure est passée)
function minutesTo(hm: string, now = new Date()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  if (!m) return null;
  let d = (+m[1] * 60 + +m[2]) - (now.getHours() * 60 + now.getMinutes());
  if (d < -60) d += 24 * 60;
  return Math.max(0, d);
}

export function LiveSignal({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 19a14 14 0 0 1 14-14M5 12a7 7 0 0 1 7-7" stroke={GREEN} strokeWidth={2.6} strokeLinecap="round" />
      <Circle cx={5} cy={19} r={1.6} fill={GREEN} />
    </Svg>
  );
}

export function PassageCell({ line, entry, testID }: { line: ScreenLine; entry: any; testID?: string }) {
  const s = useStyles();
  const ok = entry && entry.state === "ok" && entry.minutes != null;
  // rien dans les départs à venir : on demande la fiche horaire (aujourd'hui plus tard, demain, ou un autre jour)
  const q = useQuery({
    queryKey: ["next-passage", line.station.id, line.line.id, line.both ? "" : line.direction ?? ""],
    queryFn: () => lineNextPassage(line.station.id, line.line.id, line.both ? "" : line.direction ?? ""),
    enabled: !ok,
    staleTime: 5 * 60_000,
  });

  if (ok) {
    const min: number = entry.minutes;
    if (min >= 60) return <Big testID={testID} value={entry.time} sub={t("prévu")} />;
    const live = entry.realtime === true;
    const nxt = (entry.following ?? [])[0];
    const then = live && nxt ? minutesTo(nxt) : null;
    return <Big testID={testID} value={String(min)} unit="min" live={live} sub={live ? (then != null ? `${t("puis")} ${then} min` : undefined) : t("prévu")} />;
  }
  const n = q.data;
  if (n?.time != null) {
    if (n.days === 0) {
      const m = n.minutes ?? minutesTo(n.time) ?? 99;
      return m < 60 ? <Big testID={testID} value={String(m)} unit="min" sub={t("prévu")} /> : <Big testID={testID} value={n.time} sub={t("prévu")} />;
    }
    const day = n.days === 1 ? t("demain") : t(DAYS[new Date(`${n.date}T12:00:00`).getDay()]);
    return <Big testID={testID} value={n.time} sub={day} />;
  }
  if (n?.none) {
    return (
      <View style={s.col} testID={testID}>
        <Text style={[s.none, { maxWidth: 64 }]} numberOfLines={2}>{t("Pas de passage")}</Text>
      </View>
    );
  }
  if (n?.unknown) return <Text style={s.none} testID={testID}>{t("Sans horaires")}</Text>;
  // le temps de demander : une petite place vide plutôt qu'un tiret
  return <View style={s.col} testID={testID} />;
}

function Big({ value, unit, sub, live, testID }: { value: string; unit?: string; sub?: string; live?: boolean; testID?: string }) {
  const s = useStyles();
  return (
    <View style={s.col} testID={testID}>
      <View style={s.top}>
        {live ? <LiveSignal /> : null}
        <Text style={s.big}>
          {value}
          {unit ? <Text style={s.unit}>{` ${unit}`}</Text> : null}
        </Text>
      </View>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  col: { alignItems: "flex-end", minWidth: 44 },
  top: { flexDirection: "row", alignItems: "center", gap: 4 },
  big: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  unit: { fontFamily: fonts.semibold, fontSize: fs.small },
  sub: { fontFamily: fonts.regular, fontSize: fs.small, color: ink.gray },
  none: { fontFamily: fonts.regular, fontSize: fs.small, color: ink.gray, textAlign: "right" },
}));
