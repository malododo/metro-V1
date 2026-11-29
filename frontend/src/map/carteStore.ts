// V11 (Q06) : la carte gardée vivante (voir src/map/CarteHost.tsx). Une fois demandée (première visite, ou
// préchauffage quelques secondes après l'ouverture de l'appli), elle reste montée jusqu'à la fermeture de l'appli.
let wanted = false;
const subs = new Set<() => void>();

export function requestCarte() {
  if (wanted) return;
  wanted = true;
  subs.forEach((f) => f());
}
export function carteWanted() {
  return wanted;
}
export function onCarteWanted(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}
