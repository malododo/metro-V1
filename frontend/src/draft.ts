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
  });
}
