// Réglages du téléphone › Accessibilité (10.0) : le texte (gros texte dans l'appli, contraste renforcé), le mouvement
// (réduire les animations, vibrations) et le lecteur d'écran (les départs lus en phrases). Les réglages sont gardés
// sur ce téléphone (src/a11y.ts). Le gros texte SUR L'OBJET se règle dans Réglages de l'écran (un lien ici).
// En haut, un départ en exemple montre tout de suite la taille et le contraste choisis.
import { View } from "react-native";

import { A11Y_WIRED, A11yPrefs, departureSentence, systemReducesMotion, useA11y, useReduceMotion } from "@/src/a11y";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { ElsewhereRow } from "@/src/components/SettingsKit";
import { Text } from "@/src/components/TText";
import { Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

// « bientôt » : l'interrupteur est gardé, mais l'appli ne s'en sert pas encore partout
export function Soon() {
  const s = useStyles();
  return (
    <View style={s.soon}>
      <Text style={s.soonText}>bientôt</Text>
    </View>
  );
}

function Option({ k, icon, tint, label, sub }: { k: keyof A11yPrefs; icon: string; tint: string; label: string; sub: string }) {
  const s = useStyles();
  const [a11y, set] = useA11y();
  return (
    <Row
      icon={icon}
      tint={tint}
      label={label}
      sub={sub}
      right={
        <View style={s.right}>
          {!A11Y_WIRED[k] ? <Soon /> : null}
          <Toggle testID={`a11y-${k}`} value={a11y[k]} onChange={(v) => set({ [k]: v } as Partial<A11yPrefs>)} />
        </View>
      }
    />
  );
}

export default function Accessibility() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const reduced = useReduceMotion();
  const sample = departureSentence("12", "Abbesses", 4);

  return (
    <SubPage title="Accessibilité" testID="settings-accessibility">
      {/* un départ en exemple : il grandit avec le gros texte, se renforce avec le contraste */}
      <View style={[s.sample, { backgroundColor: g.card }]} testID="a11y-sample" accessible accessibilityLabel={sample}>
        <View style={s.sampleHead}>
          <View style={[s.badge, { backgroundColor: "#007852" }]}>
            <Text style={s.badgeText}>12</Text>
          </View>
          <Text style={s.sampleStation} numberOfLines={1}>
            Abbesses
          </Text>
          <Text style={s.sampleMin}>4 min</Text>
        </View>
        <Text style={s.sampleSub}>{t("Le lecteur d’écran dit :")} « {sample} »</Text>
      </View>

      <Group title="Texte">
        <Option k="bigText" icon="a-large-small" tint={TINT.blue} label="Gros texte dans l’appli" sub="Suit aussi la taille du téléphone" />
        <ElsewhereRow
          testID="elsewhere-screen-text"
          icon="monitor"
          tint={TINT.gray}
          label="Gros texte sur l’objet"
          value={m.device?.screen_text === "grand" ? "Oui" : "Non"}
          side="ecran"
          place="Affichage"
          to="/reglages/ecran"
        />
        <Option k="contrast" icon="contrast" tint={TINT.gray} label="Contraste renforcé" sub="Textes gris plus sombres, traits plus nets" />
      </Group>

      <Group title="Mouvement" footer={systemReducesMotion() ? "Le téléphone réduit déjà les animations : l’appli le suit aussi." : reduced ? "Les pages et les feuilles s’ouvrent en fondu, sans rebond." : undefined}>
        <Option k="reduceMotion" icon="move" tint={TINT.purple} label="Réduire les animations" sub="Fondus simples, pas de rebond" />
        <Option k="haptics" icon="vibrate" tint={TINT.orange} label="Vibrations" sub="Un léger toucher sous le doigt" />
      </Group>

      <Group title="Lecteur d’écran" footer="Pour TalkBack et VoiceOver : chaque départ est lu en une phrase, sans abréviation.">
        <Option k="speak" icon="audio-lines" tint={TINT.green} label="Lire les départs en phrases" sub={`« ${sample} »`} />
      </Group>
      <Text style={[s.foot, { color: colors.muted }]}>{t("Ces réglages ne changent que ce téléphone.")}</Text>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  sample: { marginTop: 18, borderRadius: 22, padding: 16, gap: 8 },
  sampleHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.bold, fontSize: 13, color: "#FFFFFF" },
  sampleStation: { flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.onSurface },
  sampleMin: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: -0.5, color: c.onSurface },
  sampleSub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  right: { flexDirection: "row", alignItems: "center", gap: 8 },
  soon: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: c.surfaceTertiary },
  soonText: { fontFamily: fonts.medium, fontSize: 12, color: c.muted },
  foot: { paddingHorizontal: 16, paddingTop: 16, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
}));
