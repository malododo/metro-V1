// V13 : le retour (bouton ou geste du bord de l'écran, Android) passe d'abord par ce qui est ouvert DANS la page — une
// feuille, une fiche agrandie, la recherche — avant de quitter la page. Chaque page déclare ses « retours intérieurs »
// (le dernier déclaré passe en premier) ; le garde de l'appli (app/_layout.tsx) les consulte avant tout le reste.
// Sans cela, le geste de retour sur la carte avec une fiche ouverte faisait sortir de la carte d'un coup.
import { useEffect, useRef } from "react";
import { noteQuiet } from "@/src/quiet";

type Fn = () => boolean;
const stack: { fn: { current: Fn } }[] = [];

/** Appelé par le garde de l'appli : vrai si un retour intérieur a été fait (la page reste). */
export function backInside(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    try {
      if (stack[i].fn.current()) return true;
    } catch (err) { noteQuiet("backStack:backInside", err); }
  }
  return false;
}

/** Une page déclare son retour intérieur tant que `active` est vrai : `fn` ferme ce qui est ouvert et rend vrai, ou rend
 *  faux s'il n'y a rien à fermer (le retour quitte alors la page). */
export function useBackInside(active: boolean, fn: Fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const item = { fn: ref };
    stack.push(item);
    return () => {
      const i = stack.indexOf(item);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}
