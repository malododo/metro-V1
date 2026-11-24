// Le défilement d'une page ou d'une feuille se bloque pendant qu'on réordonne une liste au doigt (DragList).
// Module à part : IosList et Sheet s'en servent tous les deux (sans import circulaire).
import React from "react";

export const ScrollLock = React.createContext<(locked: boolean) => void>(() => undefined);
