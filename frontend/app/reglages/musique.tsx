// Écran › Musique : « En écoute ». Quand un morceau démarre sur ce téléphone (Spotify, Deezer, Apple Music, YouTube Music…),
// son titre et son artiste s'affichent un instant sur l'objet, puis s'effacent ; au morceau suivant, ça recommence.
// Android ne donne la lecture en cours qu'aux applis autorisées à « l'accès aux notifications » : on l'explique pas à pas.
import Lucide from "@react-native-vector-icons/lucide";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { Text } from "@/src/components/TText";

import { musicAccess, musicAvailable, openAppSettings, openMusicAccess, setMusicEnabled } from "@/modules/app-icon";
import { sendNowPlaying, updateDevice, useDevice } from "@/src/api";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useQueryClient } from "@tanstack/react-query";

const DURATIONS: MenuOption<30 | 60 | 120 | 240>[] = [
  { value: 30, label: "30 secondes" },
  { value: 60, label: "1 minute" },
  { value: 120, label: "2 minutes" },
  { value: 240, label: "4 minutes", sub: "Presque tout le morceau" },
];

export default function Music() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { data: device } = useDevice();
  const [access, setAccess] = useState(musicAccess());
  const [sent, setSent] = useState(false);
  const native = musicAvailable();
  const on = !!device?.music_band;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => st === "active" && setAccess(musicAccess())); // retour des réglages Android
    return () => sub.remove();
  }, []);
  const set = (patch: { music_band?: boolean; music_seconds?: 30 | 60 | 120 | 240 }) => {
    if (device) qc.setQueryData(["device"], { ...device, ...patch });
    if (patch.music_band != null) setMusicEnabled(patch.music_band);
    updateDevice(patch).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
  };
  const np = device?.now_playing;

  return (
    <SubPage title="Musique" testID="settings-music">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.badge, { backgroundColor: TINT.pink }]}>
          <Lucide name="music" size={28} color="#FFFFFF" />
        </View>
        <Text style={s.title}>En écoute</Text>
        <Text style={s.text}>Quand un morceau démarre sur ce téléphone — Spotify, Deezer, Apple Music, YouTube Music… — son titre s’affiche un instant sur l’écran, puis s’efface.</Text>
      </View>

      <Group footer={native ? undefined : "Disponible dans l’appli Android (pas dans l’aperçu web)."}>
        <ToggleRow icon="music" tint={TINT.pink} label="Afficher la musique" value={on} onChange={(x) => set({ music_band: x })} testID="music-toggle" />
        <MenuRow icon="timer" tint={TINT.orange} label="Pendant" value={device?.music_seconds ?? 60} options={DURATIONS} onChange={(v) => set({ music_seconds: v })} testID="music-duration" />
      </Group>

      {native ? (
        <Group
          title="Autorisation"
          footer={
            access
              ? "C’est bon : Android prévient Quai d’heure quand un morceau change. Rien d’autre n’est lu."
              : "Android ne donne la musique en cours qu’aux applis qui ont « l’accès aux notifications ». Activez Quai d’heure dans la liste, puis revenez ici. Seuls le titre et l’artiste sont envoyés à l’écran."
          }
        >
          <Row
            testID="music-access"
            icon={access ? "shield-check" : "shield-alert"}
            tint={access ? TINT.green : TINT.orange}
            label="Accès à la musique"
            value={access ? "Autorisé" : "À autoriser"}
            onPress={() => openMusicAccess()}
          />
          {!access ? (
            <Row
              testID="music-restricted"
              icon="settings"
              tint={TINT.gray}
              label="« Paramètre restreint » ?"
              sub="Infos de l’appli › ⋮ › Autoriser les paramètres restreints"
              onPress={() => openAppSettings()}
            />
          ) : null}
        </Group>
      ) : null}

      <Group title="Dernier morceau" footer="L’écran le montre à sa prochaine mise à jour (toutes les minutes, ou selon Affichage).">
        <Row icon="disc-3" tint={TINT.indigo} label={np ? np.title : "Aucun pour le moment"} sub={np ? [np.artist, np.app].filter(Boolean).join(" · ") : undefined} chevron={false} />
        <Row
          testID="music-test"
          icon="send"
          tint={TINT.blue}
          label={sent ? "Essai envoyé" : "Envoyer un essai"}
          chevron={false}
          onPress={() => sendNowPlaying("Clair de lune", "Claude Debussy", "Essai").then(() => (setSent(true), qc.invalidateQueries({ queryKey: ["device"] }))).catch(() => undefined)}
        />
      </Group>
      <Text style={[s.note, { color: colors.muted }]}>Le bandeau passe après un message envoyé à l’écran, et avant le rendez-vous du jour.</Text>
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: radii.card, padding: 22, alignItems: "center", gap: 6 },
  badge: { width: 60, height: 60, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
  note: { paddingHorizontal: 16, paddingTop: 14, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
}));
