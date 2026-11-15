# Mail de confirmation — variables Render à vérifier (10.0)

Les noms seulement : les valeurs se saisissent dans Render (service **metro-api** › *Environment*), jamais dans le code.

## Pourquoi le mail ne partait pas

Depuis septembre 2025, l'offre **gratuite** de Render bloque les ports SMTP (25, 465 et 587). Le serveur attendait
Gmail 20 secondes, échouait, et l'erreur restait cachée dans le journal. En secours, Resend recevait comme expéditeur
l'adresse Gmail de `SMTP_USER`, ce que Resend refuse toujours.

Source : annonce de Render du 16 septembre 2025, « Free web services will no longer allow outbound traffic to SMTP
ports » (en place dans toutes les régions le 26 septembre 2025 ; ports 25, 465 et 587 ; seule parade de Render : passer
à une offre payante) — https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports

Depuis la 10.0 : SMTP est essayé d'abord s'il est réglé ; s'il est injoignable, l'envoi passe aussitôt par l'API de
Resend (HTTPS, jamais bloquée), et SMTP n'est plus réessayé pendant 30 minutes.

## À ajouter (recommandé, indispensable sur l'offre gratuite)

| Variable | Rôle |
| --- | --- |
| `RESEND_API_KEY` | Clé de l'API Resend (resend.com › API Keys). |
| `RESEND_FROM` | Expéditeur, sur un domaine **vérifié chez Resend**, par exemple `Quai d'heure <bonjour@votre-domaine.fr>`. Une adresse Gmail, Outlook… n'est jamais acceptée par Resend. |

Sans `RESEND_FROM` (ou avec une adresse Gmail), Resend utilise son expéditeur d'essai et **n'écrit qu'à l'adresse du
compte Resend** : les autres personnes ne reçoivent rien.

## À vérifier (si vous gardez Gmail)

| Variable | Rôle |
| --- | --- |
| `SMTP_USER` | Adresse Gmail complète. |
| `SMTP_PASS` | « Mot de passe d'application » Google (16 lettres ; les espaces sont retirés tout seuls), pas le mot de passe du compte. |
| `SMTP_HOST` | Facultatif (`smtp.gmail.com` par défaut). |
| `SMTP_PORT` | Facultatif (`465` par défaut ; `587` = STARTTLS). |
| `MAIL_FROM` | Facultatif : expéditeur des mails SMTP (sinon `SMTP_USER`). |

Sur l'offre gratuite de Render, SMTP reste bloqué quoi qu'on règle : seul Resend fera partir les mails.

## Vérifier

- Journal de Render, au démarrage : une ligne « E-mails : SMTP …, Resend … » (sans secret).
- `https://<serveur>/api/mail/status` : ce qui est réglé (oui/non), le dernier envoi réussi, le dernier échec expliqué
  en clair, et ce qu'il reste à faire. Aucun mot de passe, aucune clé, aucune adresse complète.
- Dans l'appli : Réglages › Compte › « Renvoyer » (au plus une fois par minute, cinq fois par heure).
