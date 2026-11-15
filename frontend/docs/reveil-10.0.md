# Réveil 10.0 — pourquoi des réveils ont été ratés, et ce qui a changé

Quai d'heure devient la source des réveils : on les crée dans l'appli (Réglages de l'écran › Réveils), le serveur
les garde, l'objet les reçoit à sa synchro suivante (au plus 15 min) et sonne ensuite même sans Wi-Fi. Chaque réveil
peut aussi être posé dans l'Horloge du téléphone. « Suivre le réveil du téléphone » reste en plus, rangé dans
Réglages du téléphone. Tout ce qui se passe est noté dans un journal, lu par la page « Diagnostic du réveil ».

## Les causes trouvées (et corrigées)

| # | Où | Ce qui se passait | Correction | Commit |
|---|----|-------------------|------------|--------|
| 1 | Objet | Réveillé 10 s avant l'heure, l'objet passait par le Wi-Fi, le serveur et l'écran, l'heure passait pendant ce temps, et il se rendormait jusqu'au lendemain : **réveil manqué après la veille profonde**. | `sleepCycle` sonne si l'heure est arrivée pendant la synchro. | 3eebba2 |
| 2 | Objet | L'état « déjà sonné » et la répétition suivaient la *place* du réveil dans la liste : le réveil « Téléphone » ajouté en tête faisait **sonner deux fois**, un réveil créé juste après son heure sonnait aussitôt, une liste modifiée **perdait la répétition**. | Suivi par réveil (heure + jours) : `remapLastRing`, `remapSnooze` (logic.h, testés). | 3eebba2 |
| 3 | Objet | Après une coupure de courant ou au changement d'heure sans Wi-Fi, l'objet repartait avec un mauvais décalage : **sonnait une heure trop tôt ou trop tard**. | Décalage gardé dans la mémoire, règle européenne d'heure d'été (`clock.dst`), heure d'Internet (NTP) si le serveur ne répond pas. | 3eebba2, 9c6c034 |
| 4 | Serveur | Relier l'Horloge du téléphone **mettait en attente (`held`) les réveils créés dans l'appli** : ils ne sonnaient plus. | `keep_others` (appli 10.0) : ils restent allumés ; la mise en attente n'a lieu qu'au moment où l'on relie, pour les anciennes appli. | 9c6c034, 311ff37 |
| 5 | Serveur | Une liste de réveils envoyée par une page restée ouverte **écrasait l'heure du réveil « Téléphone »** (revenue à l'ancienne heure). | Les champs du réveil « Téléphone » (heure, jours, une fois) ne viennent que du téléphone (`merge_phone_alarm`). | 9c6c034 |
| 6 | Serveur | Le téléphone sonnait à la même heure qu'un réveil de l'appli : deux réveils sur l'objet. | Doublon écarté (`same_alarm`, « same »). | 9c6c034 |
| 7 | Serveur | Un réveil pouvant avancer si la ligne est perturbée n'était recalculé qu'à la synchro suivante (jusqu'à 15 min) : l'avance arrivait trop tard. | `wake_points` : l'objet revient voir le serveur 20 et 3 min avant ce réveil ; `effective` donne l'heure réelle à l'appli. | 9c6c034 |
| 8 | Appli | L'envoi au serveur abandonnait au bout de 15 s, alors que le serveur gratuit met jusqu'à 50 s à se réveiller : **l'heure du téléphone n'arrivait jamais la nuit**. | 45 s. | 311ff37 |
| 9 | Appli | La tâche de fond (toutes les 15 min) traitait d'abord le tableau de bord et l'agenda ; Android la coupait souvent avant le réveil. | Le réveil du téléphone passe en premier. | 311ff37 |
| 10 | Téléphone | Le rappel « heure du coucher » (souvent 22:00) passait devant le vrai réveil ; sur Xiaomi, le démarrage automatique coupé bloquait le récepteur appli fermée — sans que rien ne le dise. | Heures de réveil suivies (9.0), état du démarrage automatique lu (`autostartState`), et le Diagnostic le montre avec le bouton qui ouvre le bon réglage. | 3763666 |

## Ce qu'on voit maintenant

- **Réveils** (`app/reglages/reveils.tsx`) : chaque réveil en grands chiffres, son interrupteur, « Lun → Ven · Départs sur
  l'objet ». « + » en haut. Un lien « Réveil du téléphone — Régler dans Réglages du téléphone ». Le Diagnostic et son
  état (« Tout va bien », « En route vers l'objet », « Un point à vérifier »).
- **Nouveau réveil** (`src/components/AlarmSheet.tsx`) : roue, jours (aucun jour : une seule fois), nom, « Sur l'objet »
  (`screen` : l'écran montré quand il sonne), « Aussi dans l'Horloge » (`phone_clock`, posé sans ouvrir l'Horloge par
  `addClockAlarm`), « Si la ligne est perturbée » (`traffic_advance` : 10 à 30 min plus tôt), réveil progressif, répétition.
- **Réveil du téléphone** (`app/reglages/reveil-telephone.tsx`, Réglages du téléphone) : relier l'Horloge, réveil lu et
  appli qui l'a posé, réveil écarté et pourquoi, heures suivies, démarrage automatique, batterie, ne plus suivre.
- **Diagnostic du réveil** (`app/reglages/reveil-diagnostic.tsx`) : « Tout est synchronisé » et quand l'objet sonnera, ou
  chaque point à vérifier avec son bouton (réessayer, autoriser) ; « Ce qui s'est passé » (lu, écarté, envoyé ou échec et
  sa raison, posé dans l'Horloge, reçu par l'objet — `alarm_sync` du serveur) ; « Ce qui peut bloquer » ; « Copier le
  journal » (texte simple, sans mot de passe ni code). Logique pure : `src/alarmHealth.ts`.

## Ce qui reste à vérifier sur un vrai téléphone

- `addClockAlarm` sans ouvrir l'Horloge (EXTRA_SKIP_UI) sur HyperOS : certaines Horloges l'ignorent et s'ouvrent quand même.
- `autostartState` (android.miui.AppOpsUtils) : si HyperOS ne répond pas, la page affiche « À vérifier » au lieu de « Autorisé ».
- Une nuit complète appli fermée, avec « Copier le journal » le matin.
