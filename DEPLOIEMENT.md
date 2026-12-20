# Mettre OptiGo en ligne et l'appli sur ton téléphone

| Quoi | Où |
|---|---|
| Serveur (dossier `backend`) et base de données | VPS netcup, avec Docker : voir `deploy/README.md` |
| Adresse publique | https://optigoing.fr (Caddy s'occupe du HTTPS) |
| Appli web | servie par le même serveur (`deploy/web-copy.sh`) |
| Mises à jour de l'appli | Expo, par **Actions → ota-publish** (canal beta) |
| Appli Android (.apk, sans Play Store) | fabriquée par GitHub (**Actions → APK Android**) |

Render n'est plus utilisé : les anciens services `metro-api` et `metro-app` peuvent être supprimés.

## 1. Le serveur

Toute l'installation (connexion, clé de lecture du dépôt, `.env`, lancement) est décrite dans `deploy/README.md`.
Ensuite, le serveur se met à jour tout seul depuis `main` toutes les 5 minutes (`deploy/update.sh`).
Les clés (PRIM, SNCF, e-mails, Google, Spotify…) vivent seulement dans `/opt/quai/deploy/.env` sur le serveur,
jamais sur GitHub. Modèle : `deploy/env.example`.

## 2. Les variables GitHub

Dépôt → **Settings** → **Secrets and variables** → **Actions** → **Variables** :
- `BACKEND_URL` : `https://optigoing.fr` (sans `/api`). Sert à l'APK, au programme de l'objet et à la surveillance.

## 3. L'appli sur ton téléphone

- Mises à jour : **Actions → ota-publish** (3 minutes environ). L'appli les propose au démarrage.
- APK Android : **Actions → APK Android → Run workflow**, puis **Releases → Metro.apk**, et autoriser
  l'installation depuis le navigateur.
- En secours, ou sur un iPhone sans l'appli : ouvre https://optigoing.fr et ajoute-la à l'écran d'accueil.

## 4. Relier l'objet au serveur

Dans l'appli : **Réglages → Programme de l'objet**. Le fichier contient déjà l'adresse du serveur et le code
de ton objet. Il se téléverse dans la FireBeetle avec l'IDE Arduino (voir `esp32/GUIDE.md`), en choisissant
**Partition Scheme → Minimal SPIFFS (1.9MB APP with OTA)** : les versions suivantes arrivent ensuite par le Wi-Fi.

## 5. Ce qui tourne tout seul sur GitHub (onglet Actions)

- **Tests** : à chaque envoi, le serveur, la logique de l'objet et les types de l'appli sont vérifiés.
- **Programme de l'objet** : à chaque changement, GitHub le compile dans `esp32/build/`, et le serveur le sert à l'objet.
- **Surveillance du serveur** : un appel à `/health` toutes les 6 heures ; GitHub envoie un e-mail s'il ne répond pas.

## En cas de souci

- Le serveur ne répond pas : dans Termius, `cd /opt/quai/deploy && docker compose ps` puis `docker compose logs --tail 100 api`.
- L'appli affiche « démo » : la clé PRIM est absente ou incorrecte dans `.env`.
- L'APK ne trouve pas le serveur : vérifie `BACKEND_URL` sur GitHub (en `https://`, sans `/api`), puis relance la fabrication.
