// V12 : « Aide et infos » est devenue À propos (la même page pour la version, la mise à jour, l'aide et les nouveautés).
// Les anciens liens arrivent ici et repartent tout de suite vers À propos.
import { Redirect } from "expo-router";

export default function Infos() {
  return <Redirect href="/reglages/apropos" />;
}
