# Mettre Metro en ligne et l'appli sur ton téléphone

Objectif : le serveur en ligne et l'appli sur ton smartphone. Pour tester, tout est gratuit.

| Quoi | Où | Prix |
|---|---|---|
| Serveur (le dossier `backend`) | Render, offre **Free** pour tester (« Starter » ensuite pour un serveur toujours allumé) | gratuit (Starter : environ 7 $/mois) |
| Base de données | MongoDB Atlas, offre gratuite (512 Mo, largement assez) | gratuit |
| Horaires temps réel | Clé PRIM d'Île-de-France Mobilités | gratuit |
| Appli Android (fichier .apk, sans Play Store) | fabriquée par GitHub (bouton « Run workflow ») | gratuit |
| En secours : l'appli en version web, ajoutée à l'écran d'accueil | Render, site statique | gratuit |

Le fichier `render.yaml` (à la racine) décrit déjà tout le côté Render, et `.github/workflows/apk-android.yml`
fabrique l'APK : tu n'as presque rien à régler à la main.

---

## 1. Mettre le code sur GitHub

Il faut que le contenu du dossier `metronome-main` soit **à la racine** d'un dépôt GitHub
(on doit voir `render.yaml`, `backend/`, `frontend/`, `esp32/` en ouvrant le dépôt).

- Depuis un ordinateur : github.com → « New repository » → « uploading an existing file » → glisser le contenu du dossier.
- Les navigateurs de téléphone ne savent pas envoyer des dossiers entiers : sans ordinateur, demande à Claude de
  pousser le code directement dans ton dépôt (donne-lui le nom du dépôt).

## 2. Créer la base de données (MongoDB Atlas, gratuit)

1. Crée un compte sur mongodb.com/atlas, puis « Create » → offre **Free** → fournisseur AWS, région **Paris (eu-west-3)** ou Francfort.
2. **Database Access** → ajoute un utilisateur avec un mot de passe (note-le, sans caractères spéciaux c'est plus simple).
3. **Network Access** → « Add IP address » → **Allow access from anywhere** (`0.0.0.0/0`) : Render n'a pas d'adresse fixe.
4. **Connect** → « Drivers » → copie l'adresse `mongodb+srv://utilisateur:<password>@…` et remplace `<password>` par ton mot de passe.
   C'est ta valeur **MONGO_URL**.

## 3. Obtenir la clé des horaires (PRIM, gratuit)

Crée un compte sur prim.iledefrance-mobilites.fr, puis génère un **jeton d'API** dans ton espace.
C'est ta valeur **PRIM_API_KEY**. Sans clé, tout marche quand même avec des horaires de démonstration.

## 4. Mettre le serveur et l'appli web en ligne (Render)

1. Crée un compte sur render.com en te connectant **avec GitHub**, et autorise l'accès à ton dépôt.
2. **New** → **Blueprint** → choisis ton dépôt. Render lit `render.yaml` et propose deux services :
   - `metro-api` : le serveur (offre Free, gratuite) ;
   - `metro-app` : l'appli web (gratuite).
3. Render demande les valeurs manquantes :
   - `MONGO_URL` : l'adresse de l'étape 2 ;
   - `PRIM_API_KEY` : la clé de l'étape 3 ;
   - `EXPO_PUBLIC_BACKEND_URL` : mets `https://metro-api.onrender.com` pour l'instant (on corrige juste après).
4. Lance le déploiement (Render peut demander une carte bancaire même pour l'offre gratuite ; rien n'est débité en Free).
5. Quand `metro-api` est vert, copie son adresse en haut de sa page (par exemple `https://metro-api-ab12.onrender.com`).
   Ouvre `…/health` dans le navigateur : tu dois voir une réponse « ok ».
6. Si l'adresse est différente de celle mise à l'étape 3 : `metro-app` → **Environment** → corrige
   `EXPO_PUBLIC_BACKEND_URL` (sans `/api` à la fin) → **Manual Deploy**.

Chaque fois que le code change sur GitHub, Render redéploie tout seul.

**Offre Free : le serveur s'endort.** Sans aucune visite pendant 15 minutes, Render le met en veille ; la visite
suivante le réveille en une minute environ. Si l'appli affiche « Pas de connexion », attends une minute et touche
« Réessayer ». Une fois l'objet branché, il interroge le serveur chaque minute, ce qui le garde éveillé.
Le dépôt contient aussi **Actions → Serveur éveillé** : un petit appel toutes les 10 minutes de 6 h à minuit, qui
garde le serveur réveillé sans rien faire (il utilise la variable `BACKEND_URL` déjà créée pour l'APK).
L'appli affiche de toute façon tout de suite les dernières données connues, puis se met à jour.
Pour passer au serveur toujours allumé : `metro-api` → **Settings** → **Instance Type** → **Starter**
(ou remplace `plan: free` par `plan: starter` dans `render.yaml`).

## 5. L'appli sur ton téléphone (APK, sans Play Store)

GitHub fabrique l'APK sur ses propres machines : pas besoin d'ordinateur ni de compte développeur.

1. Sur github.com, ouvre ton dépôt → **Settings** → **Secrets and variables** → **Actions** → onglet **Variables**
   → **New repository variable** :
   - Name : `BACKEND_URL`
   - Value : l'adresse de `metro-api` (par exemple `https://metro-api-ab12.onrender.com`, sans `/api`).
2. Onglet **Actions** → **APK Android** → **Run workflow** → **Run workflow**.
   La première fois, compte 15 à 30 minutes.
3. Quand c'est vert : page d'accueil du dépôt → **Releases** → **Metro (Android)** → touche **Metro.apk**.
4. Ouvre le fichier téléchargé. Android demande d'autoriser l'installation depuis ton navigateur
   (« Sources inconnues ») : accepte, puis **Installer**.

Pour une nouvelle version de l'appli : relance **Run workflow**, puis installe le nouvel APK par-dessus
(tes réglages sont gardés : ils sont sur le serveur). Chaque APK prend 0,1 de plus (1.5, 1.6…) :
le numéro est dans Réglages › À propos. Après le changement d'icône (Réglages › Apparence), Android peut mettre
quelques secondes à afficher la nouvelle icône sur l'écran d'accueil.

En secours, ou sur un iPhone : ouvre l'adresse de `metro-app` dans le navigateur et ajoute-la à l'écran d'accueil
(Chrome : menu ⋮ → « Ajouter à l'écran d'accueil » ; Safari : Partager → « Sur l'écran d'accueil »).

## 6. Relier l'objet au serveur

Dans l'appli : **Réglages → Programme de l'objet**. Le fichier téléchargé contient déjà l'adresse de ton serveur
et le code de ton objet. Il se téléverse dans la FireBeetle avec l'IDE Arduino, depuis un ordinateur (voir `esp32/GUIDE.md`).
Choisis **Partition Scheme → Minimal SPIFFS (1.9MB APP with OTA)** : les versions suivantes arriveront ensuite par le Wi-Fi.

## 7. Ce qui tourne tout seul sur GitHub (onglet Actions)

- **Tests** : à chaque envoi, les calculs du serveur, la logique de l'objet et les types de l'appli sont vérifiés.
- **Programme de l'objet** : à chaque changement du programme, GitHub le compile et le range dans `esp32/build/`.
  Render le sert ensuite à l'objet ; dans l'appli, **Réglages → Mise à jour, QR code, bouton** affiche une pastille rouge
  quand une nouvelle version existe. Un toucher, et l'objet se met à jour à sa prochaine connexion.
- **Serveur éveillé** et **APK Android** : comme avant.

Facultatif, sur Render (`metro-api` → **Environment**) : `PIN_SALT`, une phrase au hasard, rend les codes PIN de
l'appli encore plus difficiles à deviner. À choisir **avant** de mettre un code PIN (sinon il faudra le refaire).

## En cas de souci

- `metro-api` ne démarre pas : onglet **Logs** sur Render. Une erreur avec « Mongo » vient presque toujours de
  `MONGO_URL` (mot de passe) ou de l'étape « Allow access from anywhere ».
- L'appli affiche « démo » : la clé PRIM est absente ou incorrecte.
- L'APK ne trouve pas le serveur : vérifie la variable `BACKEND_URL` sur GitHub (en `https://`, sans `/api`), puis relance **Run workflow**.
- La fabrication de l'APK échoue : onglet **Actions** → clique sur l'essai en rouge → copie le message d'erreur et envoie-le à Claude.
- L'appli web ne trouve pas le serveur : vérifie `EXPO_PUBLIC_BACKEND_URL` sur `metro-app` (Render), puis relance un déploiement.
