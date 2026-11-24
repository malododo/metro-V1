// Réglages › Messages (6.0) : WhatsApp, Messages, Telegram, Signal… sur l'écran Maison. On relie comme l'agenda :
// la carte, un bouton, puis les étapes. Sur l'écran : qui vous écrit (la personne ou le groupe), le dernier message —
// ou seulement « 2 messages » si l'on préfère —, et la conversation s'en va dès qu'on l'a lue sur le téléphone.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { messagesAvailable, openAppSettings, openMusicAccess, setMessagesEnabled } from "@/modules/app-icon";
import { api, updateDevice, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { LinkHero, LinkSteps } from "@/src/components/LinkHero";
import { t } from "@/src/i18n";
import { useHomeCase, useNotifAccess, whenShort } from "@/src/notifLink";

export default function Messages() {
  const qc = useQueryClient();
  const router = useRouter();
  const { data: device } = useDevice();
  const access = useNotifAccess();
  const native = messagesAvailable();
  const on = !!device?.messages_on;
  const showText = device?.messages_text !== false;
  const home = useHomeCase("messages");
  const set = (patch: { messages_on?: boolean; messages_text?: boolean }) => {
    const next = { messages_on: patch.messages_on ?? on, messages_text: patch.messages_text ?? showText };
    if (device) qc.setQueryData(["device"], { ...device, ...next, ...(next.messages_on ? {} : { messages: [] }) });
    setMessagesEnabled(next.messages_on, next.messages_text);
    updateDevice(patch).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
    if (patch.messages_on && !access) openMusicAccess();
  };
  const items = [...(device?.messages ?? [])].sort((a, b) => b.at - a.at);
  const unread = items.reduce((n, m) => n + (m.count || 1), 0);

  if (!on)
    return (
      <SubPage title="Messages" testID="settings-messages">
        <LinkHero
          icon="message-circle"
          tint={TINT.green}
          title="Vos messages, sur l’écran"
          text={access ? "Un toucher : en passant devant l’écran, vous voyez qui vous a écrit." : "En passant devant l’écran, vous voyez qui vous a écrit. Un seul interrupteur à activer, une seule fois."}
          points={[
            { icon: "users", title: "Qui, et le dernier message", text: "Une ligne par conversation, groupes compris" },
            { icon: "check-check", title: "Lu ici, parti là-bas", text: "Ouvert sur le téléphone, il quitte l’écran" },
            { icon: "eye-off", title: "Discret si vous voulez", text: "Seulement « Léa · 2 messages », sans le texte" },
          ]}
          cta="Relier mes messages"
          onPress={() => set({ messages_on: true })}
          foot={
            native
              ? "WhatsApp, Messages, Telegram, Signal, Messenger, Instagram… WhatsApp ne laisse aucune appli se connecter à un compte : c’est le téléphone qui transmet ce qu’il reçoit."
              : "Disponible dans l’appli Android (pas dans l’aperçu web)."
          }
          testID="messages-link"
        />
      </SubPage>
    );

  return (
    <SubPage title="Messages" testID="settings-messages">
      <LinkSteps
        steps={[
          { label: "Messages reliés", sub: "WhatsApp, SMS, Telegram, Signal…", done: true },
          { label: "Accès aux notifications", sub: access ? "Autorisé" : native ? "Un interrupteur à activer, puis revenez" : "Dans l’appli Android", done: access || !native, action: "Ouvrir", onPress: () => openMusicAccess() },
          { label: "Sur l’écran Maison", sub: home.present ? "La case Messages y est" : "Posez la case Messages", done: home.present, action: "Poser", onPress: () => (home.add() ? undefined : router.push("/screen-editor?screen=home")) },
        ]}
      />
      {!access && native ? (
        <Group footer="Sur certains téléphones (Xiaomi, Samsung…), Android bloque d’abord l’accès : ouvrez les infos de l’appli, menu ⋮, puis « Autoriser les paramètres restreints ».">
          <Row testID="messages-restricted" icon="settings" tint={TINT.gray} label="« Paramètre restreint » ?" onPress={() => openAppSettings()} />
        </Group>
      ) : null}

      <Group footer={showText ? "Le dernier message de chaque conversation s’affiche, sans émojis." : "Sur l’écran : seulement qui vous a écrit, et combien de messages."}>
        <ToggleRow icon="text" tint={TINT.green} label="Montrer le message" value={showText} onChange={(x) => set({ messages_text: x })} testID="messages-text" />
      </Group>

      <Group title={unread ? `${unread} ${t(unread > 1 ? "non lus" : "non lu")}` : t("Non lus")} footer="Au-delà de deux jours, une conversation non lue ne s’affiche plus.">
        {items.length ? (
          items.slice(0, 8).map((m) => (
            <Row
              key={m.key}
              icon="message-circle"
              tint={TINT.green}
              label={m.who || m.app}
              sub={showText && m.text ? `${m.sender ? `${m.sender} : ` : ""}${m.text}` : `${m.count} message${m.count > 1 ? "s" : ""} · ${m.app}`}
              value={whenShort(m.at)}
              chevron={false}
            />
          ))
        ) : (
          <Row icon="inbox" tint={TINT.gray} label="Aucun message non lu" chevron={false} />
        )}
        {items.length ? (
          <Row
            testID="messages-clear"
            label="Effacer de l’écran"
            chevron={false}
            onPress={() => {
              if (device) qc.setQueryData(["device"], { ...device, messages: [] });
              api(`/devices/${device!.device_id}/messages`, { method: "DELETE" }).catch(() => undefined);
            }}
          />
        ) : null}
      </Group>
      <Group>
        <Row
          testID="messages-unlink"
          label="Délier mes messages"
          danger
          chevron={false}
          onPress={() =>
            iosAlert("Délier vos messages ?", "Ils quittent l’écran, et le téléphone n’en envoie plus.", [
              { text: "Annuler", style: "cancel" },
              { text: "Délier", style: "destructive", onPress: () => set({ messages_on: false }) },
            ])
          }
        />
      </Group>
    </SubPage>
  );
}
