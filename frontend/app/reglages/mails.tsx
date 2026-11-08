// Réglages › Mails : « Mails sur l'écran ». Quand un mail arrive sur ce téléphone (Gmail, Outlook, Samsung Mail, Proton,
// Yahoo, Thunderbird…), son expéditeur et son objet — jamais le texte — vont sur l'écran (case Mails, écran Maison ou
// Sur mesure) ; lu ou effacé sur le téléphone, il disparaît. Même autorisation Android que la musique.
import Lucide from "@react-native-vector-icons/lucide";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";

import { mailAvailable, musicAccess, openAppSettings, openMusicAccess, setMailEnabled } from "@/modules/app-icon";
import { api, updateDevice, useDevice } from "@/src/api";
import { Group, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { locale, t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";

export default function Mails() {
  const s = useStyles();
  const g = useGrouped();
  const qc = useQueryClient();
  const { data: device } = useDevice();
  const [access, setAccess] = useState(musicAccess());
  const native = mailAvailable();
  const on = !!device?.mail_on;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => st === "active" && setAccess(musicAccess())); // retour des réglages Android
    return () => sub.remove();
  }, []);
  const set = (x: boolean) => {
    if (device) qc.setQueryData(["device"], { ...device, mail_on: x, ...(x ? {} : { mail: [] }) });
    setMailEnabled(x);
    updateDevice({ mail_on: x }).catch(() => qc.invalidateQueries({ queryKey: ["device"] }));
    if (x && !access) openMusicAccess();
  };
  const mails = [...(device?.mail ?? [])].sort((a, b) => b.at - a.at);
  const when = (at: number) => {
    const d = new Date(at * 1000);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
  };

  return (
    <SubPage title="Mails" testID="settings-mails">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <View style={[s.badge, { backgroundColor: TINT.blue }]}>
          <Lucide name="mail" size={28} color="#FFFFFF" />
        </View>
        <Text style={s.title}>{t("Mails sur l’écran")}</Text>
        <Text style={s.text}>{t("Qui vous a écrit, et l’objet : rien de plus. Lu ou effacé sur le téléphone, le mail quitte l’écran.")}</Text>
      </View>

      <Group footer={native ? "Gmail, Outlook, Samsung Mail, Proton Mail, Yahoo, Thunderbird, Spark, La Poste, Orange… Ajoutez la case Mails à l’écran Maison ou à un écran Sur mesure." : "Disponible dans l’appli Android (pas dans l’aperçu web)."}>
        <ToggleRow icon="mail" tint={TINT.blue} label="Relier mes mails" value={on} onChange={set} testID="mail-toggle" />
      </Group>

      {native ? (
        <Group
          title="Autorisation"
          footer={access ? "C’est bon : Android prévient Quai d’heure quand un mail arrive. Le texte des mails n’est jamais lu." : "Android ne prévient des nouveaux mails que les applis qui ont « l’accès aux notifications ». Activez Quai d’heure dans la liste, puis revenez ici."}
        >
          <Row testID="mail-access" icon={access ? "shield-check" : "shield-alert"} tint={access ? TINT.green : TINT.orange} label="Accès aux notifications" value={access ? "Autorisé" : "À autoriser"} onPress={() => openMusicAccess()} />
          {!access ? <Row testID="mail-restricted" icon="settings" tint={TINT.gray} label="« Paramètre restreint » ?" sub="Infos de l’appli › ⋮ › Autoriser les paramètres restreints" onPress={() => openAppSettings()} /> : null}
        </Group>
      ) : null}

      {on ? (
        <Group title={mails.length ? `${mails.length} ${t(mails.length > 1 ? "non lus" : "non lu")}` : t("Non lus")} footer="Au-delà de trois jours, un mail non lu ne s’affiche plus.">
          {mails.length ? (
            mails.slice(0, 8).map((m) => <Row key={m.key} icon="mail" tint={TINT.blue} label={m.sender || m.app} sub={m.subject} value={when(m.at)} chevron={false} />)
          ) : (
            <Row icon="inbox" tint={TINT.gray} label="Aucun mail non lu" chevron={false} />
          )}
          {mails.length ? (
            <Row
              testID="mail-clear"
              label="Effacer de l’écran"
              danger
              chevron={false}
              onPress={() => {
                if (device) qc.setQueryData(["device"], { ...device, mail: [] });
                api(`/devices/${device!.device_id}/mail`, { method: "DELETE" }).catch(() => undefined);
              }}
            />
          ) : null}
        </Group>
      ) : null}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 18, borderRadius: 18, padding: 22, alignItems: "center", gap: 6 },
  badge: { width: 60, height: 60, borderRadius: 18, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted, textAlign: "center" },
}));
