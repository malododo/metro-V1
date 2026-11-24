# Installer le serveur OptiGo sur le VPS netcup

Tout se fait depuis le téléphone, avec l'appli **Termius** (gratuite) pour se connecter au serveur.

## 1. Se connecter
- Dans Termius : « New host », adresse = l'IP reçue par e-mail de netcup, utilisateur `root`, mot de passe = celui de l'e-mail.
- Le mot de passe reste chez toi : il ne va ni sur GitHub ni dans la conversation.

## 2. Donner au serveur le droit de lire le dépôt (il est privé)
Colle cette ligne :

    ssh-keygen -t ed25519 -N "" -f ~/.ssh/quai -q && cat ~/.ssh/quai.pub

Elle affiche une ligne qui commence par `ssh-ed25519`. C'est une clé **publique** (sans danger). Copie-la, puis sur GitHub :
dépôt metro-V1 › Settings › Deploy keys › Add deploy key › colle-la, titre « serveur netcup », **sans** cocher « Allow write access ».

## 3. Installer
Colle cette ligne :

    GIT_SSH_COMMAND="ssh -i ~/.ssh/quai -o StrictHostKeyChecking=accept-new" git clone -q git@github.com:malododo/metro-V1.git /opt/quai && bash /opt/quai/deploy/install.sh

Ça prend quelques minutes (système, pare-feu, Docker, mise à jour automatique toutes les 5 minutes).

## 4. Les clés
    nano /opt/quai/deploy/.env

Remplis les valeurs en reprenant celles de Render (Environment). `DOMAIN` est déjà rempli avec `<ip>.sslip.io` : ça marche en HTTPS tout de suite, en attendant le nom de domaine. Enregistrer : Ctrl+O, Entrée, Ctrl+X.

## 5. Lancer
    cd /opt/quai/deploy && docker compose up -d --build

Vérifier : ouvrir `https://<DOMAIN>/health` dans le navigateur → `{"status":"ok"}`.
Et le site : `https://<DOMAIN>` (il vient du dossier `site/` du dépôt et se met à jour tout seul avec lui).

## 6. Brancher l'appli et l'objet
- GitHub › Settings › Secrets and variables › Actions › Variables : `BACKEND_URL` = `https://<DOMAIN>`, puis refaire l'APK.
- L'objet suit l'adresse donnée par le serveur (voir le point « bascule » avec Claude avant d'éteindre Render).

## Plus tard : le nom de domaine
Chez netcup (DNS du domaine optigoing.fr), deux enregistrements `A` vers l'IP du serveur : `@` et `www`.
Puis dans `.env` : `DOMAIN=optigoing.fr, www.optigoing.fr`, et relancer l'étape 5.
Le site et le serveur sont à la même adresse (`/api/…` pour le serveur) : `BACKEND_URL` = `https://optigoing.fr`.
## La bascule de l'objet (V10, point A)
1. L'objet doit avoir le programme n° 35 ou plus : appli › Réglages › Objet › Mettre à jour (il le prend sur Render).
2. Sur Render › Environment, ajouter `DEVICE_API_URL` = `https://<DOMAIN>` (l'adresse de ce serveur). Render l'envoie à
   l'objet à sa prochaine synchro ; l'objet teste l'adresse avant de la garder, et revient à Render tout seul si le
   nouveau serveur ne lui a jamais répondu (10 essais).
3. Vérifier ici que l'objet arrive :  `cd /opt/quai/deploy && docker compose logs --since 15m api | grep /sync`
4. Ne jamais mettre `DEVICE_API_URL` dans le `.env` de ce serveur.

## Plus tard : la base sur ce serveur (V10, point 2 bis, après l'arrêt de Render)
    bash /opt/quai/deploy/db-copy.sh

Copie Atlas ici, vérifie le nombre d'écrans, fait passer le serveur sur sa propre base (Atlas reste noté en secours),
et installe la sauvegarde de chaque nuit (3 h 30, les 14 dernières dans /opt/quai-backups). Le lendemain :

    bash /opt/quai/deploy/db-backup.sh --check

Mémoire : `docker stats --no-stream` (l'API est limitée à 3 Go, la base à 700 Mo).

## Les mises à jour de l'appli (V10, point 8 bis)
Une seule fois, la clé qui signe les mises à jour (elle reste sur ce serveur) :

    bash /opt/quai/deploy/ota-keys.sh

Puis un APK (Actions › APK Android) : il prend le certificat de ce serveur et reçoit ensuite les mises à jour.
Pour publier une mise à jour : Actions › « Publier la mise à jour de l'appli » › Run workflow (les nouveautés, séparées
par des « ; »). Le serveur la récupère dans les 5 minutes (branche « ota », recopiée dans /opt/quai-ota/current).
Vérifier : `curl -s "https://<DOMAIN>/api/updates/latest?platform=android&runtime=apk-<n° de l'APK>"`.
Si la partie native a changé (module, permission, widget, version d'Expo), la publication est refusée : refaire un APK.

