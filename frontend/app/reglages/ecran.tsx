// Réglages de l’écran › Aspect de l’écran (V10) : l'aperçu de l'objet, puis tout ce qui change son dessin, sur une seule page —
// la police et la taille (plus de sous-page Police), la barre du bas (plus de sous-page Barre d'info), les coins, le fond
// noir la nuit, la veille et l'encre. Le message se règle dans « Message et dessin » ; la séparation des cases dans
// Transport et dans Maison.
import { WalnutFrame } from "@/src/components/WalnutFrame";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { CleanMinutes, InfoLead, RefreshMinutes, ScreenCorners } from "@/src/api";
import { EinkPreview } from "@/src/components/EinkPreview";
import { FontPicker } from "@/src/components/FontPicker";
import { AfterTransition, Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { SwitchRow } from "@/src/components/SettingsKit";
import { t } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

const LEADS: MenuOption<InfoLead>[] = [
  { value: 10, label: "10 min", sub: "C'est tout près" },
  { value: 15, label: "15 min" },
  { value: 20, label: "20 min", sub: "Le plus courant" },
  { value: 30, label: "30 min" },
  { value: 45, label: "45 min" },
  { value: 60, label: "1 h", sub: "Pour aller loin" },
  { value: 0, label: "Ne pas l'indiquer", sub: "L'heure et le titre seulement" },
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
  const sun = m.v?.sun;
  const left = m.v?.pause_minutes_left ?? null;
  return (
    <SubPage title="Aspect de l’écran" testID="settings-screen-look">
      <View style={{ marginTop: 16, paddingBottom: 6 }}>
        <AfterTransition height={226}>
          <WalnutFrame testID="preview-frame">
            <EinkPreview view={m.v} fallback={{ station: m.profile?.station?.name, line: m.profile?.line }} />
          </WalnutFrame>
        </AfterTransition>
      </View>

      <FontPicker />

      {/* la barre du bas de l'écran : 1. une perturbation grave, 2. sinon le prochain rendez-vous (réglé dans Agenda) */}
      <Group title="En bas de l’écran" footer="D’abord une perturbation grave sur vos lignes, sinon le prochain rendez-vous dans l’heure. Une perturbation légère devient un petit ⚠ dans la case de sa ligne.">
        <ToggleRow testID="info-alerts" icon="triangle-alert" tint={TINT.red} label="Perturbation grave" value={d?.info_alerts ?? true} onChange={(v) => m.patchDevice({ info_alerts: v }, { info_alerts: v })} />
        <Row testID="info-agenda-link" icon="calendar-days" tint={TINT.pink} label="Prochain rendez-vous" value={(d?.agenda_on_screen ?? true) ? "Oui" : "Non"} onPress={() => router.push("/reglages/agenda?from=ecran" as any)} />
        <MenuRow testID="info-lead" icon="footprints" tint={TINT.purple} label="Temps pour y aller" value={(d?.info_lead ?? 20) as InfoLead} options={LEADS} onChange={(v) => m.patchDevice({ info_lead: v }, { info_lead: v })} />
      </Group>
      <Group title="Écran" footer="Les coins sont dessinés en noir : l’écran paraît arrondi dans son cadre. La pensée du jour se règle dans Envoyer à l’écran.">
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

      <Group title="Encre" footer="L’horloge change chaque minute. Un écran e-ink garde de légères traces : l’objet le redessine entièrement (un bref clignotement) pour les effacer. Batterie faible : il espace tout seul ses mises à jour.">
        <MenuRow testID="refresh-menu" icon="refresh-cw" tint={TINT.teal} label="Départs" value={d?.refresh_minutes ?? 1} options={REFRESH} onChange={(r) => m.patchDevice({ refresh_minutes: r }, { refresh_minutes: r })} />
        <MenuRow testID="clean-menu" icon="sparkles" tint={TINT.purple} label="Netteté" value={d?.clean_minutes ?? 60} options={CLEAN} onChange={(c) => m.patchDevice({ clean_minutes: c }, { clean_minutes: c })} />
      </Group>
    </SubPage>
  );
}
