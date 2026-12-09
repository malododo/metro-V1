// V13, point 7 : l'appli sait si elle est hors ligne. Chaque demande au serveur le dit (src/api.ts) : pas de réponse
// du tout → hors ligne ; une réponse, même une erreur → en ligne. Pas de module de plus dans l'APK : le serveur est la
// seule chose que l'appli doit joindre, c'est donc lui qui dit si « le réseau » est là.
import React from "react";

let down = false;
const subs = new Set<(d: boolean) => void>();

export function setNetDown(d: boolean) {
  if (d === down) return;
  down = d;
  subs.forEach((f) => f(d));
}
export const netDown = () => down;

export function useNetDown() {
  const [d, setD] = React.useState(down);
  React.useEffect(() => {
    subs.add(setD);
    setD(down);
    return () => {
      subs.delete(setD);
    };
  }, []);
  return d;
}
// pour envoyer la file dès le retour du réseau (app/_layout.tsx)
export function subscribeNet(f: (down: boolean) => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}
