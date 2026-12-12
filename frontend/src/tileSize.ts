// Mission P1.5 (12/12) : la taille vraiment ajoutée par « Ajouter un raccourci ». Les tailles possibles peuvent changer
// pendant que la feuille est ouverte (la grille se remplit) : on n'envoie jamais une taille interdite.
//   sizes absent (la page ne propose pas de taille) : la taille voulue telle quelle
//   aucune taille possible : null (pas de place, « Ajouter » ne fait rien)
export function chooseSize(sizes: { value: number; ok: boolean }[] | null, wanted: number): number | null {
  if (!sizes) return wanted;
  const ok = sizes.filter((x) => x.ok);
  if (!ok.length) return sizes.length ? null : wanted;
  return ok.some((x) => x.value === wanted) ? wanted : ok[0].value;
}
