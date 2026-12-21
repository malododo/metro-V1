// Réglages de l'écran › Messages du téléphone (V11, D15 : autrefois « Du téléphone » ; V10) : la musique en cours et les mails, sur l'écran.
// L'appli ne lit plus les notifications du téléphone : Google Play Protect bloque l'installation (hors Play Store) des
// applis qui le demandent. Le serveur lit donc lui-même Spotify, Last.fm (Deezer, Apple Music…) et Gmail.
// Messages, Mails et Musique sont ici.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { api, ensureDeviceId, queueDevice, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Text, TextInput } from "@/src/components/TText";
import { linkGoogle, unlinkGmail, useGoogle, useGoogleRefresh } from "@/src/googleTasks";
import { useHomeCase } from "@/src/notifLink";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";

const DURATIONS: MenuOption<30 | 60 | 120 | 240>[] = [
  { value: 30, label: "30 secondes" },
  { value: 60, label: "1 minute" },
  { value: 120, label: "2 minutes" },
  { value: 240, label: "4 minutes", sub: "Presque tout le morceau" },
];

type MusicStatus = {
  spotify: { ready: boolean; linked: boolean; name: string };
  lastfm: { ready: boolean; user: string };
  now_playing?: { title: string; artist: string; app: string } | null;
};

function useMusic() {
  return useQuery({
    queryKey: ["music"],
    queryFn: async () => api<MusicStatus>(`/devices/${await ensureDeviceId()}/music`),
    staleTime: 20_000,
  });
}

export default function Notifs() {
  const qc = useQueryClient();
  const router = useRouter();
  const s = useStyles();
  const g0 = useGrouped();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ linked?: string }>();
  const { data: device } = useDevice();
  const g = useGoogle();
  const refresh = useGoogleRefresh();
  const m = useMusic();
  const [busy, setBusy] = useState<"" | "gmail" | "spotify" | "lastfm">("");
  const [user, setUser] = useState<string | null>(null);
  const mailCase = useHomeCase("mail");
  useEffect(() => {
    if (params.linked) {
      refresh();
      m.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.linked]);

  const gmail = !!g.data?.gmail;
  const musicOn = !!device?.music_band;
  const sp = m.data?.spotify;
  const lf = m.data?.lastfm;
  const linkedMusic = !!sp?.linked || !!lf?.user;

  const patch = (p: Record<string, unknown>) => {
    if (device) qc.setQueryData(["device"], { ...device, ...p });
    queueDevice(p as any).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
  };
  const reload = () => {
    m.refetch();
    qc.invalidateQueries({ queryKey: ["device"] });
  };

  const gmailRow = async () => {
    if (gmail)
      return iosAlert("Délier vos mails ?", "Ils quittent l’écran, et plus rien n’est lu.", [
        { text: "Annuler", style: "cancel" },
        { text: "Délier", style: "destructive", onPress: () => unlinkGmail().finally(refresh) },
      ]);
    if (g.data && !g.data.ready) return iosAlert("Gmail à activer sur le serveur", "Le serveur a besoin de ses clés Google. Une fois ajoutées, revenez ici.", [{ text: "OK" }]);
    setBusy("gmail");
    try {
      await linkGoogle("gmail");
    } catch {
      iosAlert("Pas relié", "Google n’a pas pu s’ouvrir. Réessayez dans un instant.", [{ text: "OK" }]);
    } finally {
      setBusy("");
      refresh();
    }
  };

  const spotifyRow = async () => {
    const id = await ensureDeviceId();
    if (sp?.linked)
      return iosAlert("Délier Spotify ?", "Le morceau en cours ne sera plus lu chez Spotify.", [
        { text: "Annuler", style: "cancel" },
        { text: "Délier", style: "destructive", onPress: () => api(`/devices/${id}/spotify`, { method: "DELETE" }).finally(reload) },
      ]);
    if (sp && !sp.ready) return iosAlert("Spotify à activer sur le serveur", "Le serveur a besoin de ses clés Spotify. Une fois ajoutées, revenez ici.", [{ text: "OK" }]);
    setBusy("spotify");
    try {
      const { url } = await api<{ url: string }>(`/devices/${id}/spotify/link`, { method: "POST" });
      await WebBrowser.openAuthSessionAsync(url, "frontend://reglages/notifs");
    } catch {
      iosAlert("Pas relié", "Spotify n’a pas pu s’ouvrir. Réessayez dans un instant.", [{ text: "OK" }]);
    } finally {
      setBusy("");
      reload();
    }
  };

  const saveLastfm = async (name: string) => {
    const id = await ensureDeviceId();
    setBusy("lastfm");
    try {
      await api(`/devices/${id}/lastfm`, { method: "PUT", body: JSON.stringify({ user: name.trim() }) });
      setUser(null);
    } catch (e: any) {
      iosAlert(
        "Pas relié",
        e?.status === 503 ? "Le serveur a besoin de sa clé Last.fm. Une fois ajoutée, revenez ici." : "Ce pseudo n’existe pas sur Last.fm. Vérifiez-le.",
        [{ text: "OK" }],
      );
    } finally {
      setBusy("");
      reload();
    }
  };
  const lastfmRow = () => {
    if (lf?.user)
      return iosAlert("Délier Last.fm ?", "Le morceau en cours ne sera plus lu chez Last.fm.", [
        { text: "Annuler", style: "cancel" },
        { text: "Délier", style: "destructive", onPress: () => saveLastfm("") },
      ]);
    setUser("");
  };

  const shown = (device?.mail?.length ?? 0) + (device?.messages?.length ?? 0);
  const clear = () => {
    if (device) qc.setQueryData(["device"], { ...device, messages: [], mail: [] });
    if (device?.messages?.length) api(`/devices/${device.device_id}/messages`, { method: "DELETE" }).catch(() => undefined);
    if (device?.mail?.length) api(`/devices/${device.device_id}/mail`, { method: "DELETE" }).catch(() => undefined);
  };
  const np = m.data?.now_playing;

  return (
    <SubPage title="Messages du téléphone" back="Réglages de l’écran" testID="settings-notifs" lead="L’écran peut montrer la musique que vous écoutez et vos mails.">
      <Group title="Musique" footer="Le morceau s’affiche un instant en bas de l’écran.">
        <ToggleRow testID="notifs-music" icon="music" tint={TINT.pink} label="En écoute" value={musicOn} onChange={(v) => patch({ music_band: v })} />
        {musicOn ? <MenuRow testID="notifs-music-duration" icon="timer" tint={TINT.orange} label="Pendant" value={device?.music_seconds ?? 60} options={DURATIONS} onChange={(v) => patch({ music_seconds: v })} /> : null}
      </Group>

      {musicOn ? (
        <Group
          title="Où lire la musique"
          footer="Spotify : tout de suite. Deezer : reliez d’abord Deezer à Last.fm sur deezer.com/account/share ; le morceau arrive avec un peu de retard."
        >
          <Row testID="notifs-spotify" icon="disc-3" tint={TINT.green} label="Spotify" value={busy === "spotify" ? "…" : sp?.linked ? sp.name || "Relié" : "Relier"} onPress={spotifyRow} />
          {user === null ? (
            <Row testID="notifs-lastfm" icon="radio" tint={TINT.red} label="Deezer et autres (Last.fm)" value={busy === "lastfm" ? "…" : lf?.user || "Relier"} onPress={lastfmRow} />
          ) : (
            <View style={s.inputRow}>
              <TextInput
                testID="notifs-lastfm-input"
                value={user}
                onChangeText={(t: string) => setUser(t.slice(0, 40))}
                placeholder="Votre pseudo Last.fm"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
                onSubmitEditing={() => user.trim() && saveLastfm(user)}
                style={[s.input, { backgroundColor: g0.page }]}
              />
              <Pressable testID="notifs-lastfm-save" onPress={() => saveLastfm(user)} disabled={!user.trim()} style={[s.go, !user.trim() && { opacity: 0.4 }]}>
                <Text style={s.goText}>OK</Text>
              </Pressable>
            </View>
          )}
          {np ? <Row testID="notifs-music-now" icon="audio-lines" tint={TINT.pink} label="En ce moment" value={`${np.title}${np.artist ? ` · ${np.artist}` : ""}`} chevron={false} /> : null}
          {!linkedMusic && !m.isLoading ? <Row testID="notifs-music-none" icon="info" tint={TINT.gray} label="Reliez au moins un des deux" chevron={false} /> : null}
        </Group>
      ) : null}

      <Group title="Mails" footer={gmail ? "Boîte principale de Gmail, relue toutes les deux minutes : l’expéditeur et l’objet, jamais le texte." : "L’expéditeur et l’objet de vos mails non lus, dans la case Mails de l’écran Maison."}>
        <Row testID="notifs-gmail" icon="mail" tint={TINT.red} label={gmail ? "Gmail relié" : "Relier Gmail"} value={busy === "gmail" ? "…" : gmail ? g.data?.email || undefined : undefined} onPress={gmailRow} />
        {gmail && !mailCase.present ? (
          <Row testID="notifs-case-mail" icon="layout-grid" tint={TINT.orange} label="Poser la case Mails" onPress={() => (mailCase.add() ? undefined : router.push("/screen-editor?screen=home"))} />
        ) : null}
      </Group>

      {shown ? (
        <Group>
          <Row testID="notifs-clear" icon="trash-2" tint={TINT.red} label="Effacer de l’écran" chevron={false} onPress={clear} />
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  input: { flex: 1, minHeight: 40, borderRadius: radii.chip, paddingHorizontal: 12, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  go: { height: 40, paddingHorizontal: 14, borderRadius: radii.chip, backgroundColor: c.brandPrimary, alignItems: "center", justifyContent: "center" },
  goText: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onBrandPrimary },
}));
