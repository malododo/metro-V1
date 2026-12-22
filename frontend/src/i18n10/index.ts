// 10.0 : les traductions arrivent par chantier, chacun dans son fichier (pas de conflit entre chantiers),
// puis sont réunies ici et lues par src/i18n.ts après le dictionnaire principal.
import * as animations from "@/src/i18n10/animations";
import * as carte from "@/src/i18n10/carte";
import * as compte from "@/src/i18n10/compte";
import * as couverture from "@/src/i18n10/couverture";
import * as manquants from "@/src/i18n10/manquants";
import * as design from "@/src/i18n10/design";
import * as divers from "@/src/i18n10/divers";
import * as easter from "@/src/i18n10/easter";
import * as itineraire from "@/src/i18n10/itineraire";
import * as labo from "@/src/i18n10/labo";
import * as langues from "@/src/i18n10/langues";
import * as objet from "@/src/i18n10/objet";
import * as raccourcis from "@/src/i18n10/raccourcis";
import * as reglages from "@/src/i18n10/reglages";
import * as reveil from "@/src/i18n10/reveil";
import * as tempsreel from "@/src/i18n10/tempsreel";
import type { Row10 } from "@/src/i18n10/types";
import * as v12 from "@/src/i18n10/v12";
import * as v14 from "@/src/i18n10/v14";
import * as widgets from "@/src/i18n10/widgets";

const ALL = [reglages, compte, reveil, carte, itineraire, widgets, objet, raccourcis, design, labo, easter, animations, couverture, langues, tempsreel, divers, manquants, v12, v14];
export const D10: Record<string, Row10> = Object.assign({}, ...ALL.map((m) => m.D));
export const P10: Record<string, Row10> = Object.assign({}, ...ALL.map((m) => m.P));
