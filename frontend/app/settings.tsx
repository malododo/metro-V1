// Les réglages sont tous sur l'accueil (une seule liste, comme Réglages d'iPhone) : l'ancienne page y renvoie.
import { Redirect } from "expo-router";

export default function Settings() {
  return <Redirect href="/dashboard" />;
}
