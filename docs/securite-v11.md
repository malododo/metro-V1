# Sécurité de l'appli et des comptes (V11, Q01) — audit du 29 novembre

Ce qui a été regardé : comptes (mot de passe, code par e-mail, Google), jetons, code PIN, chaque route du serveur
(à qui appartient l'objet), limites d'essais, en-têtes HTTPS, ports et réglages du serveur netcup, secrets dans le code et
l'historique Git, mises à jour à distance. Aucune clé n'a été lue ni affichée.

## Trouvé et corrigé (branche v11, en ligne avec la V11)

| Gravité | Problème | Correction |
|---|---|---|
| **Haute** | Créer un compte avec l'adresse e-mail de quelqu'un d'autre (sans la confirmer) donnait la liste des écrans qu'on lui a partagés et les ouvrait sans code PIN. | Un partage ne compte que pour une adresse confirmée ; quand la vraie propriétaire confirme son adresse, les sessions d'avant sont fermées et l'ancien mot de passe ne sert plus. |
| **Haute** | Un jeton fermé (« Déconnecter les autres appareils », mot de passe changé) ou d'un compte supprimé passait encore le code PIN pendant un an. | Le serveur vérifie que le compte existe et que le jeton n'a pas été fermé (relu au plus une fois par minute). |
| Moyenne | Les limites par adresse internet pouvaient être contournées en inventant l'en-tête X-Forwarded-For. | On prend l'adresse que Caddy a vue (la dernière de l'en-tête). |
| Moyenne | L'objet (/display, /sync…) pouvait être interrogé avec des codes au hasard sans limite. | Ces codes inconnus comptent comme les autres (au-delà de 30 en 10 min, on patiente). |
| Moyenne | Un code PIN à 4 chiffres pouvait se deviner en quelques jours (10 essais toutes les 10 min). | En plus : 30 erreurs en 24 h bloquent jusqu'au lendemain. Comparaison en temps constant. |
| Moyenne | Pas de limite par adresse sur les mots de passe ; jusqu'à ~1 900 e-mails de code par jour vers une même adresse. | 40 mots de passe faux / 10 min par adresse ; 6 codes / h par e-mail, 20 / h par adresse, 20 codes faux / jour par e-mail. |
| Basse | Création de faux écrans sans limite (remplir la base). | 12 nouveaux écrans / h par adresse. |
| Basse | Pas d'en-têtes de sécurité sur l'appli web et le serveur (HTTPS imposé, cadre, type de fichier) ; nom du serveur affiché. | Ajoutés dans Caddy pour tout le domaine ; « Server » retiré. |
| Basse | CORS avec « credentials » alors qu'aucun cookie n'est utilisé. | Retiré. |
| **Haute (serveur)** | Aucune sauvegarde de la base trouvée. | Une copie chaque nuit sur le serveur (14 jours, lisible par root seulement). |

Tests : `backend/tests/test_q01_security.py`, `backend/tests/test_guard_q01.py`.

## Déjà bon

- Mots de passe : scrypt salé. Codes par e-mail : 6 chiffres, 30 min, gardés hachés, 5 essais.
- Jetons signés (HMAC), secret tiré au hasard, aucune clé dans le code ni dans l'historique Git.
- Toutes les routes de réglage d'un écran demandent le code PIN (ou le compte qui l'a relié).
- Le fichier de secrets du serveur est lisible par root seulement (600).
- Les mises à jour de l'appli à distance sont signées (RSA) et vérifiées par le téléphone.
- Mises à jour de sécurité Debian automatiques (unattended-upgrades actif) ; seuls les ports 22, 80 et 443 sont ouverts ; la base n'est pas exposée.
- Certificat HTTPS valable jusqu'au 22 février 2027 (renouvelé tout seul par Caddy).

## À décider (ne pas faire sans toi)

1. **SSH du serveur** : connexion root par mot de passe autorisée, pas de fail2ban, pas de pare-feu. C'est la plus grosse
   porte : des robots essaient des mots de passe en permanence. Je propose : une clé SSH sur ton ordinateur, puis
   désactiver le mot de passe (root par clé seulement), fail2ban, et un pare-feu (22, 80, 443). Risque si mal fait : ne
   plus pouvoir entrer sur le serveur ; à faire ensemble, étape par étape.
2. **L'objet n'a pas de secret à lui** : son code à 6 caractères suffit à lire et régler un écran qui n'a pas de code PIN.
   Propositions : code PIN proposé d'office quand on relie un écran à son compte ; et, à la prochaine mise à jour du
   programme de l'objet, une clé propre à chaque objet.
3. **Jeton du compte aussi gardé hors du coffre** du téléphone (secours ajouté en 8.0 pour les Xiaomi qui vident le
   coffre) : il reste dans le stockage privé de l'appli. À garder tant que le problème Xiaomi existe.
