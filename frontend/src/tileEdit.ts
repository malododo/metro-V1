// V11 suite, point 7 : le mode « Modifier les raccourcis » (comme iOS et HyperOS). Une seule page à la fois est en
// modification ; la barre du haut de l'accueil montre alors « + » et « OK » à la place de ses boutons.
import { useSyncExternalStore } from "react";

export type TileOwner = "phone" | "screen";
type State = { owner: TileOwner | null; canAdd: boolean; onAdd: (() => void) | null; dragging: boolean };

let state: State = { owner: null, canAdd: false, onAdd: null, dragging: false };
const subs = new Set<() => void>();
const emit = (next: Partial<State>) => {
  state = { ...state, ...next };
  subs.forEach((f) => f());
};
const sub = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

export const startTileEdit = (owner: TileOwner) => emit({ owner, dragging: false });
export const stopTileEdit = () => emit({ owner: null, onAdd: null, canAdd: false, dragging: false });
/** La page en modification dit ce que fait « + » et s'il reste une place. */
export const setTileAdd = (onAdd: (() => void) | null, canAdd: boolean) => {
  if (state.onAdd !== onAdd || state.canAdd !== canAdd) emit({ onAdd, canAdd });
};
/** Pendant qu'une tuile suit le doigt : la page ne défile plus et ne change plus d'onglet. */
export const setTileDragging = (dragging: boolean): void => {
  if (state.dragging !== dragging) emit({ dragging });
};
export const tileEditState = () => state;
export function useTileEdit(): State {
  return useSyncExternalStore(sub, () => state, () => state);
}
