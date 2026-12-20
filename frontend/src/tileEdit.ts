// V11 suite, point 7 : le mode « Modifier l'accueil » (comme iOS et HyperOS). Une seule page à la fois est en
// modification ; la barre du haut de l'accueil montre alors « OK » à la place de ses boutons.
// V11 suite n°2, point 3 (planches A à G, HyperOS 3) : l'appui long sur un raccourci. Le raccourci se soulève, le reste
// de l'accueil devient flou (« lift ») ; si le doigt bouge, on le déplace (le flou part) ; s'il se lève sans bouger, le
// menu en verre s'ouvre au-dessus, avec l'arc blanc du coin pour la taille (« menu ») ; tirer l'arc ou toucher − et +
// change la taille (« size », sans flou). Ce qui s'affiche par-dessus l'accueil vit dans TileFocusLayer.
import type React from "react";
import { useSyncExternalStore } from "react";

export type TileOwner = "phone" | "screen";
export type TileRect = { x: number; y: number; w: number; h: number };
export type TileAction = "settings" | "change" | "edit" | "remove";
/** Ce que la grille qui a le raccourci en main sait faire (appelé par la couche du dessus). */
export type FocusApi = {
  render: () => React.ReactNode;
  radius: number;
  canRemove: boolean;
  /** V14 (HOR-05) : « Régler » en tête du menu (la tuile Horaires : sa taille et sa gare) */
  canSettings?: boolean;
  onAction: (a: TileAction) => void;
  sizeLabel: () => string;
  canStep: (d: -1 | 1) => boolean;
  onStep: (d: -1 | 1) => void;
  onArcMove: (dx: number, dy: number) => void;
  /** V13 (façon HyperOS 4) : la plus petite et la plus grande taille possibles du raccourci tenu (son cadre visible) */
  bounds?: () => { minW: number; minH: number; maxW: number; maxH: number };
  onArcEnd: () => void;
  onClose: () => void;
};
export type Focus = { owner: TileOwner; key: string; rect: TileRect; frame: TileRect; phase: "lift" | "menu" | "size"; noRoom: boolean; api: FocusApi; live?: boolean };
type State = { owner: TileOwner | null; canAdd: boolean; onAdd: (() => void) | null; dragging: boolean; focus: Focus | null };

let state: State = { owner: null, canAdd: false, onAdd: null, dragging: false, focus: null };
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

export const startTileEdit = (owner: TileOwner) => emit({ owner, dragging: false, focus: null });
export const stopTileEdit = () => emit({ owner: null, onAdd: null, canAdd: false, dragging: false, focus: null });
/** La page en modification dit ce que fait « + » et s'il reste une place. */
export const setTileAdd = (onAdd: (() => void) | null, canAdd: boolean) => {
  if (state.onAdd !== onAdd || state.canAdd !== canAdd) emit({ onAdd, canAdd });
};
/** Pendant qu'une tuile suit le doigt (ou change de taille) : la page ne défile plus et ne change plus d'onglet. */
export const setTileDragging = (dragging: boolean): void => {
  if (state.dragging !== dragging) emit({ dragging });
};
export const setTileFocus = (focus: Focus | null) => emit({ focus });
export const patchTileFocus = (p: Partial<Focus>) => {
  if (!state.focus) return;
  const f = state.focus;
  if (Object.keys(p).every((k) => (p as any)[k] === (f as any)[k])) return;
  emit({ focus: { ...f, ...p } });
};
export const closeTileFocus = () => {
  const f = state.focus;
  if (!f) return;
  emit({ focus: null, dragging: false });
  f.api.onClose();
};
export const tileEditState = () => state;
// un toucher qui finit un appui long ou un glisser n'ouvre pas le raccourci (le web le laisse passer)
let blockedUntil = 0;
export const blockTilePress = () => {
  blockedUntil = Date.now() + 700;
};
export const tilePressBlocked = () => !!state.focus || Date.now() < blockedUntil;
/** V14 (20/12) : un toucher bref sur la tuile en main (menu ouvert) ferme le menu ; jamais le doigt de l'appui long */
export const tapOnFocusedTile = (): boolean => {
  const f = state.focus;
  if (!f || f.phase === "lift" || Date.now() < blockedUntil) return false;
  closeTileFocus();
  return true;
};
export function useTileEdit(): State {
  return useSyncExternalStore(sub, () => state, () => state);
}
