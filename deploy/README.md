# Installer le serveur Quai d'heure sur le VPS netcup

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
Chez netcup (DNS du domaine), ajouter deux enregistrements `A` vers l'IP du serveur : `@` et `www`.
Puis dans `.env` : `DOMAIN=ton-domaine.com, www.ton-domaine.com`, et relancer l'étape 5.
Le site et le serveur sont à la même adresse (`/api/…` pour le serveur) : `BACKEND_URL` = `https://ton-domaine.com`.
