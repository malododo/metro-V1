// V11 (page Transport) : les règles des deux groupes « Sur l'écran » et « En réserve », sans rien du téléphone (testées
// dans scripts/test-bugs.mjs).

/** La ligne qui a bougé entre deux ordres (celle qu'on a glissée), ou null. */
export function movedId(before: string[], after: string[]): string | null {
  for (const id of before) {
    const a = before.filter((x) => x !== id).join("|");
    const b = after.filter((x) => x !== id).join("|");
    if (a === b && before.indexOf(id) !== after.indexOf(id)) return id;
  }
  return null;
}

/** Le nouvel ordre et le nouveau nombre de lignes affichées après un glissement (même logique que les réglages d'iOS). */
export function afterDrag(before: string[], after: string[], shown: number, max: number): number {
  const id = movedId(before, after);
  if (!id) return shown;
  const from = before.indexOf(id);
  const to = after.indexOf(id);
  if (from >= shown && to < shown) return Math.min(max, shown + 1); // montée de la réserve (écran plein : la dernière descend)
  if (from < shown && to >= shown) return Math.max(1, shown - 1); // descendue dans la réserve
  return shown;
}
