// Mode Transport : la liste de vos métros, RER et bus (autant que vous voulez de chaque). Les N premiers (N = 1, 2 ou 3) sont sur l'écran,
// les autres attendent « en réserve ». En mode « Modifier », des flèches changent l'ordre (donc ce qui est affiché).
import React from "react";

import { ExtraStop, MAIN_STOP_ID, Profile, TransitEntry } from "@/src/api";

export type StopRow = {
  id: string;
  name: string;
  line: ExtraStop["line"];
  direction: string | null;
  main: boolean;
  minutes?: number | null;
};

// Liste ordonnée des arrêts du profil (ordre choisi, puis les nouveaux à la fin)
export function stopRows(p: Profile | undefined, transit?: TransitEntry[]): StopRow[] {
  if (!p?.station || !p.line) return [];
  const live = Object.fromEntries((transit ?? []).map((e) => [e.id, e.state === "ok" ? e.minutes : null]));
  const rows: StopRow[] = [
    { id: MAIN_STOP_ID, name: p.station.name, line: p.line, direction: p.both_directions ? null : p.direction, main: true, minutes: live[MAIN_STOP_ID] },
    ...(p.extras ?? []).map((x) => ({
      id: x.id,
      name: x.station.name,
      line: x.line,
      direction: x.both_directions ? null : x.direction,
      main: false,
      minutes: live[x.id],
    })),
  ];
  const rank = new Map((p.stop_order ?? []).map((id, i) => [id, i]));
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (rank.get(a.r.id) ?? 1000 + a.i) - (rank.get(b.r.id) ?? 1000 + b.i))
    .map((x) => x.r);
}
