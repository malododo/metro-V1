# Test de la logique pure sur ordinateur

`logic.h` (réveil, cycle des écrans, batterie, sonnerie progressive) ne dépend pas d'Arduino : on peut la tester sur un PC.

```
g++ -std=c++17 -I ../metro_display test_logic.cpp -o test_logic && ./test_logic
```
Résultat attendu : `logic.h : tous les tests passent`.
