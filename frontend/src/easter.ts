// Petits clins d'œil (sans conséquence) : un mot les jours de fête sur l'accueil, et quelques annonces de quai.
export function dayWink(d = new Date()): string | null {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const key = `${day}/${m}`;
  const fixed: Record<string, string> = {
    "1/1": "Bonne année ! Que vos métros soient à l’heure.",
    "14/2": "Bonne Saint-Valentin. Station conseillée : Abbesses, le mur des je t’aime.",
    "1/4": "Poisson d’avril : aujourd’hui, la ligne 13 n’est pas bondée.",
    "21/6": "Fête de la musique : les rames chantent ce soir.",
    "14/7": "Bon 14 juillet ! Gare aux stations fermées près des défilés.",
    "31/10": "Bouh ! Les stations fantômes sont de sortie (essayez « Arsenal » dans la recherche).",
    "24/12": "Joyeux réveillon. Pensez au dernier métro !",
    "25/12": "Joyeux Noël.",
    "31/12": "Dernier soir de l’année : le métro roule souvent toute la nuit.",
    "1/5": "1er mai : souvent moins de métros aujourd’hui. Vérifiez vos départs avant de partir.",
    "21/12": "Le jour le plus court de l’année : le cadran Soleil n’a jamais été aussi pressé.",
  };
  return fixed[key] ?? null;
}

// Annonces de quai, une au hasard (longue pression sur l'icône dans À propos)
const ANNOUNCES = [
  "Attention à la fermeture des portes.",
  "Pour votre sécurité, tenez la barre.",
  "Prochain train : dans un instant.",
  "Mind the gap.",
  "Merci de laisser descendre avant de monter.",
  "Terminus : tout le monde descend.",
];
export const announce = () => ANNOUNCES[Math.floor(Math.random() * ANNOUNCES.length)];
