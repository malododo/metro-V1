// Réglages › Notifications (V10) : ce qui arrive sur le téléphone et passe sur l'écran — les messages (WhatsApp, SMS…),
// les mails (Gmail relié directement, ou les autres messageries par le téléphone) et la musique en cours.
// Autrefois trois pages (Messages, Mails, Musique) qui demandaient chacune « l'accès aux notifications » :
// ici on l'autorise une fois pour les trois. /reglages/messages, /mails et /musique mènent ici.
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { mailAvailable, messagesAvailable, musicAvailable, openAppSettings, openMusicAccess, setMailEnabled, setMessagesEnabled, setMusicEnabled } from "@/modules/app-icon";
import { api, updateDevice, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, MenuOption, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { linkGoogle, unlinkGmail, useGoogle, useGoogleRefresh } from "@/src/googleTasks";
import { useHomeCase, useNotifAccess } from "@/src/notifLink";

const DURATIONS: MenuOption<30 | 60 | 120 | 240>[] = [
  { value: 30, label: "30 secondes" },
  { value: 60, label: "1 minute" },
  { value: 120, label: "2 minutes" },
  { value: 240, label: "4 minutes", sub: "Presque tout le morceau" },
];

export default function Notifs() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useLocalSearchParams<{ linked?: string }>();
  const { data: device } = useDevice();
  const access = useNotifAccess();
  const native = messagesAvailable() || mailAvailable() || musicAvailable();
  const g = useGoogle();
  const refresh = useGoogleRefresh();
  const [busy, setBusy] = useState(false);
  const msgCase = useHomeCase("messages");
  const mailCase = useHomeCase("mail");
  useEffect(() => {
    if (params.linked) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.linked]);

  const msgOn = !!device?.messages_on;
  const showText = device?.messages_text !== false;
  const mailOn = !!device?.mail_on;
  const gmail = !!g.data?.gmail;
  const musicOn = !!device?.music_band;

  const patch = (p: Record<string, unknown>) => {
    if (device) qc.setQueryData(["device"], { ...device, ...p });
    updateDevice(p as any).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
  };
  const needAccess = (on: boolean) => {
    if (on && native && !access) openMusicAccess();
  };
  const setMessages = (on: boolean, text = showText) => {
    setMessagesEnabled(on, text);
    patch({ messages_on: on, messages_text: text, ...(on ? {} : { messages: [] }) });
    needAccess(on);
  };
  const setMail = (on: boolean) => {
    setMailEnabled(on);
    patch({ mail_on: on, ...(on ? {} : { mail: [] }) });
    needAccess(on);
  };
  const setMusic = (on: boolean) => {
    setMusicEnabled(on);
    patch({ music_band: on });
    needAccess(on);
  };
  const gmailRow = async () => {
    if (gmail)
      return iosAlert("Délier vos mails ?", "Ils quittent l’écran, et plus rien n’est lu.", [
        { text: "Annuler", style: "cancel" },
        { text: "Délier", style: "destructive", onPress: () => unlinkGmail().finally(refresh) },
      ]);
    if (g.data && !g.data.ready) return iosAlert("Gmail à activer sur le serveur", "Le serveur a besoin de ses clés Google (GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Render). Une fois ajoutées, revenez ici.", [{ text: "OK" }]);
    setBusy(true);
    try {
      await linkGoogle("gmail");
    } catch {
      iosAlert("Pas relié", "Google n’a pas pu s’ouvrir. Réessayez dans un instant.", [{ text: "OK" }]);
    } finally {
      setBusy(false);
      refresh();
    }
  };
  const shown = (device?.messages?.length ?? 0) + (device?.mail?.length ?? 0);
  const clear = () => {
    if (device) qc.setQueryData(["device"], { ...device, messages: [], mail: [] });
    if (device?.messages?.length) api(`/devices/${device.device_id}/messages`, { method: "DELETE" }).catch(() => undefined);
    if (device?.mail?.length) api(`/devices/${device.device_id}/mail`, { method: "DELETE" }).catch(() => undefined);
  };
  const missing = [msgOn && !msgCase.present ? "messages" : null, (mailOn || gmail) && !mailCase.present ? "mail" : null].filter(Boolean) as ("messages" | "mail")[];

  return (
    <SubPage title="Notifications" testID="settings-notifs" lead="L’écran peut montrer ce qui arrive sur votre téléphone.">
      {native ? (
        <Group
          footer={
            access
              ? "Il sert aux messages, aux mails et à la musique. Seul ce que vous allumez ci-dessous est envoyé à l’écran."
              : "Une seule autorisation pour les trois. Sur certains téléphones (Xiaomi, Samsung…), Android la bloque d’abord : ouvrez les infos de l’appli, menu ⋮, puis « Autoriser les paramètres restreints »."
          }
        >
          <Row
            testID="notifs-access"
            icon={access ? "shield-check" : "shield-alert"}
            tint={access ? TINT.green : TINT.orange}
            label="Accès aux notifications"
            value={access ? "Autorisé" : "À autoriser"}
            chevron={!access}
            onPress={access ? undefined : () => openMusicAccess()}
          />
          {!access ? <Row testID="notifs-restricted" icon="settings" tint={TINT.gray} label="« Paramètre restreint » ?" onPress={() => openAppSettings()} /> : null}
        </Group>
      ) : null}

      <Group title="Sur l’écran" footer={native ? "Les messages et les mails s’affichent dans leur case de l’écran Maison ; la musique, un instant en bas de l’écran." : "Disponible dans l’appli Android (pas dans l’aperçu web)."}>
        <ToggleRow testID="notifs-messages" icon="message-circle" tint={TINT.green} label="Messages" value={msgOn} onChange={(x) => setMessages(x)} />
        <ToggleRow testID="notifs-mail" icon="mail" tint={TINT.blue} label={gmail ? "Aussi les autres messageries" : "Mails"} value={mailOn} onChange={setMail} />
        <ToggleRow testID="notifs-music" icon="music" tint={TINT.pink} label="Musique" value={musicOn} onChange={setMusic} />
      </Group>

      {missing.length ? (
        <Group footer="Sans sa case sur l’écran Maison, rien ne s’affiche.">
          {missing.map((k) => (
            <Row
              key={k}
              testID={`notifs-case-${k}`}
              icon="layout-grid"
              tint={TINT.orange}
              label={k === "messages" ? "Poser la case Messages" : "Poser la case Mails"}
              onPress={() => ((k === "messages" ? msgCase : mailCase).add() ? undefined : router.push("/screen-editor?screen=home"))}
            />
          ))}
        </Group>
      ) : null}

      {msgOn ? (
        <Group title="Messages" footer={showText ? "Le dernier message de chaque conversation s’affiche, sans émojis." : "Sur l’écran : seulement qui vous a écrit, et combien de messages."}>
          <ToggleRow testID="notifs-messages-text" icon="text" tint={TINT.green} label="Montrer le message" value={showText} onChange={(x) => setMessages(true, x)} />
        </Group>
      ) : null}

      <Group title="Mails" footer={gmail ? "Boîte principale de Gmail, relue toutes les deux minutes." : undefined}>
        <Row testID="notifs-gmail" icon="mail" tint={TINT.red} label={gmail ? "Gmail relié" : "Relier Gmail directement"} value={busy ? "…" : gmail ? g.data?.email || undefined : undefined} onPress={gmailRow} />
      </Group>

      {musicOn ? (
        <Group title="Musique">
          <MenuRow testID="notifs-music-duration" icon="timer" tint={TINT.orange} label="Pendant" value={device?.music_seconds ?? 60} options={DURATIONS} onChange={(v) => patch({ music_seconds: v })} />
        </Group>
      ) : null}

      {shown ? (
        <Group>
          <Row testID="notifs-clear" icon="trash-2" tint={TINT.red} label="Effacer de l’écran" chevron={false} onPress={clear} />
        </Group>
      ) : null}
    </SubPage>
  );
}
