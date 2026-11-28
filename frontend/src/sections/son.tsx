// Réglages › Son : la sonnerie des réveils, le volume, le clic des boutons et le carillon des heures.
// « Écouter sur l'objet » joue la sonnerie à sa prochaine connexion (moins d'une minute en mode Transport).
import * as DocumentPicker from "expo-document-picker";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text, TextInput } from "@/src/components/TText";

import { DEFAULT_SOUND, removeSoundFile, Ringtone, Sound, uploadSoundFile } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Sheet } from "@/src/components/Sheet";
import { PrimaryButton } from "@/src/components/ui";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { QuietHoursSheet } from "@/src/components/QuietHoursSheet";
import { LearnMore } from "@/src/components/LearnMore";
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
  const file = m.device?.sound_file ?? null;
  const tones = file ? [...RINGTONES, { value: "fichier" as Ringtone, label: file.name, sub: `Votre son · ${file.seconds} s` }] : RINGTONES;
  const [sent, setSent] = useState(false);
  const [picked, setPicked] = useState<{ uri: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pick = async () => {
    setErr(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ["audio/*"], copyToCacheDirectory: true, multiple: false }).catch(() => null);
    const a = r && !r.canceled ? r.assets?.[0] : null;
    if (!a) return;
    if ((a.size ?? 0) > 8_000_000) return iosAlert("Fichier trop lourd", "Choisissez un son de moins de 8 Mo (seules les 12 premières secondes sont gardées).");
    setPicked({ uri: a.uri, name: a.name });
    setName(a.name.replace(/\.[^.]+$/, "").slice(0, 30));
  };
  const send = async () => {
    if (!picked) return;
    setBusy(true);
    setErr(null);
    try {
      const blob = await (await fetch(picked.uri)).blob();
      const b64: string = await new Promise((ok, ko) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result));
        fr.onerror = ko;
        fr.readAsDataURL(blob);
      });
      await uploadSoundFile(name.trim() || "Mon son", b64);
      setPicked(null);
    } catch (e: any) {
      setErr(e?.status === 422 ? "Ce fichier n’a pas pu être lu : essayez un MP3 ou un WAV." : "Envoi impossible : vérifiez la connexion.");
    } finally {
      setBusy(false);
    }
  };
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
    <SubPage title="Son" testID="settings-sound" lead="Les sons de l’objet : la sonnerie du réveil, le clic du bouton et le carillon des heures.">
      <Group title="Réveil">
        <MenuRow testID="sound-ringtone" icon="music" tint={TINT.red} label="Sonnerie" value={snd.ringtone} options={tones} onChange={(v) => set({ ringtone: v })} />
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

      <Group title="Votre son">
        {file ? (
          <Row
            testID="sound-file"
            icon="file-audio"
            tint={TINT.purple}
            label={file.name}
            sub={`${file.seconds} s${snd.ringtone === "fichier" ? " · sonnerie du réveil" : ""}`}
            chevron={false}
            right={
              <Pressable
                testID="sound-file-remove"
                hitSlop={10}
                onPress={() =>
                  iosAlert("Supprimer ce son ?", "Le réveil reprendra la sonnerie « Bips ».", [
                    { text: "Annuler", style: "cancel" },
                    { text: "Supprimer", style: "destructive", onPress: () => removeSoundFile().catch(() => undefined) },
                  ])
                }
              >
                <Text style={{ color: colors.error, fontFamily: fonts.medium, fontSize: 15 }}>Supprimer</Text>
              </Pressable>
            }
          />
        ) : null}
        <Row testID="sound-file-pick" icon="upload" tint={TINT.purple} label={file ? "Choisir un autre son" : "Ajouter un son du téléphone"} onPress={pick} />
      </Group>

      <Sheet visible={!!picked} title="Nommer le son" onClose={() => setPicked(null)} testID="sound-name-sheet">
        <View style={{ gap: 14 }}>
          <TextInput
            testID="sound-name-input"
            value={name}
            onChangeText={(t: string) => setName(t.slice(0, 30))}
            placeholder="Mon réveil"
            placeholderTextColor={colors.muted}
            style={s.nameInput}
          />
          <Text style={s.nameHint}>{err ?? picked?.name}</Text>
          <PrimaryButton testID="sound-file-send" label="Envoyer à l’objet" loading={busy} onPress={send} />
        </View>
      </Sheet>

      <Group title="Bouton">
        <ToggleRow icon="mouse-pointer-click" tint={TINT.gray} label="Clic du bouton" value={snd.button_beep} onChange={(x) => set({ button_beep: x })} testID="sound-beep" />
      </Group>

      <Group title="Carillon">
        <ToggleRow icon="bell-ring" tint={TINT.orange} label="Sonner les heures" value={snd.hourly_chime} onChange={(x) => set({ hourly_chime: x })} testID="sound-chime" />
        {snd.hourly_chime ? <Row icon="clock" tint={TINT.orange} testID="sound-chime-hours" label="Plage" value={`${snd.chime_start} – ${snd.chime_end}`} onPress={() => setHours(true)} /> : null}
      </Group>

      <LearnMore
        title="Les sons"
        testID="sound-learn"
        items={[
          { title: "Sonnerie et volume", text: "Gardés dans l’objet : le réveil sonne pareil, même sans Wi‑Fi. Le réveil part du plus doux et monte jusqu’à ce volume en une minute." },
          { title: "Écouter sur l’objet", text: "L’objet joue la sonnerie à sa prochaine connexion, en moins d’une minute d’habitude." },
          { title: "Votre son", text: "Un MP3, un WAV, un FLAC ou un OGG du téléphone : les 12 premières secondes sont converties pour l’objet, qui les garde en mémoire. Un petit buzzer rend un son grêle : pour un vrai son, ajoutez un mini haut-parleur (voir le guide)." },
          { title: "Clic du bouton", text: "Un petit clic confirme chaque appui sur le bouton de l’objet." },
          { title: "Carillon", text: "Deux notes douces à chaque heure pile, seulement sur la plage choisie." },
        ]}
      />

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
  nameInput: { height: 50, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.surfaceSecondary, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  nameHint: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  volume: { minHeight: 64, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  volLabel: { fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  steps: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  stepHit: { paddingVertical: 4 },
  step: { width: 22, borderRadius: 5 },
}));
