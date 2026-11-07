// Accueil › Affichage : police et coins de l'écran, fond noir la nuit, fréquence et netteté de l'encre.
// Chaque choix multiple s'ouvre en petit menu, comme dans les Réglages d'iPhone. (La batterie a sa propre page.)
import { View } from "react-native";

import { CleanMinutes, RefreshMinutes, ScreenCorners, ScreenFont } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

const SCREEN_FONTS: MenuOption<ScreenFont>[] = [
  { value: "helvetica", label: "Helvetica", sub: "La signalétique, nette et neutre" },
  { value: "moderne", label: "Moderne", sub: "Géométrique et aérée" },
  { value: "classique", label: "Classique", sub: "À empattements, pour une chambre" },
  { value: "machine", label: "Tableau", sub: "Chasse fixe, comme les afficheurs" },
  { value: "lucida", label: "Lucida", sub: "Très lisible de loin" },
  { value: "journal", label: "Journal", sub: "Times, la une d’un quotidien" },
  { value: "elegante", label: "Élégante", sub: "Empattements fins, pour un salon" },
  { value: "dactylo", label: "Machine à écrire", sub: "Courier, lettre après lettre" },
  { value: "pixel", label: "Pixel", sub: "Les pixels d’un vieil ordinateur" },
];
const CORNERS: MenuOption<ScreenCorners>[] = [
  { value: "none", label: "Droits", sub: "L’écran tel quel" },
  { value: "soft", label: "Arrondis", sub: "Environ 5 mm, comme un téléphone" },
  { value: "round", label: "Très arrondis", sub: "Environ 9 mm" },
];
const REFRESH: MenuOption<RefreshMinutes>[] = [
  { value: 1, label: "Chaque minute", sub: "Le plus précis" },
  { value: 2, label: "Toutes les 2 min", sub: "Batterie : environ deux fois plus" },
  { value: 5, label: "Toutes les 5 min", sub: "Pour un écran loin de la porte" },
];
const CLEAN: MenuOption<CleanMinutes>[] = [
  { value: 15, label: "Chaque quart d’heure", sub: "Toujours net, un clignotement de plus" },
  { value: 60, label: "Chaque heure", sub: "Le bon équilibre" },
  { value: 240, label: "Toutes les 4 h", sub: "Le plus discret" },
];

export default function ScreenSettings() {
  const m = useMetro();
  const d = m.device;
  const sun = m.v?.sun;
  return (
    <SubPage title="Affichage" testID="settings-screen-look">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      <Group title="Écran" footer="La police vaut pour tous les textes de l’écran ; les grands chiffres gardent leur dessin. Les coins sont dessinés en noir : l’écran paraît arrondi dans son cadre. Le mot du jour en bas de l’écran se règle dans Agenda, Anniversaires et Messages.">
        <MenuRow testID="screen-font" icon="type" tint={TINT.gray} label="Police" value={d?.screen_font ?? "helvetica"} options={SCREEN_FONTS} onChange={(f) => m.patchDevice({ screen_font: f }, { screen_font: f })} />
        <MenuRow
          testID="screen-text-size"
          icon="a-large-small"
          tint={TINT.orange}
          label="Taille du texte"
          value={d?.screen_text ?? "normal"}
          options={[
            { value: "normal", label: "Normale", sub: "Le texte d’origine" },
            { value: "grand", label: "Grande", sub: "Chaque texte une taille au-dessus" },
          ]}
          onChange={(v) => m.patchDevice({ screen_text: v }, { screen_text: v })}
        />
        <MenuRow testID="screen-corners" icon="square-dashed" tint={TINT.blue} label="Coins" value={d?.screen_corners ?? "soft"} options={CORNERS} onChange={(c) => m.patchDevice({ screen_corners: c }, { screen_corners: c })} />
        <MenuRow
          testID="screen-cards"
          icon="panel-top"
          tint={TINT.indigo}
          label="En-têtes"
          value={d?.card_style ?? "discret"}
          options={[
            { value: "discret", label: "Discrets", sub: "Le nom de la case, puis un trait fin" },
            { value: "noir", label: "Bandeau noir", sub: "Le nom en blanc sur un bandeau, plus graphique" },
          ]}
          onChange={(v: "discret" | "noir") => m.patchDevice({ card_style: v }, { card_style: v })}
        />
      </Group>

      <Group title="La nuit" footer={`${sun ? `Ce soir : fond noir de ${sun.set} à ${sun.rise}, d’après le soleil chez vous. ` : ""}Capteur de lumière : une photorésistance sur la broche A2 de l’objet (voir le guide de montage).`}>
        <ToggleRow
          icon="sunset"
          tint={TINT.indigo}
          label="Fond noir la nuit"
          sub="Du coucher au lever du soleil"
          value={d?.auto_dark === "sun"}
          onChange={(x) => m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" })}
          testID="auto-dark"
        />
        <ToggleRow
          icon="lightbulb"
          tint={TINT.yellow}
          label="Capteur de lumière"
          sub="Fond noir quand la pièce est sombre"
          value={!!d?.light_sensor}
          onChange={(x) => m.patchDevice({ light_sensor: x }, { light_sensor: x })}
          testID="light-sensor"
        />
      </Group>

      <Group title="Luminosité" footer="L’écran à encre n’a pas de lumière : il se lit comme une page, à la lumière de la pièce, et ne consomme rien pour garder l’image. Pour la nuit, le fond noir et le capteur de lumière font le travail.">
        <Row icon="sun-dim" tint={TINT.gray} label="Rétroéclairage" value="Aucun" />
      </Group>

      <Group title="Encre" footer="L’horloge change chaque minute. Un écran e-ink garde de légères traces : l’objet le redessine entièrement (un bref clignotement) pour les effacer. Batterie faible : il espace tout seul ses mises à jour.">
        <MenuRow testID="refresh-menu" icon="refresh-cw" tint={TINT.teal} label="Départs" value={d?.refresh_minutes ?? 1} options={REFRESH} onChange={(r) => m.patchDevice({ refresh_minutes: r }, { refresh_minutes: r })} />
        <MenuRow testID="clean-menu" icon="sparkles" tint={TINT.purple} label="Netteté" value={d?.clean_minutes ?? 60} options={CLEAN} onChange={(c) => m.patchDevice({ clean_minutes: c }, { clean_minutes: c })} />
      </Group>
    </SubPage>
  );
}
