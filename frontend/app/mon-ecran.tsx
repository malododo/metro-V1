// Réglages de l'écran (10.0, autrefois « Autres réglages ») : tout ce que fait l'objet, rangé par famille —
// L'objet (écran, horloge, réveils, veille et nuit, son, batterie, Wi‑Fi et mise à jour), Sur l'écran (message,
// photo, agenda…), Écrans (transport, Maison, programme), Mes trajets (lieux et départs, temps de marche), Partage.
// Ouvert depuis la partie Écran de l'accueil. L'appli et le téléphone se règlent dans « Réglages du téléphone »
// (app/settings.tsx) : un réglage n'existe que d'un côté (test : frontend/scripts/check-settings.js).
import { useRouter } from "expo-router";
import { Text } from "@/src/components/TText";

import { CLOCK_STYLES } from "@/src/api";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { useSettingsSearch } from "@/src/components/SettingsKit";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const FONT_LABEL: Record<string, string> = {
  helvetica: "Helvetica", moderne: "Moderne", classique: "Classique", machine: "Tableau", lucida: "Lucida",
  journal: "Journal", elegante: "Élégante", dactylo: "Machine à écrire", pixel: "Pixel",
};

export default function ScreenSettings() {
  const s = useStyles();
  const router = useRouter();
  const m = useMetro();
  const { device, profile, v } = m;
  const d = v?.device;
  const go = (path: string) => router.push(`${path}${path.includes("?") ? "&" : "?"}from=ecran` as any);
  const search = useSettingsSearch("screen-settings-search");

  const on = m.alarms.filter((a) => a.enabled);
  const alarmValue = on.length === 0 ? "Aucun" : on.length === 1 ? on[0].time : `${on.length} actifs`;
  const notifs = [device?.messages_on, device?.mail_on, device?.music_band].filter(Boolean).length;
  const msg = v?.message ?? device?.message;
  const newer = device?.firmware_latest != null && (device.firmware_version ?? 0) < device.firmware_latest && !device.firmware_update;
  const level = d?.paired ? d.battery_level : null;
  const status = !d?.paired ? "Pas encore relié" : d?.online === false ? "Hors ligne" : d?.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté";

  return (
    <SubPage title="Réglages de l’écran" back="Accueil" testID="screen-settings">
      {search.field}
      {search.results ?? (
        <>
          <Text style={s.lead}>{t("Tout ce qui concerne l’objet. Chaque réglage n’est qu’à un seul endroit.")}</Text>

          {/* V10 : des pages réunies, sans doublon — Agenda (+ anniversaires, tâches), Notifications (messages, mails,
              musique), Envoyer à l'écran (message, dessin, photo), Réveils et son, L'objet (Wi‑Fi, batterie, code) */}
          <Group title="Écrans" footer="Les trois choses que l’écran peut afficher. Lequel à quelle heure : dans le Programme, sur l’accueil.">
            <Row testID="row-transport" icon="train-front" tint={TINT.blue} label="Transport" value={profile?.station?.name} onPress={() => go("/reglages/transport")} />
            <Row testID="row-clock" icon="clock" tint={TINT.orange} label="Horloge" value={CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? ""} onPress={() => go("/reglages/horloge")} />
            <Row testID="row-home-screen" icon="house" tint={TINT.green} label="Maison" value={device?.home_enabled ? "Activé" : "Non"} onPress={() => router.push("/screen-editor?screen=home" as any)} />
          </Group>

          <Group title="Ce que l’écran montre" footer="Vos infos à vous. Elles apparaissent sur l’écran Maison ou dans la barre du bas.">
            <Row testID="row-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" onPress={() => go("/reglages/agenda")} />
            <Row testID="row-notifs" icon="bell" tint={TINT.blue} label="Notifications" value={notifs ? `${notifs} ${t(notifs > 1 ? "allumées" : "allumée")}` : "Non"} onPress={() => go("/reglages/notifs")} />
            <Row testID="row-send" icon="send" tint={TINT.teal} label="Envoyer à l’écran" value={msg?.text ? msg.text : undefined} onPress={() => go("/reglages/envoyer")} />
          </Group>

          <Group title="L’objet" footer="Le boîtier lui-même : son allure, son état et qui y a accès.">
            <Row testID="row-alarms" icon="alarm-clock" tint={TINT.red} label="Réveils et son" value={alarmValue} onPress={() => go("/reglages/reveils")} />
            <Row testID="row-screen-look" icon="rectangle-horizontal" tint={TINT.gray} label="Aspect de l’écran" value={FONT_LABEL[device?.screen_font ?? "helvetica"]} onPress={() => go("/reglages/ecran")} />
            <Row
              testID="device-status-card"
              icon={!d?.paired ? "monitor" : d?.wifi_ok === false || d?.online === false ? "wifi-off" : level != null && level < 20 ? "battery-low" : "cpu"}
              tint={!d?.paired || d?.online === false ? TINT.gray : level != null && level < 20 ? TINT.red : TINT.green}
              label="L’objet"
              value={status !== "Connecté" ? status : level != null ? `${level} %` : undefined}
              badge={newer ? 1 : undefined}
              onPress={() => go("/reglages/objet")}
            />
            <Row
              testID="row-family"
              icon="users"
              tint={TINT.purple}
              label="Famille et partage"
              value={device?.members?.length || device?.shares?.length ? `${(device?.members?.length ?? 0) + (device?.shares?.length ?? 0)}` : "Partager"}
              onPress={() => go("/reglages/partage")}
            />
          </Group>

          {/* l'autre endroit : l'appli et ce téléphone (un lien, jamais une copie) */}
          <Group footer="Alertes de l’appli, widgets, apparence, langue, accessibilité : ils ne changent que ce téléphone.">
            <Row testID="elsewhere-phone-settings" icon="smartphone" tint={TINT.gray} label="Réglages du téléphone" onPress={() => router.push("/settings")} />
          </Group>
        </>
      )}
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { paddingHorizontal: 4, paddingTop: 14, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
}));
