// V14 (MAP-06) : une attente bornée, sans dépendance (testée dans scripts/test-bugs.mjs).

/** La promesse, ou `null` si elle n'a pas répondu à temps (ou a échoué). Ne rejette jamais. */
export function within<T>(p: Promise<T>, ms: number = 10000): Promise<T | null> {
  return new Promise((resolve) => {
    let done = false;
    const h = setTimeout(() => {
      if (!done) (done = true), resolve(null);
    }, ms);
    p.then(
      (v) => {
        if (!done) (done = true), clearTimeout(h), resolve(v);
      },
      () => {
        if (!done) (done = true), clearTimeout(h), resolve(null);
      },
    );
  });
}

