// V14 (HOR-05, maquettes A1 à A5 validées le 20/12) : ce que montre la tuile Horaires de l'accueil.
// - la gare choisie (ou la première gare de « Gares et stations ») : son tableau des départs, comme sur la page de la
//   gare (heure, destination, ligne et état, voie) ;
// - sans gare : la station (la première station de la liste, sinon celle de la première ligne suivie) et ses
//   prochains passages, sens par sens ;
// - la ligne de métro n'y est plus en double : elle est déjà dans la carte de vos lignes, juste au-dessus.
import type { Device, Line } from "@/src/api";
import { screenLines } from "@/src/components/LineSheet";
import { isGare, MyStation, tileGareOf, useMyStations, useTileGare } from "@/src/myStations";
import { GareRow, useGareBoard, useStopNext } from "@/src/trains";

export type TimetableTile =
  | { kind: "gare"; name: string; rows: GareRow[]; loading: boolean; failed: boolean }
  | { kind: "station"; name: string; rows: { line: Line; destination: string; minutes: number[] }[]; loading: boolean; failed: boolean }
  | { kind: "none" };

/** V14 (21/12) : le serveur range une grande gare en deux parties (grandes lignes, puis RER) ; la tuile, petite, garde
 * simplement les trains les plus proches d'abord (minuit passé, 00:10 vient après 23:50). */
export function soonest(rows: GareRow[], now = new Date()) {
  const base = now.getHours() * 60 + now.getMinutes();
  const at = (r: GareRow) => {
    const [h, m] = r.time.split(":").map(Number);
    return (h * 60 + m - base + 1560) % 1440;
  };
  return [...rows].sort((a, b) => at(a) - at(b));
}

export function useTimetableTile(device: Device | null | undefined, enabled: boolean) {
  const my = useMyStations();
  const [chosen] = useTileGare();
  const gare = tileGareOf(my.list, chosen);
  const followed = screenLines(device)[0]?.station;
  const station: MyStation | null = gare
    ? null
    : (my.list.find((x) => !isGare(x)) ??
      (followed && followed.lat != null && followed.lon != null ? { id: followed.id, name: followed.name, lat: followed.lat, lon: followed.lon, lines: followed.lines ?? [] } : null));
  const gb = useGareBoard(gare?.name, { at: gare, enabled: enabled && !!gare });
  const sn = useStopNext(station, enabled && !gare && !!station);
  let data: TimetableTile = { kind: "none" };
  if (gare) data = { kind: "gare", name: gare.name, rows: soonest(gb.rows), loading: gb.loading, failed: !!gb.why && !gb.rows.length };
  else if (station) {
    // les passages de toutes les lignes, le plus proche d'abord
    const rows: { line: Line; destination: string; minutes: number[] }[] = (sn.data?.lines ?? []).flatMap((l) =>
      l.directions.filter((d) => d.minutes.length).map((d) => ({ line: l.line, destination: d.destination, minutes: d.minutes })),
    );
    rows.sort((a, b) => a.minutes[0] - b.minutes[0]);
    data = { kind: "station", name: station.name, rows, loading: sn.isLoading || !!sn.data?.loading, failed: sn.isError && !sn.data };
  }
  // un toucher : Fiches horaires (20/12, Malo : sinon on n'y arrive plus) ; la gare y est en tête, à un toucher
  const href = "/horaires?from=home";
  return { data, href, gares: my.list.filter(isGare), ready: my.ready };
}
