// Réglages › Mails : « Mails sur l'écran ». On relie ses mails comme son agenda : une carte qui dit ce que ça fait,
// un bouton, puis les étapes (autoriser l'accès aux notifications d'Android, poser la case sur l'écran Maison).
// Quand un mail arrive (Gmail, Outlook, Samsung Mail, Proton…), son expéditeur et son objet — jamais le texte — vont
// sur l'écran ; lu ou effacé sur le téléphone, il disparaît.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { mailAvailable, openAppSettings, openMusicAccess, setMailEnabled } from "@/modules/app-icon";
import { api, updateDevice, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { LinkHero, LinkSteps } from "@/src/components/LinkHero";
import { t } from "@/src/i18n";
import { useHomeCase, useNotifAccess, whenShort } from "@/src/notifLink";

export default function Mails() {
  const qc = useQueryClient();
  const router = useRouter();
  const { data: device } = useDevice();
  const access = useNotifAccess();
  const native = mailAvailable();
  const on = !!device?.mail_on;
  const home = useHomeCase("mail");
  const set = (x: boolean) => {
    if (device) qc.setQueryData(["device"], { ...device, mail_on: x, ...(x ? {} : { mail: [] }) });
    setMailEnabled(x);
    updateDevice({ mail_on: x }).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
    if (x && !access) openMusicAccess();
  };
  const mails = [...(device?.mail ?? [])].sort((a, b) => b.at - a.at);

  if (!on)
    return (
      <SubPage title="Mails" testID="settings-mails">
        <LinkHero
          icon="mail"
          tint={TINT.blue}
          title="Vos mails, sur l’écran"
          text="Reliez les mails de ce téléphone : qui vous a écrit s’affiche sur l’objet, et s’efface dès que vous l’avez lu."
          points={[
            { icon: "user", title: "L’expéditeur et l’objet", text: "Jamais le texte du mail" },
            { icon: "check-check", title: "Lu ici, parti là-bas", text: "Lu ou effacé sur le téléphone, il quitte l’écran" },
            { icon: "lock", title: "Privé", text: "Rien n’est gardé plus de trois jours" },
          ]}
          cta="Relier mes mails"
          onPress={() => set(true)}
          foot={native ? "Gmail, Outlook, Samsung Mail, Proton Mail, Yahoo, Thunderbird, Spark, La Poste, Orange…" : "Disponible dans l’appli Android (pas dans l’aperçu web)."}
          testID="mail-link"
        />
      </SubPage>
    );

  return (
    <SubPage title="Mails" testID="settings-mails">
      <LinkSteps
        steps={[
          { label: "Mails reliés", sub: "Gmail, Outlook, Samsung Mail, Proton…", done: true },
          { label: "Accès aux notifications", sub: access ? "Autorisé" : native ? "Activez Quai d’heure dans la liste, puis revenez" : "Dans l’appli Android", done: access || !native, action: "Ouvrir", onPress: () => openMusicAccess() },
          { label: "Sur l’écran Maison", sub: home.present ? "La case Mails y est" : "Posez la case Mails", done: home.present, action: "Poser", onPress: () => (home.add() ? undefined : router.push("/screen-editor?screen=home")) },
        ]}
      />
      {!access && native ? (
        <Group footer="Sur certains téléphones (Xiaomi, Samsung…), Android bloque d’abord l’accès : ouvrez les infos de l’appli, menu ⋮, puis « Autoriser les paramètres restreints ».">
          <Row testID="mail-restricted" icon="settings" tint={TINT.gray} label="« Paramètre restreint » ?" onPress={() => openAppSettings()} />
        </Group>
      ) : null}

      <Group title={mails.length ? `${mails.length} ${t(mails.length > 1 ? "non lus" : "non lu")}` : t("Non lus")} footer="Au-delà de trois jours, un mail non lu ne s’affiche plus.">
        {mails.length ? (
          mails.slice(0, 8).map((m) => <Row key={m.key} icon="mail" tint={TINT.blue} label={m.sender || m.app} sub={m.subject} value={whenShort(m.at)} chevron={false} />)
        ) : (
          <Row icon="inbox" tint={TINT.gray} label="Aucun mail non lu" chevron={false} />
        )}
        {mails.length ? (
          <Row
            testID="mail-clear"
            label="Effacer de l’écran"
            chevron={false}
            onPress={() => {
              if (device) qc.setQueryData(["device"], { ...device, mail: [] });
              api(`/devices/${device!.device_id}/mail`, { method: "DELETE" }).catch(() => undefined);
            }}
          />
        ) : null}
      </Group>
      <Group>
        <Row
          testID="mail-unlink"
          label="Délier mes mails"
          danger
          chevron={false}
          onPress={() =>
            iosAlert("Délier vos mails ?", "Ils quittent l’écran, et le téléphone n’en envoie plus.", [
              { text: "Annuler", style: "cancel" },
              { text: "Délier", style: "destructive", onPress: () => set(false) },
            ])
          }
        />
      </Group>
    </SubPage>
  );
}
