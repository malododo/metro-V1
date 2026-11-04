// Journal des mises à jour (Réglages › À propos › Nouveautés). Une entrée par version de l'appli (+0,1 à chaque APK).
export type Release = { version: string; date: string; title: string; items: string[] };

export const CHANGELOG: Release[] = [
  {
    version: "1.8",
    date: "4 novembre 2026",
    title: "L’écran d’un côté, l’appli de l’autre",
    items: [
      "Accueil : Transport et Horloge en grandes tuiles, « Tous les réglages de l’écran » juste dessous. La roue crantée (qui tourne) ne garde que l’appli.",
      "Refonte des cases de l’écran : un même en-tête avec pictogramme, un trait fin, puis une valeur ou une liste — chaque case s’adapte à sa taille.",
      "Agenda en liste, jour par jour ; anniversaires en liste, le jour J en grand ; météo complète en colonne, heure par heure.",
      "Nouveaux modèles : les départs à gauche, l’agenda ou les anniversaires à droite, l’heure et la météo en bas. Nouveau modèle « Météo ».",
      "La case Météo ne s’éteint plus quand « Heure et météo en bas » est coupé.",
      "Compte avec e-mail : vos écrans vous suivent sur un autre téléphone ; partage d’un écran par e-mail, sans code PIN.",
      "Horaires : une page dit si le serveur a les vrais horaires ou la démo, pourquoi, et comment corriger ; les arrêts choisis en démo passent tout seuls aux vrais.",
      "Reconnexion automatique : plus de bouton « Réessayer », l’appli réessaie seule et dit quand le serveur se réveille.",
      "« Aujourd’hui » ne montre que la journée ; la suite est dans « À venir ».",
      "Icônes sur toutes les lignes de réglages, grands titres qui se rangent dans la barre en défilant.",
    ],
  },
  {
    version: "1.7",
    date: "4 novembre 2026",
    title: "Un accueil calme, l'écran à votre image",
    items: [
      "Accueil simplifié : une seule carte du moment, l’aperçu, quatre boutons ronds et votre journée. Tous les réglages derrière la roue crantée.",
      "L’agenda et les anniversaires sous les départs (Transport › Sous les départs), nouvelle case « Anniversaires » et trois modèles d’écran.",
      "Photo de la semaine : une photo en noir et blanc pointillé, la nuit, le week-end ou tout le temps.",
      "Dessin : un mot doux dessiné sur le téléphone, affiché sur l’écran.",
      "Batterie : la courbe heure par heure, sur les deux dernières charges.",
      "Texte de l’écran en grand, capteur de lumière facultatif (fond noir quand la pièce est sombre).",
      "Tuile « Pause de l’écran » dans le volet rapide d’Android.",
      "Alerte la veille pour les grèves et travaux sur vos lignes, rappel du dernier métro quand vous êtes sorti.",
      "Six icônes recentrées en huit couleurs, quatre sonneries classiques (Beethoven, Grieg, Tárrega).",
      "Animations plus douces, ouverture de deux secondes, contrôles façon iPhone.",
    ],
  },
  {
    version: "1.6",
    date: "4 novembre 2026",
    title: "Agenda et contacts réparés",
    items: [
      "L’agenda et les contacts se relient vraiment (une fonction d’Expo avait changé).",
      "Réglages réunis en une seule liste, batterie à part, sans doublons.",
    ],
  },
  {
    version: "1.5",
    date: "3 novembre 2026",
    title: "Façon iPhone",
    items: [
      "Réglages en listes et petits menus, comme sur iPhone.",
      "Couleur de l’appli, icônes au choix, six polices.",
      "Grille 4 × 4 pour l’écran sur mesure, styles Tableau et Londres, cadrans Palettes et Gare.",
      "Pages Batterie, Son et Messages, widgets Android Prochain départ, Ma journée et Info trafic.",
    ],
  },
  {
    version: "1.4",
    date: "3 novembre 2026",
    title: "Agenda, anniversaires et mises à jour par Wi-Fi",
    items: [
      "Agenda du téléphone et anniversaires sur l’écran, mode absence, code PIN, QR code d’appairage.",
      "Le programme de l’objet se met à jour par le Wi-Fi, widget Android.",
    ],
  },
];
