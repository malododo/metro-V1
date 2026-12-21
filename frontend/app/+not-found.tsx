// V14 (NAV-01) : les anciennes adresses ont été retirées ; une vieille notification ou un vieux lien ouvre l'accueil.
import { Redirect } from "expo-router";

export default function NotFound() {
  return <Redirect href="/" />;
}
