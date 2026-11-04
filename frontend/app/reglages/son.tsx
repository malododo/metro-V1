// Réglages › Son : la sonnerie des réveils, le volume, le clic des boutons et le carillon des heures.
// « Écouter sur l'objet » joue la sonnerie à sa prochaine connexion (moins d'une minute en mode Transport).
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { DEFAULT_SOUND, Ringtone, Sound } from "@/src/api";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export const RINGTONES: { value: Ringtone; label: string; sub: string }[] = [
  { value: "bips", label: "Bips", sub: "Le réveil d’origine" },
  { value: "carillon", label: "Carillon", sub: "Quatre notes d’horloge" },
  { value: "quai", label: "Quai", sub: "Ding, dang, dong" },
  { value: "montee", label: "Montée", sub: "Un arpège qui réveille en douceur" },
  { value: "oiseaux", label: "Oiseaux", sub: "Des gazouillis aigus" },
  { value: "pulsation", label: "Pulsation", sub: "Deux tons rapides" },
  { value: "aube", label: "Au matin", sub: "Grieg, le lever du soleil" },
  { value: "elise", label: "Lettre à Élise", sub: "Beethoven" },
  { value: "joie", label: "Ode à la joie", sub: "Beethoven" },
  { value: "valse", label: "Gran Vals", sub: "Tárrega, l’air que tout le monde connaît" },
];

export default function SoundSettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const snd: Sound = { ...DEFAULT_SOUND, ...(m.device?.sound ?? {}) };
  const [sent, setSent] = useState(false);
  const [hours, setHours] = useState(false);
  const set = (p: Partial<Sound>) => {
    const next = { ...snd, ...p };
    m.patchDevice({ sound: next }, { sound: next });
  };
  const test = () => {
    m.patchDevice({}, { sound_test: true });
    setSent(true);
    setTimeout(() => setSent(false), 60000);
  };

  return (
    <SubPage title="Son" testID="settings-sound">
      <Group title="Réveil" footer="Gardés dans l’objet : le réveil sonne pareil, même sans Wi‑Fi. Le réveil progressif part du plus doux et monte jusqu’à ce volume en une minute. L’objet a un petit buzzer : il joue des mélodies note par note, pas les sonneries du téléphone.">
        <MenuRow testID="sound-ringtone" icon="music" tint={TINT.red} label="Sonnerie" value={snd.ringtone} options={RINGTONES} onChange={(v) => set({ ringtone: v })} />
        <View style={s.volume}>
          <Text style={s.volLabel}>Volume</Text>
          <View style={s.steps}>
            {[1, 2, 3, 4, 5].map((v) => (
              <Pressable key={v} testID={`sound-volume-${v}`} onPress={() => set({ volume: v })} hitSlop={4} style={s.stepHit}>
                <View style={[s.step, { height: 8 + v * 5, backgroundColor: v <= snd.volume ? colors.brandPrimary : g.page }]} />
              </Pressable>
            ))}
          </View>
        </View>
        <Row testID="sound-test" icon="volume-2" tint={TINT.blue} label={sent ? "Envoyé : écoutez l’objet" : "Écouter sur l’objet"} chevron={false} onPress={sent ? undefined : test} />
      </Group>

      <Group title="Bouton" footer="Un petit clic confirme chaque appui sur le bouton de l’objet.">
        <ToggleRow icon="mouse-pointer-click" tint={TINT.gray} label="Clic du bouton" value={snd.button_beep} onChange={(x) => set({ button_beep: x })} testID="sound-beep" />
      </Group>

      <Group title="Carillon" footer="Deux notes douces à chaque heure pile, seulement sur cette plage.">
        <ToggleRow icon="bell-ring" tint={TINT.orange} label="Sonner les heures" value={snd.hourly_chime} onChange={(x) => set({ hourly_chime: x })} testID="sound-chime" />
        {snd.hourly_chime ? <Row icon="clock" tint={TINT.orange} testID="sound-chime-hours" label="Plage" value={`${snd.chime_start} – ${snd.chime_end}`} onPress={() => setHours(true)} /> : null}
      </Group>

      <QuietHoursSheet
        visible={hours}
        title="Carillon des heures"
        description="L’objet sonne les heures pile sur cette plage."
        start={snd.chime_start}
        end={snd.chime_end}
        onClose={() => setHours(false)}
        onSave={(a, b) => {
          setHours(false);
          set({ chime_start: a, chime_end: b });
        }}
      />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  volume: { minHeight: 64, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  volLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  steps: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  stepHit: { paddingVertical: 4 },
  step: { width: 22, borderRadius: 5 },
}));
