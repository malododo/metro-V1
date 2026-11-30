// Le défilement d'une page ou d'une feuille se bloque pendant qu'on réordonne une liste au doigt (DragList).
// Module à part : IosList et Sheet s'en servent tous les deux (sans import circulaire).
import React from "react";

export const ScrollLock = React.createContext<(locked: boolean) => void>(() => undefined);

// V11 suite, point 11 : la page ou la feuille défile d'elle-même quand le doigt qui tient une ligne approche de son bord.
// `nudge(dy)` fait défiler d'au plus dy points et renvoie de combien elle a vraiment défilé (0 au bout).
export const ScrollNudge = React.createContext<((dy: number) => number) | null>(null);
