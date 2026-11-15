// Réglages de l'écran › Écran (10.0, autrefois « Affichage ») : l'aperçu de l'objet, puis ce qui change son dessin —
// la barre d'info (et bientôt le thème, la police, les séparations), le message, les coins, la fréquence et la netteté
// de l'encre. Chaque choix multiple s'ouvre en petit menu, comme dans les Réglages d'iPhone. (La batterie a sa page.)
// 10.0 : le fond noir la nuit et le capteur de lumière sont rangés dans « Veille et nuit » (un lien ici).
import { useRouter } from "expo-router";
import { View } from "react-native";

import { CleanMinutes, RefreshMinutes, ScreenCorners, ScreenFont } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { SeparationPicker } from "@/src/components/SeparationPicker";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT } from "@/src/components/IosList";
import { reglerDans } from "@/src/components/SettingsKit";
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
  const router = useRouter();
  const d = m.device;
  return (
    <SubPage title="Écran" testID="settings-screen-look">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      <Group>
        <Row
          testID="screen-info-bar"
          icon="triangle-alert"
          tint={TINT.orange}
          label="Barre d’info"
          value={d?.info_alerts === false && d?.agenda_on_screen === false ? "Non" : "Priorités"}
          onPress={() => router.push("/reglages/barre-info?from=ecran" as any)}
        />
        <Row
          testID="screen-message"
          icon="message-square"
          tint={TINT.teal}
          label="Message"
          value={(m.v?.message ?? d?.message)?.text || "Aucun"}
          onPress={() => router.push("/reglages/message?from=ecran" as any)}
        />
      </Group>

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
      </Group>
      <Group title="Séparation des cases" footer="Pour les écrans « Sur mesure ». L’écran Maison a la sienne, dans son éditeur.">
        <SeparationPicker testID="screen-cards" value={d?.card_style ?? "discret"} onChange={(v) => m.patchDevice({ card_style: v }, { card_style: v })} />
      </Group>

      {/* 10.0 : le fond noir et le capteur de lumière ont rejoint « Veille et nuit » (un lien ici, pas une copie) */}
      <Group title="La nuit">
        <Row
          testID="screen-night-link"
          icon="sunset"
          tint={TINT.indigo}
          label="Fond noir et capteur de lumière"
          sub={reglerDans(null, "Veille et nuit")}
          value={d?.auto_dark === "sun" ? "Oui" : "Non"}
          onPress={() => router.push("/reglages/veille?from=ecran" as any)}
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
