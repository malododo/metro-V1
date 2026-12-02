// In-memory draft for the 4-step setup flow (address → station → direction → walking).
import type { Address, Line, Pace, Profile, ProfileKey, Station, TransitMode } from "@/src/api";

export type Draft = {
  profileKey: ProfileKey;
  address: Address | null;
  station: Station | null;
  line: Line | null;
  direction: string | null;
  both_directions: boolean;
  walk_adjust: number;
  pace: Pace;
  margin: number;
  mode: TransitMode; // métro, RER ou bus
  extra: boolean; // true : on ajoute un arrêt supplémentaire (pas le trajet principal)
  direction_group?: string[]; // 4.0 : tous les terminus du sens choisi
  lineId?: string | null; // 4.0 : on change la direction d'une ligne déjà à l'écran (même identifiant)
  placeId: string | null; // 4.0 : lieu d'où l'on part (la ligne s'ajoute à l'écran, marquée avec ce lieu)
  placeEdit: { id: string; name: string; icon: string; color?: string | null; isNew: boolean } | null; // 4.0 : on choisit l'adresse d'un lieu
};

export const draft: Draft = {
  profileKey: "home",
  address: null,
  station: null,
  line: null,
  direction: null,
  both_directions: false,
  walk_adjust: 0,
  pace: "normal",
  margin: 1,
  mode: "metro",
  extra: false,
  placeId: null,
  placeEdit: null,
};

export function startDraft(profileKey: ProfileKey, existing?: Profile | null) {
  Object.assign(draft, {
    profileKey,
    address: existing?.address ?? null,
    station: existing?.station ?? null,
    line: existing?.line ?? null,
    direction: existing?.direction ?? null,
    both_directions: existing?.both_directions ?? false,
    walk_adjust: existing?.walk_adjust ?? 0,
    pace: existing?.pace ?? "normal",
    margin: existing?.margin ?? 1,
    mode: existing?.line?.mode ?? "metro",
    extra: false,
    placeId: existing?.place_id ?? "home",
    placeEdit: null,
    lineId: null,
  });
}

// Ajout d'un arrêt supplémentaire : on repart de l'adresse du profil, sans refaire tout le parcours
export function startExtraDraft(profileKey: ProfileKey, profile: Profile) {
  Object.assign(draft, {
    profileKey,
    address: profile.address,
    station: null,
    line: null,
    direction: null,
    both_directions: false,
    walk_adjust: 0,
    pace: profile.pace,
    margin: profile.margin,
    mode: "rer",
    extra: true,
    placeId: null,
    placeEdit: null,
    lineId: null,
  });
}

// 4.0 : une ligne à ajouter depuis un lieu (les stations autour de son adresse), ou trouvée par la recherche
export function startLineDraft(place: { id: string; address: Address } | null, mode: TransitMode = "metro") {
  Object.assign(draft, {
    profileKey: "home",
    address: place?.address ?? null,
    station: null,
    line: null,
    direction: null,
    both_directions: false,
    walk_adjust: 0,
    mode,
    extra: true,
    placeId: place?.id ?? null,
    placeEdit: null,
    lineId: null,
  });
}

// 4.0 : choisir (ou changer) l'adresse d'un lieu
export function startPlaceDraft(p: { id: string; name: string; icon: string; color?: string | null; address?: Address | null }, isNew: boolean) {
  Object.assign(draft, { profileKey: "home", address: p.address ?? null, placeEdit: { id: p.id, name: p.name, icon: p.icon, color: p.color ?? null, isNew }, extra: true, placeId: p.id, lineId: null });
}
