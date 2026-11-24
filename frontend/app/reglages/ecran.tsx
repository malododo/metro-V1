// Réglages de l'écran › Écran (10.0, autrefois « Affichage ») : l'aperçu de l'objet, puis ce qui change son dessin —
// la police, les séparations des cases, la barre d'info (et bientôt le thème), le message, les coins, la fréquence et la netteté
// de l'encre. Chaque choix multiple s'ouvre en petit menu, comme dans les Réglages d'iPhone. (La batterie a sa page.)
// V10, point 11 : le fond noir la nuit, le capteur de lumière, l'écran allumé et la pause sont ici (« Veille et nuit »
// a rejoint le Programme).
import { useRouter } from "expo-router";
import { View } from "react-native";

import { cardStyleLabel, CleanMinutes, fontLabel, RefreshMinutes, ScreenCorners, textStep } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { t } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

// « Journal », ou « Journal · +2 » quand la taille n'est pas celle d'origine (crans −2 à +3)
const fontValue = (f: string | undefined, step: number) => `${t(fontLabel(f))}${step === 3 ? "" : ` · ${step > 3 ? "+" : "−"}${Math.abs(step - 3)}`}`;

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
  const sun = m.v?.sun;
  const left = m.v?.pause_minutes_left ?? null;
  return (
    <SubPage title="Écran" testID="settings-screen-look" lead="L’allure de l’écran de l’objet : police, séparations, barre d’info, le fond noir la nuit et la veille.">
      <View style={{ marginTop: 16 }}>
        <AfterTransition height={210}>
          <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
        </AfterTransition>
      </View>

      <Group>
        <Row
          testID="screen-font"
          icon="type"
          tint={TINT.gray}
          label="Police"
          value={fontValue(d?.screen_font, textStep(d?.text_step, d?.screen_text))}
          onPress={() => router.push("/reglages/police?from=ecran" as any)}
        />
        <Row
          testID="screen-separations"
          icon="layout-grid"
          tint={TINT.gray}
          label="Séparations"
          value={cardStyleLabel(d?.card_style ?? "discret")}
          onPress={() => router.push("/reglages/separations?from=ecran" as any)}
        />
        <Row
          testID="screen-info-bar"
          icon="panel-bottom"
          tint={TINT.orange}
          label="Barre d’info"
          value={d?.info_alerts === false && d?.agenda_on_screen === false ? "Non" : "Priorités"}
          onPress={() => router.push("/reglages/barre-info?from=ecran" as any)}
        />
        <Row
          testID="screen-message"
          icon="message-square"
          tint={TINT.green}
          label="Message"
          value={(m.v?.message ?? d?.message)?.text || "Aucun"}
          onPress={() => router.push("/reglages/message?from=ecran" as any)}
        />
      </Group>

      <Group title="Écran" footer="Les coins sont dessinés en noir : l’écran paraît arrondi dans son cadre. Le mot du jour en bas de l’écran se règle dans Agenda, Anniversaires et Messages.">
        <MenuRow testID="screen-corners" icon="square-dashed" tint={TINT.blue} label="Coins" value={d?.screen_corners ?? "soft"} options={CORNERS} onChange={(c) => m.patchDevice({ screen_corners: c }, { screen_corners: c })} />
      </Group>

      <Group title="Fond noir" footer={sun && d?.auto_dark === "sun" ? t(`Ce soir : fond noir de ${sun.set} à ${sun.rise}, d’après le soleil chez vous.`) : "Les heures de la nuit (l’écran se repose) se règlent dans le Programme."}>
        <SwitchRow
          icon="sunset"
          tint={TINT.indigo}
          label="Fond noir la nuit"
          sub="Du coucher au lever du soleil"
          value={d?.auto_dark === "sun"}
          onChange={(x) => m.patchDevice({ auto_dark: x ? "sun" : "off" }, { auto_dark: x ? "sun" : "off" })}
          testID="auto-dark"
        />
        <SwitchRow
          icon="lightbulb"
          tint={TINT.yellow}
          label="Capteur de lumière"
          sub="Fond noir quand la pièce est sombre"
          value={!!d?.light_sensor}
          onChange={(x) => m.patchDevice({ light_sensor: x }, { light_sensor: x })}
          testID="light-sensor"
        />
      </Group>

      <Group title="Veille" footer="Une pause met l’écran en veille puis il reprend tout seul (aussi d’un double appui sur l’objet). Le réveil reste actif.">
        <SwitchRow icon="power" tint={TINT.green} label="Écran allumé" value={!!m.profile?.toggles.screen} onChange={(x) => m.setToggle("screen", x)} testID="toggle-screen" />
        {left != null ? (
          <Row testID="pause-resume" icon="play" tint={TINT.orange} label="Reprendre maintenant" sub={`En pause encore ${left} min`} onPress={() => m.pause(0)} chevron={false} />
        ) : (
          <MenuRow
            testID="pause"
            icon="pause"
            tint={TINT.orange}
            label="Pause"
            value={0}
            valueLabel="Choisir"
            options={[
              { value: 30, label: "30 minutes" },
              { value: 60, label: "1 heure" },
              { value: 180, label: "3 heures" },
              { value: 480, label: "8 heures", sub: "Une nuit ou une journée" },
            ]}
            onChange={(min) => m.pause(min)}
          />
        )}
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
