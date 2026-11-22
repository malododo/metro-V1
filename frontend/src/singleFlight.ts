// Une seule exécution à la fois : les appels simultanés attendent la même réponse (calcul pur, testé dans
// scripts/test-bugs.mjs). V10 (relecture) : au premier lancement, plusieurs parties de l'appli demandaient le code de
// l'écran en même temps ; chacune, ne trouvant rien, tirait un code au hasard DIFFÉRENT (voir ensureDeviceId).
export function singleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => {
    if (!running) {
      running = fn().finally(() => {
        running = null;
      });
    }
    return running;
  };
}
