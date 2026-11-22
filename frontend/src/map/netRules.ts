// V10, point 6 — plus de lignes coupées ni de lignes qui apparaissent puis disparaissent.
// Après un redémarrage du serveur, /api/map/network répond « loading » le temps de relire les tracés : seuls les réseaux
// déjà prêts ont leurs lignes. La carte affichait cette version partielle à la place de la version complète (gardée sur
// le téléphone ou reçue juste avant), puis la remplaçait quelques secondes plus tard : une ligne s'affichait, disparaissait,
// ou s'arrêtait entre deux stations.
// La règle : une version partielle ne remplace JAMAIS une version complète. Elle ne sert que s'il n'y a rien d'autre.
//
// Ce code tourne dans la page de la carte (WebView) : il est écrit ici en JavaScript simple, posé tel quel dans la page par
// mapHtml.ts, et testé tel quel par scripts/test-bugs.mjs (pas de .toString() d'une fonction : Hermes ne garde pas le source).
export const NET_RULES_JS = `
// cur : ce que la carte montre pour ces réseaux ({data, full}) ou rien ; inc : la réponse du serveur ({features, loading}).
// Vrai si la réponse doit remplacer ce qui est montré.
function netReplace(cur,inc){var n=(inc&&inc.features||[]).length;
  if(!inc)return false;
  if(!inc.loading)return true;
  if(!n)return false;
  if(!cur)return true;
  if(cur.full)return false;
  return n>=(cur.data||[]).length}
// La version gardée sur le téléphone (toujours complète) : seulement si la carte n'a pas déjà une version complète.
function netUseStored(cur,stored){return !!(stored&&(stored.features||[]).length&&!(cur&&cur.full))}
// V10 (fluidité) : les grandes stations que l'appli connaît et que le réseau entier n'a pas (ids = ses stations).
// Avant, chaque nouvel envoi d'arrêts de l'appli (à chaque mouvement) renvoyait TOUT le réseau à la carte, qui le
// redécoupait entièrement : des saccades. Désormais on ne le renvoie que si ces stations en plus changent vraiment.
function netExtras(list,ids){var out=[],seen={};
  for(var i=0;i<(list||[]).length;i++){var s=list[i];if(!s||!s.big||ids[s.id]||seen[s.id])continue;seen[s.id]=1;out.push(s)}
  return out}
function netExtrasSig(extras){return extras.map(function(s){return s.id}).sort().join(",")}
`;
