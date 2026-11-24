// Réglages de l'écran (10.0, autrefois « Autres réglages ») : tout ce que fait l'objet, rangé par famille —
// L'objet (écran, horloge, réveils, veille et nuit, son, batterie, Wi‑Fi et mise à jour), Sur l'écran (message,
// photo, agenda…), Écrans (transport, Maison, programme), Mes trajets (lieux et départs, temps de marche), Partage.
// Ouvert depuis la partie Écran de l'accueil. L'appli et le téléphone se règlent dans « Réglages du téléphone »
// (app/settings.tsx) : un réglage n'existe que d'un côté (test : frontend/scripts/check-settings.js).
import { useRouter } from "expo-router";
import { Text } from "@/src/components/TText";

import { CLOCK_STYLES } from "@/src/api";
import { daysUntil, sortByNext, whenLabel } from "@/src/birthdays";
import { Group, Row, SubPage, TINT } from "@/src/components/IosList";
import { useSettingsSearch } from "@/src/components/SettingsKit";
import { t } from "@/src/i18n";
import { fonts, makeStyles } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const FONT_LABEL: Record<string, string> = {
  helvetica: "Helvetica", moderne: "Moderne", classique: "Classique", machine: "Tableau", lucida: "Lucida",
  journal: "Journal", elegante: "Élégante", dactylo: "Machine à écrire", pixel: "Pixel",
};
const RING: Record<string, string> = {
  bips: "Bips", carillon: "Carillon", oiseaux: "Oiseaux", montee: "Montée", quai: "Quai", pulsation: "Pulsation",
  elise: "Lettre à Élise", joie: "Ode à la joie", aube: "Au matin", valse: "Gran Vals",
};
const PHOTO_WHEN: Record<string, string> = { night: "La nuit", weekend: "Le week-end", always: "Toujours", pause: "En pause", range: "Selon l’heure", off: "Non" };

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
  const nextBday = sortByNext(device?.birthdays ?? [])[0];
  const msg = v?.message ?? device?.message;
  const newer = device?.firmware_latest != null && (device.firmware_version ?? 0) < device.firmware_latest && !device.firmware_update;
  const level = d?.paired ? d.battery_level : null;
  const status = !d?.paired ? "Pas encore relié" : d?.online === false ? "Hors ligne" : d?.wifi_ok === false ? "Wi‑Fi déconnecté" : "Connecté";

  return (
    <SubPage title="Réglages de l’écran" back="Accueil" testID="screen-settings">
      {search.field}
      {search.results ?? (
        <>
          <Text style={s.lead}>{t("Tout ce que fait l’objet, chaque réglage à un seul endroit. Mes lieux et le Programme sont sur l’accueil ; l’appli et ce téléphone, dans Réglages du téléphone.")}</Text>

          {/* V10 : la page rangée en familles courtes, sans doublon — Programme et Mes lieux (avec le temps de marche)
              sont sur l'accueil, le dessin s'envoie depuis Message, la police et la barre d’info sont dans Aspect de l’écran */}
          <Group title="Écrans">
            <Row testID="row-transport" icon="train-front" tint={TINT.blue} label="Transport" value={profile?.station?.name} onPress={() => go("/reglages/transport")} />
            <Row testID="row-clock" icon="clock" tint={TINT.orange} label="Horloge" value={CLOCK_STYLES.find((c) => c.style === m.clockStyle)?.label ?? ""} onPress={() => go("/reglages/horloge")} />
            <Row testID="row-home-screen" icon="house" tint={TINT.green} label="Maison" value={device?.home_enabled ? "Activé" : "Non"} onPress={() => router.push("/screen-editor?screen=home" as any)} />
          </Group>

          <Group title="Réveil et son">
            <Row testID="row-alarms" icon="alarm-clock" tint={TINT.red} label="Réveils" value={alarmValue} onPress={() => go("/reglages/reveils")} />
            <Row testID="row-sound" icon="volume-2" tint={TINT.orange} label="Son" value={RING[device?.sound?.ringtone ?? "bips"]} onPress={() => go("/reglages/son")} />
          </Group>

          <Group title="Vos contenus">
            <Row testID="row-message" icon="message-square" tint={TINT.green} label="Message et dessin" value={msg?.text ? msg.text : "Aucun"} onPress={() => go("/reglages/message")} />
            <Row testID="row-photo" icon="image" tint={TINT.teal} label="Photo" value={device?.photo_version ? PHOTO_WHEN[device.photo_when ?? "off"] : "Choisir"} onPress={() => go("/reglages/photo")} />
            <Row testID="row-agenda" icon="calendar-days" tint={TINT.pink} label="Agenda" onPress={() => go("/reglages/agenda")} />
            <Row testID="row-birthdays" icon="cake" tint={TINT.purple} label="Anniversaires" value={nextBday ? `${nextBday.name} · ${whenLabel(daysUntil(nextBday)).toLowerCase()}` : "Ajouter"} onPress={() => go("/reglages/anniversaires")} />
            <Row testID="row-tasks" icon="list-checks" tint={TINT.orange} label="Tâches" value={device?.google?.linked ? "Google Tasks" : "Relier"} onPress={() => go("/reglages/taches")} />
            <Row testID="row-mails" icon="mail" tint={TINT.blue} label="Mails" value={device?.mail_on ? "Reliés" : "Non"} onPress={() => go("/reglages/mails")} />
            <Row testID="row-messages" icon="message-circle" tint={TINT.green} label="Messages reçus" value={device?.messages_on ? "Reliés" : "Non"} onPress={() => go("/reglages/messages")} />
            <Row testID="row-music" icon="music" tint={TINT.pink} label="Musique" value={device?.music_band ? "Oui" : "Non"} onPress={() => go("/reglages/musique")} />
          </Group>

          <Group title="L’objet">
            <Row testID="row-screen-look" icon="rectangle-horizontal" tint={TINT.gray} label="Aspect de l’écran" value={FONT_LABEL[device?.screen_font ?? "helvetica"]} onPress={() => go("/reglages/ecran")} />
            <Row
              testID="row-battery"
              icon={level != null && level < 20 ? "battery-low" : "battery-medium"}
              tint={level != null && level < 20 ? TINT.red : TINT.green}
              label="Batterie"
              value={level != null ? `${level} %` : undefined}
              onPress={() => go("/reglages/batterie")}
            />
            <Row
              testID="device-status-card"
              icon={!d?.paired ? "monitor" : d?.wifi_ok === false || d?.online === false ? "wifi-off" : "wifi"}
              tint={d?.paired && d?.online !== false ? TINT.green : TINT.gray}
              label="Wi‑Fi et mise à jour"
              value={status === "Connecté" ? undefined : status}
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
            <Row testID="row-pin" icon="lock" tint={TINT.gray} label="Code PIN" value={device?.pin_set ? "Activé" : "Non"} onPress={() => go("/reglages/code")} />
          </Group>

          {/* l'autre endroit : l'appli et ce téléphone (un lien, jamais une copie) */}
          <Group footer="Notifications, widgets, apparence, langue, accessibilité : ils ne changent que ce téléphone.">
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
