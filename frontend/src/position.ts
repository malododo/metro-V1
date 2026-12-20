// V14 (MAP-06) : la position du téléphone, jamais sans limite de temps. Avant, « Me localiser » et 8 autres appels
// attendaient le GPS sans fin : le bouton restait bloqué, sans rien dire, quand le téléphone ne trouvait pas de position.
import * as Location from "expo-location";
import { within } from "@/src/timebox";

export { within };

export const POS_TIMEOUT_MS = 10000;

/** Une position fraîche, 10 s au plus ; `null` sinon. */
export function freshPosition(ms: number = POS_TIMEOUT_MS): Promise<Location.LocationObject | null> {
  return within<Location.LocationObject>(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), ms);
}

/** La dernière position connue (moins de `maxAge`), sinon une fraîche ; 10 s au plus en tout ; `null` sinon. */
export async function somePosition(maxAge: number, ms: number = POS_TIMEOUT_MS): Promise<Location.LocationObject | null> {
  const t0 = Date.now();
  const last = await within<Location.LocationObject | null>(Location.getLastKnownPositionAsync({ maxAge }), Math.min(2000, ms));
  if (last) return last;
  return freshPosition(Math.max(500, ms - (Date.now() - t0)));
}
