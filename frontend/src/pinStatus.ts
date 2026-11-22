// V10, point 3 — quand l'appli doit-elle demander le code PIN d'un écran ? (calcul pur, testé dans scripts/test-bugs.mjs)
// Seulement quand le serveur le dit vraiment (check_pin dans backend/server.py) :
//   · 403 « PIN required » : il faut le code ;
//   · 429 « Too many attempts » : 10 mauvais codes, 10 minutes de pause.
// Avant, tout 429 ouvrait l'écran du code. Or le serveur répond aussi 429 (« Slow down », backend/guard.py) à une adresse
// qui essaie beaucoup de codes inconnus : un écran effacé redemandé chaque minute, ou plusieurs téléphones derrière la
// même adresse en 4G, faisaient apparaître l'écran du code alors qu'aucun code n'avait été posé.
export type PinKind = "required" | "locked" | null;

export const PIN_LOCKED_DETAIL = "Too many attempts";

export function pinKind(path: string, status: number, detail: string): PinKind {
  if (!(path.startsWith("/devices") || path.startsWith("/dashboard"))) return null;
  if (status === 403) return "required";
  if (status === 429 && detail === PIN_LOCKED_DETAIL) return "locked";
  return null;
}
