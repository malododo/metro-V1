// 10.0 (animations, planche 14 « La carte devient une page ») : la carte touchée s'agrandit jusqu'à remplir l'écran, et
// devient la page de son détail ; en la fermant, la page se replie dans sa carte. Le cadre part de la place de la carte
// (mesurée au toucher : measureInWindow), ses coins s'arrondissent de moins en moins, le contenu arrive en fondu à la fin.
// « Réduire les animations » : un simple fondu. Retour Android et geste de retour : la page se replie.
import React from "react";
import { View } from "react-native";

export type Rect = { x: number; y: number; w: number; h: number };

/** Mesurer une carte au moment du toucher (sa place dans la fenêtre), pour la page qui en sortira. */
export function measureRect(ref: React.RefObject<React.ComponentRef<typeof View> | null>, then: (r: Rect | null) => void) {
  const v = ref.current as any;
  if (!v?.measureInWindow) return then(null);
  v.measureInWindow((x: number, y: number, w: number, h: number) => then(w > 0 && h > 0 ? { x, y, w, h } : null));
}
