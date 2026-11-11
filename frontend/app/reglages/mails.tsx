// Réglages › Mails (7.0) : d'abord Gmail, relié directement par Google — rien à autoriser sur le téléphone, l'écran lit
// les non-lus de la boîte principale (l'expéditeur et l'objet, jamais le texte). Pour les autres messageries (Outlook,
// Yahoo, Proton…), qui n'offrent pas ce lien, le téléphone transmet les mails qu'il reçoit (accès aux notifications).
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { mailAvailable, openAppSettings, openMusicAccess, setMailEnabled } from "@/modules/app-icon";
import { api, updateDevice, useDevice } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { Group, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { LinkHero, LinkSteps } from "@/src/components/LinkHero";
import { linkGoogle, unlinkGmail, useGmail, useGoogle, useGoogleRefresh } from "@/src/googleTasks";
import { t } from "@/src/i18n";
import { useHomeCase, useNotifAccess, whenShort } from "@/src/notifLink";

export default function Mails() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useLocalSearchParams<{ linked?: string }>();
  const { data: device } = useDevice();
  const access = useNotifAccess();
  const native = mailAvailable();
  const g = useGoogle();
  const refresh = useGoogleRefresh();
  const gmail = !!g.data?.gmail;
  const phone = !!device?.mail_on;
  const gm = useGmail(gmail);
  const [busy, setBusy] = useState(false);
  const home = useHomeCase("mail");
  useEffect(() => {
    if (params.linked) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.linked]);

  const setPhone = (x: boolean) => {
    if (device) qc.setQueryData(["device"], { ...device, mail_on: x, ...(x ? {} : { mail: [] }) });
    setMailEnabled(x);
    updateDevice({ mail_on: x }).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
    if (x && !access) openMusicAccess();
  };
  const relierGmail = async () => {
    if (g.data && !g.data.ready)
      return iosAlert("Gmail à activer sur le serveur", "Le serveur a besoin de ses clés Google (GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans Render). Une fois ajoutées, revenez ici.", [{ text: "OK" }]);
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
  const mails = [...(gm.data?.mails ?? []), ...(phone ? device?.mail ?? [] : []).filter((m) => !gmail || m.app.toLowerCase() !== "gmail")].sort((a, b) => b.at - a.at);

  if (!gmail && !device?.mail_on)
    return (
      <SubPage title="Mails" testID="settings-mails">
        <LinkHero
          icon="mail"
          tint={TINT.blue}
          title="Vos mails, sur l’écran"
          text="Reliez Gmail : qui vous a écrit s’affiche sur l’objet, et s’efface dès que vous l’avez lu."
          points={[
            { icon: "user", title: "L’expéditeur et l’objet", text: "Jamais le texte du mail" },
            { icon: "zap", title: "En un toucher", text: "Votre compte Google, rien à régler sur le téléphone" },
            { icon: "lock", title: "Lecture seule", text: "Quai d’heure ne peut ni envoyer, ni effacer" },
          ]}
          cta="Relier Gmail"
          busy={busy || g.isLoading}
          onPress={relierGmail}
          alt={{ label: "Une autre messagerie (Outlook, Yahoo…)", onPress: () => setPhone(true), testID: "mail-link-phone" }}
          foot={native ? "Les autres messageries passent par le téléphone : il transmet les mails qu’il reçoit." : "Disponible dans l’appli Android (pas dans l’aperçu web)."}
          testID="mail-link"
        />
      </SubPage>
    );

  return (
    <SubPage title="Mails" testID="settings-mails">
      <LinkSteps
        steps={[
          gmail
            ? { label: "Gmail relié", sub: g.data?.email || undefined, done: true }
            : { label: "Accès aux notifications", sub: access ? "Autorisé" : native ? "Un interrupteur à activer, puis revenez" : "Dans l’appli Android", done: access || !native, action: "Ouvrir", onPress: () => openMusicAccess() },
          { label: "Sur l’écran Maison", sub: home.present ? "La case Mails y est" : "Posez la case Mails", done: home.present, action: "Poser", onPress: () => (home.add() ? undefined : router.push("/screen-editor?screen=home")) },
        ]}
      />
      {!gmail && !access && native ? (
        <Group footer="Sur certains téléphones (Xiaomi, Samsung…), Android bloque d’abord l’accès : ouvrez les infos de l’appli, menu ⋮, puis « Autoriser les paramètres restreints ».">
          <Row testID="mail-restricted" icon="settings" tint={TINT.gray} label="« Paramètre restreint » ?" onPress={() => openAppSettings()} />
        </Group>
      ) : null}

      <Group title={mails.length ? `${mails.length} ${t(mails.length > 1 ? "non lus" : "non lu")}` : t("Non lus")} footer={gmail ? "Boîte principale de Gmail, relue toutes les deux minutes." : "Au-delà de trois jours, un mail non lu ne s’affiche plus."}>
        {mails.length ? (
          mails.slice(0, 8).map((m) => <Row key={m.key} icon="mail" tint={TINT.blue} label={m.sender || m.app} sub={m.subject} value={whenShort(m.at)} chevron={false} />)
        ) : (
          <Row icon="inbox" tint={TINT.gray} label="Aucun mail non lu" chevron={false} />
        )}
        {!gmail && mails.length ? (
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

      <Group title="Messageries" footer={gmail ? "Les autres messageries (Outlook, Yahoo, Proton…) passent par le téléphone, qui transmet les mails qu’il reçoit." : undefined}>
        {gmail ? (
          <ToggleRow testID="mail-phone-toggle" icon="smartphone" tint={TINT.gray} label="Aussi les autres messageries" value={!!device?.mail_on && access} onChange={(x: boolean) => setPhone(x)} />
        ) : (
          <Row testID="mail-gmail" icon="mail" tint={TINT.red} label="Relier Gmail directement" sub="Sans passer par les notifications" onPress={relierGmail} />
        )}
      </Group>

      <Group>
        <Row
          testID="mail-unlink"
          label="Délier mes mails"
          danger
          chevron={false}
          onPress={() =>
            iosAlert("Délier vos mails ?", "Ils quittent l’écran, et plus rien n’est lu.", [
              { text: "Annuler", style: "cancel" },
              {
                text: "Délier",
                style: "destructive",
                onPress: () => {
                  if (device?.mail_on) setPhone(false);
                  if (gmail) unlinkGmail().finally(refresh);
                },
              },
            ])
          }
        />
      </Group>
    </SubPage>
  );
}
